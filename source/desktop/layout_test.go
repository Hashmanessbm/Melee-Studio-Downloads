package main

import (
	"path/filepath"
	"testing"
)

func TestSharedEncoderLayout(t *testing.T) {
	tmp := t.TempDir()
	root := filepath.Join(tmp, "Melee Studio v6")
	encoder := filepath.Join(root, "Support Files", "tools", "ffmpeg.exe")
	pbFile(t, encoder, "encoder")
	pbFile(t, filepath.Join(root, "Melee Studio.exe"), "launcher")
	for _, sub := range []string{"", "Standalone Apps", "standalone apps"} {
		dir := filepath.Join(root, sub)
		pbFile(t, filepath.Join(dir, "tools", "ffmpeg.exe"), "old encoder")
		if got := detect(tmp, tmp, tmp, tmp, dir).FFmpeg; got != encoder {
			t.Errorf("detected %q from %q, want %q", got, dir, encoder)
		}
	}
	if got := bundledFFmpeg(filepath.Join(root, "Unrelated")); got != "" {
		t.Fatalf("unrelated app resolved a parent encoder %q", got)
	}
}

func TestLegacyEncoderLayout(t *testing.T) {
	root := t.TempDir()
	dir := filepath.Join(root, "Standalone Apps")
	pbFile(t, filepath.Join(root, "Support Files", "tools", "ffmpeg.exe"), "outside")
	if got := bundledFFmpeg(dir); got != "" {
		t.Fatalf("looked outside a folder without the suite launcher: %q", got)
	}
	for _, sub := range []string{"", "tools"} {
		legacy := filepath.Join(dir, sub, "ffmpeg.exe")
		pbFile(t, legacy, "local")
		if got := bundledFFmpeg(dir); got != legacy {
			t.Errorf("detected %q, want %q", got, legacy)
		}
	}
}

func TestSharedEncoderPreferences(t *testing.T) {
	root := t.TempDir()
	prefs := filepath.Join(root, "paths.json")
	current := filepath.Join(root, "Support Files", "tools", "ffmpeg.exe")
	pbFile(t, current, "bundled")
	defaults := Settings{FFmpeg: bundledFFmpeg(root)}
	for _, custom := range []bool{false, true} {
		saved := filepath.Join(root, "old", "tools", "ffmpeg.exe")
		want := current
		if custom {
			saved = filepath.Join(root, "custom", "ffmpeg.exe")
			want = saved
		}
		pbFile(t, saved, "configured")
		cfg := Settings{FFmpeg: saved, ISO: "disc.iso", Replay: "replays", Output: "videos", Dolphin: "playback.exe"}
		if err := writeSettings(prefs, cfg); err != nil {
			t.Fatal(err)
		}
		cfg.FFmpeg = want
		if got := loadSettings(prefs, defaults); got != cfg {
			t.Errorf("reloaded %+v, want %+v", got, cfg)
		}
	}
}
