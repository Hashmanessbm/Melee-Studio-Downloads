package main

import (
	"context"
	"crypto/sha256"
	"encoding/binary"
	"encoding/hex"
	"encoding/json"
	"errors"
	"io"
	"io/fs"
	"maps"
	"os"
	"path/filepath"
	"sort"
	"strings"
	"sync"
	"sync/atomic"
	"time"
)

const watchFile101 = "auto-sync.json"
const watchSettle101 = 7 * time.Second

type watchStamp struct {
	Size     int64 `json:"s"`
	Modified int64 `json:"m"`
}

// No source paths or replay contents are persisted by the watcher.
type watchIndex struct {
	Root string                `json:"root"`
	ID   string                `json:"id"`
	Seen map[string]watchStamp `json:"seen"`
}
type watchSource struct {
	Key      string `json:"key"`
	Name     string `json:"name"`
	Modified int64  `json:"modified"`
	Size     int64  `json:"size"`
	path, id string
	stamp    watchStamp
}
type watchStatus struct {
	Enabled     bool          `json:"enabled"`
	OtherFolder bool          `json:"otherFolder,omitempty"`
	Ready       bool          `json:"ready"`
	Remember    bool          `json:"remember"`
	Batch       string        `json:"batch,omitempty"`
	Files       []watchSource `json:"files,omitempty"`
}

// The active window owns a short, renewable OS lock separate from the vault.
// A hidden, closed or hung window cannot reserve the folder indefinitely.
type replayWatcher struct {
	cache      atomic.Pointer[watchSnapshot]
	mu         sync.Mutex
	lock       *os.File
	timer      *time.Timer
	indexID    string
	candidates map[string]watchStamp
	checked    time.Time
	pending    watchStatus
}

// Watch indexes are replaced atomically. A polling window keeps its
// read-only index until the file changes. Other windows need only its
// small header for the Auto-sync control, never a second copy of Seen.
type watchSnapshot struct {
	info  os.FileInfo
	state watchIndex
}

func (w *replayWatcher) readWatch(v clipVault, details bool) (watchIndex, error) {
	f, err := os.Open(v.path(watchFile101))
	if errors.Is(err, os.ErrNotExist) {
		w.cache.Store(nil)
		return watchIndex{}, nil
	}
	if err != nil {
		return watchIndex{}, err
	}
	// Stat the open handle so Windows also captures the file identity now.
	defer f.Close()
	info, err := f.Stat()
	if err != nil {
		return watchIndex{}, err
	}
	if snap := w.cache.Load(); snap != nil && (!details || snap.state.Seen != nil) &&
		info.Size() == snap.info.Size() && info.ModTime().Equal(snap.info.ModTime()) && os.SameFile(info, snap.info) {
		return snap.state, nil
	}
	var state watchIndex
	if details {
		err = json.NewDecoder(f).Decode(&state)
		if err == nil && (state.ID == "" || state.Seen == nil) {
			err = errors.New("Re-enable Auto-sync to rebuild its folder index.")
		}
	} else {
		state, err = readWatchHeader(f)
	}
	if err == nil && state.ID != "" {
		w.cache.Store(&watchSnapshot{info, state})
	}
	return state, err
}

// writeWatch101 writes root and id before the potentially huge Seen map.
// A second window can show status after reading just the header.
func readWatchHeader(r io.Reader) (watchIndex, error) {
	var st watchIndex
	d := json.NewDecoder(io.LimitReader(r, 4096))
	bad := errors.New("Re-enable Auto-sync to rebuild its folder index.")
	if tok, err := d.Token(); err != nil || tok != json.Delim('{') {
		return watchIndex{}, bad
	}
	for d.More() {
		key, err := d.Token()
		if err != nil {
			return watchIndex{}, bad
		}
		switch key {
		case "root":
			err = d.Decode(&st.Root)
		case "id":
			err = d.Decode(&st.ID)
		case "seen":
			if tok, err := d.Token(); err == nil && tok == json.Delim('{') && st.ID != "" && st.Root != "" {
				return st, nil
			}
			return watchIndex{}, bad
		default:
			return watchIndex{}, bad
		}
		if err != nil {
			return watchIndex{}, bad
		}
	}
	return watchIndex{}, bad
}

func watchHash(s string) string {
	sum := sha256.Sum256([]byte(s))
	return hex.EncodeToString(sum[:])
}
func watchRoot(path string) string { return watchHash(filepath.Clean(path)) }
func (v clipVault) stopReplayWatcher() error {
	err := os.Remove(v.path(watchFile101))
	if errors.Is(err, os.ErrNotExist) {
		return nil
	}
	return err
}
func (v clipVault) writeWatch101(state watchIndex) error {
	b, err := json.Marshal(state)
	if err != nil {
		return err
	}
	return savePerformance(string(v), watchFile101, b)
}
func scanWatch101(ctx context.Context, root string, visit func(string, string, watchStamp)) error {
	return filepath.WalkDir(root, func(path string, d fs.DirEntry, err error) error {
		if ctx.Err() != nil {
			return ctx.Err()
		}
		if err != nil {
			if path == root {
				return err
			}
			return nil
		}
		if d.IsDir() || d.Type()&os.ModeSymlink != 0 || !strings.EqualFold(filepath.Ext(path), ".slp") {
			return nil
		}
		fi, e := d.Info()
		if e == nil && fi.Mode().IsRegular() && fi.Size() <= syncReplayLimit {
			visit(path, watchHash(filepath.Clean(path)), watchStamp{fi.Size(), fi.ModTime().UnixNano()})
		}
		return nil
	})
}
func (s *server) configureWatch(ctx context.Context, v clipVault, c Settings, on string) (watchStatus, error) {
	ready := filepath.IsAbs(c.Replay) && directory(c.Replay)
	st := watchStatus{Ready: ready}
	var init watchIndex
	if on == "1" {
		if performanceOptions(withPerformance(ctx, s.prefs)).Legacy {
			return st, errors.New("Auto-sync is paused in Classic and v10 compatibility modes.")
		}
		if !ready {
			return st, errors.New("Choose your Slippi replay folder in Capture setup.")
		}
		init = watchIndex{ID: randomID(), Root: watchRoot(c.Replay), Seen: make(map[string]watchStamp)}
		// The initial snapshot preserves the user's existing import selection.
		// Games still being written acquire a new stamp when Playback finishes.
		if err := scanWatch101(ctx, c.Replay, func(_ string, id string, stamp watchStamp) { init.Seen[id] = stamp }); err != nil {
			return st, err
		}
	}
	lock, err := v.lock(ctx)
	if err != nil {
		return st, err
	}
	defer lock.Close()
	st.Remember, err = v.remembersReplays()
	if err != nil {
		return st, err
	}
	switch on {
	case "0":
		s.watch101.cache.Store(nil)
		return st, v.stopReplayWatcher()
	case "1":
		if !st.Remember {
			return st, errReplayOptOut
		}
		st.Enabled = true
		return st, v.writeWatch101(init)
	case "":
		state, err := s.watch101.readWatch(v, false)
		if err != nil {
			return st, err
		}
		st.Enabled = state.ID != ""
		st.OtherFolder = st.Enabled && state.Root != watchRoot(c.Replay)
		return st, nil
	}
	return st, errors.New("Choose whether to auto-sync games.")
}
func (s *server) releaseWatch101() {
	w := &s.watch101
	if w.lock != nil {
		w.lock.Close()
		w.lock = nil
	}
	if w.timer != nil {
		w.timer.Stop()
		w.timer = nil
	}
	s.mu.Lock()
	for _, f := range w.pending.Files {
		delete(s.scans, f.Key)
	}
	s.mu.Unlock()
	w.pending = watchStatus{}
	w.candidates = nil
	w.checked = time.Time{}
	w.indexID = ""
	w.cache.Store(nil)
}
func (s *server) holdWatch101(timeout time.Duration) {
	w := &s.watch101
	if w.timer != nil {
		w.timer.Stop()
	}
	var timer *time.Timer
	timer = time.AfterFunc(timeout, func() {
		w.mu.Lock()
		defer w.mu.Unlock()
		if w.timer == timer {
			s.releaseWatch101()
		}
	})
	w.timer = timer
}

// Completed Slippi replays have a finalized raw byte count and closing
// UBJSON object. A separate parser check requires a game-end event.
func watchedReplayReady(root, path string, stamp watchStamp) bool {
	f, fi, err := openSyncSource(root, path)
	if err != nil {
		return false
	}
	defer f.Close()
	if fi.Size() != stamp.Size || fi.ModTime().UnixNano() != stamp.Modified {
		return false
	}
	var header [16]byte
	var end [1]byte
	if _, err = f.ReadAt(header[:], 0); err != nil {
		return false
	}
	if _, err = f.ReadAt(end[:], fi.Size()-1); err != nil {
		return false
	}
	raw := int64(binary.BigEndian.Uint32(header[11:15]))
	return header[0] == '{' && header[15] == 53 && end[0] == '}' && raw > 0 && raw+15 < fi.Size()
}
func (s *server) pollWatched(ctx context.Context, v clipVault, c Settings, now time.Time) (watchStatus, error) {
	w := &s.watch101
	w.mu.Lock()
	defer w.mu.Unlock()
	st := watchStatus{}
	if _, e := os.Stat(v.path(watchFile101)); errors.Is(e, fs.ErrNotExist) {
		s.releaseWatch101()
		return st, nil
	} else if e != nil {
		return st, e
	}
	if performanceOptions(withPerformance(ctx, s.prefs)).Legacy {
		s.releaseWatch101()
		return st, nil
	}
	st.Ready = filepath.IsAbs(c.Replay) && directory(c.Replay)
	enabled, err := v.remembersReplays()
	if err != nil || !enabled || !st.Ready {
		s.releaseWatch101()
		return st, err
	}
	st.Enabled, st.Remember = true, true
	if w.lock == nil {
		w.lock, err = tryVaultLock(v.path("auto-sync.lock"))
		if errors.Is(err, errVaultBusy) {
			return st, nil
		}
		if err != nil {
			return st, err
		}
	}
	if w.pending.Batch != "" {
		return st, nil
	}
	s.holdWatch101(40 * time.Second)
	if now.Sub(w.checked) < watchSettle101 {
		return st, nil
	}
	current, err := w.readWatch(v, true)
	if err != nil || current.ID == "" || current.Root != watchRoot(c.Replay) {
		s.releaseWatch101()
		st.OtherFolder = current.ID != ""
		st.Enabled = current.ID != ""
		return st, err
	}
	if current.ID != w.indexID {
		w.candidates = nil
	}
	w.indexID = current.ID
	next := map[string]watchStamp{}
	var ready []watchSource
	err = scanWatch101(ctx, c.Replay, func(path, id string, stamp watchStamp) {
		if prior, ok := current.Seen[id]; ok && prior == stamp {
			return
		}
		next[id] = stamp
		if w.candidates[id] != stamp {
			return
		}
		ready = append(ready, watchSource{Name: filepath.Base(path), Modified: stamp.Modified / 1000000, Size: stamp.Size, path: path, id: id, stamp: stamp})
	})
	if err != nil {
		return st, err
	}
	w.checked = now
	w.candidates = next
	if len(ready) == 0 {
		return st, nil
	}
	sort.Slice(ready, func(i, j int) bool {
		if ready[i].stamp.Modified == ready[j].stamp.Modified {
			return ready[i].path < ready[j].path
		}
		return ready[i].stamp.Modified > ready[j].stamp.Modified
	})
	// Rank before opening replay files. A backlog of N eligible games
	// takes N readiness checks across all complete batches, not N + N-64
	// + ... . Skip unfinished files without starving older ready games.
	st.Files = make([]watchSource, 0, min(syncBatchLimit, len(ready)))
	for _, candidate := range ready {
		if err := ctx.Err(); err != nil {
			return watchStatus{}, err
		}
		if watchedReplayReady(c.Replay, candidate.path, candidate.stamp) {
			st.Files = append(st.Files, candidate)
			if len(st.Files) == syncBatchLimit {
				break
			}
		}
	}
	if len(st.Files) == 0 {
		return st, nil
	}
	st.Batch = randomID()
	s.mu.Lock()
	if s.settings.Replay != c.Replay {
		s.mu.Unlock()
		s.releaseWatch101()
		return watchStatus{}, errStreamChanged
	}
	if s.scans == nil {
		s.scans = map[string]string{}
	}
	for i := range st.Files {
		st.Files[i].Key = randomID()
		s.scans[st.Files[i].Key] = st.Files[i].path
	}
	s.mu.Unlock()
	w.pending = st
	s.holdWatch101(3 * time.Minute)
	return st, nil
}
func (s *server) ackWatched(v clipVault, batch string, keys []string) error {
	w := &s.watch101
	w.mu.Lock()
	defer w.mu.Unlock()
	if batch == "" || batch != w.pending.Batch {
		return errors.New("Auto-sync changed. Retry the folder scan.")
	}
	defer func() {
		s.mu.Lock()
		for _, f := range w.pending.Files {
			delete(s.scans, f.Key)
		}
		s.mu.Unlock()
		w.pending = watchStatus{}
		s.holdWatch101(40 * time.Second)
	}()
	if len(keys) == 0 {
		return nil
	}
	// A concurrent clear or opt-out must win over any delayed acknowledgement.
	// Reload from disk under the lock. Never mutate a cached Seen map.
	lock, err := v.lock(context.Background())
	if err != nil {
		return err
	}
	defer lock.Close()
	current, err := w.readWatch(v, true)
	if err != nil || current.ID != w.indexID {
		return err
	}
	current.Seen = maps.Clone(current.Seen)
	for _, f := range w.pending.Files {
		for _, k := range keys {
			if f.Key == k {
				current.Seen[f.id] = f.stamp
				break
			}
		}
	}
	if err := v.writeWatch101(current); err != nil {
		return err
	}
	// Still under library.lock. The next poll can keep this immutable copy
	// rather than decoding all 120k records after each small append.
	if f, err := os.Open(v.path(watchFile101)); err == nil {
		info, err := f.Stat()
		f.Close()
		if err == nil {
			w.cache.Store(&watchSnapshot{info, current})
		}
	}
	return nil
}
