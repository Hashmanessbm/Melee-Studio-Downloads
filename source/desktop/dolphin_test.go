package main

import (
	"context"
	"encoding/json"
	"errors"
	"os"
	"path/filepath"
	"runtime"
	"slices"
	"strings"
	"testing"
	"time"
)

// No game data or emulator is bundled in these tests. Pass a real installation
// here for a read-only compatibility test of its command set and private copy.
func TestDolphinOfficialInstallation(t *testing.T) {
	path := os.Getenv("TEST_SLIPPI_PLAYBACK")
	if path == "" {
		t.Skip("TEST_SLIPPI_PLAYBACK is unset")
	}
	if err := validatePlayback(path); err != nil {
		t.Fatal(err)
	}
	dir := t.TempDir()
	if err := stagePlayback(context.Background(), path, dir); err != nil {
		t.Fatal(err)
	}
	exe := filepath.Join(dir, filepath.Base(path))
	if err := validatePlayback(exe); err != nil {
		t.Fatal(err)
	}
	if _, err := os.Stat(filepath.Join(dir, "slippi_rust_extensions.dll")); err != nil {
		t.Fatal(err)
	}
}

func pbFile(t *testing.T, path, data string) {
	t.Helper()
	if e := os.MkdirAll(filepath.Dir(path), 0700); e != nil {
		t.Fatal(e)
	}
	if e := os.WriteFile(path, []byte(data), 0700); e != nil {
		t.Fatal(e)
	}
}
func pbRead(t *testing.T, path string) string {
	t.Helper()
	b, e := os.ReadFile(path)
	if e != nil {
		t.Fatal(e)
	}
	return string(b)
}
func pbRequest(t *testing.T) DolphinRequest {
	t.Helper()
	dir := filepath.Join(t.TempDir(), "Home Folder – É")
	x := DolphinRequest{
		Dolphin: filepath.Join(dir, "Playback build", "Slippi Dolphin.exe"),
		ISO:     filepath.Join(dir, "My GAME.iso"), Replay: filepath.Join(dir, "Games", "L'été.slp"),
		WorkDir: filepath.Join(dir, "Work"), StartFrame: 207, EndFrame: 310, Height: 1080,
	}
	pbFile(t, x.ISO, "GALE01\000\002"+strings.Repeat("0", 32))
	pbFile(t, x.Replay, "test")
	install := filepath.Dir(x.Dolphin)
	pbFile(t, filepath.Join(install, "User", "Config", "Dolphin.ini"), "[Core]\nGFXBackend = OGL\n[General]\nDumpPath = private\n")
	pbFile(t, filepath.Join(install, "Sys", "GameSettings", "GALE01r2.ini"), "[Core]\n")
	pbFile(t, filepath.Join(install, "Dump", "framedump0.avi"), "leave me alone")
	pbFile(t, filepath.Join(install, "test.dll"), "required")
	pbFile(t, filepath.Join(install, "User", "account.txt"), "secret")
	pbFile(t, x.Dolphin, "#!/bin/sh\n# slippi-input hide-seekbar output-directory [CURRENT_FRAME] [NO_GAME]\n")
	return x
}
func TestDolphinDetect(t *testing.T) {
	x := pbRequest(t)
	if e := validatePlayback(x.Dolphin); e != nil {
		t.Fatal(e)
	}
	pbFile(t, x.Dolphin, "ordinary Dolphin or Slippi netplay: output-directory")
	if validatePlayback(x.Dolphin) == nil {
		t.Fatal("accepted netplay")
	}
	pbFile(t, x.Dolphin, strings.Repeat("p", 256*1024+26)+"slippi-input hide-seekbar output-directory [CURRENT_FRAME] [NO_GAME]")
	if e := validatePlayback(x.Dolphin); e != nil {
		t.Fatal("cross-buffer markers missed", e)
	}
}
func TestDolphinSettingsAndQueue(t *testing.T) {
	for _, play := range []bool{false, true} {
		x := pbRequest(t)
		x.PlayOnly = play
		x.StartFrame = -123
		dir := t.TempDir()
		args, e := writePlaybackJob(x, dir)
		if e != nil {
			t.Fatal(e)
		}
		arg := func(name string) string {
			j := slices.Index(args, name)
			if j < 0 || j >= len(args)-1 {
				t.Fatal("missing", name, args)
			}
			return args[j+1]
		}
		if arg("--exec") != x.ISO || arg("--video_backend") != "OGL" || arg("--user") != filepath.Join(dir, "User") || arg("--output-directory") != filepath.Join(dir, "Dump") {
			t.Fatal(args)
		}
		if !slices.Contains(args, "--cout") || slices.Contains(args, "--hide-seekbar") == play {
			t.Fatal(args)
		}
		var cfg struct {
			Mode  string
			Queue []struct {
				Path                 string
				StartFrame, EndFrame int
			}
		}
		if e = json.Unmarshal([]byte(pbRead(t, arg("--slippi-input"))), &cfg); e != nil {
			t.Fatal(e)
		}
		if cfg.Mode != "queue" || len(cfg.Queue) != 1 || cfg.Queue[0].Path != x.Replay {
			t.Fatal(cfg)
		}
		item := cfg.Queue[0]
		enabled := "True"
		if play {
			enabled = "False"
			if item.StartFrame != x.StartFrame || item.EndFrame != x.EndFrame {
				t.Fatal(item)
			}
		} else if item.StartFrame+1 != x.StartFrame || item.EndFrame <= x.EndFrame {
			t.Fatal(item)
		}
		ini := pbRead(t, filepath.Join(dir, "User", "Config", "Dolphin.ini"))
		if !strings.Contains(ini, "DumpFrames = "+enabled) || !strings.Contains(ini, "DumpAudio = "+enabled) || strings.Contains(ini, "private") {
			t.Fatal(ini)
		}
		gfx := pbRead(t, filepath.Join(dir, "User", "Config", "GFX.ini"))
		if !strings.Contains(gfx, "EFBScale = 5") || !strings.Contains(gfx, "InternalResolutionFrameDumps = True") {
			t.Fatal(gfx)
		}
		if !strings.Contains(pbRead(t, filepath.Join(dir, "User", "GameSettings", "GAL.ini")), "EFBScale = 5") {
			t.Fatal("missing override")
		}
	}
}
func TestManualCaptureLead(t *testing.T) {
	for _, tc := range []struct {
		start         int
		play, preview bool
		last, want    int
	}{
		{-123, false, false, 0, 0}, {-120, false, false, 0, 2},
		{140, false, false, 0, 60}, {140, true, false, 0, 0}, {400, false, true, 0, 0},
		// Bounded Finder cuts use the same lead in both capture modes.
		{7204, false, false, 7825, 360}, {400, false, true, 12000, 360},
		{0, false, false, 900, 122}, {-123, false, true, 900, 0},
		{400, true, false, 900, 0},
	} {
		req := DolphinRequest{StartFrame: tc.start, EndFrame: tc.start + 119, PlayOnly: tc.play, Preview: tc.preview, MatchLast: tc.last}
		if got := req.captureLead(); got != tc.want {
			t.Fatalf("lead %d, want %d", got, tc.want)
		}
		stage := t.TempDir()
		if _, err := writePlaybackJob(req, stage); err != nil {
			t.Fatal(err)
		}
		var job struct {
			Queue []struct{ StartFrame, EndFrame int }
		}
		if err := json.Unmarshal([]byte(pbRead(t, filepath.Join(stage, "queue.json"))), &job); err != nil {
			t.Fatal(err)
		}
		start, end := req.StartFrame, req.EndFrame
		if !tc.play {
			start -= 1 + tc.want
			end += 4
		}
		if len(job.Queue) != 1 || job.Queue[0].StartFrame != start || job.Queue[0].EndFrame != end {
			t.Fatal(job)
		}
	}
}

func TestDolphinSimulatedCapture(t *testing.T) {
	if runtime.GOOS == "windows" {
		t.Skip("synthetic process fixture needs sh")
	}
	for _, play := range []bool{false, true} {
		x := pbRequest(t)
		x.PlayOnly = play
		// Exercise Go's argument handling, child directory, separated config,
		// mixed CRLF telemetry, local capture discovery, and finalization.
		pbFile(t, x.Dolphin, pbRead(t, x.Dolphin)+`set -e
test -f test.dll
test -f Sys/GameSettings/GALE01r2.ini
test ! -e User/account.txt
test ! -e Dump/framedump0.avi
test "$1" = --exec
test -f "$2"
test "$3" = --batch
test "$4" = --slippi-input
test -f "$5"
test "$6" = --output-directory
test "$8" = --user
test -f "$9/Config/Dolphin.ini"
if grep -q 'DumpFrames = True' "$9/Config/Dolphin.ini"; then
 printf test > "$7/framedump1.avi"
 printf test > "$7/framedump0.avi"
 printf '%050d' 0 > "$7/dspdump.wav"
fi
printf '[GAME_END_FRAME] 4200\r\n[CURRENT_FRAME] 206\r\n'
printf '[CURRENT_'
printf 'FRAME] 312\r\n[NO_GAME]\r\n'
`)
		out, e := runDolphin(context.Background(), x, nil)
		if e != nil {
			t.Fatal(e)
		}
		if out.FirstFrame != 206 || out.LastFrame != 312 || out.TrimStart != x.captureLead() || out.TrimEnd-out.TrimStart != 104 {
			t.Fatal(out)
		}
		if play {
			entries, _ := os.ReadDir(x.WorkDir)
			if len(out.Videos) > 0 || out.Audio != "" || len(entries) != 0 {
				t.Fatal("playback wrote capture", out)
			}
		} else {
			if len(out.Videos) != 2 || filepath.Base(out.Videos[0]) != "framedump0.avi" || filepath.Base(out.Audio) != "dspdump.wav" {
				t.Fatal(out)
			}
			if !strings.HasPrefix(out.Videos[0], x.WorkDir+string(os.PathSeparator)) {
				t.Fatal("stale output", out)
			}
		}
		if pbRead(t, filepath.Join(filepath.Dir(x.Dolphin), "Dump", "framedump0.avi")) != "leave me alone" {
			t.Fatal("original files touched")
		}
	}
}
func TestDolphinCancelAndShortCapture(t *testing.T) {
	if runtime.GOOS == "windows" {
		t.Skip("synthetic process fixture needs sh")
	}
	x := pbRequest(t)
	body := pbRead(t, x.Dolphin) + "echo '[GAME_END_FRAME] 4200'\necho '[CURRENT_FRAME] 206'\n"
	pbFile(t, x.Dolphin, body)
	if _, e := runDolphin(context.Background(), x, nil); e == nil || !strings.Contains(e.Error(), "ended at frame") {
		t.Fatal(e)
	}
	pbFile(t, x.Dolphin, body+"exec sleep 30\n")
	ctx, cancel := context.WithTimeout(context.Background(), 3*time.Second)
	defer cancel()
	_, err := runDolphin(ctx, x, func(s string) {
		if strings.HasPrefix(s, "Recording frame") {
			cancel()
		}
	})
	if !errors.Is(err, context.Canceled) {
		t.Fatal(err)
	}
	entries, _ := os.ReadDir(x.WorkDir)
	if len(entries) != 0 {
		t.Fatal("private job not cleaned up", entries)
	}
}
func TestDolphinPartOrderAndAudio(t *testing.T) {
	dir := t.TempDir()
	for _, j := range []string{"1", "2", "3", "4", "5", "10", "0", "6", "7", "8", "9"} {
		pbFile(t, filepath.Join(dir, "Dump", "framedump"+j+".avi"), "frame")
	}
	pbFile(t, filepath.Join(dir, "User", "Dump", "Audio", "dtkdump.wav"), strings.Repeat("0", 90))
	parts, a, e := playbackDumps(dir)
	if e != nil || len(parts) != 11 || a != "" || filepath.Base(parts[10]) != "framedump10.avi" {
		t.Fatal(parts, a, e)
	}
	if e = os.Remove(parts[3]); e != nil {
		t.Fatal(e)
	}
	if _, _, e = playbackDumps(dir); e == nil {
		t.Fatal("accepted missing part")
	}
}

// The Playback build remains open after its queue drains. Ensure a process
// which finalizes its dump only on a close request is given that opportunity.
func TestDolphinQueueDrainsAndCloses(t *testing.T) {
	if runtime.GOOS == "windows" {
		t.Skip("synthetic process fixture needs sh")
	}
	x := pbRequest(t)
	pbFile(t, x.Dolphin, pbRead(t, x.Dolphin)+`set -e
trap 'printf finished > "$7/framedump0.avi"; exit 0' INT
echo '[GAME_END_FRAME] 12345'
echo '[CURRENT_FRAME] 206'
echo '[CURRENT_FRAME] 311'
echo '[NO_GAME]'
while true; do sleep 0.025; done
`)
	ctx, cancel := context.WithTimeout(context.Background(), 4*time.Second)
	defer cancel()
	out, e := runDolphin(ctx, x, nil)
	if e != nil {
		t.Fatal(e)
	}
	if len(out.Videos) != 1 || pbRead(t, out.Videos[0]) != "finished" {
		t.Fatal(out)
	}
}
