package main

import (
	"bytes"
	"encoding/json"
	"net/http"
	"net/http/httptest"
	"os"
	"path/filepath"
	"strings"
	"testing"
)

func TestLocalSession(t *testing.T) {
	s := &server{host: "127.0.0.1:46231", secret: randomID()}
	for _, tc := range []struct {
		verb, route, host, origin, key string
		code                           int
	}{
		{"GET", "/", s.host, "", "", 200},
		{"GET", "/api/ping", s.host, "", s.secret, 403},
		{"POST", "/api/ping", s.host, "", "", 403},
		{"POST", "/api/ping", "other.invalid", "", s.secret, 403},
		{"POST", "/api/ping", s.host, "http://other.invalid", s.secret, 403},
		{"POST", "/api/ping", s.host, "http://" + s.host, s.secret, 200},
		{"POST", "/api/slp?key=unknown", s.host, "", s.secret, 404},
		{"POST", "/api/start?start=65&end=23&height=1080", s.host, "", s.secret, 400},
	} {
		r := httptest.NewRequest(tc.verb, "http://"+tc.host+tc.route, nil)
		r.Header.Set("X-Studio-Session", tc.key)
		r.Header.Set("Origin", tc.origin)
		w := httptest.NewRecorder()
		s.ServeHTTP(w, r)
		if w.Code != tc.code {
			t.Errorf("%s %s returned %d instead of %d", tc.verb, tc.route, w.Code, tc.code)
		}
		if bytes.Contains(w.Body.Bytes(), []byte(s.secret)) {
			t.Fatal("leaked session")
		}
	}
}
func TestLauncherPaths(t *testing.T) {
	tmp := t.TempDir()
	root := filepath.Join(tmp, "Slippi Launcher")
	game := filepath.Join(tmp, "Games", "Melee", "game.iso")
	playback := filepath.Join(root, "playback", "Slippi Dolphin.exe")
	replays := filepath.Join(tmp, "My Replays")
	exe := filepath.Join(tmp, "Studio")
	ffmpeg := filepath.Join(exe, "tools", "ffmpeg.exe")
	settings, _ := json.Marshal(map[string]any{"settings": launcherSettings{ISO: game, Replays: replays}})
	pbFile(t, filepath.Join(root, "Settings"), string(settings))
	pbFile(t, game, "GALE01\x00\x02"+strings.Repeat("x", 32))
	pbFile(t, playback, "slippi-input hide-seekbar output-directory [CURRENT_FRAME] [NO_GAME]")
	pbFile(t, filepath.Join(filepath.Dir(playback), "Sys", "GameSettings", "GALE01r2.ini"), "")
	pbFile(t, filepath.Join(replays, "2026", "match.slp"), "slp")
	pbFile(t, ffmpeg, "tool")
	c := detect(tmp, tmp, tmp, tmp, exe)
	if c.ISO != game || c.Dolphin != playback || c.Replay != replays || c.FFmpeg != ffmpeg || !status(c).Ready {
		t.Fatalf("failed settings: %+v", status(c))
	}
	prefs := filepath.Join(tmp, "Studio", "paths.json")
	if err := writeSettings(prefs, c); err != nil {
		t.Fatal(err)
	}
	if loadSettings(prefs, Settings{}) != c {
		t.Fatal("preferences did not roundtrip")
	}
	pbFile(t, game, "GALE01\x00\x01"+strings.Repeat("x", 32))
	if isGame(game) == nil || status(c).Ready {
		t.Fatal("wrong revision accepted")
	}
}
func TestFolderScan(t *testing.T) {
	root := t.TempDir()
	for _, f := range []string{"test.sLp", "nested/another.slp", "other.iso", "ignore.slp.mp4"} {
		pbFile(t, filepath.Join(root, f), f)
	}
	s := &server{}
	w := httptest.NewRecorder()
	s.settings = Settings{Replay: root}
	s.scan(t.Context(), w, s.settings)
	if len(s.scans) != 2 || w.Code != http.StatusOK || strings.Contains(w.Body.String(), root) {
		t.Fatal(w.Body.String())
	}
	for _, p := range s.scans {
		if !strings.EqualFold(filepath.Ext(p), ".slp") {
			t.Fatal(p)
		}
	}
}
func TestSaveSeparateFiles(t *testing.T) {
	d := t.TempDir()
	if _, err := saveVideo(d, "bad.mp4", strings.NewReader("not a video")); err == nil {
		t.Fatal("invalid header accepted")
	}
	data := "0000ftypisom" + strings.Repeat("a", 256)
	names := map[string]bool{}
	for i := 0; i < 3; i++ {
		name, err := saveVideo(d, "../Holiday / Clip 1.mp4", strings.NewReader(data))
		if err != nil || filepath.Base(name) != name || !strings.HasSuffix(name, ".mp4") || names[name] {
			t.Fatalf("%q, %v", name, err)
		}
		if b, err := os.ReadFile(filepath.Join(d, name)); err != nil || string(b) != data {
			t.Fatal("export changed")
		}
		names[name] = true
	}
}
