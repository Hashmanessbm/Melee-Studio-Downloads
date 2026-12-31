package main

import (
	"encoding/json"
	"errors"
	"io"
	"net/http"
	"os"
	"path/filepath"
	"sort"
	"strings"
)

// Editor sessions write separate atomic snapshots. Only edit decisions and
// references go here. Replay retention and the shared clip list are independent.
const draftMaxSize = 4 << 20

type draftSummary struct {
	ID      string `json:"id"`
	Mode    string `json:"mode"`
	Updated int64  `json:"updated"`
}

func (s *server) editorDrafts(w http.ResponseWriter, r *http.Request) {
	if !filepath.IsAbs(s.prefs) {
		http.Error(w, "Local settings folder unavailable.", 503)
		return
	}
	q := r.URL.Query()
	mode, id, op := q.Get("mode"), q.Get("id"), q.Get("op")
	switch mode {
	case "ghost", "clipper", "cinema", "rhythm", "anatomy", "broadcast", "vertical", "montage":
	default:
		http.Error(w, "Invalid editor.", 400)
		return
	}
	dir := filepath.Join(filepath.Dir(s.prefs), "Editor drafts", mode)
	switch op {
	case "list":
		rows := []draftSummary{}
		entries, e := os.ReadDir(dir)
		if e != nil && !errors.Is(e, os.ErrNotExist) {
			fail(w, e)
			return
		}
		for _, entry := range entries {
			name, ok := strings.CutSuffix(entry.Name(), ".json")
			if !ok || !vaultID.MatchString(name) || !entry.Type().IsRegular() {
				continue
			}
			info, e := entry.Info()
			if e == nil && info.Size() <= draftMaxSize {
				rows = append(rows, draftSummary{name, mode, info.ModTime().UnixMilli()})
			}
		}
		sort.Slice(rows, func(i, j int) bool { return rows[i].Updated > rows[j].Updated })
		reply(w, rows)
		return
	case "get", "put", "remove":
		if !vaultID.MatchString(id) {
			http.Error(w, "Invalid recovery ID.", 400)
			return
		}
	default:
		http.Error(w, "Invalid recovery operation.", 400)
		return
	}
	filename := id + ".json"
	path := filepath.Join(dir, filename)
	switch op {
	case "get":
		info, err := os.Lstat(path)
		if err != nil || !info.Mode().IsRegular() || info.Size() > draftMaxSize {
			http.Error(w, "Draft unavailable.", 404)
			return
		}
		data, err := os.ReadFile(path)
		if err != nil || !json.Valid(data) {
			http.Error(w, "Could not read this draft.", 422)
			return
		}
		w.Header().Set("Content-Type", "application/json")
		w.Write(data)
	case "put":
		data, err := io.ReadAll(http.MaxBytesReader(w, r.Body, draftMaxSize))
		if err != nil {
			http.Error(w, "Draft is too large. Save this project explicitly.", 413)
			return
		}
		var doc struct {
			Mode    string            `json:"mode"`
			Items   []json.RawMessage `json:"items"`
			Version int               `json:"version"`
		}
		if json.Unmarshal(data, &doc) != nil || doc.Mode != mode || doc.Version != 1 || len(doc.Items) == 0 {
			http.Error(w, "Invalid timeline draft.", 400)
			return
		}
		if err = savePerformance(dir, filename, data); err != nil {
			fail(w, err)
			return
		}
		reply(w, true)
	case "remove":
		if err := os.Remove(path); err != nil && !errors.Is(err, os.ErrNotExist) {
			fail(w, err)
			return
		}
		reply(w, true)
	}
}
