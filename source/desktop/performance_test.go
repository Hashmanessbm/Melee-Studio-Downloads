package main

import (
	"context"
	"encoding/json"
	"errors"
	"net/http"
	"net/http/httptest"
	"os"
	"os/exec"
	"path/filepath"
	"runtime"
	"slices"
	"strings"
	"testing"
)

func perfRequest(t *testing.T, s *server, action string, status int) performanceState {
	t.Helper()
	r := httptest.NewRequest(http.MethodPost, "http://"+s.host+"/api/performance"+action, nil)
	r.Header.Set("X-Studio-Session", s.secret)
	w := httptest.NewRecorder()
	s.ServeHTTP(w, r)
	if w.Code != status {
		t.Fatalf("HTTP %d for %s: %s", w.Code, action, w.Body)
	}
	var p performanceState
	if status == 200 {
		if err := json.Unmarshal(w.Body.Bytes(), &p); err != nil {
			t.Fatal(err)
		}
		if strings.Contains(w.Body.String(), s.prefs) || strings.Contains(w.Body.String(), "Performance/") {
			t.Fatal("private cache path exposed")
		}
	}
	return p
}

func TestPerformanceProfiles(t *testing.T) {
	for _, size := range []int{1, 2, 4, 8, 12, 32, 96, 256} {
		last := 0
		for _, profile := range []string{"eco", "balanced", "performance", "maximum"} {
			n := profileThreads(profile, size)
			if n < 1 || n < last || n > size || n > 32 {
				t.Fatalf("%s gave %d workers on %d logical CPUs", profile, n, size)
			}
			last = n
		}
	}
	for _, tc := range []struct {
		profile     string
		cores       int
		total, free uint64
		want        int
	}{
		{"classic", 16, 32768, 8192, 1}, {"balanced", 16, 32768, 8192, 1}, {"eco", 16, 32768, 8192, 1},
		{"performance", 8, 12288, 3072, 2}, {"maximum", 8, 16384, 5120, 2},
		{"maximum", 8, 8192, 4096, 1}, {"maximum", 8, 16384, 3071, 1}, {"maximum", 8, 0, 0, 1}, {"maximum", 7, 32768, 8192, 1},
	} {
		p := performanceState{Profile: tc.profile, Cores: tc.cores, TotalMB: tc.total, FreeMB: tc.free}
		if p.parallelExports() != tc.want {
			t.Errorf("incorrect concurrency for %+v", tc)
		}
	}
	s := &server{host: "localhost", secret: randomID(), prefs: filepath.Join(t.TempDir(), "paths.json")}
	p := perfRequest(t, s, "", 200)
	if p.Profile != "balanced" || p.Cores != runtime.NumCPU() || p.Tested || p.Encoder != cpuEncoder || p.Results == nil {
		t.Fatalf("unexpected defaults %+v", p)
	}
	t.Logf("Logical CPUs %d, available %d of %d MiB", p.Cores, p.FreeMB, p.TotalMB)
	perfRequest(t, s, "/set?profile=..%2Fbad", 400)
	perfRequest(t, s, "/benchmark", 400)
	for _, profile := range []string{"maximum", "performance", "eco", "balanced", "classic"} {
		p := perfRequest(t, s, "/set?profile="+profile, 200)
		other := &server{host: "localhost", secret: randomID(), prefs: s.prefs}
		q := perfRequest(t, other, "", 200)
		if p.Profile != profile || q.Profile != profile || p.Threads != profileThreads(profile, runtime.NumCPU()) || p.Tested || q.Tested {
			t.Fatalf("profile mismatch %+v %+v", p, q)
		}
	}
	exe, err := os.Executable()
	if err != nil {
		t.Fatal(err)
	}
	s.settings.FFmpeg = exe
	perfRequest(t, s, "/benchmark", 400)
	ctx := withPerformance(context.Background(), s.prefs)
	p = capturePerformance(ctx, exe, func(msg string) { t.Fatalf("classic started a probe %s", msg) })
	if p.Threads != 6 || p.Encoder != cpuEncoder || !slices.Equal(p.filters(), []string{"-filter_complex_threads", "2", "-filter_threads", "2"}) {
		t.Fatalf("classic workers changed %+v", p)
	}
}

func TestPerformanceBenchmark1080p60(t *testing.T) {
	ff, err := exec.LookPath("ffmpeg")
	if err != nil {
		t.Skip("FFmpeg required")
	}
	s := &server{host: "localhost", secret: randomID(), prefs: filepath.Join(t.TempDir(), "paths.json"), settings: Settings{FFmpeg: ff}}
	ctx := withPerformance(context.Background(), s.prefs)
	initial := loadPerformance(ctx, ff)
	if initial.Tested {
		t.Fatal("unexpected test results before first encoding")
	}
	p := capturePerformance(ctx, ff, func(msg string) { t.Log(msg) })
	if !p.Tested || len(p.Results) != len(encoders) || !p.Results[0].OK {
		t.Fatalf("1080p60 CPU benchmark failed %+v", p)
	}
	best := 0.0
	for i, result := range p.Results {
		t.Logf("120 frames of 1080p60: %+v", result)
		if result.Encoder != encoders[i] || result.MS <= 0 || (result.OK && result.FPS <= 0) || (!result.OK && result.Error == "") {
			t.Fatalf("invalid benchmark result %+v", result)
		}
		if result.OK {
			best = max(best, result.FPS)
		}
	}
	if !slices.ContainsFunc(p.Results, func(r encoderResult) bool { return r.Encoder == p.Encoder && r.OK && r.FPS == best }) {
		t.Fatalf("slower encoder selected %+v", p)
	}
	q := capturePerformance(ctx, ff, func(msg string) { t.Fatalf("unexpected re-test: %s", msg) })
	if !slices.Equal(q.Results, p.Results) || p.Encoder != q.Encoder {
		t.Fatalf("cache mismatch %+v", q)
	}
	otherProfile := perfRequest(t, s, "/set?profile=eco", 200)
	if otherProfile.Tested {
		t.Fatal("reused results from another profile")
	}
	back := perfRequest(t, s, "/set?profile=balanced", 200)
	if !slices.Equal(back.Results, p.Results) {
		t.Fatal("profile results lost")
	}
	anotherExe, _ := os.Executable()
	if loadPerformance(ctx, anotherExe).Tested {
		t.Fatal("reused benchmark with a different executable")
	}
	canceled, cancel := context.WithCancel(ctx)
	cancel()
	if err := p.benchmark(canceled, ff, true); !errors.Is(err, context.Canceled) {
		t.Fatalf("cancellation lost: %v", err)
	}
	if !slices.Equal(loadPerformance(ctx, ff).Results, p.Results) {
		t.Fatal("canceled test overwrote complete test")
	}
	lock, err := tryVaultLock(filepath.Join(p.dir, "benchmark.lock"))
	if err != nil {
		t.Fatal(err)
	}
	defer lock.Close()
	if err := p.benchmark(ctx, ff, true); !errors.Is(err, errPerformanceBusy) {
		t.Fatalf("expected interprocess exclusion, got %v", err)
	}
}

func TestPerformanceCPUOutputValidation(t *testing.T) {
	ff, err := exec.LookPath("ffmpeg")
	if err != nil {
		t.Skip("FFmpeg required")
	}
	if _, err = exec.LookPath("ffprobe"); err != nil {
		t.Skip("ffprobe required to independently verify MP4")
	}
	temp := t.TempDir()
	ctx := context.Background()
	p := loadPerformance(ctx, ff)
	r := p.testEncoder(ctx, ff, temp)
	if !r.OK {
		t.Fatalf("CPU test: %+v", r)
	}
	verifyCaptureStream(t, filepath.Join(temp, cpuEncoder+".mp4"), benchmarkFrames, false)
	other := filepath.Join(temp, "not-h264.mp4")
	captureCommand(t, ff, "-v", "error", "-f", "lavfi", "-i", "testsrc2=size=160x120:rate=60", "-frames:v", "5", "-c:v", "mpeg4", "-video_track_timescale", "60000", other)
	if _, err := captureInfo(other); err == nil || !strings.Contains(err.Error(), "H.264") {
		t.Fatalf("wrong codec was accepted: %v", err)
	}
}

func TestPerformanceFailedHardwareFallback(t *testing.T) {
	if runtime.GOOS == "windows" {
		t.Skip("uses a POSIX shell to simulate an unavailable GPU")
	}
	r := makeCapture(t)
	t.Setenv("STUDIO_TEST_FFMPEG", r.FFmpeg)
	r.FFmpeg = filepath.Join(r.WorkDir, "fake-hardware")
	wrapper := "#!/bin/sh\nhw=0\nfor arg in \"$@\"; do [ \"$arg\" = h264_qsv ] && hw=1; done\n" +
		"if [ $hw -eq 1 ]; then echo partial > \"$arg\"; exit 1; fi\nexec \"$STUDIO_TEST_FFMPEG\" \"$@\"\n"
	if err := os.WriteFile(r.FFmpeg, []byte(wrapper), 0700); err != nil {
		t.Fatal(err)
	}
	ctx := withPerformance(context.Background(), filepath.Join(r.WorkDir, "paths.json"))
	p := loadPerformance(ctx, r.FFmpeg)
	p.Results = []encoderResult{
		{Encoder: cpuEncoder, OK: true, FPS: 60, MS: 2000},
		{Encoder: "h264_nvenc", Error: "no device"},
		{Encoder: "h264_qsv", OK: true, FPS: 120, MS: 1000},
		{Encoder: "h264_amf", Error: "no device"},
	}
	if err := p.saveResults(); err != nil {
		t.Fatal(err)
	}
	if q := loadPerformance(ctx, r.FFmpeg); q.Encoder != "h264_qsv" {
		t.Fatal("working hardware ignored")
	}
	result, err := processCapture(ctx, r, nil)
	if err != nil || !strings.Contains(result.Warning, "CPU") || result.Frames != 30 {
		t.Fatalf("CPU retry failed %+v %v", result, err)
	}
	verifyCaptureStream(t, r.Output, 30, true)
	q := loadPerformance(ctx, r.FFmpeg)
	if q.Encoder != cpuEncoder || q.Results[2].OK {
		t.Fatalf("broken hardware left enabled %+v", q)
	}
	q.Results[2].Encoder = "-bad"
	if err := q.saveResults(); err != nil {
		t.Fatal(err)
	}
	if loadPerformance(ctx, r.FFmpeg).Tested {
		t.Fatal("unrecognized codec name accepted")
	}
}
