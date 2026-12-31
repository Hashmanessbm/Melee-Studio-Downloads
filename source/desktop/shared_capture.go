package main

import (
	"bytes"
	"context"
	"crypto/sha256"
	"encoding/hex"
	"errors"
	"io"
	"net/http"
	"net/url"
	"os"
	"strings"
)

// begin supplies a fresh private job path after the session, origin, frame
// range and settings checks. A normal upload never opens the shared library.
func (s *server) writeCaptureInput(w http.ResponseWriter, r *http.Request, input string) error {
	q, err := url.ParseQuery(r.URL.RawQuery)
	invalid := errors.New("Invalid shared replay request.")
	if err != nil {
		return invalid
	}
	if !q.Has("sharedKey") {
		return writeRenderInput(http.MaxBytesReader(w, r.Body, 160<<20), input)
	}
	for name, values := range q {
		switch name {
		case "mode", "start", "end", "height", "last", "sharedKey", "renderer":
		default:
			return invalid
		}
		if len(values) != 1 {
			return invalid
		}
	}
	key := q.Get("sharedKey")
	if r.Method != http.MethodPost || s.shared.root == "" || !vaultKey.MatchString(key) || !strings.HasPrefix(key, "replay-") ||
		r.ContentLength != 0 || len(r.TransferEncoding) != 0 {
		return invalid
	}
	if r.Body != nil {
		var b [1]byte
		if n, err := r.Body.Read(b[:]); n != 0 || err != io.EOF {
			return invalid
		}
	}
	return s.snapshotSharedReplay(r.Context(), key, input)
}

// Enclose the two membership checks in a generation check so clearing
// and reimporting the same replay also invalidates an in-flight snapshot.
func (s *server) sharedCaptureGeneration(ctx context.Context) (string, error) {
	v, lock, err := s.sharedRead(ctx)
	if err != nil {
		return "", err
	}
	defer lock.Close()
	status, err := v.sharedStatus(true)
	return status.Generation, err
}

func (s *server) snapshotSharedReplay(ctx context.Context, key, input string) error {
	unavailable := errors.New("This shared replay changed or is unavailable. Refresh the library and try again.")
	generation, err := s.sharedCaptureGeneration(ctx)
	if err != nil {
		return unavailable
	}
	v, info, err := s.sharedReplayInfo(ctx, key)
	if err != nil {
		return unavailable
	}
	dir, err := os.OpenRoot(v.path("assets"))
	if err != nil {
		return unavailable
	}
	defer dir.Close()
	src, err := dir.Open(key)
	if err != nil {
		return unavailable
	}
	defer src.Close()
	if !sameSyncSource(src, info) {
		return unavailable
	}

	// One bounded pass. Hash exactly the bytes written to the disposable
	// match.slp. Never give Dolphin an owner path or hold a lock for I/O.
	reader := syncReader{ctx, io.NewSectionReader(src, 0, info.Size())}
	var header [25]byte
	if _, err := io.ReadFull(reader, header[:]); err != nil || header[0] != 123 || header[15] != 53 {
		return unavailable
	}
	saveFailed := errors.New("Could not save the private replay. Check disk space and try again.")
	dst, err := os.OpenFile(input, os.O_CREATE|os.O_EXCL|os.O_WRONLY, 0600)
	if err != nil {
		return saveFailed
	}
	complete := false
	defer func() {
		if !complete {
			_ = os.Remove(input)
		}
	}()
	h := sha256.New()
	n, copyErr := io.Copy(io.MultiWriter(dst, h), io.MultiReader(bytes.NewReader(header[:]), reader))
	saved, statErr := dst.Stat()
	closeErr := dst.Close()
	if copyErr != nil || statErr != nil || closeErr != nil || saved.Size() != n {
		return saveFailed
	}
	if ctx.Err() != nil || n != info.Size() || "replay-"+hex.EncodeToString(h.Sum(nil)) != key {
		return unavailable
	}
	current, after, err := s.sharedReplayInfo(ctx, key)
	if err != nil || current != v || !os.SameFile(info, after) || !sameSyncSource(src, info) {
		return unavailable
	}
	final, err := s.sharedCaptureGeneration(ctx)
	if err != nil || generation != final || ctx.Err() != nil {
		return unavailable
	}
	private, err := os.Lstat(input)
	if err != nil || !private.Mode().IsRegular() || !os.SameFile(saved, private) || private.Size() != n {
		return saveFailed
	}
	complete = true
	return nil
}
