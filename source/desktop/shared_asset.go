package main

import (
	"context"
	"crypto/sha256"
	"encoding/hex"
	"errors"
	"io"
	"net/http"
	"net/url"
	"os"
	"strconv"
	"strings"
)

// A replay in assets alone may belong only to a saved clip. Require a
// current, matching two-player catalog entry on every read. The existing
// read lock is held only for the metadata check, never for an HTTP write.
func (s *server) sharedReplayInfo(ctx context.Context, key string) (clipVault, os.FileInfo, error) {
	v, lock, err := s.sharedRead(ctx)
	if err != nil {
		return "", nil, err
	}
	defer lock.Close()
	path, length, err := v.replaySummaryPath(key)
	if err != nil || path == "" {
		return "", nil, os.ErrNotExist
	}
	entry, err := v.readReplaySummary(key, path, true, length)
	if err != nil || entry.Source.Key != key || entry.Size < 25 || entry.Size > syncReplayLimit {
		return "", nil, os.ErrNotExist
	}
	info, err := os.Lstat(v.path("assets", key))
	if err != nil || !info.Mode().IsRegular() || info.Size() != entry.Size {
		return "", nil, os.ErrNotExist
	}
	return v, info, nil
}

// Called via the session-authenticated POST handler. Only a content key
// is accepted. Neither the shared root nor any relative path comes from JS.
func (s *server) sharedReplayAsset(w http.ResponseWriter, r *http.Request) {
	if s.shared.root == "" {
		http.NotFound(w, r)
		return
	}
	q, parseErr := url.ParseQuery(r.URL.RawQuery)
	key := q.Get("key")
	if parseErr != nil || r.Method != http.MethodPost || len(q) != 1 || len(q["key"]) != 1 || !vaultKey.MatchString(key) || !strings.HasPrefix(key, "replay-") {
		http.Error(w, "Invalid replay ID.", http.StatusBadRequest)
		return
	}
	unavailable := func(err error) {
		switch {
		case errors.Is(err, errReplayOptOut):
			http.Error(w, "Replay retention is off in the shared library.", http.StatusForbidden)
		case errors.Is(err, os.ErrNotExist):
			http.Error(w, "This shared replay is unavailable.", http.StatusNotFound)
		default:
			http.Error(w, "Could not read the shared replay library. Try again.", http.StatusServiceUnavailable)
		}
	}
	ctx := r.Context()
	v, info, err := s.sharedReplayInfo(ctx, key)
	if err != nil {
		unavailable(err)
		return
	}
	dir, err := os.OpenRoot(v.path("assets"))
	if err != nil {
		unavailable(err)
		return
	}
	defer dir.Close()
	f, err := dir.Open(key)
	if err != nil {
		unavailable(err)
		return
	}
	defer f.Close()
	var header [25]byte
	if _, err = f.ReadAt(header[:], 0); err != nil || header[0] != 123 || header[15] != 53 || !sameSyncSource(f, info) {
		unavailable(os.ErrNotExist)
		return
	}
	// Verify the open handle before sending any bytes. A section reader
	// keeps both passes bounded without buffering up to 160 MiB per request.
	reader := func() io.Reader {
		return syncReader{ctx, io.NewSectionReader(f, 0, info.Size())}
	}
	h := sha256.New()
	n, err := io.Copy(h, reader())
	if err != nil || n != info.Size() || "replay-"+hex.EncodeToString(h.Sum(nil)) != key {
		unavailable(os.ErrNotExist)
		return
	}
	// An opt-out, clear or replacement during verification invalidates this
	// request even when a clip still keeps the original file on disk.
	current, after, err := s.sharedReplayInfo(ctx, key)
	if err != nil {
		unavailable(err)
		return
	}
	if ctx.Err() != nil || current != v || !os.SameFile(info, after) || !sameSyncSource(f, info) {
		unavailable(os.ErrNotExist)
		return
	}
	w.Header().Set("Content-Type", "application/octet-stream")
	w.Header().Set("Content-Length", strconv.FormatInt(info.Size(), 10))
	_, _ = io.Copy(w, reader())
}
