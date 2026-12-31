package main

import (
	"archive/zip"
	"context"
	"encoding/json"
	"errors"
	"net/http"
	"os"
	"os/exec"
	"path/filepath"
	"strings"
	"sync"
	"time"
)

// The UI never supplies URLs, executable names, paths, versions or checksums.
type updateState struct {
	Current    string `json:"current"`
	Latest     string `json:"latest"`
	Phase      string `json:"phase"`
	Edition    string `json:"edition"`
	Auto       bool   `json:"auto"`
	Snoozed    bool   `json:"snoozed"`
	PatchSize  int64  `json:"patchSize"`
	FullSize   int64  `json:"fullSize"`
	UsingPatch bool   `json:"usingPatch"`
	Done       int64  `json:"done"`
	Total      int64  `json:"total"`
	Notes      string `json:"notes"`
	Message    string `json:"message"`
	Folder     string `json:"folder"`
	Checked    int64  `json:"checked"`
}

type updateManager struct {
	mu                  sync.Mutex
	wg                  sync.WaitGroup
	state               updateState
	plan                updatePlan
	root, dir, manifest string
	client              *http.Client
	launch              func(string) error
	cancel              context.CancelFunc
	closed              bool
}

type checkCache struct {
	Checked int64
	Feed    json.RawMessage
}

func newUpdateManager(prefs, exe string) *updateManager {
	root := filepath.Dir(exe)
	edition := "Main"
	if strings.EqualFold(filepath.Base(root), "Standalone Apps") {
		root = filepath.Dir(root)
		edition = "Full"
	}
	if directory(filepath.Join(root, "Standalone Apps")) {
		edition = "Full"
	}
	dir := filepath.Join(filepath.Dir(prefs), "Updates")
	off, err := os.ReadFile(filepath.Join(dir, "automatic"))
	return &updateManager{root: root, dir: dir, client: updateHTTPClient(), launch: launchUpdatedStudio,
		state: updateState{Current: strings.TrimSpace(releaseVersion), Edition: edition, Phase: "idle", Auto: os.IsNotExist(err) || string(off) == "1"}}
}
func launchUpdatedStudio(dir string) error {
	cmd := exec.Command(filepath.Join(dir, "Melee Studio.exe"))
	cmd.Dir = dir
	if err := cmd.Start(); err != nil {
		return errors.New("Windows could not launch Studio. Try opening the folder.")
	}
	return cmd.Process.Release()
}

// Called before the server starts. All editions on this account share the
// daily lookup. Cached metadata can trigger a notice, never an installation.
func (m *updateManager) startup() {
	m.mu.Lock()
	defer m.mu.Unlock()
	if !m.state.Auto {
		return
	}
	var c checkCache
	data, err := os.ReadFile(filepath.Join(m.dir, "check.json"))
	if err == nil && int64(len(data)) <= maxMetadata*2 && json.Unmarshal(data, &c) == nil {
		age := time.Since(time.Unix(c.Checked, 0))
		if age >= 0 && age < 24*time.Hour {
			if len(c.Feed) == 0 || string(c.Feed) == "null" {
				return
			}
			if plan, err := decodeFeed(c.Feed, m.state.Current, m.state.Edition); err == nil {
				m.display(plan, c.Checked)
				return
			}
		}
	}
	m.check(true)
}

func (m *updateManager) close() {
	m.mu.Lock()
	m.closed = true
	if m.cancel != nil {
		m.cancel()
	}
	m.mu.Unlock()
	m.wg.Wait()
}

// Caller holds mu. Only one operation at a time. State changes and completion
// are committed under the same lock, so a retry never races an old worker.
func (m *updateManager) begin(phase string, work func(context.Context) error) {
	m.state.Phase = phase
	m.state.Message = ""
	m.state.Done, m.state.Total = 0, 0
	ctx, cancel := context.WithCancel(context.Background())
	m.cancel = cancel
	m.wg.Add(1)
	go func() {
		defer m.wg.Done()
		defer cancel()
		err := work(ctx)
		m.mu.Lock()
		defer m.mu.Unlock()
		m.cancel = nil
		if err != nil {
			m.state.Phase = "error"
			m.state.Message = err.Error()
			if ctx.Err() != nil {
				m.state.Phase = "cancelled"
				m.state.Message = ""
			} else if errors.Is(err, errPatchBase) {
				m.state.PatchSize = 0
			} else if phase == "launching" && !errors.Is(err, errStageInvalid) {
				m.state.Phase = "ready"
			}
		}
	}()
}

func (m *updateManager) display(plan updatePlan, checked int64) {
	s := &m.state
	m.plan = plan
	*s = updateState{Current: s.Current, Edition: s.Edition, Auto: s.Auto, Phase: "current", Checked: checked,
		Latest: plan.version, Notes: plan.notes, PatchSize: plan.patch.Size, FullSize: plan.complete.Size}
	if plan.version != "" {
		s.Phase = "available"
		path := filepath.Join(m.dir, "later")
		b, _ := os.ReadFile(path)
		if info, err := os.Stat(path); err == nil && string(b) == plan.version {
			age := time.Since(info.ModTime())
			s.Snoozed = age >= 0 && age < 24*time.Hour
		}
	}
}

func (m *updateManager) lookup(ctx context.Context) (updatePlan, int64, error) {
	raw, err := fetchRelease(ctx, m.client)
	if err != nil {
		return updatePlan{}, 0, err
	}
	plan, err := decodeFeed(raw, m.state.Current, m.state.Edition)
	if err != nil {
		return updatePlan{}, 0, err
	}
	checked := time.Now().Unix()
	data, _ := json.Marshal(checkCache{checked, raw})
	_ = savePerformance(m.dir, "check.json", data)
	return plan, checked, nil
}

func (m *updateManager) check(automatic bool) {
	m.plan = updatePlan{}
	s := m.state
	m.state = updateState{Current: s.Current, Edition: s.Edition, Auto: s.Auto, Checked: s.Checked}
	m.begin("checking", func(ctx context.Context) error {
		plan, checked, err := m.lookup(ctx)
		if err != nil {
			if automatic && ctx.Err() == nil {
				// A failed startup check must not generate a network request on every launch.
				data, _ := json.Marshal(checkCache{Checked: time.Now().Unix()})
				_ = savePerformance(m.dir, "check.json", data)
			}
			return err
		}
		m.mu.Lock()
		defer m.mu.Unlock()
		if ctx.Err() != nil {
			return ctx.Err()
		}
		m.display(plan, checked)
		return nil
	})
}

func (m *updateManager) progress(n, total int64) {
	m.mu.Lock()
	m.state.Done, m.state.Total = n, total
	m.mu.Unlock()
}
func (m *updateManager) install(ctx context.Context, patch bool) error {
	// Always revalidate directly with GitHub. Do not silently change the selected
	// version or upgrade a small download to a larger one.
	plan, checked, err := m.lookup(ctx)
	if err != nil {
		return err
	}
	m.mu.Lock()
	if plan.version != m.plan.version || plan.complete != m.plan.complete || plan.patch != m.plan.patch {
		m.display(plan, checked)
		m.state.Message = "The release changed. Review the latest details before downloading."
		m.mu.Unlock()
		return nil
	}
	m.state.Checked = checked
	asset := plan.complete
	if patch {
		asset = plan.patch
	}
	full := m.state.Edition == "Full"
	m.state.Phase = "downloading"
	m.state.Total = asset.Size
	m.mu.Unlock()
	tmp, err := os.MkdirTemp("", "studio-download-*")
	if err != nil {
		return errStageWrite
	}
	defer os.RemoveAll(tmp)
	file := filepath.Join(tmp, "update.zip")
	if err = downloadUpdate(ctx, m.client, asset, file, m.progress); err != nil {
		return err
	}
	m.mu.Lock()
	m.state.Phase = "installing"
	m.state.Done, m.state.Total = 0, 0
	m.mu.Unlock()
	z, err := zip.OpenReader(file)
	if err != nil {
		return errStageInvalid
	}
	contents, err := readStagePlan(&z.Reader, full, patch)
	z.Close()
	if err != nil {
		return err
	}
	dir, err := stageUpdate(ctx, m.root, file, plan.version, full, patch, m.progress)
	if err != nil {
		return err
	}
	m.mu.Lock()
	defer m.mu.Unlock()
	m.manifest = contents.sums[stageManifest]
	m.state.Folder = dir
	m.state.Phase = "ready"
	return nil
}

var errUpdateAction = errors.New("That update action is unavailable. Check the current status and try again.")

func (m *updateManager) action(route, mode, enabled string) (updateState, error) {
	m.mu.Lock()
	defer m.mu.Unlock()
	s := &m.state
	if m.closed {
		return *s, errUpdateAction
	}
	switch route {
	case "status":
	case "auto":
		if enabled != "0" && enabled != "1" {
			return *s, errUpdateAction
		}
		if savePerformance(m.dir, "automatic", []byte(enabled)) != nil {
			return *s, errors.New("Could not save update preferences.")
		}
		s.Auto = enabled == "1"
	case "cancel":
		if m.cancel == nil || s.Phase == "launching" {
			return *s, errUpdateAction
		}
		m.cancel()
	case "snooze":
		if s.Phase != "available" {
			return *s, errUpdateAction
		}
		if savePerformance(m.dir, "later", []byte(s.Latest)) != nil {
			return *s, errors.New("Could not save this reminder.")
		}
		s.Snoozed = true
	case "check":
		if m.cancel != nil || s.Phase == "ready" {
			return *s, errUpdateAction
		}
		m.check(false)
	case "start":
		if m.cancel != nil || s.Latest == "" || s.FullSize == 0 || s.Phase == "ready" || (mode != "auto" && mode != "full") {
			return *s, errUpdateAction
		}
		patch := mode == "auto" && s.PatchSize > 0
		s.UsingPatch = patch
		m.begin("checking", func(ctx context.Context) error { return m.install(ctx, patch) })
	case "open", "launch":
		if m.cancel != nil || s.Phase != "ready" || s.Folder == "" || m.manifest == "" {
			return *s, errUpdateAction
		}
		dir, manifest, full := s.Folder, m.manifest, s.Edition == "Full"
		if route == "open" {
			if openDirectory(dir) != nil {
				return *s, errors.New("Could not open the update folder.")
			}
			break
		}
		m.begin("launching", func(ctx context.Context) error {
			if err := verifyStagedUpdate(ctx, dir, manifest, full); err != nil {
				return err
			}
			if ctx.Err() != nil {
				return ctx.Err()
			}
			if err := m.launch(dir); err != nil {
				return err
			}
			m.mu.Lock()
			defer m.mu.Unlock()
			m.state.Phase = "ready"
			m.state.Message = "The new version launched. Use its folder for future sessions. You can close this window when ready."
			return nil
		})
	default:
		return *s, errUpdateAction
	}
	return *s, nil
}

func (s *server) updateAPI(w http.ResponseWriter, r *http.Request) {
	route := strings.TrimPrefix(r.URL.Path, "/api/updates/")
	if s.updates == nil {
		fail(w, errUpdateAction)
		return
	}
	if route == "launch" {
		s.mu.Lock()
		running := s.closing || s.job != nil && s.job.State == "running" || s.auto != nil && s.auto.State == "running"
		s.mu.Unlock()
		if running {
			fail(w, errors.New("Finish active work before launching the update."))
			return
		}
	}
	q := r.URL.Query()
	state, err := s.updates.action(route, q.Get("mode"), q.Get("enabled"))
	if err != nil {
		fail(w, err)
		return
	}
	reply(w, state)
}
