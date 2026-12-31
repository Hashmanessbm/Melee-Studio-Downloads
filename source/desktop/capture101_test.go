package main

import (
	"bytes"
	"context"
	"io"
	"net/http"
	"net/http/httptest"
	"os"
	"path/filepath"
	"testing"
)

func TestRenderInput101(t *testing.T) {
	replay := bytes.Repeat([]byte{42}, 1<<20)
	replay[0], replay[15] = 123, 53
	dir := t.TempDir()
	path := filepath.Join(dir, "match.slp")
	if err := writeRenderInput(bytes.NewReader(replay), path); err != nil {
		t.Fatal(err)
	}
	if err := writeRenderInput(bytes.NewReader(replay[:25]), path); err == nil {
		t.Fatal("overwrote existing file")
	}
	if data, err := os.ReadFile(path); err != nil || !bytes.Equal(data, replay) {
		t.Fatal("bad replay copy", err)
	}
	if err := writeRenderInput(bytes.NewReader(replay[:24]), filepath.Join(dir, "short.slp")); err == nil {
		t.Fatal("accepted short header")
	}
	if err := writeRenderInput(bytes.NewReader(replay[2:]), filepath.Join(dir, "bad.slp")); err == nil {
		t.Fatal("accepted bad header")
	}
	limited := http.MaxBytesReader(httptest.NewRecorder(), io.NopCloser(bytes.NewReader(replay)), 1024)
	defer limited.Close()
	if err := writeRenderInput(limited, filepath.Join(dir, "large.slp")); err == nil {
		t.Fatal("oversize replay accepted")
	}
}
func TestCancelledManualLeavesFinder101(t *testing.T) {
	finder, stop := context.WithCancel(t.Context())
	defer stop()
	s := &server{auto: &backgroundTask{backgroundStatus: backgroundStatus{State: "running"}, cancel: stop, done: make(chan struct{})}}
	ctx, cancel := context.WithCancel(t.Context())
	cancel()
	if err := s.preemptFinder(ctx, func(string) {}); err == nil || finder.Err() != nil {
		t.Fatal("cancelled request disrupted Finder")
	}
}
func TestProtectedRoutes101(t *testing.T) {
	s := &server{host: "localhost", secret: randomID(), prefs: filepath.Join(t.TempDir(), "paths.json")}
	for _, route := range []string{"sync/probe", "sync/adopt", "sync/watch", "sync/poll", "sync/ack", "jobs/hold"} {
		r := httptest.NewRequest(http.MethodPost, "http://localhost/api/"+route, nil)
		w := httptest.NewRecorder()
		s.ServeHTTP(w, r)
		if w.Code != http.StatusForbidden {
			t.Error(route, w.Code)
		}
	}
}
