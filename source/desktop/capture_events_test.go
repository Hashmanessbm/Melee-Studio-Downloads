package main

import (
	"bytes"
	"context"
	"net/http"
	"net/http/httptest"
	"testing"
	"time"
)

func TestCaptureStatusEvents(t *testing.T) {
	events := make(captureEvents, 1)
	shared := &livePreview{events: events}
	j := &captureJob{ID: "current", State: "running", events: events, live: shared, preview: true}
	s := &server{host: "localhost", secret: "test", job: j}
	poll := func(id string, ctx context.Context) <-chan *httptest.ResponseRecorder {
		end := make(chan *httptest.ResponseRecorder, 1)
		go func() {
			w := httptest.NewRecorder()
			r := httptest.NewRequestWithContext(ctx, http.MethodPost, "http://localhost/api/job?wait=1&id="+id, nil)
			r.Header.Set("X-Studio-Session", "test")
			s.ServeHTTP(w, r)
			end <- w
		}()
		return end
	}
	check := func(end <-chan *httptest.ResponseRecorder, status int, want string) {
		t.Helper()
		select {
		case w := <-end:
			if w.Code != status || !bytes.Contains(w.Body.Bytes(), []byte(want)) {
				t.Fatal(w.Code, want)
			}
		case <-time.After(400 * time.Millisecond):
			t.Fatal("late completion")
		}
	}
	check(poll("previous", t.Context()), 404, "Job unavailable")
	ctx, cancel := context.WithCancel(t.Context())
	early := poll("current", ctx)
	select {
	case <-early:
		t.Fatal("busy wait")
	case <-time.After(15 * time.Millisecond):
	}
	cancel()
	check(early, 200, "running")
	first := poll("current", t.Context())
	picture := livePreviewJPEG(t, 480, 396, 4)
	shared.Write(picture)
	check(first, 200, `"liveReady":true`)
	shared.Write(picture)
	if len(events) != 0 {
		t.Fatal("every frame woke the job poller")
	}
	shared.clear()
	check(poll("current", t.Context()), 200, "running")
	next := poll("current", t.Context())
	s.mu.Lock()
	j.State = "done"
	s.mu.Unlock()
	events.notify()
	events.notify()
	check(next, 200, `"state":"done"`)
	check(poll("current", t.Context()), 200, `"state":"done"`)
}

func TestCaptureEventsBounded(t *testing.T) {
	events := make(captureEvents, 1)
	for i := 0; i < 100; i++ {
		events.notify()
	}
	if len(events) != 1 {
		t.Fatal("wakeup not coalesced")
	}
	<-events
	s := &server{job: &captureJob{ID: "test", State: "running", events: events}}
	start := time.Now()
	s.waitCaptureUpdate(t.Context(), "test")
	if d := time.Since(start); d < 450*time.Millisecond || d > 2*time.Second {
		t.Fatal("status timeout", d)
	}
}
