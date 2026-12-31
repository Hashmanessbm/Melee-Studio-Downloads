package main

import (
	"context"
	"encoding/json"
	"errors"
	"io"
	"net/http"
	"os"
	"path/filepath"
	"slices"
	"strings"
)

// The summary belongs to the replay parser. Preserve its full JSON so another
// edition can browse the catalog without fetching or decoding the .slp bytes.
type replayEntry struct {
	Raw    json.RawMessage `json:"raw"`
	Source vaultAsset      `json:"source"`
	Size   int64           `json:"size"`
	// Written by the staging process only. An unchanged local copy needs
	// no second large read during a normal folder rescan.
	VerifiedNS int64 `json:"verifiedNS,omitempty"`
}

type replayCatalog struct {
	Generation string        `json:"generation,omitempty"`
	Delta      bool          `json:"delta,omitempty"`
	Version    string        `json:"version"`
	Remember   bool          `json:"remember"`
	Entries    []replayEntry `json:"entries"`
	Next       string        `json:"next,omitempty"`
	Total      int           `json:"total"`
	Skipped    int           `json:"skipped,omitempty"`
	Repair     []vaultAsset  `json:"repair,omitempty"`
}

var errReplayOptOut = errors.New("Remember replays is off. Turn it on to save matches across sessions.")

// The default is on. An explicit opt-out survives upgrades, application
// shutdown and the removal of the last replay.
func (v clipVault) remembersReplays() (bool, error) {
	_, err := os.Lstat(v.path("replays.off"))
	if errors.Is(err, os.ErrNotExist) {
		return true, nil
	}
	return false, err
}

func checkReplayMetadata(e *replayEntry, key string, requirePlayers bool) error {
	var summary struct {
		ID      string       `json:"id"`
		Players [3]*struct{} `json:"players"`
	}
	if !vaultKey.MatchString(key) || !strings.HasPrefix(key, "replay-") || e.Source.Key != key ||
		json.Unmarshal(e.Raw, &summary) != nil || "replay-"+summary.ID != key ||
		requirePlayers && (summary.Players[0] == nil || summary.Players[1] == nil || summary.Players[2] != nil) ||
		!strings.EqualFold(filepath.Ext(e.Source.Name), ".slp") || strings.ContainsAny(e.Source.Name, "/\\\x00") {
		return errors.New("The replay summary and source do not match. Import the original .slp file again.")
	}
	return nil
}

func (v clipVault) checkReplay(e *replayEntry, key string, requirePlayers bool) error {
	if err := checkReplayMetadata(e, key, requirePlayers); err != nil {
		return err
	}
	fi, err := os.Lstat(v.path("assets", key))
	if err != nil || !fi.Mode().IsRegular() || fi.Size() <= 0 {
		return errors.New("The saved replay source is missing. Reopen the original .slp file.")
	}
	e.Size = fi.Size()
	return nil
}

// Caller holds the same cross-process lock used for clip commits.
func (v clipVault) putReplay(e replayEntry) error {
	e.VerifiedNS = 0
	if err := v.checkReplay(&e, e.Source.Key, false); err != nil {
		return err
	}
	path, err := v.stageReplay(e)
	if err != nil {
		return err
	}
	defer os.Remove(path)
	return os.Rename(path, v.path("replays", e.Source.Key+".json"))
}

func (v clipVault) stageReplay(e replayEntry) (string, error) {
	dir := v.path("replays")
	if err := os.MkdirAll(dir, 0700); err != nil {
		return "", err
	}
	f, err := os.CreateTemp(dir, ".replay-*")
	if err != nil {
		return "", err
	}

	if err = json.NewEncoder(f).Encode(e); err == nil {
		err = f.Sync()
	}
	if closeErr := f.Close(); err == nil {
		err = closeErr
	}
	if err != nil {
		os.Remove(f.Name())
		return "", err
	}
	return f.Name(), nil
}

// Stream large folders in bounded blocks. The catalog sorts just its
// matching keys. A count or integrity check needs no ordering at all.
func (v clipVault) visitReplayKeys(ctx context.Context, assets bool, visit func(string)) error {
	dir, ext := "replays", ".json"
	if assets {
		dir, ext = "assets", ""
	}
	path := v.path(dir)
	info, err := os.Lstat(path)
	if errors.Is(err, os.ErrNotExist) {
		return nil
	}
	if err != nil {
		return err
	}
	if !info.IsDir() || info.Mode()&os.ModeSymlink != 0 {
		return errors.New("Unexpected library directory.")
	}
	d, err := os.Open(path)
	if err != nil {
		return err
	}
	defer d.Close()
	for {
		if err := ctx.Err(); err != nil {
			return err
		}
		items, err := d.ReadDir(1024)
		for _, item := range items {
			key, ok := strings.CutSuffix(item.Name(), ext)
			if ok && item.Type().IsRegular() && strings.HasPrefix(key, "replay-") && vaultKey.MatchString(key) {
				visit(key)
			}
		}
		if err == io.EOF {
			return nil
		}
		if err != nil {
			return err
		}
	}
}

func (v clipVault) replayKeysContext(ctx context.Context) ([]string, error) {
	var keys []string
	if err := v.visitReplayKeys(ctx, false, func(key string) { keys = append(keys, key) }); err != nil {
		return nil, err
	}
	slices.Sort(keys)
	return keys, nil
}
func (v clipVault) replayKeys() ([]string, error) {
	return v.replayKeysContext(context.Background())
}

// Check all saved clips, including archived records. If any record cannot
// be verified, retain every underlying asset and remove only the catalog.
func (v clipVault) clipReplayReferences() (map[string]bool, error) {
	used := make(map[string]bool)
	if err := v.comboReferences(used); err != nil {
		return nil, err
	}
	records, err := os.ReadDir(v.path("records"))
	if errors.Is(err, os.ErrNotExist) {
		return used, nil
	}
	if err != nil {
		return nil, err
	}
	for _, item := range records {
		id, ok := strings.CutSuffix(item.Name(), ".json")
		if !ok || !vaultID.MatchString(id) {
			continue
		}
		c, err := v.read(id)
		if err != nil {
			return nil, err
		}
		if c.Replay != nil {
			used[c.Replay.Key] = true
		}
	}
	return used, nil
}

func (v clipVault) clearReplays() error {
	_ = os.Remove(v.path(syncHistoryFile))
	// A prior sync must not be offered for resumption after a clear.
	if err := os.Remove(v.path("pending-sync.json")); err != nil && !errors.Is(err, os.ErrNotExist) {
		return err
	}
	// An interrupted clear, a protected clip, or a Windows file in use can
	// leave private copies on disk. Never suggest them for recovery later.
	if err := savePerformance(string(v), replayClearMarker, []byte(randomID())); err != nil {
		return err
	}
	keys, err := v.replayKeys()
	if err != nil || len(keys) == 0 {
		return err
	}
	used, checkErr := v.clipReplayReferences()
	for _, key := range keys {
		if err := os.Remove(v.path("replays", key+".json")); err != nil {
			return err
		}
		if checkErr == nil && !used[key] {
			// A concurrent player can hold an open file on Windows. Leave
			// that copy in place if the OS denies removal. Never touch any
			// path supplied by a client, including the original .slp.
			_ = os.Remove(v.path("assets", key))
		}
	}
	return nil
}

func (v clipVault) setRemember(on bool, previous bool) error {
	path := v.path("replays.off")
	if !on {
		if err := os.WriteFile(path, nil, 0600); err != nil {
			return err
		}
		return v.clearReplays()
	}
	if previous {
		return nil
	}
	// Finish any interrupted clear before remembering new matches again.
	if err := v.clearReplays(); err != nil {
		return err
	}
	return os.Remove(path)
}

func (s *server) replayDB(w http.ResponseWriter, r *http.Request) {
	if !filepath.IsAbs(s.prefs) {
		http.Error(w, "The local settings folder is unavailable.", http.StatusServiceUnavailable)
		return
	}
	v := clipVault(filepath.Join(filepath.Dir(s.prefs), "Clips"))
	var e replayEntry
	if r.URL.Path == "/api/replays/put" {
		body, err := io.ReadAll(http.MaxBytesReader(w, r.Body, 32<<20))
		if err != nil {
			http.Error(w, "The replay summary is too large or incomplete.", http.StatusRequestEntityTooLarge)
			return
		}
		if json.Unmarshal(body, &e) != nil {
			http.Error(w, "Invalid replay summary.", http.StatusBadRequest)
			return
		}
	}
	lock, prepared, err := v.lockReplayRequest(r, v.replayKeysContext)
	if err != nil {
		http.Error(w, err.Error(), http.StatusServiceUnavailable)
		return
	}
	var result any = true
	remember, err := v.remembersReplays()
	if err == nil {
		switch r.URL.Path {
		case "/api/replays/status":
			if r.URL.Query().Get("generation") == "1" {
				var generation string
				generation, err = v.replayGeneration()
				result = map[string]any{"remember": remember, "generation": generation}
			} else {
				result = map[string]bool{"remember": remember}
			}
		case "/api/replays/list":
			result, err = s.replayPage(r, v, remember, prepared)
		case "/api/replays/put":
			if !remember {
				err = errReplayOptOut
				break
			}
			// Classic, retry and recovery writes can race a clear in a
			// different process. Only the generation captured before the
			// save started may publish this summary, under the same lock.
			sent := r.URL.Query().Get("generation")
			if sent != "initial" && !vaultID.MatchString(sent) {
				err = errors.New("Missing replay generation. Start a new sync.")
				break
			}
			var current string
			current, err = v.replayGeneration()
			if err == nil && current != sent {
				err = errSyncCleared
			}
			if err == nil {
				err = v.putReplay(e)
			}
		case "/api/replays/clear":
			_ = v.stopReplayWatcher()
			err = v.clearReplays()
		case "/api/replays/remember":
			on := r.URL.Query().Get("on")
			if on != "true" && on != "false" {
				err = errors.New("Choose whether to remember replays.")
			} else {
				if on == "false" {
					_ = v.stopReplayWatcher()
				}
				err = v.setRemember(on == "true", remember)
				if err == nil && r.URL.Query().Get("generation") == "1" {
					var generation string
					generation, err = v.replayGeneration()
					result = map[string]string{"generation": generation}
				}
			}
		default:
			lock.Close()
			http.NotFound(w, r)
			return
		}
	}
	if err == nil && (r.URL.Path == "/api/replays/put" || r.URL.Path == "/api/replays/clear" || r.URL.Path == "/api/replays/remember") {
		before, after := v.advanceReplayCatalog(e.Source.Key)
		if r.URL.Query().Get("revision") == "1" {
			result = map[string]string{"before": before, "after": after}
		}
	}
	lock.Close()
	if errors.Is(err, errReplayOptOut) || errors.Is(err, errSyncCleared) {
		http.Error(w, err.Error(), http.StatusConflict)
		return
	}
	if err != nil {
		fail(w, err)
		return
	}
	reply(w, result)
}
