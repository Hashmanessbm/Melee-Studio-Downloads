package main

import (
	"bytes"
	"context"
	"encoding/json"
	"net/http"
	"net/http/httptest"
	"os"
	"path/filepath"
	"runtime"
	"strings"
	"testing"
	"time"
)

func TestPreviewSettings(t *testing.T) {
	for _, preview := range []bool{false, true} {
		req := pbRequest(t)
		req.Preview = preview
		req.StartFrame = -123
		dir := t.TempDir()
		if _, err := writePlaybackJob(req, dir); err != nil {
			t.Fatal(err)
		}
		ini := pbRead(t, filepath.Join(dir, "User", "Config", "Dolphin.ini"))
		if strings.Contains(ini, "%!") {
			t.Fatal("invalid ini template", ini)
		}
		for _, value := range []string{"DumpFrames = True", "DumpAudio = True", "Volume = 0", "Backend = No audio output", "SlippiJukeboxEnabled = False", "SlippiJukeboxVolume = 0", "RenderToMain = True", "FrameSkip = 0"} {
			if !strings.Contains(ini, value) {
				t.Fatalf("%q missing in %s", value, ini)
			}
		}
		for _, value := range []string{"EmulationSpeed = 0.0", "PauseOnFocusLost = False", "ShowSeekbar = False"} {
			if strings.Contains(ini, value) != preview {
				t.Fatalf("%q incorrect in %s", value, ini)
			}
		}
	}
}

func TestPreviewCacheIdentity(t *testing.T) {
	req := pbRequest(t)
	tool := filepath.Join(t.TempDir(), "fake.exe")
	pbFile(t, tool, "test")
	folder := t.TempDir()
	key := func() string {
		c, e := makeCache(context.Background(), folder, req, tool)
		if e != nil {
			t.Fatal(e)
		}
		return c.Key
	}
	original := key()
	cfg := filepath.Join(filepath.Dir(req.Dolphin), "User", "Config", "Dolphin.ini")
	pbFile(t, cfg, "[Core]\nGFXBackend = OGL\n[General]\nLastFilename = any\n")
	if key() != original {
		t.Error("irrelevant playback preference invalidated cache")
	}
	pbFile(t, cfg, "[Core]\nGFXBackend = D3D\n")
	if key() == original {
		t.Error("renderer change did not invalidate cache")
	}
	pbFile(t, cfg, "[Core]\nGFXBackend = OGL\n")
	req.Replay = filepath.Join(t.TempDir(), "moved.slp")
	pbFile(t, req.Replay, "test")
	if key() != original {
		t.Fatal("copying the same replay invalidated cache")
	}
	req.Height = 720
	if key() == original {
		t.Fatal("resolution mismatch")
	}
	req.Height = 1080
	req.EndFrame++
	if key() == original {
		t.Fatal("trim mismatch")
	}
	req.EndFrame--
	for _, path := range []string{req.Replay, req.ISO, req.Dolphin, tool} {
		prior := key()
		old, err := os.Stat(path)
		if err != nil {
			t.Fatal(err)
		}
		b := []byte(pbRead(t, path))
		b[len(b)-1] ^= 1
		pbFile(t, path, string(b))
		if err = os.Chtimes(path, old.ModTime(), old.ModTime()); err != nil {
			t.Fatal(err)
		}
		if key() == prior {
			t.Fatal("failed to invalidate file with same length and timestamp", path)
		}
	}
}

// Run the native HTTP, private process, FFmpeg, checksum cache and audio copy
// path against small known test AVI/WAVs. This tests the orchestration, not
// emulation, and does not require game content or a user installation.
func TestPreviewServerReuseAndAudio(t *testing.T) {
	if runtime.GOOS == "windows" {
		t.Skip("synthetic process fixture needs sh")
	}
	src := makeCapture(t)
	x := pbRequest(t)
	t.Setenv("SOURCE_CHECK", src.WorkDir)
	t.Setenv("SOURCE_PART2", src.Videos[1])
	pbFile(t, x.Dolphin, pbRead(t, x.Dolphin)+`set -eu
grep -q 'Volume = 0' "$9/Config/Dolphin.ini"
printf x >> "$SOURCE_CHECK/launch-count"
cp "$SOURCE_CHECK/framedump0.avi" "$7/framedump0.avi"
cp "$SOURCE_CHECK/$SOURCE_PART2" "$7/framedump1.avi"
cp "$SOURCE_CHECK/dspdump.wav" "$7/dspdump.wav"
printf '[GAME_END_FRAME] -64\r\n[CURRENT_FRAME] -123\r\n[CURRENT_FRAME] -64\r\n[NO_GAME]\r\n'
`)
	// A sample event header recognized by the local transport.
	input := make([]byte, 32)
	input[0] = 123
	input[15] = 53
	s := &server{host: "127.0.0.1:46231", secret: randomID(), prefs: filepath.Join(t.TempDir(), "paths.json"), settings: Settings{Dolphin: x.Dolphin, ISO: x.ISO, Output: t.TempDir(), FFmpeg: src.FFmpeg}}
	post := func(name string, body []byte) *httptest.ResponseRecorder {
		req := httptest.NewRequest("POST", "http://"+s.host+"/api/"+name, bytes.NewReader(body))
		req.Header.Set("X-Studio-Session", s.secret)
		w := httptest.NewRecorder()
		s.ServeHTTP(w, req)
		return w
	}
	load := func() captureJob {
		start := post("start?mode=preview&start=-123&end=-64&height=720", input)
		var j captureJob
		if start.Code != 200 || json.Unmarshal(start.Body.Bytes(), &j) != nil || j.ID == "" {
			t.Fatalf("start: %d %s", start.Code, start.Body)
		}
		deadline := time.Now().Add(20 * time.Second)
		prev := 0.
		for time.Now().Before(deadline) {
			w := post("job?id="+j.ID, nil)
			if w.Code != 200 || json.Unmarshal(w.Body.Bytes(), &j) != nil {
				t.Fatalf("job: %d %s", w.Code, w.Body)
			}
			if j.Progress < prev || j.Progress > 1 {
				t.Fatalf("invalid progress %.2f -> %.2f", prev, j.Progress)
			}
			prev = j.Progress
			if j.State == "done" && j.Frames == 60 && j.Progress == 1 && j.HasAudio {
				return j
			}
			if j.State != "running" {
				t.Fatalf("job: %s", w.Body)
			}
			time.Sleep(10 * time.Millisecond)
		}
		t.Fatal("preview timed out")
		return j
	}
	if w := post("start?mode=preview&start=0&end=100&height=720", input); w.Code != 400 {
		t.Error("accepted partial preview")
	}
	first := load()
	if first.Cached || first.Name == "" {
		t.Fatalf("invalid first response %+v", first)
	}
	video := filepath.Join(s.settings.Output, "Sources", first.Name)
	verifyCaptureStream(t, video, 60, true)
	// Reopening a verified full match must not abandon a partially rendered pick.
	finder, cancel := context.WithCancel(t.Context())
	defer cancel()
	done := make(chan struct{})
	close(done)
	s.mu.Lock()
	s.auto = &backgroundTask{backgroundStatus: backgroundStatus{State: "running"}, cancel: cancel, done: done}
	s.mu.Unlock()
	second := load()
	if finder.Err() != nil {
		t.Fatal("opening the saved match preempted Finder")
	}
	s.mu.Lock()
	s.auto = nil
	s.mu.Unlock()
	if !second.Cached || first.Name != second.Name || pbRead(t, filepath.Join(src.WorkDir, "launch-count")) != "x" {
		t.Fatal("match was rendered again")
	}
	if w := post("preview-audio?id="+first.ID, nil); w.Code != http.StatusNotFound {
		t.Fatal("stale audio exposed")
	}
	w := post("preview-audio?id="+second.ID, nil)
	if w.Code != 200 || w.Header().Get("Content-Type") != "audio/mp4" {
		t.Fatal("audio extraction failed", w.Code)
	}
	file := filepath.Join(t.TempDir(), "track.m4a")
	pbFile(t, file, w.Body.String())
	stream := func(path string) []byte {
		return captureCommand(t, src.FFmpeg, "-v", "error", "-i", path, "-map", "0:a:0", "-c:a", "copy", "-f", "adts", "-")
	}
	if !bytes.Equal(stream(video), stream(file)) {
		t.Fatal("extracted AAC packets differ")
	}
	if w = post("source?id="+second.ID, nil); w.Code != 200 || w.Body.String() != pbRead(t, video) {
		t.Fatal("invalid source")
	}
	b := []byte(pbRead(t, video))
	b[len(b)-4] ^= 1
	pbFile(t, video, string(b))
	third := load()
	if third.Cached || third.Name == second.Name || pbRead(t, filepath.Join(src.WorkDir, "launch-count")) != "xx" {
		t.Fatal("tampered video reused")
	}
	if !bytes.Equal([]byte(pbRead(t, video)), b) {
		t.Fatal("overwrote modified file")
	}
}
