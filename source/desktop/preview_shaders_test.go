package main

import (
	"bytes"
	"os"
	"path/filepath"
	"testing"
)

func TestPreviewShaderSession(t *testing.T) {
	if _, free := physicalMemoryMB(); free < 1024 {
		t.Skip("needs normal shader headroom")
	}
	req := pbRequest(t)
	req.Preview, req.openGL, req.StartFrame, req.Height = true, true, -123, 528
	req.shaders = new(previewShaders)
	tool, game := shaderFileIdentity(req.Dolphin), shaderFileIdentity(req.ISO)
	source := t.TempDir()
	incoming := filepath.Join(source, "User", "Cache")
	for i, n := range playbackShaderFiles {
		pbFile(t, filepath.Join(incoming, n), string(bytes.Repeat([]byte{byte(i + 1)}, 200)))
	}
	pbFile(t, filepath.Join(incoming, "other.txt"), "must not be reused")
	dr := DolphinResult{shaderStage: source, shaderTool: tool, shaderGame: game}
	rec := MediaResult{Frames: 1200, HasAudio: true}
	if req.rememberShaders(dr, rec) || req.shaders.previous != nil {
		t.Fatal("trusted shader files after abnormal exit")
	}
	dr.cleanExit = true
	if req.rememberShaders(dr, MediaResult{HasAudio: true, Warning: "partial"}) || req.rememberShaders(dr, MediaResult{}) {
		t.Fatal("kept shaders after an incomplete render")
	}
	remember := func() {
		if !req.rememberShaders(dr, rec) {
			t.Fatal("seed unavailable")
		}
	}
	fresh := func() string {
		d := t.TempDir()
		if os.Mkdir(filepath.Join(d, "User"), 0700) != nil {
			t.Fatal("stage")
		}
		return d
	}
	remember()
	other := req
	other.shaders = &previewShaders{}
	if other.warmShaders(fresh()) {
		t.Fatal("shared between server instances")
	}
	other = req
	other.openGL = false
	if other.warmShaders(fresh()) {
		t.Fatal("enabled by default")
	}
	other = req
	other.PlayOnly = true
	if other.warmShaders(fresh()) {
		t.Fatal("play-only use")
	}
	job := fresh()
	if !req.warmShaders(job) || req.warmShaders(fresh()) {
		t.Fatal("must consume cache exactly once")
	}
	for i, n := range playbackShaderFiles {
		b, e := os.ReadFile(filepath.Join(job, "User", "Cache", n))
		if e != nil || !bytes.Equal(b, bytes.Repeat([]byte{byte(i + 1)}, 200)) {
			t.Fatal("seed content")
		}
	}
	if _, e := os.Stat(filepath.Join(job, "User", "Cache", "other.txt")); !os.IsNotExist(e) {
		t.Fatal("unrelated file")
	}
	remember()
	if req.warmShaders(job) {
		t.Fatal("existing directory overwritten")
	}
	remember()
	other = req
	other.Height = 1080
	if other.warmShaders(fresh()) {
		t.Fatal("different resolution")
	}
	remember()
	other = req
	other.ISO = filepath.Join(t.TempDir(), "other.iso")
	pbFile(t, other.ISO, "replacement")
	if other.warmShaders(fresh()) {
		t.Fatal("different image")
	}
	remember()
	other = req
	other.Dolphin = filepath.Join(t.TempDir(), "other.exe")
	pbFile(t, other.Dolphin, "different")
	if other.warmShaders(fresh()) {
		t.Fatal("different playback")
	}
}
func TestPreviewShaderLimits(t *testing.T) {
	root := t.TempDir()
	if loadShaderPair(root) != nil {
		t.Fatal("missing files")
	}
	p := func(i int) string { return filepath.Join(root, "User", "Cache", playbackShaderFiles[i]) }
	pbFile(t, p(0), "partial")
	pbFile(t, p(1), string(bytes.Repeat([]byte{2}, 80)))
	if loadShaderPair(root) != nil {
		t.Fatal("short header")
	}
	if os.Truncate(p(0), previewShaderLimit) != nil {
		t.Fatal("file size")
	}
	if loadShaderPair(root) != nil {
		t.Fatal("exceeded combined limit")
	}
}

func TestPreviewShaderExit(t *testing.T) {
	complete := MediaResult{Frames: 1200, HasAudio: true}
	dr := DolphinResult{}
	if dr.shadersReady(complete) {
		t.Fatal("abnormal exit allowed shader reuse")
	}
	dr.cleanExit = true
	if !dr.shadersReady(complete) {
		t.Fatal("clean recording excluded")
	}
	if dr.shadersReady(MediaResult{HasAudio: true, Warning: "partial"}) || dr.shadersReady(MediaResult{Frames: 1200}) {
		t.Fatal("incomplete recording allowed shader reuse")
	}
}
