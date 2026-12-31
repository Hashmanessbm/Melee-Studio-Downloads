package main

import (
	"context"
	"encoding/json"
	"errors"
	"io"
	"net/http"
	"os"
	"path/filepath"
	"strconv"
	"strings"
)

var errSyncCleared = errors.New("The replay library was cleared in another window. Start a new sync.")

// Unlike catalog revisions, this marker changes only on clear/opt-out.
// Other programs can add games without invalidating an in-progress sync.
func (v clipVault) replayGeneration() (string, error) {
	b, err := os.ReadFile(v.path(replayClearMarker))
	if errors.Is(err, os.ErrNotExist) {
		return "initial", nil
	}
	if err != nil {
		return "", err
	}
	if !vaultID.Match(b) {
		return "", errCatalogChanged
	}
	return string(b), nil
}

// Caller holds the cross-process library lock.
func (v clipVault) advanceReplayCatalog(key string) (string, string) {
	before := v.changeID()
	v.markChange()
	after := v.changeID()
	v.recordReplayChange(before, after, key)
	return before, after
}

// The picker sends a UTF-8 JSON prefix and the original file in a single
// request. Folder sync sends just JSON plus a desktop-issued scan key.
func (s *server) commitSync(w http.ResponseWriter, r *http.Request, c Settings) {
	if !filepath.IsAbs(s.prefs) {
		http.Error(w, "The local settings folder is unavailable.", http.StatusServiceUnavailable)
		return
	}
	q := r.URL.Query()
	key, generation := q.Get("key"), q.Get("generation")
	if (key != "") == q.Has("len") || (generation != "initial" && !vaultID.MatchString(generation)) {
		http.Error(w, "Missing or invalid sync information. Start a new sync.", http.StatusBadRequest)
		return
	}
	const maxSummary = 32 << 20
	var body []byte
	var err error
	if key == "" {
		n, parseErr := strconv.ParseInt(q.Get("len"), 10, 32)
		if parseErr != nil || n <= 0 || n > maxSummary || r.ContentLength >= 0 && (r.ContentLength <= n || r.ContentLength > n+syncReplayLimit) {
			http.Error(w, "Invalid replay or summary size.", http.StatusBadRequest)
			return
		}
		r.Body = http.MaxBytesReader(w, r.Body, n+syncReplayLimit)
		body = make([]byte, n)
		_, err = io.ReadFull(r.Body, body)
	} else {
		body, err = io.ReadAll(http.MaxBytesReader(w, r.Body, maxSummary))
	}
	var e replayEntry
	if err != nil || json.Unmarshal(body, &e) != nil || checkReplayMetadata(&e, e.Source.Key, true) != nil {
		http.Error(w, "Invalid or incomplete replay summary.", http.StatusBadRequest)
		return
	}
	v := clipVault(filepath.Join(filepath.Dir(s.prefs), "Clips"))
	before, after, err := s.saveSyncedReplay(r.Context(), v, c, key, generation, e, r.Body)
	if errors.Is(err, errReplayOptOut) || errors.Is(err, errSyncCleared) {
		http.Error(w, err.Error(), http.StatusConflict)
		return
	}
	if err != nil {
		fail(w, err)
		return
	}
	reply(w, map[string]string{"before": before, "after": after, "key": e.Source.Key})
}

func (s *server) saveSyncedReplay(ctx context.Context, v clipVault, c Settings, key, generation string, e replayEntry, src io.Reader) (string, string, error) {
	enabled, err := v.remembersReplays()
	if err != nil {
		return "", "", err
	}
	if !enabled {
		return "", "", errReplayOptOut
	}
	var f *os.File
	var info os.FileInfo
	if key != "" {
		f, info, err = s.syncSource(c, key)
		if err != nil {
			return "", "", errStreamChanged
		}
		defer f.Close()
		src = io.LimitReader(f, syncReplayLimit+1)
	}
	asset, err := v.stageAsset("replay", syncReader{ctx, src}, strings.TrimPrefix(e.Source.Key, "replay-"))
	if err != nil {
		return "", "", err
	}
	defer os.Remove(asset.path)
	if f != nil && (asset.size != info.Size() || !sameSyncSource(f, info)) {
		return "", "", errStreamChanged
	}
	e.Size = asset.size
	if stamp, statErr := os.Stat(asset.path); statErr == nil {
		e.VerifiedNS = stamp.ModTime().UnixNano()
	} else {
		return "", "", statErr
	}
	summary, err := v.stageReplay(e)
	if err != nil {
		return "", "", err
	}
	defer os.Remove(summary)

	// Copy, verify and flush both files before acquiring either lock. Serialize
	// publication within this host to avoid polling the OS lock between workers.
	s.syncPublish.Lock()
	defer s.syncPublish.Unlock()
	lock, err := v.lock(ctx)
	if err != nil {
		return "", "", err
	}
	defer lock.Close()
	enabled, err = v.remembersReplays()
	if err != nil {
		return "", "", err
	}
	if !enabled {
		return "", "", errReplayOptOut
	}
	current, err := v.replayGeneration()
	if err != nil {
		return "", "", err
	}
	if generation != current {
		return "", "", errSyncCleared
	}
	if err = ctx.Err(); err != nil {
		return "", "", err
	}
	if err = asset.publishVerifiedReplay(v); err != nil {
		return "", "", err
	}
	// If interrupted here, the verified source remains available to recovery.
	if err = os.Rename(summary, v.path("replays", e.Source.Key+".json")); err != nil {
		return "", "", err
	}
	before, after := v.advanceReplayCatalog(e.Source.Key)
	return before, after, nil
}
