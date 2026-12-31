package main

import (
	"context"
	"errors"
	"io"
	"net/http"
	"os"
	"path/filepath"
	"strings"
	"time"
)

// A video element cannot set X-Studio-Session on its range requests. Give it
// an opaque, process-local capability for exactly one completed video. Keep
// the identity of the opened file so replacing a path cannot retarget a URL.
type streamSource struct {
	path, key, mime, digest string
	info                    os.FileInfo
	used                    time.Time
}

const maxStreamTickets = 512

var errStreamChanged = errors.New("This recording changed or is unavailable. Reopen the match and try again.")

func (src streamSource) matches(info os.FileInfo) bool {
	return info.Mode().IsRegular() && info.Size() == src.info.Size() &&
		info.ModTime().Equal(src.info.ModTime()) && os.SameFile(src.info, info)
}

func (src *streamSource) open() (*os.File, error) {
	st, err := os.Lstat(src.path)
	if err != nil || !st.Mode().IsRegular() || st.Size() == 0 {
		return nil, errStreamChanged
	}
	f, err := os.Open(src.path)
	if err != nil {
		return nil, errStreamChanged
	}
	// On Windows File.Stat captures the file ID immediately. A pathname
	// stat can defer this lookup until after the file has been replaced.
	info, err := f.Stat()
	if err != nil || !info.Mode().IsRegular() || info.Size() != st.Size() ||
		!info.ModTime().Equal(st.ModTime()) || (src.info != nil && !src.matches(info)) {
		f.Close()
		return nil, errStreamChanged
	}
	src.info = info
	return f, nil
}

func (s *server) registerStream(src streamSource) string {
	ticket := randomID()
	s.mu.Lock()
	defer s.mu.Unlock()
	if s.streams == nil {
		s.streams = make(map[string]streamSource)
	}
	if len(s.streams) >= maxStreamTickets {
		oldest := ""
		for id, item := range s.streams {
			if oldest == "" || item.used.Before(s.streams[oldest].used) {
				oldest = id
			}
		}
		delete(s.streams, oldest)
	}
	src.used = time.Now()
	s.streams[ticket] = src
	return ticket
}

func (s *server) lookupStream(ticket string) (streamSource, bool) {
	s.mu.Lock()
	defer s.mu.Unlock()
	src, ok := s.streams[ticket]
	if ok {
		src.used = time.Now()
		s.streams[ticket] = src
	}
	return src, ok
}

// Only used by authenticated POST handlers, never sent to the browser.
func (s *server) streamPath(ticket string) (string, error) {
	src, ok := s.lookupStream(ticket)
	if !ok {
		return "", errStreamChanged
	}
	f, err := src.open()
	if err != nil {
		return "", err
	}
	f.Close()
	return src.path, nil
}

// ServeHTTP already validated Host and Origin. Never accept a path, key or
// job ID on this unauthenticated route, even for a HEAD request.
func (s *server) serveStream(w http.ResponseWriter, r *http.Request) {
	w.Header().Set("Cross-Origin-Resource-Policy", "same-origin")
	if site := r.Header.Get("Sec-Fetch-Site"); site != "" && site != "same-origin" {
		http.Error(w, "Local window only", http.StatusForbidden)
		return
	}
	src, ok := s.lookupStream(r.URL.Query().Get("ticket"))
	if !ok {
		http.NotFound(w, r)
		return
	}
	f, err := src.open()
	if err != nil {
		http.Error(w, err.Error(), http.StatusNotFound)
		return
	}
	defer f.Close()
	s.mu.Lock()
	s.busy++
	s.mu.Unlock()
	defer func() { s.mu.Lock(); s.busy--; s.activity = time.Now(); s.mu.Unlock() }()
	w.Header().Set("Content-Type", src.mime)
	http.ServeContent(w, r, "", time.Time{}, f)
}

// Never use untrusted clip metadata as an arbitrary response Content-Type.
func streamMIME(mime, name string) string {
	switch strings.ToLower(mime) {
	case "video/mp4", "video/webm", "video/ogg", "video/quicktime", "video/x-matroska", "video/x-msvideo":
		return strings.ToLower(mime)
	}
	switch strings.ToLower(filepath.Ext(name)) {
	case ".webm":
		return "video/webm"
	case ".ogg", ".ogv":
		return "video/ogg"
	case ".mov":
		return "video/quicktime"
	case ".mkv":
		return "video/x-matroska"
	case ".avi":
		return "video/x-msvideo"
	}
	return "video/mp4"
}

// Both issuance and adoption require the authenticated POST route.
func (s *server) streamAPI(w http.ResponseWriter, r *http.Request) {
	if !filepath.IsAbs(s.prefs) {
		http.Error(w, "The local settings folder is unavailable.", http.StatusServiceUnavailable)
		return
	}
	v := clipVault(filepath.Join(filepath.Dir(s.prefs), "Clips"))
	q := r.URL.Query()
	if r.URL.Path == "/api/stream-adopt" {
		ticket := q.Get("ticket")
		src, ok := s.lookupStream(ticket)
		if !ok {
			http.NotFound(w, r)
			return
		}
		if src.info.Size() > vaultVideoLimit {
			http.Error(w, "This video exceeds the 6 GiB clip library limit.", http.StatusRequestEntityTooLarge)
			return
		}
		key, err := s.adoptStream(r.Context(), v, ticket, src)
		if err != nil {
			fail(w, err)
			return
		}
		reply(w, map[string]string{"key": key})
		return
	}
	var src streamSource
	var name string
	id, key := q.Get("id"), q.Get("key")
	switch {
	case id != "" && key == "":
		s.mu.Lock()
		if j := s.job; j != nil && j.State == "done" && j.ID == id {
			src.path, src.digest = j.path, j.Digest
		}
		s.mu.Unlock()
		if src.path == "" {
			http.Error(w, "No recording is ready.", http.StatusNotFound)
			return
		}
		name, src.mime = filepath.Base(src.path), "video/mp4"
		// The match cache has already verified this digest. Reuse its
		// immutable vault asset across windows and restarts when available.
		if key := "video-" + src.digest; vaultKey.MatchString(key) {
			path := v.path("assets", key)
			if info, err := os.Lstat(path); err == nil && info.Mode().IsRegular() && info.Size() > 0 {
				if original, err := os.Lstat(src.path); err == nil && original.Mode().IsRegular() && original.Size() == info.Size() {
					src.path, src.key = path, key
				}
			}
		}
	case id == "" && vaultKey.MatchString(key) && strings.HasPrefix(key, "video-"):
		src.path, src.key = v.path("assets", key), key
		name = q.Get("name")
		if name == "" || strings.ContainsAny(name, "/\\\x00") {
			name = "Match.mp4"
		}
		src.mime = streamMIME(q.Get("type"), name)
	default:
		http.Error(w, "Select a recording or saved video.", http.StatusBadRequest)
		return
	}
	f, err := src.open()
	if err != nil {
		http.Error(w, err.Error(), http.StatusNotFound)
		return
	}
	f.Close()
	ticket := s.registerStream(src)
	reply(w, map[string]any{
		"ticket": ticket, "url": "/api/stream?ticket=" + ticket,
		"name": name, "type": src.mime, "size": src.info.Size(), "modified": src.info.ModTime().UnixMilli(),
	})
}

// Check cancellation between blocks, reject partial or changed files and
// bound reads even if the source is being edited in an external application.
type streamReader struct {
	ctx  context.Context
	f    *os.File
	src  streamSource
	read int64
}

func (r *streamReader) Read(p []byte) (int, error) {
	if err := r.ctx.Err(); err != nil {
		return 0, err
	}
	n, err := r.f.Read(p)
	r.read += int64(n)
	if r.read > r.src.info.Size() {
		return 0, errStreamChanged
	}
	if err == io.EOF {
		info, statErr := r.f.Stat()
		if statErr != nil || r.read != r.src.info.Size() || !r.src.matches(info) {
			return 0, errStreamChanged
		}
	}
	return n, err
}

func (s *server) adoptStream(ctx context.Context, v clipVault, ticket string, src streamSource) (string, error) {
	f, err := src.open()
	if err != nil {
		return "", err
	}
	defer f.Close()
	if src.key != "" {
		return src.key, nil
	}
	// Sources is user-editable. A hard link would silently change every
	// saved clip if the user edited a capture in place. Hash and copy once
	// locally, then serve subsequent requests from the immutable asset.
	key, err := v.storeAsset(ctx, "video", &streamReader{ctx: ctx, f: f, src: src}, src.digest)
	if err != nil {
		return "", err
	}
	saved := streamSource{path: v.path("assets", key), key: key, mime: src.mime}
	asset, err := saved.open()
	if err != nil {
		return "", err
	}
	asset.Close()
	s.mu.Lock()
	if _, ok := s.streams[ticket]; ok {
		saved.used = time.Now()
		s.streams[ticket] = saved
	}
	s.mu.Unlock()
	return key, nil
}
