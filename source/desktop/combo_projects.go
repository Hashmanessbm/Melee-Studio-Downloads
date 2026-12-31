package main

import (
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"net/http"
	"os"
	"path/filepath"
	"sort"
	"strings"
	"time"
)

// A project is an edit list. Media lives in the shared, content-addressed
// vault. Repeated shots, separate projects and Shared clips can all reference
// one immutable copy. No client-supplied paths are opened.
type comboTake struct {
	Video *vaultAsset     `json:"video,omitempty"`
	Audio *vaultAsset     `json:"audio,omitempty"`
	Edit  json.RawMessage `json:"edit"`
}

type comboCut struct {
	Alternate *comboTake      `json:"alternate,omitempty"`
	Video     *vaultAsset     `json:"video,omitempty"`
	Replay    *vaultAsset     `json:"replay,omitempty"`
	Audio     *vaultAsset     `json:"audio,omitempty"`
	Edit      json.RawMessage `json:"edit"`
}

type comboHeader struct {
	ID       string  `json:"id"`
	Revision int64   `json:"revision"`
	Updated  int64   `json:"updated"`
	Name     string  `json:"name"`
	Count    int     `json:"count"`
	Duration float64 `json:"duration"`
}

type comboProject struct {
	comboHeader
	Version  int             `json:"version"`
	Cuts     []comboCut      `json:"cuts"`
	Song     *vaultAsset     `json:"song,omitempty"`
	Settings json.RawMessage `json:"settings"`
}

const comboProjectLimit = 4 << 20

var errComboConflict = errors.New("This project changed in another window. Reopen it or use Save as to keep your edits separately.")
var errComboInvalid = errors.New("Invalid or unsupported Combo Studio project.")

func (p *comboProject) sources() (map[string]*vaultAsset, error) {
	object := func(raw json.RawMessage) bool { return len(raw) > 1 && raw[0] == '{' }
	if p.Version != 1 || p.Name == "" || len(p.Name) > 384 || !object(p.Settings) || p.Duration < 0 ||
		p.Cuts == nil || (len(p.Cuts) == 0 && p.Song == nil) {
		return nil, errComboInvalid
	}
	found := map[string]*vaultAsset{}
	add := func(kind string, a *vaultAsset) bool {
		if a == nil {
			return true
		}
		if !vaultKey.MatchString(a.Key) || !strings.HasPrefix(a.Key, kind+"-") ||
			strings.TrimSpace(a.Name) == "" || strings.ContainsAny(a.Name, "/\\\x00") ||
			(kind == "replay" && !strings.EqualFold(filepath.Ext(a.Name), ".slp")) {
			return false
		}
		found[a.Key] = a
		return true
	}
	if !add("audio", p.Song) {
		return nil, errComboInvalid
	}
	for _, cut := range p.Cuts {
		if alt := cut.Alternate; alt != nil && (alt.Video == nil || !object(alt.Edit) || !add("video", alt.Video) || !add("audio", alt.Audio)) {
			return nil, errComboInvalid
		}
		if !object(cut.Edit) || (cut.Replay == nil && cut.Video == nil) ||
			!add("replay", cut.Replay) || !add("video", cut.Video) || !add("audio", cut.Audio) {
			return nil, errComboInvalid
		}
	}
	return found, nil
}

func (v clipVault) readCombo(id string) (comboProject, map[string]*vaultAsset, error) {
	var p comboProject
	if !vaultID.MatchString(id) {
		return p, nil, errComboInvalid
	}
	path := v.path("projects", id+".json")
	st, err := os.Lstat(path)
	if os.IsNotExist(err) {
		return p, nil, errComboConflict
	}
	if err != nil || !st.Mode().IsRegular() || st.Size() > comboProjectLimit {
		return p, nil, errComboInvalid
	}
	data, err := os.ReadFile(path)
	if err != nil || json.Unmarshal(data, &p) != nil || p.ID != id || p.Revision < 1 || p.Count != len(p.Cuts) {
		return p, nil, errComboInvalid
	}
	sources, err := p.sources()
	return p, sources, err
}

// Callers hold library.lock. If any record cannot be verified, the cleanup
// paths must preserve the media. Healthy projects can still be listed.
func (v clipVault) comboIndex(used map[string]bool) ([]comboHeader, int, error) {
	files, err := dirEntries(v.path("projects"))
	if err != nil {
		return nil, 0, err
	}
	list := []comboHeader{}
	unreadable := 0
	for _, f := range files {
		id, ok := strings.CutSuffix(f.Name(), ".json")
		if !ok {
			continue
		}
		p, sources, err := v.readCombo(id)
		if err != nil {
			unreadable++
			continue
		}
		if used != nil {
			for key := range sources {
				used[key] = true
			}
		} else {
			list = append(list, p.comboHeader)
		}
	}
	sort.Slice(list, func(i, j int) bool { return list[i].Updated > list[j].Updated })
	return list, unreadable, nil
}

func (v clipVault) comboReferences(used map[string]bool) error {
	_, unreadable, err := v.comboIndex(used)
	if unreadable > 0 {
		return errors.New("Could not verify all Combo Studio projects. Cleanup stopped to protect your media.")
	}
	return err
}

func (v clipVault) missingCombo(sources map[string]*vaultAsset) []*vaultAsset {
	missing := []*vaultAsset{}
	for key, a := range sources {
		if st, err := os.Lstat(v.path("assets", key)); err != nil || !st.Mode().IsRegular() || st.Size() == 0 {
			missing = append(missing, a)
		}
	}
	return missing
}

func (v clipVault) projectAction(ctx context.Context, op string, p comboProject) (any, error) {
	lock, err := v.lock(ctx)
	if err != nil {
		return nil, err
	}
	defer lock.Close()
	dir := v.path("projects")
	if st, e := os.Lstat(dir); !os.IsNotExist(e) && (e != nil || !st.IsDir()) {
		return nil, errComboInvalid
	}
	switch op {
	case "list":
		rows, unreadable, err := v.comboIndex(nil)
		return map[string]any{"rows": rows, "unreadable": unreadable}, err
	case "open":
		doc, sources, err := v.readCombo(p.ID)
		return map[string]any{"project": doc, "missing": v.missingCombo(sources)}, err
	case "save", "delete":
		if p.ID == "" {
			if op == "delete" || p.Revision != 0 {
				return nil, errComboInvalid
			}
			p.ID = randomID()
			if _, err := os.Lstat(v.path("projects", p.ID+".json")); !os.IsNotExist(err) {
				return nil, errComboConflict
			}
		} else {
			old, _, err := v.readCombo(p.ID)
			if err != nil {
				return nil, err
			}
			if old.Revision != p.Revision {
				return nil, errComboConflict
			}
			if op == "delete" {
				// Delete only this edit list. Never unlink shared media.
				return true, os.Remove(v.path("projects", p.ID+".json"))
			}
		}
		p.Name = strings.TrimSpace(p.Name)
		sources, err := p.sources()
		if err != nil {
			return nil, err
		}
		if missing := v.missingCombo(sources); len(missing) != 0 {
			return nil, fmt.Errorf("Missing source %q. Reopen the original file before saving.", missing[0].Name)
		}
		p.Count, p.Updated = len(p.Cuts), time.Now().UnixMilli()
		p.Revision++
		raw, err := json.Marshal(p)
		if err != nil || len(raw) > comboProjectLimit {
			return nil, errComboInvalid
		}
		return p.comboHeader, savePerformance(dir, p.ID+".json", raw)
	default:
		return nil, errComboInvalid
	}
}

func (s *server) comboProjects(w http.ResponseWriter, r *http.Request) {
	if !filepath.IsAbs(s.prefs) {
		http.Error(w, "The local settings folder is unavailable.", http.StatusServiceUnavailable)
		return
	}
	v := clipVault(filepath.Join(filepath.Dir(s.prefs), "Clips"))
	if key := r.URL.Query().Get("restore"); key != "" {
		if !vaultKey.MatchString(key) {
			fail(w, errComboInvalid)
			return
		}
		kind, digest, _ := strings.Cut(key, "-")
		limit := map[string]int64{"video": vaultVideoLimit, "audio": 2 << 30, "replay": 160 << 20}[kind]
		_, err := v.storeAsset(r.Context(), kind, http.MaxBytesReader(w, r.Body, limit), digest)
		if errors.Is(err, errStreamChanged) {
			err = errors.New("That file differs from the saved source. Choose the exact original.")
		}
		if err != nil {
			fail(w, err)
			return
		}
		reply(w, true)
		return
	}
	var request struct {
		Op string `json:"op"`
		comboProject
	}
	data, err := io.ReadAll(http.MaxBytesReader(w, r.Body, comboProjectLimit))
	if err != nil {
		http.Error(w, "Project metadata exceeds 4 MiB.", http.StatusRequestEntityTooLarge)
		return
	}
	if json.Unmarshal(data, &request) != nil {
		fail(w, errComboInvalid)
		return
	}
	result, err := v.projectAction(r.Context(), request.Op, request.comboProject)
	switch {
	case errors.Is(err, errComboConflict):
		http.Error(w, err.Error(), http.StatusConflict)
	case err != nil:
		fail(w, err)
	default:
		reply(w, result)
	}
}
