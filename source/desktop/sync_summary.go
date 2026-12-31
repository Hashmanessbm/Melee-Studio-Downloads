package main

import (
	"encoding/json"
	"errors"
	"net/http"
	"os"
	"path/filepath"
	"time"
)

// Keep a small shared history of counts. Paths, filenames and File handles
// for retry stay in the window which was given access to those files.
type importRecord struct {
	When        int64  `json:"when"`
	Source      string `json:"source"`
	Total       int    `json:"total"`
	Saved       int    `json:"saved"`
	Duplicate   int    `json:"duplicate"`
	Missing     int    `json:"missing"`
	Failed      int    `json:"failed"`
	Unsupported int    `json:"unsupported"`
	Repaired    int    `json:"repaired"`
	Stopped     bool   `json:"stopped"`
}

const syncHistoryFile = "sync-history.json"

func (s *server) syncSummary(w http.ResponseWriter, r *http.Request) {
	if !filepath.IsAbs(s.prefs) {
		http.Error(w, "Local settings folder unavailable.", 503)
		return
	}
	v := clipVault(filepath.Join(filepath.Dir(s.prefs), "Clips"))
	if r.URL.Query().Get("space") == "1" {
		reply(w, map[string]int64{"freeMB": libraryFreeMB(filepath.Dir(s.prefs))})
		return
	}
	l, err := v.lock(r.Context())
	if err != nil {
		fail(w, err)
		return
	}
	defer l.Close()
	remember, err := v.remembersReplays()
	if err != nil {
		fail(w, err)
		return
	}
	rows := []importRecord{}
	if !remember {
		reply(w, rows)
		return
	}
	key, err := v.replayGeneration()
	if err != nil {
		fail(w, err)
		return
	}
	var history struct {
		Generation string
		Rows       []importRecord
	}
	path := v.path(syncHistoryFile)
	if stat, e := os.Lstat(path); e == nil && stat.Mode().IsRegular() && stat.Size() < 65536 {
		if b, e := os.ReadFile(path); e == nil && json.Unmarshal(b, &history) == nil && history.Generation == key && len(history.Rows) <= 12 && history.Rows != nil {
			rows = history.Rows
		}
	} else if e != nil && !errors.Is(e, os.ErrNotExist) {
		fail(w, e)
		return
	}
	if r.URL.Query().Has("generation") {
		if r.URL.Query().Get("generation") != key {
			http.Error(w, errSyncCleared.Error(), 409)
			return
		}
		var row importRecord
		if err = json.NewDecoder(http.MaxBytesReader(w, r.Body, 1024)).Decode(&row); err != nil || row.Total <= 0 || row.Total > 10000000 {
			http.Error(w, "Invalid sync report.", 400)
			return
		}
		switch row.Source {
		case "Folder", "Files", "Auto", "Retry":
		default:
			http.Error(w, "Invalid sync source.", 400)
			return
		}
		for _, n := range []int{row.Saved, row.Duplicate, row.Missing, row.Failed, row.Unsupported, row.Repaired} {
			if n < 0 || n > row.Total {
				http.Error(w, "Invalid sync counts.", 400)
				return
			}
		}
		row.When = time.Now().UnixMilli()
		rows = append([]importRecord{row}, rows...)
		if len(rows) > 12 {
			rows = rows[:12]
		}
		history.Generation = key
		history.Rows = rows
		b, _ := json.Marshal(history)
		if err = savePerformance(string(v), syncHistoryFile, b); err != nil {
			fail(w, err)
			return
		}
	}
	reply(w, rows)
}
