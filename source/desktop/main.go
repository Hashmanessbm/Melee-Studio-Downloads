package main

import (
	"bytes"
	"context"
	"crypto/rand"
	_ "embed"
	"encoding/hex"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"net"
	"net/http"
	"os"
	"path/filepath"
	"runtime"
	"runtime/debug"
	"sort"
	"strconv"
	"strings"
	"sync"
	"time"
)

//go:embed app.html
var ui []byte

type captureJob struct {
	events     captureEvents
	Overlapped bool    `json:"overlapped,omitempty"`
	ID         string  `json:"job"`
	Message    string  `json:"message"`
	State      string  `json:"state"`
	Note       string  `json:"warning,omitempty"`
	HasAudio   bool    `json:"hasAudio"`
	SaveMS     int64   `json:"saveMS,omitempty"`
	CaptureMS  int64   `json:"captureMS,omitempty"`
	EncodeMS   int64   `json:"encodeMS,omitempty"`
	Cached     bool    `json:"cached,omitempty"`
	Progress   float64 `json:"progress,omitempty"`
	LiveReady  bool    `json:"liveReady,omitempty"`
	live       *livePreview
	preview    bool
	ffmpeg     string
	Frames     int    `json:"frames,omitempty"`
	Name       string `json:"name,omitempty"`
	Digest     string `json:"-"`
	path       string
	cancel     context.CancelFunc
}
type server struct {
	shaders             previewShaders
	updates             *updateManager
	watch101            replayWatcher
	catalog             replayCursors
	shared              sharedReplayLibrary
	night               *nightProbe
	syncPublish         sync.Mutex
	mu                  sync.Mutex
	host, secret, prefs string
	settings            Settings
	activity            time.Time
	job                 *captureJob
	auto                *backgroundTask
	autoStops           uint64
	closing             bool
	scans               map[string]string
	streams             map[string]streamSource
	busy                int
	exit                chan bool
}

func randomID() string {
	var b [20]byte
	if _, err := rand.Read(b[:]); err != nil {
		panic(err)
	}
	return hex.EncodeToString(b[:])
}
func reply(w http.ResponseWriter, body any) {
	w.Header().Set("Content-Type", "application/json")
	json.NewEncoder(w).Encode(body)
}
func fail(w http.ResponseWriter, err error) { http.Error(w, err.Error(), 400) }
func stamp() string                         { return time.Now().Format("20060102_150405") + "_" + randomID()[:6] }
func (s *server) ServeHTTP(w http.ResponseWriter, r *http.Request) {
	w.Header().Set("X-Content-Type-Options", "nosniff")
	w.Header().Set("X-Frame-Options", "DENY")
	w.Header().Set("Cache-Control", "no-store")
	w.Header().Set("Referrer-Policy", "no-referrer")
	if r.Host != s.host || (r.Header.Get("Origin") != "" && r.Header.Get("Origin") != "http://"+s.host) {
		http.Error(w, "Local window only", 403)
		return
	}
	if r.Method == "GET" && r.URL.Path == "/" {
		w.Header().Set("Content-Type", "text/html; charset=utf-8")
		w.Header().Set("Content-Security-Policy", "default-src 'self'; script-src 'self' 'unsafe-inline' 'wasm-unsafe-eval' blob:; style-src 'self' 'unsafe-inline'; font-src data:; media-src 'self' blob: data:; img-src data: blob: 'self'; connect-src 'self' blob:; worker-src blob:; frame-ancestors 'none'; object-src 'none'; base-uri 'none'; form-action 'none'")
		if s.shared.root != "" {
			// Only the separate developer launcher provides a read-only
			// replay source. The public build serves its original page.
			if at := bytes.Index(ui, []byte("<head>")); at >= 0 {
				at += len("<head>")
				w.Write(ui[:at])
				fmt.Fprintf(w, "<script>window.studioSharedSource=true;window.studioSoak=%t</script>", s.night != nil)
				w.Write(ui[at:])
				return
			}
		}
		w.Write(ui)
		return
	}
	if (r.Method == "GET" || r.Method == "HEAD") && r.URL.Path == "/api/stream" {
		s.serveStream(w, r)
		return
	}
	readProfiles := r.Method == "GET" && r.URL.Path == "/api/profiles"
	if (r.Method != "POST" && !readProfiles) || r.Header.Get("X-Studio-Session") != s.secret || s.secret == "" {
		http.Error(w, "Please reopen Melee Studio from the desktop app.", 403)
		return
	}
	// Observing an idle session must never extend the normal idle deadline.
	if r.URL.Path == "/api/night" {
		s.recordNightSample(w, r)
		return
	}
	s.mu.Lock()
	s.activity = time.Now()
	c := s.settings
	s.busy++
	s.mu.Unlock()
	defer func() { s.mu.Lock(); s.busy--; s.activity = time.Now(); s.mu.Unlock() }()
	if strings.HasPrefix(r.URL.Path, "/api/updates/") {
		s.updateAPI(w, r)
		return
	}
	q := r.URL.Query()
	switch r.URL.Path {
	case "/api/shared/list", "/api/shared/status":
		s.sharedCatalog(w, r)
	case "/api/shared/asset":
		s.sharedReplayAsset(w, r)
	case "/api/sync/commit":
		s.commitSync(w, r, c)
	case "/api/sync/verify":
		s.verifyReplays(w, r)
	case "/api/sync/probe", "/api/sync/adopt", "/api/sync/watch", "/api/sync/poll", "/api/sync/ack":
		s.sync101(w, r, c)
	case "/api/jobs/hold":
		s.holdStudioJob(w, r, c)
	case "/api/vault/drafts":
		s.editorDrafts(w, r)
	case "/api/vault/projects":
		s.comboProjects(w, r)
	case "/api/vault/workspace":
		s.library9(w, r, c)
	case "/api/profiles":
		s.profiles(w, r)
	case "/api/replays/list", "/api/replays/status", "/api/replays/remember", "/api/replays/put", "/api/replays/clear":
		s.replayDB(w, r)
	case "/api/vault/headers", "/api/vault/list", "/api/vault/put", "/api/vault/delete", "/api/vault/upload", "/api/vault/asset":
		s.vault(w, r)
	case "/api/performance", "/api/performance/set", "/api/performance/benchmark":
		s.performance(w, r, c)
	case "/api/stream-ticket", "/api/stream-adopt":
		s.streamAPI(w, r)
	case "/api/stream-audio":
		path, err := s.streamPath(q.Get("ticket"))
		if err != nil {
			fail(w, err)
			return
		}
		servePreviewAudio(w, r, captureJob{path: path, ffmpeg: c.FFmpeg})
	case "/api/window":
		// ServeHTTP keeps a busy reference for the lifetime of this
		// authenticated request. A minimized page can suspend JS timers.
		w.Header().Set("Content-Type", "application/octet-stream")
		if err := http.NewResponseController(w).Flush(); err == nil {
			<-r.Context().Done()
		}
	case "/api/sync/summary":
		s.syncSummary(w, r)
	case "/api/sync/check":
		s.libraryCheck(w, r)
	case "/api/sync/pending":
		s.pendingSync(w, r)
	case "/api/ping":
		reply(w, true)
	case "/api/config":
		reply(w, status(c))
	case "/api/solid":
		serveSolid(w, r, c.ISO)
	case "/api/pick", "/api/rescan":
		if r.URL.Path == "/api/rescan" {
			c = detectHere()
		} else {
			kind := q.Get("kind")
			fields := map[string]*string{"iso": &c.ISO, "dolphin": &c.Dolphin, "ffmpeg": &c.FFmpeg, "replay": &c.Replay, "output": &c.Output}
			f := fields[kind]
			if f == nil {
				http.Error(w, "Unknown selection", 400)
				return
			}
			file, e := pickPath(kind, *f)
			if e != nil {
				fail(w, e)
				return
			}
			if file == "" {
				reply(w, status(c))
				return
			}
			*f = file
		}
		if e := writeSettings(s.prefs, c); e != nil {
			fail(w, e)
			return
		}
		s.applySettings(c)
		reply(w, status(c))
	case "/api/scan":
		s.scan(r.Context(), w, c)
	case "/api/slp":
		s.mu.Lock()
		path := s.scans[q.Get("key")]
		s.mu.Unlock()
		if path == "" {
			http.NotFound(w, r)
			return
		}
		file, _, e := openSyncSource(c.Replay, path)
		if e != nil {
			fail(w, e)
			return
		}
		defer file.Close()
		w.Header().Set("Content-Type", "application/octet-stream")
		io.Copy(w, syncReader{r.Context(), io.LimitReader(file, syncReplayLimit)})
	case "/api/auto/start", "/api/auto/status", "/api/auto/stop":
		s.backgroundAPI(w, r, c)
	case "/api/auto/history", "/api/auto/settings", "/api/auto/set":
		s.autoSettings(w, r)
	case "/api/start":
		s.begin(w, r, c)
	case "/api/job", "/api/cancel", "/api/source", "/api/preview-audio", "/api/preview-frame":
		if r.URL.Path == "/api/job" && q.Get("wait") == "1" {
			s.waitCaptureUpdate(r.Context(), q.Get("id"))
		}
		s.mu.Lock()
		if s.job == nil || q.Get("id") != s.job.ID {
			s.mu.Unlock()
			http.Error(w, "Job unavailable", 404)
			return
		}
		j := *s.job
		s.mu.Unlock()
		if r.URL.Path == "/api/cancel" {
			j.cancel()
			reply(w, true)
			return
		}
		if r.URL.Path == "/api/preview-frame" {
			j.servePicture(w, r)
			return
		}
		if r.URL.Path == "/api/job" {
			j.LiveReady = j.preview && j.State == "running" && j.live != nil && len(j.live.latest()) > 0
			reply(w, j)
			return
		}
		if j.State != "done" || j.path == "" {
			http.Error(w, "No recording is ready.", 409)
			return
		}
		if r.URL.Path == "/api/preview-audio" {
			if !j.preview || !j.HasAudio {
				http.Error(w, "No match audio is available.", http.StatusNotFound)
				return
			}
			servePreviewAudio(w, r, j)
			return
		}
		file, e := os.Open(j.path)
		if e != nil {
			fail(w, e)
			return
		}
		defer file.Close()
		w.Header().Set("Content-Type", "video/mp4")
		if st, err := file.Stat(); err == nil {
			w.Header().Set("Content-Length", strconv.FormatInt(st.Size(), 10))
		}
		io.Copy(w, file)
	case "/api/save":
		name, e := saveVideo(c.Output, q.Get("name"), http.MaxBytesReader(w, r.Body, 6<<30))
		if e != nil {
			fail(w, e)
			return
		}
		reply(w, map[string]string{"name": name, "dir": c.Output})
	case "/api/open":
		if !directory(c.Output) {
			http.Error(w, "Choose an export folder first", 400)
			return
		}
		if e := openDirectory(c.Output); e != nil {
			fail(w, e)
			return
		}
		reply(w, true)
	case "/api/quit":
		s.mu.Lock()
		s.closing = true
		if s.auto != nil {
			s.auto.cancel()
		}
		s.mu.Unlock()
		reply(w, true)
		select {
		case s.exit <- true:
		default:
		}
	default:
		http.NotFound(w, r)
	}
}
func saveVideo(folder, requested string, in io.Reader) (string, error) {
	if !filepath.IsAbs(folder) {
		return "", errors.New("Select a local export folder.")
	}
	if e := os.MkdirAll(folder, 0700); e != nil {
		return "", e
	}
	var header [12]byte
	if _, e := io.ReadFull(in, header[:]); e != nil || string(header[4:8]) != "ftyp" {
		return "", errors.New("The export did not contain a valid MP4 header.")
	}
	file, e := createExport(folder, requested)
	if e != nil {
		return "", e
	}
	p := file.Name()
	n, e := io.Copy(file, io.MultiReader(bytes.NewReader(header[:]), in))
	ce := file.Close()
	if e == nil {
		e = ce
	}
	if e == nil && n < 128 {
		e = errors.New("Incomplete MP4.")
	}
	if e != nil {
		os.Remove(p)
		return "", e
	}
	return filepath.Base(p), nil
}
func (s *server) applySettings(c Settings) {
	s.mu.Lock()
	defer s.mu.Unlock()
	// A new replay folder revokes the old scan keys, but updating a
	// capture tool or redetecting the same folder must leave them usable.
	if s.settings.Replay != c.Replay {
		s.scans = nil
	}
	s.settings = c
}

func (s *server) scan(ctx context.Context, w http.ResponseWriter, c Settings) {
	if err := ctx.Err(); err != nil {
		fail(w, err)
		return
	}
	if !directory(c.Replay) {
		http.Error(w, "Choose the Slippi replay folder in Desktop setup.", 400)
		return
	}
	type entry struct {
		Key      string `json:"key"`
		Name     string `json:"name"`
		Modified int64  `json:"modified"`
		Size     int64  `json:"size"`
	}
	files := []entry{}
	paths := map[string]string{}
	e := filepath.WalkDir(c.Replay, func(p string, d os.DirEntry, e error) error {
		if err := ctx.Err(); err != nil {
			return err
		}
		if e != nil {
			if p == c.Replay {
				return e
			}
			return nil
		}
		if d.IsDir() || !strings.EqualFold(filepath.Ext(p), ".slp") || d.Type()&os.ModeSymlink != 0 {
			return nil
		}
		f, e := d.Info()
		if e != nil || !f.Mode().IsRegular() || f.Size() > 160<<20 {
			return nil
		}
		id := randomID()
		paths[id] = p
		files = append(files, entry{id, d.Name(), f.ModTime().UnixMilli(), f.Size()})
		return nil
	})
	if e != nil {
		fail(w, e)
		return
	}
	sort.Slice(files, func(i, j int) bool { return files[i].Modified > files[j].Modified })
	s.mu.Lock()
	if err := ctx.Err(); err != nil {
		s.mu.Unlock()
		fail(w, err)
		return
	}
	if s.settings.Replay != c.Replay {
		s.mu.Unlock()
		http.Error(w, "The Slippi folder changed. Scan the new folder to continue.", http.StatusConflict)
		return
	}
	s.scans = paths
	s.mu.Unlock()
	reply(w, files)
}
func (s *server) begin(w http.ResponseWriter, r *http.Request, c Settings) {
	q := r.URL.Query()
	first, e1 := strconv.Atoi(q.Get("start"))
	last, e2 := strconv.Atoi(q.Get("end"))
	height, _ := strconv.Atoi(q.Get("height"))
	play := q.Get("mode") == "play"
	preview := q.Get("mode") == "preview"
	if q.Has("renderer") && (len(q["renderer"]) != 1 || q.Get("renderer") != "ogl" || !preview || (height != 1080 && height != 528)) {
		http.Error(w, "Invalid renderer for this match.", http.StatusBadRequest)
		return
	}
	if preview && first != -123 {
		http.Error(w, "A full replay starts at frame −123.", 400)
		return
	}
	if e1 != nil || e2 != nil || first < -123 || last < first || last > 3000000 || (height != 528 && height != 720 && height != 1080) {
		http.Error(w, "Invalid start, end or resolution.", 400)
		return
	}
	st := status(c)
	for _, k := range []string{"dolphin", "iso", "ffmpeg", "output"} {
		if play && (k == "ffmpeg" || k == "output") {
			continue
		}
		if msg := st.Issues[k]; msg != "" {
			w.Header().Set("X-Studio-Setup", "1")
			http.Error(w, msg, 400)
			return
		}
	}
	work, e := os.MkdirTemp("", "MeleeStudio-*")
	if e != nil {
		fail(w, e)
		return
	}
	handed := false
	defer func() {
		if !handed {
			os.RemoveAll(work)
		}
	}()
	input := filepath.Join(work, "match.slp")
	if e = s.writeCaptureInput(w, r, input); e != nil {
		fail(w, e)
		return
	}
	s.mu.Lock()
	if s.closing || s.job != nil && s.job.State == "running" {
		s.mu.Unlock()
		http.Error(w, "Finish or cancel the current replay first.", 409)
		return
	}
	ctx, cancel := context.WithTimeout(context.Background(), 2*time.Hour)
	ctx = withPerformance(ctx, s.prefs)
	j := &captureJob{events: make(captureEvents, 1), ID: randomID(), State: "running", Message: "Preparing a private playback folder", cancel: cancel, preview: preview, ffmpeg: c.FFmpeg}
	if preview {
		j.live = &livePreview{events: j.events}
		j.Message = "Looking for a saved match…"
	}
	s.job = j
	id := j.ID
	s.mu.Unlock()
	report := func(msg string) { s.mu.Lock(); j.Message = msg; s.mu.Unlock() }
	started := time.Now()
	var encoding, saving time.Time
	progress := func(fraction float64) {
		if preview {
			s.mu.Lock()
			if fraction >= .74 && encoding.IsZero() {
				encoding = time.Now()
				j.CaptureMS = encoding.Sub(started).Milliseconds()
			}
			if fraction >= .98 && saving.IsZero() {
				saving = time.Now()
				j.EncodeMS = time.Since(encoding).Milliseconds()
			}
			j.Progress = max(j.Progress, min(1.0, fraction))
			s.mu.Unlock()
		}
	}
	req := DolphinRequest{shaders: &s.shaders, openGL: q.Get("renderer") == "ogl", live: j.live, Dolphin: c.Dolphin, ISO: c.ISO, Replay: input, WorkDir: work, StartFrame: first, EndFrame: last, Height: height, PlayOnly: play, Preview: preview}
	if !play && !preview {
		if end, err := strconv.Atoi(q.Get("last")); err == nil && end >= last && end <= 3000000 {
			req.MatchLast = end
		}
	}
	if preview {
		req.OnFrame = func(frame int) { progress(.04 + .69*float64(frame-first+1)/float64(last-first+1)) }
	}
	handed = true
	go func() {
		defer cancel()
		defer j.events.notify()
		// A verified cache hit needs neither Dolphin nor the shared render slot.
		// Keep Finder running while we check, including in other Studio windows.
		rec, cached := trySavedMatch(ctx, c, &req, report)
		var err error
		if !cached && ctx.Err() == nil {
			if err = s.preemptFinder(ctx, report); err == nil {
				release, gateErr := claimStudioJob(ctx, s.prefs, c.FFmpeg, id, report)
				if gateErr != nil {
					err = gateErr
				} else {
					// Recheck after taking the slot in case another window just finished.
					rec, cached, err = prepareMatch(ctx, c, req, report, progress)
				}
				release()
			}
		}
		if j.live != nil {
			j.live.clear()
		}
		// The UI can start the next match as soon as the job is done. Free this
		// match's AVI, WAV, replay and isolated runtime before publishing that state.
		os.RemoveAll(work)

		s.mu.Lock()
		defer s.mu.Unlock()
		if ctx.Err() != nil {
			j.State = "canceled"
			j.Message = "Playback stopped."
		} else if err != nil {
			j.State = "error"
			j.Message = err.Error()
		} else {
			j.State = "done"
			j.Message = "Finished"
			j.Frames = rec.Frames
			j.Note = rec.Warning
			j.Cached = cached
			j.Overlapped = rec.overlapped && !cached
			if !saving.IsZero() {
				j.SaveMS = time.Since(saving).Milliseconds()
			}
			j.HasAudio = rec.HasAudio
			j.Progress = 1
			if cached {
				j.Message = "Loaded saved match"
			}
			if rec.Output != "" {
				j.path = rec.Output
				j.Digest = rec.Digest
				j.Name = filepath.Base(rec.Output)
			}
		}
	}()
	reply(w, map[string]string{"job": id, "poll": "events"})
}
func detectHere() Settings {
	home, _ := os.UserHomeDir()
	cfg, _ := os.UserConfigDir()
	exe, _ := os.Executable()
	return detect(cfg, home, shellFolder(5, filepath.Join(home, "Documents")), shellFolder(14, filepath.Join(home, "Videos")), filepath.Dir(exe))
}
func main() {
	cfg, _ := os.UserConfigDir()
	// Leave room for the browser, Playback and FFmpeg on smaller PCs.
	// This is a GC target, never a hard allocation limit. Respect an
	// explicit Go runtime budget and leave large or unknown hosts alone.
	if _, configured := os.LookupEnv("GOMEMLIMIT"); !configured {
		if total, _ := physicalMemoryMB(); total > 0 && total <= 8192 {
			debug.SetMemoryLimit(384 << 20)
		}
	}
	prefs := filepath.Join(cfg, "Melee Studio", "paths.json")
	settings := loadSettings(prefs, detectHere())
	l, e := net.Listen("tcp4", "127.0.0.1:46231")
	if e != nil {
		l, e = net.Listen("tcp4", "127.0.0.1:0")
	}
	if e != nil {
		notifyProblem(e.Error())
		return
	}
	s := &server{host: l.Addr().String(), secret: randomID(), prefs: prefs, settings: settings, activity: time.Now(), exit: make(chan bool, 1)}
	exe, _ := os.Executable()
	s.updates = newUpdateManager(prefs, exe)
	defer s.updates.close()
	if runtime.GOOS == "windows" {
		s.updates.startup()
	}
	h := &http.Server{Handler: s, ReadHeaderTimeout: 12 * time.Second}
	go h.Serve(l)
	url := "http://" + s.host + "/#session=" + s.secret
	if e = startWindow(url); e != nil {
		notifyProblem(e.Error())
		return
	}
	ticker := time.NewTicker(30 * time.Second)
	defer ticker.Stop()
	for {
		select {
		case <-ticker.C:
			s.mu.Lock()
			idle := s.idleWindow(time.Now())
			if idle {
				s.closing = true
			}
			s.mu.Unlock()
			if !idle {
				continue
			}
		case <-s.exit:
		}
		s.mu.Lock()
		s.closing = true
		if s.auto != nil {
			s.auto.cancel()
		}
		if s.job != nil {
			s.job.cancel()
		}
		s.mu.Unlock()
		deadline := time.Now().Add(8 * time.Second)
		for time.Now().Before(deadline) {
			s.mu.Lock()
			done := (s.job == nil || s.job.State != "running") && (s.auto == nil || s.auto.State != "running")
			s.mu.Unlock()
			if done {
				break
			}
			time.Sleep(100 * time.Millisecond)
		}
		h.Close()
		return
	}
}
