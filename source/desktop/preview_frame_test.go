package main

import (
	"bytes"
	"net/http"
	"net/http/httptest"
	"os"
	"path/filepath"
	"strings"
	"testing"
)

func TestLivePreviewHTTP(t *testing.T) {
	job := &captureJob{ID: "current", State: "running", preview: true, live: &livePreview{}}
	app := &server{host: "localhost", secret: "session", job: job}
	call := func(path, id, session, tag string) *httptest.ResponseRecorder {
		r := httptest.NewRequest(http.MethodPost, "http://localhost/api/"+path+"?id="+id, nil)
		r.Header.Set("X-Studio-Session", session)
		r.Header.Set("X-Studio-Frame", tag)
		w := httptest.NewRecorder()
		app.ServeHTTP(w, r)
		return w
	}
	current := func(tag string) *httptest.ResponseRecorder { return call("preview-frame", "current", "session", tag) }
	if current("").Code != 204 || call("preview-frame", "current", "", "").Code != 403 || call("preview-frame", "old", "session", "").Code != 404 {
		t.Fatal("job checks")
	}
	frame := livePreviewJPEG(t, 480, 396, 7)
	job.live.Write(frame)
	w := current("")
	tag := w.Header().Get("X-Studio-Frame")
	if tag == "" || w.Code != 200 || w.Header().Get("Cache-Control") != "no-store" || w.Header().Get("Content-Type") != "image/jpeg" || !bytes.Equal(w.Body.Bytes(), frame) {
		t.Fatal("preview response")
	}
	if current(tag).Code != 204 || !strings.Contains(call("job", "current", "session", "").Body.String(), `"liveReady":true`) {
		t.Fatal("preview polling")
	}
	job.live.Write(livePreviewJPEG(t, 480, 396, 28))
	if current(tag).Code != 200 {
		t.Fatal("new image missed")
	}
	job.State = "done"
	if current("").Code != 204 {
		t.Fatal("received image after completion")
	}
	job.live.clear()
}
func TestFastDolphinOverlap(t *testing.T) {
	req, p := previewMuxFixture(t)
	p.Profile = "quick"
	p.Height = 528
	p.Cores = 8
	p.Threads = 6
	p.TotalMB = 8100
	p.FreeMB = 1450
	req.Height = p.Height
	req.prepared.settings = p
	req.prepared.result.Height = p.Height
	if !canEncodePreview(2600, p) || !previewMuxEligible(req, p) {
		t.Fatal("native profile denied")
	}
	p.Profile = "balanced"
	req.prepared.settings = p
	if canEncodePreview(2600, p) || previewMuxEligible(req, p) {
		t.Fatal("accepted native recording in balanced mode")
	}
}

func TestPreviewRendererChoice(t *testing.T) {
	req := pbRequest(t)
	req.Preview = true
	req.StartFrame = -123
	req.Height = 1080
	tool := filepath.Join(t.TempDir(), "test.exe")
	pbFile(t, tool, "test")
	cfg := filepath.Join(filepath.Dir(req.Dolphin), "User", "Config", "Dolphin.ini")
	pbFile(t, cfg, "[Core]\nGFXBackend = D3D\n")
	dir := t.TempDir()
	cache := func() string {
		c, err := makeCache(t.Context(), dir, req, tool)
		if err != nil {
			t.Fatal(err)
		}
		return c.Key
	}
	initial := cache()
	req.openGL = true
	if req.videoBackend() != "OGL" || cache() == initial {
		t.Fatal("renderer identity")
	}
	args, err := writePlaybackJob(req, t.TempDir())
	if err != nil || !strings.Contains(strings.Join(args, " "), "--video_backend OGL") {
		t.Fatal("not staged")
	}
	if b, err := os.ReadFile(cfg); err != nil || string(b) != "[Core]\nGFXBackend = D3D\n" {
		t.Fatal("modified preferences")
	}
	req.Height = 528
	if req.videoBackend() != "OGL" {
		t.Fatal("missing opted-in Fast Dolphin renderer")
	}
	req.Height = 720
	if req.videoBackend() != "D3D" {
		t.Fatal("changed low-resource profile")
	}
	req.Height = 1080
	req.Preview = false
	if req.videoBackend() != "D3D" {
		t.Fatal("changed manual recording")
	}
	req.Preview = true
	req.openGL = false
	if cache() != initial {
		t.Fatal("default cache changed")
	}
}
