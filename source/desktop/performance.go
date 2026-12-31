package main

import (
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"math"
	"net/http"
	"os"
	"path/filepath"
	"slices"
	"strconv"
	"time"
)

const (
	cpuEncoder      = "libx264"
	benchmarkFrames = 120
)

var encoders = [...]string{cpuEncoder, "h264_nvenc", "h264_qsv", "h264_amf"}

type encoderResult struct {
	Encoder string  `json:"encoder"`
	OK      bool    `json:"ok"`
	FPS     float64 `json:"fps"`
	MS      int64   `json:"ms"`
	Error   string  `json:"error,omitempty"`
}

type performanceState struct {
	Profile               string            `json:"profile"`
	Cores                 int               `json:"cores"`   // Logical processors available to this process.
	Threads               int               `json:"threads"` // x264 workers. Decoder and scale pools are smaller.
	TotalMB               uint64            `json:"totalMB"`
	FreeMB                uint64            `json:"freeMB"`
	ParallelLimit         int               `json:"parallelLimit"`
	Encoder               string            `json:"encoder"`
	Tested                bool              `json:"tested"`
	Results               []encoderResult   `json:"results"`
	Legacy                bool              `json:"legacy"`
	Height                int               `json:"height"`
	Superfast             bool              `json:"superfast"`
	SyncWorkers           int               `json:"syncWorkers"`
	Custom                customPerformance `json:"custom"`
	CustomDefaults        customPerformance `json:"customDefaults"`
	dir, key, resultsFile string
}

type benchmarkRecord struct {
	Key     string
	Results []encoderResult
}

func profileThreads(profile string, n int) int {
	switch profile {
	case "classic":
		return 6
	case "potato":
		return min(2, (n+3)/4)
	case "eco":
		return min(4, (n+3)/4)
	case "balanced", "custom", "quick":
		return min(16, (2*n+2)/3)
	case "performance":
		return min(24, (7*n+7)/8)
	case "maximum":
		return min(32, n)
	default:
		return 0
	}
}

// Keep these arguments identical for a real capture and for the local probe.
// QSV and AMF receive 8-bit NV12 frames. All four outputs are H.264 4:2:0.
func (p performanceState) pixelFormat() string {
	if p.Encoder == "h264_qsv" || p.Encoder == "h264_amf" {
		return "nv12"
	}
	return "yuv420p"
}

func (p performanceState) filters() []string {
	n := strconv.Itoa(min(8, (p.Threads+1)/2))
	if p.Profile == "classic" {
		n = "2"
	}
	return []string{"-filter_complex_threads", n, "-filter_threads", n}
}

func (p performanceState) h264Args() []string {
	a := []string{"-an", "-sn", "-dn", "-map_metadata", "-1", "-r:v", "60", "-fps_mode:v", "cfr", "-enc_time_base:v", "1:60"}
	switch p.Encoder {
	case "h264_nvenc":
		// Use the long-standing preset and constant QP options so older
		// NVENC cards can be tried without requiring lookahead or multipass.
		a = append(a, "-c:v", p.Encoder, "-preset", "medium", "-rc", "constqp", "-qp", "16")
	case "h264_qsv":
		a = append(a, "-c:v", p.Encoder, "-preset", "fast", "-global_quality", "16")
	case "h264_amf":
		a = append(a, "-c:v", p.Encoder, "-quality", "balanced", "-rc", "cqp", "-qp_i", "15", "-qp_p", "17", "-qp_b", "19")
	default:
		preset := "veryfast"
		if p.Superfast {
			preset = "superfast"
		}
		a = append(a, "-c:v", cpuEncoder, "-preset", preset, "-crf", "15", "-threads", strconv.Itoa(p.Threads))
	}
	return append(a, "-g", "30", "-pix_fmt", p.pixelFormat(), "-video_track_timescale", "60000")
}

func (p performanceState) parallelExports() int {
	if p.Cores >= 8 && p.TotalMB >= 12*1024 && p.FreeMB >= 3*1024 && (p.Profile == "performance" || p.Profile == "maximum" || p.Profile == "custom" && p.Custom.Exports == 2) {
		return 2
	}
	return 1
}

type performanceKey struct{}

func withPerformance(ctx context.Context, prefs string) context.Context {
	if prefs == "" {
		return ctx
	}
	return context.WithValue(ctx, performanceKey{}, filepath.Join(filepath.Dir(prefs), "Performance"))
}

// The profile is separate from each test, so a completed benchmark cannot
// undo a settings change from another window or replace the saved paths.
func savePerformance(dir, filename string, data []byte) error {
	if err := os.MkdirAll(dir, 0700); err != nil {
		return err
	}
	f, err := os.CreateTemp(dir, "perf-*.tmp")
	if err != nil {
		return err
	}
	defer os.Remove(f.Name())
	_, err = f.Write(data)
	if e := f.Close(); err == nil {
		err = e
	}
	if err != nil {
		return err
	}
	return os.Rename(f.Name(), filepath.Join(dir, filename))
}

func loadPerformance(ctx context.Context, exe string) performanceState {
	p := performanceOptions(ctx)
	if p.dir == "" || exe == "" {
		return p
	}
	fi, err := os.Stat(exe)
	if err != nil || !fi.Mode().IsRegular() {
		return p
	}
	host, _ := os.Hostname()
	prefix := fmt.Sprintf("v1|%s|%d|%d|", host, p.Cores, p.Threads)
	p.key = fmt.Sprintf("%s%s|%d|%d", prefix, exe, fi.Size(), fi.ModTime().UnixNano())
	p.resultsFile = p.Profile + ".json"
	identity := ""
	if !p.Legacy {
		identity = bundledEncoderIdentity(ctx, exe)
	}
	if identity != "" || p.Superfast || p.Height != 1080 {
		// The verified bundle can move between version folders. Other
		// encoders still depend on their exact installed location and mtime.
		if identity != "" {
			p.key = prefix + identity
		}
		p.key = fmt.Sprintf("%s|%d|%t", p.key, p.Height, p.Superfast)
		p.resultsFile = p.Profile + "-101.json"
	}
	p.loadResults()
	if !p.Tested && identity != "" && p.Height == 1080 && !p.Superfast && v10Profile(p.Profile) {
		// An existing newer record belongs to another encoder or setup.
		// Never use stale timings in place of a fresh test for a changed PC.
		if _, e := os.Lstat(filepath.Join(p.dir, p.resultsFile)); !os.IsNotExist(e) {
			return p
		}
		// Keep the old file intact for users who reopen their v10 copy.
		var previous benchmarkRecord
		data, e := os.ReadFile(filepath.Join(p.dir, p.Profile+".json"))
		if e == nil && json.Unmarshal(data, &previous) == nil && matchesLegacyEncoderKey(ctx, previous.Key, prefix, identity) && ctx.Err() == nil {
			p.acceptResults(previous)
			if p.Tested {
				// Don't overwrite a concurrent benchmark with older timings.
				if lock, e := tryVaultLock(filepath.Join(p.dir, "benchmark.lock")); e == nil {
					defer lock.Close()
					if _, err := os.Lstat(filepath.Join(p.dir, p.resultsFile)); os.IsNotExist(err) {
						_ = p.saveResults()
					}
				}
			}
		}
	}
	return p
}

func (p *performanceState) loadResults() {
	var record benchmarkRecord
	b, err := os.ReadFile(filepath.Join(p.dir, p.resultsFile))
	if err != nil || json.Unmarshal(b, &record) != nil || record.Key != p.key {
		return
	}
	p.acceptResults(record)
}

func (p *performanceState) acceptResults(record benchmarkRecord) {
	if len(record.Results) != len(encoders) {
		return
	}
	// Only accept the known encoder list. Never use a codec name from disk
	// as an FFmpeg argument without validation.
	for i, result := range record.Results {
		if result.Encoder != encoders[i] || (result.OK && (result.MS < 1 || result.FPS <= 0)) {
			return
		}
	}
	p.Results = record.Results
	p.selectFastest()
}

func (p *performanceState) selectFastest() {
	p.Tested = len(p.Results) == len(encoders)
	p.Encoder = cpuEncoder
	if p.Profile == "classic" {
		return
	}
	best := 0.0
	for _, result := range p.Results {
		if result.OK && result.FPS > best {
			p.Encoder, best = result.Encoder, result.FPS
		}
	}
}

func (p performanceState) saveResults() error {
	b, err := json.Marshal(benchmarkRecord{p.key, p.Results})
	if err != nil {
		return err
	}
	return savePerformance(p.dir, p.resultsFile, b)
}

func (p performanceState) testEncoder(ctx context.Context, exe, temp string) encoderResult {
	out := filepath.Join(temp, p.Encoder+".mp4")
	width, height := 1920, 1080
	if p.Height == 528 {
		width, height = 642, 528
	} else if p.Height == 720 {
		width, height = 1280, 720
	}
	args := append(p.filters(), "-f", "lavfi", "-i", fmt.Sprintf("testsrc2=size=%dx%d:rate=60", width, height), "-frames:v", strconv.Itoa(benchmarkFrames), "-vf", "format="+p.pixelFormat())
	args = append(args, p.h264Args()...)
	args = append(args, "-movflags", "+faststart", out)
	ctx, cancel := context.WithTimeout(ctx, 15*time.Second)
	defer cancel()
	start := time.Now()
	err := runCaptureFFmpeg(ctx, exe, temp, args, "video", nil)
	elapsed := time.Since(start)
	r := encoderResult{Encoder: p.Encoder, MS: max(1, elapsed.Milliseconds())}
	if err != nil {
		r.Error = "Encoder unavailable in FFmpeg or on this device."
		if ctx.Err() != nil {
			r.Error = "Encoder test timed out."
		}
		return r
	}
	info, err := captureInfo(out)
	if err != nil || info.Frames != benchmarkFrames || info.Width != width || info.Height != height {
		r.Error = fmt.Sprintf("Invalid %dp60 H.264 output.", height)
		return r
	}
	r.OK = true
	r.FPS = math.Round(10*benchmarkFrames/elapsed.Seconds()) / 10
	return r
}

var errPerformanceBusy = errors.New("An encoder test is already running. Try again when it finishes.")

func (p *performanceState) benchmark(ctx context.Context, exe string, force bool) error {
	if p.key == "" {
		return errors.New("Select FFmpeg in Capture setup before testing encoders.")
	}
	if err := os.MkdirAll(p.dir, 0700); err != nil {
		return err
	}
	lock, err := tryVaultLock(filepath.Join(p.dir, "benchmark.lock"))
	if errors.Is(err, errVaultBusy) {
		return errPerformanceBusy
	}
	if err != nil {
		return err
	}
	defer lock.Close()
	if !force {
		p.loadResults()
		if p.Tested {
			return nil
		}
	}
	temp, err := os.MkdirTemp("", "MeleeStudio-encoders-")
	if err != nil {
		return err
	}
	defer os.RemoveAll(temp)
	var results []encoderResult
	for _, encoder := range encoders {
		if err := ctx.Err(); err != nil {
			return err
		}
		probe := *p
		probe.Encoder = encoder
		results = append(results, probe.testEncoder(ctx, exe, temp))
	}
	if err := ctx.Err(); err != nil {
		return err
	}
	if !slices.ContainsFunc(results, func(r encoderResult) bool { return r.OK }) {
		return fmt.Errorf("No encoder produced a valid %dp60 H.264 video. Check FFmpeg and the available space on your temporary drive.", p.Height)
	}
	p.Results = results
	p.selectFastest()
	return p.saveResults()
}

// A driver or hardware session may disappear after a successful test. Avoid
// retrying the failing encoder on every replay. A manual test can re-enable it.
func (p performanceState) failedEncoder() {
	lock, err := tryVaultLock(filepath.Join(p.dir, "benchmark.lock"))
	if err != nil {
		return
	}
	defer lock.Close()
	bad, previous := p.Encoder, p.Results
	p.Results = nil
	p.loadResults()
	// A fresh manual test or an FFmpeg change in another window takes
	// precedence over this capture's older observations.
	if !slices.Equal(p.Results, previous) {
		return
	}
	for i := range p.Results {
		if p.Results[i].Encoder == bad {
			p.Results[i].OK = false
			p.Results[i].Error = "Capture failed. Run the encoder test again to retry."
		}
	}
	_ = p.saveResults()
}

func capturePerformance(ctx context.Context, exe string, report func(string)) performanceState {
	p := loadPerformance(ctx, exe)
	if p.Profile != "classic" && !p.Tested && p.key != "" {
		report(fmt.Sprintf("Testing local H.264 encoders at %dp60…", p.Height))
		if err := p.benchmark(ctx, exe, false); err != nil && ctx.Err() == nil {
			report("Encoder test unavailable. Using CPU for this capture.")
			p.Encoder = cpuEncoder
		}
	}
	return p
}

func (s *server) performance(w http.ResponseWriter, r *http.Request, c Settings) {
	ctx := withPerformance(r.Context(), s.prefs)
	p := loadPerformance(ctx, c.FFmpeg)
	switch r.URL.Path {
	case "/api/performance":
	case "/api/performance/set":
		if err := p.setOptions(r.URL.Query()); err != nil {
			fail(w, err)
			return
		}
		p = loadPerformance(ctx, c.FFmpeg)
	case "/api/performance/benchmark":
		if p.Profile == "classic" {
			fail(w, errors.New("Classic uses the original CPU encoder. Choose a different mode to test encoders."))
			return
		}
		if !p.Legacy && p.key != "" {
			release, gateErr := claimStudioJob(ctx, s.prefs, c.FFmpeg, randomID(), nil)
			if gateErr != nil {
				fail(w, gateErr)
				return
			}
			defer release()
		}
		if err := p.benchmark(ctx, c.FFmpeg, true); err != nil {
			fail(w, err)
			return
		}
	default:
		http.NotFound(w, r)
		return
	}
	reply(w, p)
}
