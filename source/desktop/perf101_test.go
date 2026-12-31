package main

import (
	"context"
	"os"
	"os/exec"
	"path/filepath"
	"slices"
	"strconv"
	"testing"
)

func TestPerformance101Switches(t *testing.T) {
	s := &server{host: "localhost", secret: randomID(), prefs: filepath.Join(t.TempDir(), "paths.json")}
	get := func(q string) performanceState { return perfRequest(t, s, q, 200) }
	defaults := get("")
	if defaults.Profile != "balanced" || defaults.Height != 1080 || defaults.Superfast || defaults.Legacy || defaults.ParallelLimit != 1 {
		t.Fatalf("default changed: %+v", defaults)
	}
	for _, old := range []string{"balanced", "eco", "performance", "maximum"} {
		get("/set?profile=" + old)
		p := get("/set?profile=" + old + "&legacy=1")
		if !p.Legacy || p.Height != 1080 || p.Profile != old || p.Superfast || !get("").Legacy {
			t.Fatal("v10 option did not persist", p)
		}
		if get("/set?profile=" + old + "&legacy=0").Legacy {
			t.Fatal("v10 option remained enabled")
		}
	}
	original := get("/set?profile=classic")
	if !original.Legacy || original.Threads != 6 || original.Height != 1080 || original.SyncWorkers != 1 {
		t.Fatal("classic behavior changed", original)
	}
	quick := get("/set?profile=quick")
	scale, bitrate := playbackScale(quick.Height)
	if quick.Height != 528 || scale != 2 || bitrate != 10000 || quick.Threads != defaults.Threads ||
		quick.Superfast || quick.Legacy || quick.Custom != defaults.Custom || get("").Height != 528 {
		t.Fatal("unexpected Fast Dolphin settings", quick)
	}
	if balanced := get("/set?profile=balanced"); balanced.Height != 1080 || balanced.Custom != defaults.Custom {
		t.Fatal("return to default lost settings", balanced)
	}
	low := get("/set?profile=potato")
	if low.Height != 720 || low.SyncWorkers != 1 || low.ParallelLimit != 1 || low.Legacy || low.Threads > 2 {
		t.Fatal("unexpected low-resource settings", low)
	}
	own := get("/set?profile=custom")
	if own.Height != 1080 || own.Superfast || own.Legacy {
		t.Fatal("unexpected custom defaults", own)
	}
	for _, opt := range []string{"threads=1", "syncWorkers=1", "exports=2", "height=720", "superfast=1"} {
		get("/set?profile=custom&" + opt)
	}
	for _, opt := range []string{"threads=0", "threads=-1", "threads=" + strconv.Itoa(min(own.Cores, 32)+1), "syncWorkers=0", "syncWorkers=3", "exports=10", "height=360", "superfast=2", "height=bad", "height=720&height=1080", "other=1", "legacy=1", "threads=1&syncWorkers=4"} {
		perfRequest(t, s, "/set?profile=custom&"+opt, 400)
	}
	updated := get("")
	if defaults.CustomDefaults != defaults.Custom || updated.CustomDefaults != defaults.Custom {
		t.Fatal("custom menu defaults changed with user settings")
	}
	if !updated.Superfast || updated.Threads != 1 || updated.SyncWorkers != 1 || updated.Custom.Exports != 2 || updated.Height != 720 || !slices.Contains(updated.h264Args(), "superfast") {
		t.Fatal("custom options lost", updated)
	}
	p := get("/set?profile=balanced")
	if p.Superfast || p.Height != 1080 || p.Threads != defaults.Threads || p.Custom != updated.Custom {
		t.Fatal("custom leaked into balanced", p)
	}
	// A stale window cannot change another profile's settings.
	perfRequest(t, s, "/set?profile=custom&height=1080", 400)
	if get("/set?profile=custom").Custom != updated.Custom {
		t.Fatal("custom selection did not persist")
	}
	ctx := withPerformance(context.Background(), s.prefs)
	if err := savePerformance(performanceOptions(ctx).dir, "custom101.json", []byte(`{"height":144,"threads":99,"syncWorkers":25,"exports":9}`)); err != nil {
		t.Fatal(err)
	}
	if unsafe := get(""); unsafe.Custom != defaults.Custom {
		t.Fatal("unsafe stored options were trusted", unsafe)
	}
}

func TestPerformance101ResourceLimits(t *testing.T) {
	p := performanceState{Profile: "custom", Cores: 8, TotalMB: 16384, FreeMB: 6000, Custom: customPerformance{Height: 1080, Threads: 3, SyncWorkers: 4, Exports: 2}}
	for _, tc := range []struct {
		cores            int
		free             uint64
		workers, exports int
	}{{8, 6000, 4, 2}, {8, 4096, 2, 2}, {8, 2500, 2, 1}, {8, 900, 1, 1}, {4, 6000, 2, 1}, {1, 800, 1, 1}, {8, 6000, 4, 2}} {
		p.Cores, p.FreeMB = tc.cores, tc.free
		p.applyLimits()
		if p.SyncWorkers != tc.workers || p.ParallelLimit != tc.exports || p.Threads != min(3, tc.cores) {
			t.Fatal("unsafe concurrency", tc, p)
		}
	}
}

func TestPerformance101MigratesVerifiedEncoder(t *testing.T) {
	base := t.TempDir()
	path := func(version, contents string) string {
		exe := filepath.Join(base, version, "Support Files", "tools", "ffmpeg.exe")
		if err := os.MkdirAll(filepath.Dir(exe), 0700); err != nil {
			t.Fatal(err)
		}
		if e := os.WriteFile(exe, []byte(contents), 0600); e != nil {
			t.Fatal(e)
		}
		return exe
	}
	a, b, c := path("Studio 10", "same"), path("Studio 10.1", "same"), path("Studio 10.2", "diff")
	ctx := withPerformance(context.Background(), filepath.Join(base, "config", "paths.json"))
	dir := performanceOptions(ctx).dir
	if err := savePerformance(dir, "compatibility101", []byte("1")); err != nil {
		t.Fatal(err)
	}
	old := loadPerformance(ctx, a)
	for i, encoder := range encoders {
		old.Results = append(old.Results, encoderResult{Encoder: encoder, OK: i == 0, MS: 50, FPS: 10})
	}
	if e := old.saveResults(); e != nil {
		t.Fatal(e)
	}
	if !loadPerformance(ctx, a).Tested || loadPerformance(ctx, b).Tested {
		t.Fatal("legacy identity changed")
	}
	if err := savePerformance(dir, "compatibility101", []byte("0")); err != nil {
		t.Fatal(err)
	}
	if loadPerformance(ctx, c).Tested {
		t.Fatal("different binary's results migrated")
	}
	if moved := loadPerformance(ctx, b); !moved.Tested || !slices.Equal(moved.Results, old.Results) {
		t.Fatal("failed migration", moved)
	}
	if e := os.Remove(a); e != nil {
		t.Fatal(e)
	}
	if !loadPerformance(ctx, b).Tested || loadPerformance(ctx, c).Tested {
		t.Fatal("encoder identity not preserved across updates")
	}
	if !loadPerformance(ctx, path("Studio 10.3", "same")).Tested {
		t.Fatal("identical encoder lost its benchmark")
	}
}

func TestPerformance101SmallProbe(t *testing.T) {
	ff, e := exec.LookPath("ffmpeg")
	if e != nil {
		t.Skip("requires FFmpeg")
	}
	p := performanceState{Profile: "custom", Threads: 2, Height: 720, Superfast: true, Encoder: cpuEncoder}
	temp := t.TempDir()
	if r := p.testEncoder(context.Background(), ff, temp); !r.OK {
		t.Fatal(r)
	}
	got, e := captureInfo(filepath.Join(temp, cpuEncoder+".mp4"))
	if e != nil || got.Height != 720 || got.Width != 1280 || got.Frames != benchmarkFrames {
		t.Fatal(got, e)
	}
}
