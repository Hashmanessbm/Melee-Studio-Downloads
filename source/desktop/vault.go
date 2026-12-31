package main

import (
	"context"
	"crypto/sha256"
	"encoding/hex"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"net/http"
	"os"
	"path/filepath"
	"regexp"
	"sort"
	"strconv"
	"strings"
	"time"
)

// Each clip is an independently committed document. All editions share the
// same per-user store, even when launched from different folders and ports.
// A file lock serializes metadata changes across processes. Media files are
// immutable and are published only after the entire upload reaches disk.
type clipVault string

type vaultAsset struct {
	Key      string `json:"key"`
	Name     string `json:"name"`
	Type     string `json:"type"`
	Modified int64  `json:"modified"`
}

type vaultClip struct {
	Look       json.RawMessage `json:"look,omitempty"`
	ID         string          `json:"id"`
	AutoKey    string          `json:"autoKey,omitempty"`
	AutoFrames int             `json:"autoFrames,omitempty"`
	Revision   int64           `json:"revision"`
	Updated    int64           `json:"updated"`
	Name       string          `json:"name"`
	App        string          `json:"app"`
	From       int64           `json:"from"`
	To         int64           `json:"to"`
	Offset     float64         `json:"offset"`
	Speed      float64         `json:"speed"`
	View       string          `json:"view"`
	Camera     string          `json:"camera"`
	Stage      string          `json:"stage"`
	Player     string          `json:"player"`
	Opponent   string          `json:"opponent"`
	Port       int             `json:"port"`
	Replay     *vaultAsset     `json:"replay,omitempty"`
	Video      *vaultAsset     `json:"video,omitempty"`
	Audio      *vaultAsset     `json:"audio,omitempty"`
	Generated  bool            `json:"generated,omitempty"`
	Segment    bool            `json:"segment,omitempty"`
	Deleted    bool            `json:"deleted,omitempty"`
}

var (
	vaultID          = regexp.MustCompile(`^[a-f0-9]{40}$`)
	vaultKey         = regexp.MustCompile(`^(replay|video|audio)-[a-f0-9]{64}$`)
	errVaultConflict = errors.New("This clip was changed or removed in another window. Refresh the clip list before editing it again.")
	errVaultBusy     = errors.New("The clip library is busy. Try saving again in a moment.")
)

func (v clipVault) path(parts ...string) string {
	return filepath.Join(string(v), filepath.Join(parts...))
}

func (v clipVault) lock(ctx context.Context) (*os.File, error) {
	return v.lockFile(ctx, "library.lock")
}

func (v clipVault) lockFile(ctx context.Context, name string) (*os.File, error) {
	if err := os.MkdirAll(string(v), 0700); err != nil {
		return nil, err
	}
	ctx, cancel := context.WithTimeout(ctx, 10*time.Second)
	defer cancel()
	for {
		if ctx.Err() != nil {
			return nil, errVaultBusy
		}
		f, err := tryVaultLock(v.path(name))
		if !errors.Is(err, errVaultBusy) {
			return f, err
		}
		select {
		case <-ctx.Done():
			return nil, errVaultBusy
		case <-time.After(12 * time.Millisecond):
		}
	}
}

// A clipped selection is inclusive and measured in 60 Hz source frames.
// The replay offset is separate, since a linked recording may start before
// or after the replay does.
func (v clipVault) validate(c *vaultClip) error {
	if c.Deleted || strings.TrimSpace(c.Name) == "" {
		return errors.New("Choose a name for this clip.")
	}
	if c.From < 0 || c.To < c.From || c.To > 1<<31-1 || c.Port < 0 || c.Port > 4 ||
		c.Speed <= 0 || c.Speed > 16 || c.Offset < -1<<31 || c.Offset > 1<<31 {
		return errors.New("Check the selected frames, speed, player and replay offset.")
	}
	if c.Replay == nil && c.Video == nil {
		return errors.New("Add a replay or a video before saving a clip.")
	}
	if c.Audio != nil && c.Audio.Name == "" {
		c.Audio.Name = "Track.wav"
	}
	for kind, a := range map[string]*vaultAsset{"replay": c.Replay, "video": c.Video, "audio": c.Audio} {
		if a == nil {
			continue
		}
		if !vaultKey.MatchString(a.Key) || !strings.HasPrefix(a.Key, kind+"-") ||
			strings.TrimSpace(a.Name) == "" || strings.ContainsAny(a.Name, "/\\\x00") ||
			(kind == "replay" && !strings.EqualFold(filepath.Ext(a.Name), ".slp")) {
			return fmt.Errorf("Invalid %s source. Reopen your original file.", kind)
		}
		if fi, err := os.Lstat(v.path("assets", a.Key)); err != nil || !fi.Mode().IsRegular() || fi.Size() == 0 {
			return fmt.Errorf("The saved %s source is missing. Reopen the original and try again.", kind)
		}
	}
	return nil
}

func (v clipVault) read(id string) (vaultClip, error) {
	var c vaultClip
	if !vaultID.MatchString(id) {
		return c, errors.New("Invalid clip ID.")
	}
	data, err := os.ReadFile(v.path("records", id+".json"))
	if err != nil {
		return c, err
	}
	if json.Unmarshal(data, &c) != nil || c.ID != id || c.Revision < 1 {
		return c, fmt.Errorf("Clip record %s is damaged. Restore that record from a backup.", id)
	}
	if c.AutoKey == "" && strings.HasPrefix(id, autoPrefix) {
		// Editing or deleting a pick with an older desktop edition may
		// discard unknown JSON fields. Keep its original identity.
		var marker pickMarker
		raw, e := os.ReadFile(v.path("records", id+".pick"))
		if e == nil && json.Unmarshal(raw, &marker) == nil && autoRecordID(marker.Key) == id {
			c.AutoKey, c.AutoFrames = marker.Key, marker.Frames
		}
	}
	return c, nil
}

func (v clipVault) list(ctx context.Context) ([]vaultClip, error) {
	return v.records(ctx, false)
}

func (v clipVault) records(ctx context.Context, picksOnly bool) ([]vaultClip, error) {
	lock, err := v.lock(ctx)
	if err != nil {
		return nil, err
	}
	defer lock.Close()
	return v.recordsLocked(picksOnly)
}

func (v clipVault) recordsLocked(picksOnly bool) ([]vaultClip, error) {
	clips := make([]vaultClip, 0)
	items, err := os.ReadDir(v.path("records"))
	if errors.Is(err, os.ErrNotExist) {
		return clips, nil
	}
	if err != nil {
		return nil, err
	}
	for _, item := range items {
		id, ok := strings.CutSuffix(item.Name(), ".json")
		if !ok || !vaultID.MatchString(id) || !item.Type().IsRegular() || (picksOnly && !strings.HasPrefix(id, autoPrefix)) {
			continue
		}
		c, err := v.read(id)
		if err != nil {
			return nil, err
		}
		if (!picksOnly && !c.Deleted) || (picksOnly && c.AutoKey != "") {
			clips = append(clips, c)
		}
	}
	sort.SliceStable(clips, func(i, j int) bool { return clips[i].Updated > clips[j].Updated })
	return clips, nil
}

func (v clipVault) commit(ctx context.Context, c vaultClip, remove bool) (vaultClip, error) {
	lock, err := v.lock(ctx)
	if err != nil {
		return c, err
	}
	defer lock.Close()
	if !remove {
		if err := v.validate(&c); err != nil {
			return c, err
		}
	}
	if c.ID == "" {
		if remove || c.Revision != 0 {
			return c, errors.New("Missing clip ID.")
		}
		// Only the automatic renderer can create a pick identity.
		c.AutoKey, c.AutoFrames = "", 0
		c.ID = randomID()
		if _, err := os.Lstat(v.path("records", c.ID+".json")); !errors.Is(err, os.ErrNotExist) {
			if err != nil {
				return c, err
			}
			return c, errVaultConflict
		}
	} else {
		old, err := v.read(c.ID)
		if errors.Is(err, os.ErrNotExist) {
			return c, errVaultConflict
		}
		if err != nil {
			return c, err
		}
		if old.Deleted || old.Revision != c.Revision {
			return c, errVaultConflict
		}
		c.AutoKey, c.AutoFrames = old.AutoKey, old.AutoFrames
		// Keep the original media and metadata in case a backup is needed.
		if remove {
			c = old
			c.Deleted = true
		}
	}
	return v.writeClip(c)
}

// Caller holds library.lock and has checked source references and revision.
func (v clipVault) writeClip(c vaultClip) (vaultClip, error) {
	c.Revision++
	c.Updated = time.Now().UnixMilli()
	err := v.writeRecord(c.ID+".json", c)
	if err == nil {
		_ = savePerformance(string(v), "clips.rev", []byte(randomID()))
	}
	return c, err
}

// New writers supply an opaque revision. Older editions also use atomic
// renames, updating the records directory timestamp. Pair them so a legacy
// edit refreshes the list even if the new revision did not change.
func (v clipVault) clipChanges(ctx context.Context, since string) (any, error) {
	lock, err := v.lock(ctx)
	if err != nil {
		return nil, err
	}
	defer lock.Close()
	rev, err := os.ReadFile(v.path("clips.rev"))
	if err != nil && !os.IsNotExist(err) {
		return nil, err
	}
	stamp := "empty"
	if info, err := os.Stat(v.path("records")); err == nil {
		stamp = strconv.FormatInt(info.ModTime().UnixNano(), 10)
	} else if !os.IsNotExist(err) {
		return nil, err
	}
	if !vaultID.Match(rev) {
		rev = nil
	}
	token := string(rev) + "." + stamp
	if since == token {
		return map[string]any{"version": token}, nil
	}
	rows, err := v.recordsLocked(false)
	return map[string]any{"version": token, "rows": rows}, err
}

func (v clipVault) writeRecord(name string, record any) error {
	dir := v.path("records")
	if err := os.MkdirAll(dir, 0700); err != nil {
		return err
	}
	f, err := os.CreateTemp(dir, ".clip-*")
	if err != nil {
		return err
	}
	defer os.Remove(f.Name())
	if err = json.NewEncoder(f).Encode(record); err == nil {
		err = f.Sync()
	}
	if closeErr := f.Close(); err == nil {
		err = closeErr
	}
	if err != nil {
		return err
	}
	return os.Rename(f.Name(), filepath.Join(dir, name))
}

const vaultVideoLimit = 6 << 30

func (v clipVault) upload(w http.ResponseWriter, r *http.Request) (string, error) {
	kind := r.URL.Query().Get("kind")
	limit := map[string]int64{"replay": 160 << 20, "video": vaultVideoLimit, "audio": 2 << 30}[kind]
	if limit == 0 {
		return "", errors.New("Select a replay, video or audio source.")
	}
	if r.ContentLength > limit {
		return "", &http.MaxBytesError{Limit: limit}
	}
	return v.storeAsset(r.Context(), kind, http.MaxBytesReader(w, r.Body, limit), "")
}

// Browser uploads and local captures share the same content-addressed store.
// Callers limit the input size, and no part of a file is published on error.
func (v clipVault) storeAsset(ctx context.Context, kind string, src io.Reader, expectedDigest string) (string, error) {
	staged, err := v.stageAsset(kind, src, expectedDigest)
	if err != nil {
		return "", err
	}
	defer os.Remove(staged.path)
	lock, err := v.lock(ctx)
	if err != nil {
		return "", err
	}
	defer lock.Close()
	if _, err = staged.publish(v); err != nil {
		return "", err
	}
	return staged.key, nil
}

// Copy and verify outside the library lock. A prepared clip can then commit
// its replay, video and trim together, even while replay retention changes.
type stagedAsset struct {
	key, path string
	size      int64
}

func (v clipVault) stageAsset(kind string, src io.Reader, expectedDigest string) (stagedAsset, error) {
	dir := v.path("assets")
	if err := os.MkdirAll(dir, 0700); err != nil {
		return stagedAsset{}, err
	}
	f, err := os.CreateTemp(dir, ".upload-*")
	if err != nil {
		return stagedAsset{}, err
	}
	h := sha256.New()
	n, err := io.CopyBuffer(io.MultiWriter(f, h), src, make([]byte, 256<<10))
	if err == nil && n == 0 {
		err = errors.New("The source file is empty.")
	}
	digest := hex.EncodeToString(h.Sum(nil))
	if err == nil && expectedDigest != "" && digest != expectedDigest {
		err = errStreamChanged
	}
	if err == nil {
		err = f.Sync()
	}
	if closeErr := f.Close(); err == nil {
		err = closeErr
	}
	if err != nil {
		os.Remove(f.Name())
		return stagedAsset{}, err
	}
	return stagedAsset{key: kind + "-" + digest, path: f.Name(), size: n}, nil
}

// Caller holds library.lock. A true return identifies an asset created in
// this transaction, which can safely be rolled back before dropping the lock.
func (a stagedAsset) publish(v clipVault) (bool, error) {
	path := v.path("assets", a.key)
	if fi, err := os.Lstat(path); err == nil {
		if !fi.Mode().IsRegular() || fi.Size() != a.size {
			return false, errors.New("A saved source appears damaged. Check your clip library folder.")
		}
		return false, nil
	} else if !errors.Is(err, os.ErrNotExist) {
		return false, err
	}
	if err := os.Rename(a.path, path); err != nil {
		return false, err
	}
	return true, nil
}

func (v clipVault) asset(w http.ResponseWriter, key string) {
	if !vaultKey.MatchString(key) {
		http.Error(w, "Invalid source ID.", http.StatusBadRequest)
		return
	}
	path := v.path("assets", key)
	st, err := os.Lstat(path)
	if err != nil || !st.Mode().IsRegular() || st.Size() < 1 {
		http.Error(w, "The saved source is missing. Reopen your original file.", http.StatusNotFound)
		return
	}
	f, err := os.Open(path)
	if err != nil {
		fail(w, err)
		return
	}
	defer f.Close()
	w.Header().Set("Content-Type", "application/octet-stream")
	w.Header().Set("Content-Length", strconv.FormatInt(st.Size(), 10))
	io.Copy(w, f)
}

// Called after the normal host, POST and session checks in ServeHTTP.
func (s *server) vault(w http.ResponseWriter, r *http.Request) {
	if !filepath.IsAbs(s.prefs) {
		http.Error(w, "The local settings folder is unavailable.", http.StatusServiceUnavailable)
		return
	}
	v := clipVault(filepath.Join(filepath.Dir(s.prefs), "Clips"))
	ctx := r.Context()
	var result any
	var err error
	switch r.URL.Path {
	case "/api/vault/headers":
		result, err = v.replayHeaders(w, r)
	case "/api/vault/list":
		if r.URL.Query().Get("watch") == "1" {
			result, err = v.clipChanges(ctx, r.URL.Query().Get("since"))
		} else {
			result, err = v.list(ctx)
		}
	case "/api/vault/put", "/api/vault/delete":
		c := vaultClip{From: -1, To: -1, Speed: 1}
		data, e := io.ReadAll(http.MaxBytesReader(w, r.Body, 64<<10))
		if e != nil {
			err = e
			break
		}
		if json.Unmarshal(data, &c) != nil {
			err = errors.New("Invalid clip data.")
			break
		}
		remove := r.URL.Path == "/api/vault/delete"
		result, err = v.commit(ctx, c, remove)
		if remove {
			result = true
		}
	case "/api/vault/upload":
		var key string
		key, err = v.upload(w, r)
		result = map[string]string{"key": key}
	case "/api/vault/asset":
		v.asset(w, r.URL.Query().Get("key"))
		return
	default:
		http.NotFound(w, r)
		return
	}
	if err != nil {
		var tooLarge *http.MaxBytesError
		switch {
		case errors.Is(err, errVaultConflict):
			http.Error(w, err.Error(), http.StatusConflict)
		case errors.Is(err, errVaultBusy):
			http.Error(w, err.Error(), http.StatusServiceUnavailable)
		case errors.As(err, &tooLarge):
			http.Error(w, fmt.Sprintf("This clip or source exceeds the %d KiB limit.", tooLarge.Limit>>10), http.StatusRequestEntityTooLarge)
		default:
			fail(w, err)
		}
		return
	}
	reply(w, result)
}
