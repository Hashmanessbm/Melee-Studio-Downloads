package main

import (
	"context"
	"encoding/json"
	"net/http"
	"net/http/httptest"
	"path/filepath"
	"strings"
	"testing"
	"time"
)

func TestWindowSurvivesSuspendedTimers(t *testing.T) {
	s := newVaultServer(t.TempDir())
	h := httptest.NewUnstartedServer(s)
	s.host = h.Listener.Addr().String()
	h.Start()
	defer h.Close()
	ctx, cancel := context.WithCancel(context.Background())
	defer cancel()
	request, err := http.NewRequestWithContext(ctx, "POST", h.URL+"/api/window", nil)
	if err != nil {
		t.Fatal(err)
	}
	request.Header.Set("X-Studio-Session", s.secret)
	r, err := h.Client().Do(request)
	if err != nil {
		t.Fatal(err)
	}
	defer r.Body.Close()
	if r.StatusCode != 200 {
		t.Fatal(r.StatusCode)
	}
	idle := func(d time.Duration) bool {
		s.mu.Lock()
		defer s.mu.Unlock()
		return s.idleWindow(time.Now().Add(d))
	}
	if idle(time.Hour) {
		t.Fatal("open window timed out")
	}
	cancel()
	for deadline := time.Now().Add(5 * time.Second); !idle(time.Hour); {
		if time.Now().After(deadline) {
			t.Fatal("window request did not release")
		}
		time.Sleep(10 * time.Millisecond)
	}
	if idle(time.Minute) {
		t.Fatal("no reconnection grace period")
	}
	s.mu.Lock()
	s.auto = &backgroundTask{backgroundStatus: backgroundStatus{State: "running"}}
	s.mu.Unlock()
	if idle(time.Hour) {
		t.Fatal("background job timed out")
	}
}

func TestInterruptedScanMarker(t *testing.T) {
	root := t.TempDir()
	a, b := newVaultServer(root), newVaultServer(root)
	pending := func(s *server, query, body string) syncMarker {
		t.Helper()
		req := httptest.NewRequest("POST", "http://"+s.host+"/api/sync/pending"+query, strings.NewReader(body))
		req.Header.Set("X-Studio-Session", s.secret)
		res := httptest.NewRecorder()
		s.ServeHTTP(res, req)
		var m syncMarker
		if res.Code != 200 || json.Unmarshal(res.Body.Bytes(), &m) != nil {
			t.Fatal(res.Body.String())
		}
		return m
	}
	first := pending(a, "?action=begin&folder=1", "137")
	if first.Count != 137 || !first.Folder || first.ID == "" || pending(b, "", "") != first {
		t.Fatal("interrupted scan not retained")
	}
	if first.live(time.Now()) {
		t.Fatal("a recovery marker is not evidence of an active sync")
	}
	first = pending(a, "?action=progress&id="+first.ID, "98")
	if first.Done != 98 || !first.live(time.Now()) || first.live(time.UnixMilli(first.Reported).Add(21*time.Second)) {
		t.Fatalf("progress did not expire correctly: %#v", first)
	}
	var status struct {
		Syncing   syncMarker
		PendingID string
	}
	vaultRequest(t, b, "workspace", storageAction{Op: "status"}, &status)
	if status.Syncing != first || status.PendingID != first.ID {
		t.Fatal("progress missing in the other window", status)
	}
	next := pending(b, "?action=begin", "5")
	if pending(a, "?action=progress&id="+first.ID, "100") != next {
		t.Fatal("stale progress overwrote newer marker")
	}
	if pending(a, "?action=end&id="+first.ID, "") != next {
		t.Fatal("stale completion erased newer marker")
	}
	if pending(b, "?action=end&id="+next.ID, "").ID != "" || pending(a, "", "").ID != "" {
		t.Fatal("completed scan left a notice")
	}
	pending(a, "?action=begin", "99")
	v := clipVault(filepath.Join(filepath.Dir(a.prefs), "Clips"))
	if err := v.setRemember(false, true); err != nil {
		t.Fatal(err)
	}
	if pending(b, "?action=begin", "12").ID != "" {
		t.Fatal("unexpected checkpoint after opting out")
	}
	if err := v.setRemember(true, false); err != nil {
		t.Fatal(err)
	}
	if pending(a, "", "").ID != "" {
		t.Fatal("stale sync after re-enabling")
	}
}

func TestLibraryCheckDoesNotExposePrivatePaths(t *testing.T) {
	s := newVaultServer(t.TempDir())
	a := testReplayEntry(t, s, "diagnose")
	replayRequest(t, s, "put", &a)
	testReplayEntry(t, s, "unindexed")
	req := httptest.NewRequest("POST", "http://"+s.host+"/api/sync/check", nil)
	req.Header.Set("X-Studio-Session", s.secret)
	res := httptest.NewRecorder()
	s.ServeHTTP(res, req)
	var summary struct {
		Copies, Entries, Missing int
		Remember, Auto           bool
	}
	if res.Code != 200 || json.Unmarshal(res.Body.Bytes(), &summary) != nil || summary.Entries != 1 || summary.Copies != 2 ||
		summary.Missing != 0 || !summary.Remember || summary.Auto || strings.Contains(res.Body.String(), a.Source.Key) || strings.Contains(res.Body.String(), filepath.Base(s.prefs)) {
		t.Fatal("unexpected library details", res.Body.String())
	}
}
