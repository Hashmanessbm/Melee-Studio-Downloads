package main

import (
	"encoding/json"
	"errors"
	"net/http"
	"os"
	"path/filepath"
	"time"
)

// Called with s.mu held. Closing the browser releases its window request.
// The grace period leaves time for a refresh or reconnect after PC sleep.
func (s *server) idleWindow(now time.Time) bool {
	return s.busy == 0 && now.Sub(s.activity) > 4*time.Minute &&
		(s.job == nil || s.job.State != "running") &&
		(s.auto == nil || s.auto.State != "running")
}

// The replay files and their summaries are the durable checkpoints.
// This small marker lets the next session offer a re-scan without keeping
// source paths, scanning a changed folder automatically or guessing why a
// previous window stopped responding. Other windows cannot finish our run
// by accident, even if a later sync supersedes this token.
type syncMarker struct {
	App      string `json:"app,omitempty"`
	ID       string `json:"id,omitempty"`
	Folder   bool   `json:"folder,omitempty"`
	Count    int    `json:"count,omitempty"`
	Done     int    `json:"done,omitempty"`
	Reported int64  `json:"reported,omitempty"`
}

// The marker is optional and holds only a count and a short-lived activity
// signal. It never decides which games have been saved. Hold library.lock.
const syncMarkerName = "pending-sync.json"

func (v clipVault) readSyncMarker() (syncMarker, error) {
	var m syncMarker
	path := v.path(syncMarkerName)
	info, err := os.Lstat(path)
	if errors.Is(err, os.ErrNotExist) {
		return m, nil
	}
	if err != nil {
		return m, err
	}
	if info.Mode().IsRegular() && info.Size() <= 1024 {
		b, e := os.ReadFile(path)
		if e == nil && json.Unmarshal(b, &m) == nil && vaultID.MatchString(m.ID) && m.Count > 0 && m.Done >= 0 && m.Done <= m.Count {
			return m, nil
		}
	}
	return syncMarker{}, errors.New("Could not check the last sync.")
}

func (m syncMarker) live(now time.Time) bool {
	elapsed := now.UnixMilli() - m.Reported
	return m.Reported > 0 && elapsed >= 0 && elapsed < 20000
}

func (s *server) pendingSync(w http.ResponseWriter, r *http.Request) {
	if !filepath.IsAbs(s.prefs) {
		http.Error(w, "Local settings folder unavailable.", 503)
		return
	}
	v := clipVault(filepath.Join(filepath.Dir(s.prefs), "Clips"))
	lock, err := v.lock(r.Context())
	if err != nil {
		fail(w, err)
		return
	}
	defer lock.Close()
	remember, err := v.remembersReplays()
	if err != nil {
		fail(w, err)
		return
	}
	var m syncMarker
	if !remember {
		reply(w, m)
		return
	}
	q := r.URL.Query()
	const name = syncMarkerName
	switch q.Get("action") {
	case "begin":
		m.ID = randomID()
		m.Folder = q.Get("folder") == "1"
		if app := q.Get("app"); len(app) <= 48 {
			m.App = app
		}
		if err := json.NewDecoder(http.MaxBytesReader(w, r.Body, 64)).Decode(&m.Count); err != nil || m.Count < 1 {
			http.Error(w, "Invalid sync count.", 400)
			return
		}
		b, _ := json.Marshal(m)
		if err := savePerformance(string(v), name, b); err != nil {
			fail(w, err)
			return
		}
	case "", "end", "progress":
		m, err = v.readSyncMarker()
		if err != nil {
			fail(w, err)
			return
		}
		if m.ID != "" && m.ID == q.Get("id") {
			switch q.Get("action") {
			case "end":
				if e := os.Remove(v.path(name)); e != nil {
					fail(w, e)
					return
				}
				m = syncMarker{}
			case "progress":
				var n int
				if json.NewDecoder(http.MaxBytesReader(w, r.Body, 64)).Decode(&n) != nil || n < m.Done || n > m.Count {
					http.Error(w, "Invalid sync progress.", 400)
					return
				}
				m.Done = n
				m.Reported = time.Now().UnixMilli()
				b, _ := json.Marshal(m)
				if err = savePerformance(string(v), name, b); err != nil {
					fail(w, err)
					return
				}
			}
		}
	default:
		http.Error(w, "Invalid sync action.", 400)
		return
	}
	reply(w, m)
}

// Inspect the shared library on demand, never the contents of the user's
// original Slippi folder. The two counts can legitimately differ because a
// clip or project can retain a source independently of the replay library.
func (s *server) libraryCheck(w http.ResponseWriter, r *http.Request) {
	if !filepath.IsAbs(s.prefs) {
		http.Error(w, "Local settings folder unavailable.", 503)
		return
	}
	v := clipVault(filepath.Join(filepath.Dir(s.prefs), "Clips"))
	lock, err := v.lock(r.Context())
	if err != nil {
		fail(w, err)
		return
	}
	defer lock.Close()
	remember, err := v.remembersReplays()
	if err != nil {
		fail(w, err)
		return
	}
	pending := map[string]bool{}
	if err := v.visitReplayKeys(r.Context(), false, func(key string) { pending[key] = true }); err != nil {
		fail(w, err)
		return
	}
	entries, copies := len(pending), 0
	if err := v.visitReplayKeys(r.Context(), true, func(key string) { copies++; delete(pending, key) }); err != nil {
		fail(w, err)
		return
	}
	reply(w, map[string]any{"copies": copies, "entries": entries, "missing": len(pending),
		"remember": remember, "auto": s.finderEnabled(), "freeMB": libraryFreeMB(string(v))})
}
