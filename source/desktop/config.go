package main

import (
	"bytes"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"os"
	"path/filepath"
	"runtime"
	"strings"
)

type Settings struct {
	Dolphin string `json:"dolphin"`
	ISO     string `json:"iso"`
	FFmpeg  string `json:"ffmpeg"`
	Replay  string `json:"replay"`
	Output  string `json:"output"`
}
type Status struct {
	Paths  Settings          `json:"paths"`
	Issues map[string]string `json:"issues"`
	Ready  bool              `json:"ready"`
}

func regular(p string) bool   { fi, e := os.Stat(p); return e == nil && fi.Mode().IsRegular() }
func directory(p string) bool { fi, e := os.Stat(p); return e == nil && fi.IsDir() }
func firstFile(p ...string) string {
	for _, path := range p {
		if filepath.IsAbs(path) && regular(path) {
			return path
		}
	}
	return ""
}
func firstFolder(p ...string) string {
	for _, path := range p {
		if filepath.IsAbs(path) && directory(path) {
			return path
		}
	}
	return ""
}
func isGame(p string) error {
	if p == "" {
		return errors.New("Choose your own NTSC 1.02 Melee disc image.")
	}
	f, err := os.Open(p)
	if err != nil {
		return errors.New("The configured game file is unavailable.")
	}
	defer f.Close()
	h := make([]byte, 32)
	if _, e := io.ReadFull(f, h); e != nil {
		return errors.New("Could not read the game image header.")
	}
	switch strings.ToLower(filepath.Ext(p)) {
	case ".iso", ".gcm":
		if string(h[:6]) != "GALE01" || h[7] != 2 {
			return errors.New("Expected a US Melee 1.02 disc image (GALE01, revision 2).")
		}
	case ".gcz", ".ciso":
		if !bytes.HasPrefix(h, []byte("CISO")) && !bytes.HasPrefix(h, []byte{1, 192, 11, 177}) {
			return errors.New("Invalid compressed game image.")
		}
	default:
		return errors.New("Choose a Melee ISO, GCM, GCZ or CISO file.")
	}
	return nil
}

type launcherSettings struct {
	ISO     string `json:"isoPath"`
	Replays string `json:"rootSlpPath"`
}

func readLauncher(root string) launcherSettings {
	for _, name := range []string{"Settings", "settings.json", "config.json"} {
		p := filepath.Join(root, name)
		f, e := os.Open(p)
		if e != nil {
			continue
		}
		var c struct {
			Settings launcherSettings `json:"settings"`
			launcherSettings
		}
		e = json.NewDecoder(io.LimitReader(f, 4<<20)).Decode(&c)
		f.Close()
		if e == nil {
			if c.Settings.ISO == "" {
				c.Settings.ISO = c.ISO
			}
			if c.Settings.Replays == "" {
				c.Settings.Replays = c.Replays
			}
			if c.Settings.ISO != "" || c.Settings.Replays != "" {
				return c.Settings
			}
		}
	}
	return launcherSettings{}
}
// The launcher and its standalone apps use one encoder. Only a standalone
// app inside the suite should look outside its own program directory.
func bundledFFmpeg(exeDir string) string {
	exeDir = filepath.Clean(exeDir)
	root := exeDir
	if strings.EqualFold(filepath.Base(exeDir), "Standalone Apps") {
		parent := filepath.Dir(exeDir)
		if regular(filepath.Join(parent, "Melee Studio.exe")) {
			root = parent
		}
	}
	return firstFile(
		filepath.Join(root, "Support Files", "tools", "ffmpeg.exe"),
		filepath.Join(exeDir, "tools", "ffmpeg.exe"),
		filepath.Join(exeDir, "ffmpeg.exe"),
	)
}

func detect(root, home, documents, videos, exeDir string) Settings {
	var s Settings
	for _, name := range []string{"Slippi Launcher", "slippi-launcher", "SlippiLauncher"} {
		base := filepath.Join(root, name)
		if !directory(base) {
			continue
		}
		c := readLauncher(base)
		if s.ISO == "" {
			s.ISO = firstFile(c.ISO)
		}
		if s.Replay == "" {
			s.Replay = firstFolder(c.Replays)
		}
		if s.Dolphin == "" {
			for _, name := range []string{"playback", "playback-legacy", "playback-beta"} {
				dir := filepath.Join(base, name)
				items, _ := os.ReadDir(dir)
				for _, item := range items {
					if !item.IsDir() && strings.HasSuffix(strings.ToLower(item.Name()), "dolphin.exe") {
						s.Dolphin = filepath.Join(dir, item.Name())
						break
					}
				}
				if s.Dolphin != "" {
					break
				}
			}
		}
	}
	if s.Replay == "" {
		s.Replay = firstFolder(filepath.Join(documents, "Slippi"), filepath.Join(home, "OneDrive", "Documents", "Slippi"), filepath.Join(home, "Documents", "Slippi"), filepath.Join(home, "Slippi"))
	}
	if s.ISO == "" {
		for _, dir := range []string{filepath.Join(home, "Games"), filepath.Join(home, "Games", "Melee"), filepath.Join(home, "Downloads"), filepath.Join(documents, "Slippi"), filepath.Join(home, "Desktop")} {
			files, _ := os.ReadDir(dir)
			for _, f := range files {
				if f.IsDir() || !strings.EqualFold(filepath.Ext(f.Name()), ".iso") {
					continue
				}
				p := filepath.Join(dir, f.Name())
				if isGame(p) == nil {
					s.ISO = p
					break
				}
			}
			if s.ISO != "" {
				break
			}
		}
	}
	s.FFmpeg = bundledFFmpeg(exeDir)
	if s.FFmpeg == "" && runtime.GOOS != "windows" {
		s.FFmpeg = firstFile("/usr/bin/ffmpeg")
	}
	s.Output = filepath.Join(videos, "Melee Studio")
	return s
}
func loadSettings(location string, defaults Settings) Settings {
	data, e := os.ReadFile(location)
	if e != nil {
		return defaults
	}
	var saved Settings
	if json.Unmarshal(data, &saved) != nil {
		return defaults
	}
	if saved.ISO != "" {
		defaults.ISO = saved.ISO
	}
	if saved.Replay != "" {
		defaults.Replay = saved.Replay
	}
	if saved.Dolphin != "" {
		defaults.Dolphin = saved.Dolphin
	}
	if saved.FFmpeg != "" && (defaults.FFmpeg == "" || regular(saved.FFmpeg) && !strings.EqualFold(filepath.Base(filepath.Dir(saved.FFmpeg)), "tools")) {
		defaults.FFmpeg = saved.FFmpeg
	}
	if saved.Output != "" {
		defaults.Output = saved.Output
	}
	return defaults
}
func writeSettings(location string, s Settings) error {
	data, e := json.MarshalIndent(s, "", "  ")
	if e != nil {
		return e
	}
	if e = os.MkdirAll(filepath.Dir(location), 0700); e != nil {
		return e
	}
	f, e := os.CreateTemp(filepath.Dir(location), "settings-*.tmp")
	if e != nil {
		return e
	}
	defer os.Remove(f.Name())
	if _, e = f.Write(data); e != nil {
		f.Close()
		return e
	}
	if e = f.Close(); e != nil {
		return e
	}
	return os.Rename(f.Name(), location)
}
func status(s Settings) Status {
	issues := map[string]string{}
	if !regular(s.Dolphin) {
		issues["dolphin"] = "Locate Slippi Playback Dolphin. Open a replay in Slippi Launcher once to install it."
	} else if e := validatePlayback(s.Dolphin); e != nil {
		issues["dolphin"] = e.Error()
	}
	if e := isGame(s.ISO); e != nil {
		issues["iso"] = e.Error()
	}
	if !regular(s.FFmpeg) {
		issues["ffmpeg"] = "Extract the complete ZIP with its folders intact or select ffmpeg.exe."
	}
	if !directory(s.Replay) {
		issues["replay"] = "Optional. You can also drop .slp files directly."
	}
	if s.Output == "" || !filepath.IsAbs(s.Output) {
		issues["output"] = "Choose an export folder."
	} else if e := os.MkdirAll(s.Output, 0700); e != nil {
		issues["output"] = e.Error()
	} else {
		f, e := os.CreateTemp(s.Output, ".write-test-*")
		if e != nil {
			issues["output"] = fmt.Sprintf("This folder is not writable: %v", e)
		} else {
			f.Close()
			os.Remove(f.Name())
		}
	}
	return Status{s, issues, issues["dolphin"] == "" && issues["iso"] == "" && issues["ffmpeg"] == "" && issues["output"] == ""}
}
