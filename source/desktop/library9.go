package main

import (
	"context"
	"encoding/json"
	"errors"
	"io"
	"net/http"
	"os"
	"path/filepath"
	"sort"
	"strings"
	"time"
)

// The per-user library, not the browser's transient localhost port, owns
// per-player preferences. Update one key at a time under the clip lock.
type workspacePrefs struct {
	Revision string            `json:"revision"`
	Values   map[string]string `json:"values"`
	Budget   int               `json:"budget"`
}
type storageAction struct {
	Op       string  `json:"op"`
	Key      string  `json:"key"`
	Value    *string `json:"value"`
	Budget   int     `json:"budget"`
	ID       string  `json:"id"`
	Revision int64   `json:"revision"`
}
type storageReport struct {
	Replay, Video, Audio, Captures, Used, Available int64
	Clips, Files, Pending                           int
	Archived                                        []vaultClip
	Budget                                          int
}

func (v clipVault) workspace() (workspacePrefs, error) {
	p := workspacePrefs{Values: map[string]string{}}
	raw, err := os.ReadFile(v.path("workspace9.json"))
	if os.IsNotExist(err) {
		return p, nil
	}
	if err != nil {
		return p, err
	}
	if json.Unmarshal(raw, &p) != nil || p.Values == nil {
		return p, errors.New("Check the saved Studio preferences.")
	}
	return p, nil
}
func (v clipVault) savePref(x storageAction) (workspacePrefs, error) {
	p, err := v.workspace()
	if err != nil {
		return p, err
	}
	if x.Op == "budget" {
		if x.Budget < 0 || x.Budget > 4096 {
			return p, errors.New("Select a valid storage limit.")
		}
		p.Budget = x.Budget
	} else {
		if len(x.Key) > 1024 || !(strings.HasPrefix(x.Key, "studio.fighters.8.") || strings.HasPrefix(x.Key, "studio.v9.")) {
			return p, errors.New("Unknown preference.")
		}
		if x.Value == nil {
			delete(p.Values, x.Key)
		} else {
			if len(*x.Value) > 512<<10 {
				return p, errors.New("This preference is too large.")
			}
			p.Values[x.Key] = *x.Value
		}
	}
	p.Revision = randomID()
	raw, err := json.Marshal(p)
	if err != nil {
		return p, err
	}
	return p, savePerformance(string(v), "workspace9.json", raw)
}
func (v clipVault) changeID() string {
	b, _ := os.ReadFile(v.path("catalog.rev"))
	return string(b)
}
func (v clipVault) markChange() { _ = savePerformance(string(v), "catalog.rev", []byte(randomID())) }
func dirEntries(path string) ([]os.DirEntry, error) {
	d, err := os.Lstat(path)
	if os.IsNotExist(err) {
		return nil, nil
	}
	if err != nil {
		return nil, err
	}
	if !d.IsDir() || d.Mode()&os.ModeSymlink != 0 {
		return nil, errors.New("Unexpected library directory.")
	}
	return os.ReadDir(path)
}

// Caller holds library.lock. The only purge targets are inactive, app-owned
// archived audio/video copies. No removal of replays, active cuts, exports,
// user files or the editable Sources directory.
func (v clipVault) storage(out string, now time.Time, purge bool) (storageReport, error) {
	var r storageReport
	p, err := v.workspace()
	if err != nil {
		return r, err
	}
	r.Budget = p.Budget
	used, old := map[string]bool{}, map[string]bool{}
	if err := v.comboReferences(used); err != nil {
		return r, err
	}
	docs, err := dirEntries(v.path("records"))
	if err != nil {
		return r, err
	}
	for _, doc := range docs {
		name := doc.Name()
		if !strings.HasSuffix(name, ".json") {
			continue
		}
		if !doc.Type().IsRegular() {
			return r, errors.New("Unexpected clip record.")
		}
		row, e := v.read(strings.TrimSuffix(name, ".json"))
		if e != nil {
			return r, e
		}
		ready := true
		for _, a := range []*vaultAsset{row.Video, row.Audio, row.Replay} {
			if a == nil {
				continue
			}
			if !vaultKey.MatchString(a.Key) {
				return r, errors.New("Unexpected source key. Cleanup stopped.")
			}
			if !row.Deleted {
				used[a.Key] = true
				continue
			}
			info, e := os.Lstat(v.path("assets", a.Key))
			if e != nil || !info.Mode().IsRegular() {
				ready = false
			}
			if now.Sub(time.UnixMilli(row.Updated)) >= 24*time.Hour {
				old[a.Key] = true
			} else {
				used[a.Key] = true
			}
		}
		if !row.Deleted {
			r.Clips++
		} else if ready {
			r.Archived = append(r.Archived, row)
		}
	}
	sort.Slice(r.Archived, func(i, j int) bool { return r.Archived[i].Updated > r.Archived[j].Updated })
	files, err := dirEntries(v.path("assets"))
	if err != nil {
		return r, err
	}
	var targets []string
	for _, f := range files {
		k := f.Name()
		if !vaultKey.MatchString(k) || !f.Type().IsRegular() {
			continue
		}
		info, e := f.Info()
		if e != nil {
			return r, e
		}
		n := info.Size()
		switch {
		case strings.HasPrefix(k, "replay-"):
			r.Replay += n
			continue
		case strings.HasPrefix(k, "video-"):
			r.Video += n
		case strings.HasPrefix(k, "audio-"):
			r.Audio += n
		}
		r.Used += n
		if !old[k] || used[k] || now.Sub(info.ModTime()) < 24*time.Hour {
			continue
		}
		r.Files++
		r.Available += n
		targets = append(targets, k)
	}
	if out != "" {
		sources, _ := dirEntries(filepath.Join(out, "Sources"))
		for _, f := range sources {
			if f.Type().IsRegular() {
				if st, e := f.Info(); e == nil {
					r.Captures += st.Size()
				}
			}
		}
	}
	if purge {
		for _, k := range targets {
			if err := os.Remove(v.path("assets", k)); err != nil && !os.IsNotExist(err) {
				return r, errors.New("Some files are in use. Close those clips and check storage again.")
			}
		}
		return v.storage(out, now, false)
	}
	return r, nil
}
func (v clipVault) budgetReached(ctx context.Context) bool {
	p, err := v.workspace()
	if err != nil || p.Budget <= 0 {
		return false
	}
	files, err := dirEntries(v.path("assets"))
	if err != nil {
		return false
	}
	var n int64
	for _, f := range files {
		if ctx.Err() != nil {
			return false
		}
		if !vaultKey.MatchString(f.Name()) || strings.HasPrefix(f.Name(), "replay-") || !f.Type().IsRegular() {
			continue
		}
		if info, e := f.Info(); e == nil {
			n += info.Size()
		}
		if n >= int64(p.Budget)<<30 {
			return true
		}
	}
	return false
}
func (s *server) library9(w http.ResponseWriter, r *http.Request, conf Settings) {
	if !filepath.IsAbs(s.prefs) {
		http.Error(w, "The Studio user folder is unavailable.", 503)
		return
	}
	v := clipVault(filepath.Join(filepath.Dir(s.prefs), "Clips"))
	var a storageAction
	b, err := io.ReadAll(http.MaxBytesReader(w, r.Body, 1<<20))
	if err != nil || len(b) > 0 && json.Unmarshal(b, &a) != nil {
		http.Error(w, "Invalid library request.", 400)
		return
	}
	lock, err := v.lock(r.Context())
	if err != nil {
		fail(w, err)
		return
	}
	defer lock.Close()
	var val any
	switch a.Op {
	case "status":
		p, e := v.workspace()
		err = e
		if a.Key == p.Revision {
			p.Values = nil
		}
		status := map[string]any{"catalog": v.changeID(), "preferences": p}
		// A large import in another window can publish thousands of changes.
		// Piggyback its progress on the existing status check.
		if m, readErr := v.readSyncMarker(); readErr == nil {
			if m.live(time.Now()) {
				status["syncing"] = m
			}
			status["pendingID"] = m.ID
		}
		val = status
	case "preference":
		_, err = v.savePref(a)
		val = true
	case "restore":
		var saved vaultClip
		saved, err = v.read(a.ID)
		if err == nil {
			if !saved.Deleted || a.Revision != saved.Revision {
				err = errVaultConflict
			} else {
				saved.Deleted = false
				if err = v.validate(&saved); err == nil {
					_, err = v.writeClip(saved)
				}
			}
		}
		if err == nil {
			val, err = v.storage(conf.Output, time.Now(), false)
		}
	case "storage", "purge", "budget":
		if a.Op == "budget" {
			_, err = v.savePref(a)
		}
		if err == nil {
			val, err = v.storage(conf.Output, time.Now(), a.Op == "purge")
		}
	default:
		err = errors.New("Choose a Studio library action.")
	}
	if err != nil {
		fail(w, err)
		return
	}
	reply(w, val)
}
