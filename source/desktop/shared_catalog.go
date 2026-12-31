package main

import (
	"context"
	"errors"
	"net/http"
	"net/url"
	"os"
	"path/filepath"
	"strings"
	"sync"
	"time"
)

// Only development startup supplies a root. It is never a request parameter.
// Keep the two sources' cursor tokens entirely separate, even when both
// libraries happen to have the same revision and generation.
type sharedReplayLibrary struct {
	root   clipVault
	once   sync.Once
	reader *server
}

type sharedCatalogStatus struct {
	Remember   bool   `json:"remember"`
	Version    string `json:"version"`
	Generation string `json:"generation"`
}

// Do not use clipVault.lock here: that helper creates missing directories
// and lock files. Without an existing lock there is no safe shared read.
func (s *server) sharedLock(ctx context.Context) (clipVault, *os.File, bool, error) {
	v := s.shared.root
	root := string(v)
	if !filepath.IsAbs(root) || !filepath.IsAbs(s.prefs) || strings.HasPrefix(filepath.ToSlash(root), "//") ||
		strings.EqualFold(filepath.Clean(root), filepath.Join(filepath.Dir(s.prefs), "Clips")) {
		return "", nil, false, os.ErrNotExist
	}
	st, err := os.Lstat(root)
	if err != nil {
		return "", nil, false, err
	}
	if !st.IsDir() || st.Mode()&os.ModeSymlink != 0 {
		return "", nil, false, os.ErrInvalid
	}
	path := v.path("library.lock")
	if st, err = os.Lstat(path); err != nil {
		return "", nil, false, err
	}
	if !st.Mode().IsRegular() {
		return "", nil, false, os.ErrInvalid
	}
	ctx, cancel := context.WithTimeout(ctx, 5*time.Second)
	defer cancel()
	var f *os.File
	for {
		if ctx.Err() != nil {
			return "", nil, false, errVaultBusy
		}
		f, err = trySharedReadLock(path)
		if !errors.Is(err, errVaultBusy) {
			break
		}
		select {
		case <-ctx.Done():
			return "", nil, false, errVaultBusy
		case <-time.After(20 * time.Millisecond):
		}
	}
	if err != nil {
		return "", nil, false, err
	}
	remember, err := v.remembersReplays()
	if err == nil && remember {
		// A delta or a single replay read can bypass directory enumeration.
		for _, dir := range []string{"replays", "assets"} {
			var info os.FileInfo
			info, err = os.Lstat(v.path(dir))
			if os.IsNotExist(err) {
				err = nil
				continue
			}
			if err != nil {
				break
			}
			if !info.IsDir() || info.Mode()&os.ModeSymlink != 0 {
				err = os.ErrInvalid
				break
			}
		}
	}
	if err != nil {
		f.Close()
		return "", nil, false, err
	}
	return v, f, remember, nil
}

// The asset handler also enforces opt-in, membership and content identity.
func (s *server) sharedRead(ctx context.Context) (clipVault, *os.File, error) {
	v, lock, remember, err := s.sharedLock(ctx)
	if err == nil && !remember {
		lock.Close()
		return "", nil, errReplayOptOut
	}
	return v, lock, err
}

func validSharedQuery(r *http.Request) bool {
	q, err := url.ParseQuery(r.URL.RawQuery)
	if err != nil || r.Method != http.MethodPost {
		return false
	}
	if r.URL.Path == "/api/shared/status" {
		return len(q) == 0
	}
	if r.URL.Path != "/api/shared/list" || len(q["page"]) != 1 || q.Get("page") != "1" || len(q) > 2 {
		return false
	}
	for name, values := range q {
		if name != "page" && ((name != "next" && name != "since") || len(values) != 1 || !vaultID.MatchString(values[0])) {
			return false
		}
	}
	return true
}

func (v clipVault) sharedStatus(remember bool) (sharedCatalogStatus, error) {
	// Never reflect arbitrary files or corrupt revision strings to the UI.
	var status sharedCatalogStatus
	for _, name := range []string{"catalog.rev", replayClearMarker} {
		st, err := os.Lstat(v.path(name))
		if os.IsNotExist(err) {
			continue
		}
		if err != nil || !st.Mode().IsRegular() || st.Size() != 40 {
			return status, os.ErrInvalid
		}
	}
	generation, err := v.replayGeneration()
	version := v.changeID()
	if err != nil || version != "" && !vaultID.MatchString(version) {
		return status, os.ErrInvalid
	}
	return sharedCatalogStatus{remember, version, generation}, nil
}

// ServeHTTP checks the local session and origin before dispatching here.
// Release the owner's lock before encoding the response or waiting for a
// browser. The normal paging engine handles skipped rows, retries and deltas.
func (s *server) sharedCatalog(w http.ResponseWriter, r *http.Request) {
	if s.shared.root == "" {
		http.NotFound(w, r)
		return
	}
	if !validSharedQuery(r) {
		http.Error(w, "Invalid replay library request.", http.StatusBadRequest)
		return
	}
	v, lock, remember, err := s.sharedLock(r.Context())
	if errors.Is(err, os.ErrNotExist) {
		http.NotFound(w, r)
		return
	}
	if err != nil {
		http.Error(w, "The installed replay library is busy or unavailable.", http.StatusServiceUnavailable)
		return
	}
	status, err := v.sharedStatus(remember)
	var result any = status
	if err == nil && r.URL.Path == "/api/shared/list" {
		s.shared.once.Do(func() { s.shared.reader = &server{prefs: s.prefs} })
		var page replayCatalog
		page, err = s.shared.reader.replayPage(r, v, remember, nil)
		page.Repair = nil // Recovery belongs to the installed profile alone.
		result = page
	}
	lock.Close()
	if errors.Is(err, errCatalogChanged) {
		fail(w, errCatalogChanged)
		return
	}
	if err != nil {
		http.Error(w, "Could not read the installed replay library.", http.StatusServiceUnavailable)
		return
	}
	reply(w, result)
}

// Reading saved summaries is bounded by a single reservation for the entire
// page. Unlike import workers these readers never load the replay files.
// Check memory again on every shared page so startup pressure doesn't
// serialize a long restore, and a subsequent shortage can reduce concurrency.
func sharedCatalogLimit(p performanceState) int {
	if p.Legacy || p.Cores < 2 {
		return 1
	}
	switch p.Profile {
	case "balanced", "quick", "performance", "maximum":
		return min(4, p.Cores)
	case "custom":
		return min(p.Cores, probeLanes(p, 4))
	default:
		return 1
	}
}

func sharedCatalogLanes(limit int, free uint64) int {
	if free < 512 {
		return 1
	}
	if free < 640 {
		return min(2, limit)
	}
	return limit
}
