package main

import (
	"context"
	"crypto/sha256"
	"encoding/hex"
	"encoding/json"
	"errors"
	"io"
	"net/http"
	"os"
	"path/filepath"
	"strings"
	"sync"
	"time"
)

const syncReplayLimit = 160 << 20
const syncBatchLimit = 64

// Only the desktop scan can grant a key. Resolve it under the configured
// replay directory and reject links, including a folder changed during sync.
func openSyncSource(root, name string) (*os.File, os.FileInfo, error) {
	if !filepath.IsAbs(root) || !strings.EqualFold(filepath.Ext(name), ".slp") {
		return nil, nil, errStreamChanged
	}
	dir, err := os.OpenRoot(root)
	if err != nil {
		return nil, nil, err
	}
	defer dir.Close()
	return openSyncEntry(dir, name)
}

// A Root may be shared by concurrent readers. Keep the same per-file path,
// symlink and file identity checks for individual and batched reads.
func openSyncEntry(dir *os.Root, name string) (*os.File, os.FileInfo, error) {
	rel, err := filepath.Rel(dir.Name(), name)
	if err != nil || !filepath.IsLocal(rel) || !strings.EqualFold(filepath.Ext(name), ".slp") {
		return nil, nil, errStreamChanged
	}
	for d := filepath.Dir(rel); d != "."; d = filepath.Dir(d) {
		fi, e := dir.Lstat(d)
		if e != nil || !fi.IsDir() || fi.Mode()&os.ModeSymlink != 0 {
			return nil, nil, errStreamChanged
		}
	}
	fi, e := dir.Lstat(rel)
	if e != nil || !fi.Mode().IsRegular() || fi.Size() <= 0 || fi.Size() > syncReplayLimit {
		return nil, nil, errStreamChanged
	}
	f, e := dir.Open(rel)
	if e != nil {
		return nil, nil, e
	}
	if !sameSyncSource(f, fi) {
		f.Close()
		return nil, nil, errStreamChanged
	}
	return f, fi, nil
}
func sameSyncSource(f *os.File, before os.FileInfo) bool {
	now, err := f.Stat()
	return err == nil && os.SameFile(now, before) && now.Size() == before.Size() && now.ModTime().Equal(before.ModTime())
}

type syncReader struct {
	ctx context.Context
	r   io.Reader
}

func (s syncReader) Read(p []byte) (int, error) {
	if err := s.ctx.Err(); err != nil {
		return 0, err
	}
	return s.r.Read(p)
}
func (s *server) syncSource(c Settings, key string) (*os.File, os.FileInfo, error) {
	s.mu.Lock()
	name := s.scans[key]
	s.mu.Unlock()
	return openSyncSource(c.Replay, name)
}

// Reuse the worker's hash buffer for normal summaries. Decode only the
// identifying fields required by the library, without materializing every
// combo and action. A malformed record must trigger a fresh save even when
// the current window remembers the original match.
func reusableSummary(ctx context.Context, v clipVault, digest string, size int64, buf []byte) bool {
	asset := "replay-" + digest
	info, err := os.Lstat(v.path("assets", asset))
	if err != nil || !info.Mode().IsRegular() || info.Size() != size {
		return false
	}
	copyTime := info.ModTime()
	path := v.path("replays", asset+".json")
	info, err = os.Lstat(path)
	if err != nil || !info.Mode().IsRegular() || info.Size() <= 0 || info.Size() > replayPageBytes {
		return false
	}
	f, err := os.Open(path)
	if err != nil {
		return false
	}
	defer f.Close()
	if int64(len(buf)) < info.Size() {
		buf = make([]byte, info.Size())
	}
	n, err := io.ReadFull(f, buf[:info.Size()])
	if err != nil || !sameSyncSource(f, info) {
		return false
	}
	var saved struct {
		Source     vaultAsset
		VerifiedNS int64
		Raw        struct {
			ID         string
			Name, Date *string
			Players    []struct{ Tag *string }
		}
	}
	if json.Unmarshal(buf[:n], &saved) != nil {
		return false
	}
	// We already hashed the original. Do not read an entire healthy vault
	// twice. Check a changed copy by digest. Older saves wrote the source
	// just before its summary and lack the exact source timestamp.
	changed := saved.VerifiedNS != copyTime.UnixNano()
	if saved.VerifiedNS == 0 {
		changed = !copyTime.Before(info.ModTime())
	}
	if changed && !verifyReplayCopy(ctx, v, digest, size, buf) {
		return false
	}
	src, raw := saved.Source, saved.Raw
	return src.Key == asset && strings.EqualFold(filepath.Ext(src.Name), ".slp") && !strings.ContainsAny(src.Name, "/\\\x00") &&
		raw.ID == digest && raw.Name != nil && raw.Date != nil && len(raw.Players) == 2 && raw.Players[0].Tag != nil && raw.Players[1].Tag != nil
}

// A metadata match alone is never enough to suppress an import. Hash
// every candidate and verify that it still names the same source. Avoid
// reusing broken catalog records even when an older window has them in RAM.
func probeReplay(ctx context.Context, dir *os.Root, name string, v clipVault, buf []byte) string {
	f, fi, err := openSyncEntry(dir, name)
	if err != nil {
		return ""
	}
	defer f.Close()
	h := sha256.New()
	n, err := io.CopyBuffer(h, syncReader{ctx, io.LimitReader(f, syncReplayLimit+1)}, buf)
	if err != nil || n != fi.Size() || !sameSyncSource(f, fi) {
		return ""
	}
	current, err := os.Lstat(name)
	if err != nil || !os.SameFile(fi, current) || !current.ModTime().Equal(fi.ModTime()) || current.Size() != n {
		return ""
	}
	digest := hex.EncodeToString(h.Sum(nil))
	if !reusableSummary(ctx, v, digest, n, buf) {
		return ""
	}
	return digest
}

// Only take the shared lock for the two tiny snapshots. Never read a
// large folder under the lock, or let a delayed result undo Clear library.
func (v clipVault) probeGeneration(ctx context.Context) (string, error) {
	lock, err := v.lock(ctx)
	if err != nil {
		return "", err
	}
	defer lock.Close()
	on, err := v.remembersReplays()
	if err != nil {
		return "", err
	}
	if !on {
		return "", errReplayOptOut
	}
	return v.replayGeneration()
}

func probeLanes(p performanceState, count int) int {
	if p.Legacy {
		return min(count, 1)
	}
	return min(count, 4, max(1, p.SyncWorkers))
}

func (s *server) probeReplays(ctx context.Context, v clipVault, c Settings, keys []string) (map[string]string, error) {
	found := make(map[string]string)
	if err := ctx.Err(); err != nil {
		return nil, err
	}
	if len(keys) == 0 || !filepath.IsAbs(c.Replay) {
		return found, nil
	}
	dir, err := os.OpenRoot(c.Replay)
	if err != nil {
		return found, nil
	}
	defer dir.Close()
	before, err := v.probeGeneration(ctx)
	if errors.Is(err, errReplayOptOut) {
		return found, nil
	}
	if err != nil {
		return nil, err
	}

	paths := make([]string, len(keys))
	s.mu.Lock()
	for i, k := range keys {
		paths[i] = s.scans[k]
	}
	s.mu.Unlock()
	// Results are filled by index. Only the caller writes the result map.
	// Workers consume a common queue so unequal file sizes share the load.
	results := make([]string, len(keys))
	work := make(chan int, len(keys))
	for i := range keys {
		if paths[i] != "" {
			work <- i
		}
	}
	close(work)
	p := performanceOptions(withPerformance(ctx, s.prefs))
	var wg sync.WaitGroup
	for range probeLanes(p, len(work)) {
		wg.Add(1)
		go func() {
			defer wg.Done()
			buf := make([]byte, 256<<10)
			for i := range work {
				if ctx.Err() != nil {
					return
				}
				results[i] = probeReplay(ctx, dir, paths[i], v, buf)
			}
		}()
	}
	wg.Wait()
	if err := ctx.Err(); err != nil {
		return nil, err
	}
	after, err := v.probeGeneration(ctx)
	if err != nil {
		return nil, err
	}
	if after != before {
		return nil, errCatalogChanged
	}
	s.mu.Lock()
	defer s.mu.Unlock()
	for i, key := range keys {
		if paths[i] != "" && s.scans[key] != paths[i] {
			return nil, errStreamChanged
		}
		if results[i] != "" {
			found[key] = results[i]
		}
	}
	return found, nil
}

// A scan has a local source. Copy directly into the vault after parsing. The
// verified browser digest prevents associating an older summary with a file
// that changed since the read. No hard link to a user-owned file is retained.
func (s *server) adoptReplay(ctx context.Context, v clipVault, c Settings, key, id string) (string, error) {
	if !vaultKey.MatchString("replay-" + id) {
		return "", errStreamChanged
	}
	f, fi, err := s.syncSource(c, key)
	if err != nil {
		return "", errStreamChanged
	}
	defer f.Close()
	staged, err := v.stageAsset("replay", syncReader{ctx, io.LimitReader(f, syncReplayLimit+1)}, id)
	if err != nil {
		return "", err
	}
	defer os.Remove(staged.path)
	if staged.size != fi.Size() || !sameSyncSource(f, fi) {
		return "", errStreamChanged
	}
	lock, err := v.lock(ctx)
	if err != nil {
		return "", err
	}
	defer lock.Close()
	enabled, err := v.remembersReplays()
	if err != nil {
		return "", err
	}
	if !enabled {
		return "", errReplayOptOut
	}
	if ctx.Err() != nil {
		return "", ctx.Err()
	}
	if _, err = staged.publish(v); err != nil {
		return "", err
	}
	return staged.key, nil
}

func (s *server) sync101(w http.ResponseWriter, r *http.Request, c Settings) {
	if !filepath.IsAbs(s.prefs) {
		fail(w, errors.New("The local settings folder is unavailable."))
		return
	}
	v := clipVault(filepath.Join(filepath.Dir(s.prefs), "Clips"))
	var keys []string
	var result any
	var err error
	ctx := r.Context()
	q := r.URL.Query()
	switch r.URL.Path {
	case "/api/sync/probe", "/api/sync/ack":
		b, e := io.ReadAll(http.MaxBytesReader(w, r.Body, 8192))
		if e != nil || json.Unmarshal(b, &keys) != nil || len(keys) > syncBatchLimit {
			fail(w, errors.New("Invalid replay batch."))
			return
		}
		if r.URL.Path == "/api/sync/probe" {
			result, err = s.probeReplays(ctx, v, c, keys)
		} else {
			err = s.ackWatched(v, q.Get("batch"), keys)
			result = true
		}
	case "/api/sync/adopt":
		var key string
		key, err = s.adoptReplay(ctx, v, c, q.Get("key"), q.Get("id"))
		result = map[string]string{"key": key}
	case "/api/sync/watch":
		result, err = s.configureWatch(ctx, v, c, q.Get("on"))
	case "/api/sync/poll":
		result, err = s.pollWatched(ctx, v, c, time.Now())
	default:
		http.NotFound(w, r)
		return
	}
	if err != nil {
		fail(w, err)
		return
	}
	reply(w, result)
}
