package main

import (
	"context"
	"encoding/json"
	"errors"
	"io"
	"net/http"
	"net/http/httptest"
	"os"
	"path/filepath"
	"strings"
	"sync"
	"testing"
	"time"
)

func replayChanges101(t *testing.T, s *server, since string) replayCatalog {
	t.Helper()
	w := replayCall(s, "list?since="+since, nil)
	var r replayCatalog
	if w.Code != 200 || json.Unmarshal(w.Body.Bytes(), &r) != nil {
		t.Fatal(w.Code, w.Body.String())
	}
	return r
}

func TestJobs101IncrementalReplays(t *testing.T) {
	root := t.TempDir()
	a, b := newVaultServer(root), newVaultServer(root)
	v := clipVault(filepath.Join(filepath.Dir(a.prefs), "Clips"))
	prev := testReplayEntry(t, a, "Old replay")
	replayRequest(t, a, "put", &prev)
	snap := replayRequest(t, b, "list", nil)
	two := testReplayEntry(t, a, "Next replay")
	replayRequest(t, a, "put", &two)
	two.Source.Name = "renamed.slp"
	replayRequest(t, a, "put", &two)
	three := testReplayEntry(t, a, "Third replay")
	replayRequest(t, a, "put", &three)
	delta := replayChanges101(t, b, snap.Version)
	if !delta.Delta || delta.Version == snap.Version || len(delta.Entries) != 2 {
		t.Fatalf("Expected only the two changed IDs, got %#v", delta)
	}
	names := map[string]string{}
	for _, e := range delta.Entries {
		names[e.Source.Key] = e.Source.Name
	}
	if names[two.Source.Key] != two.Source.Name || names[three.Source.Key] != three.Source.Name {
		t.Fatal("stale delta", names)
	}
	same := replayChanges101(t, b, delta.Version)
	if !same.Delta || same.Version != delta.Version || len(same.Entries) != 0 {
		t.Fatal("unchanged catalog returned entries")
	}
	// An old writer updates the opaque version without using the new journal.
	v.markChange()
	checkFull := func() {
		t.Helper()
		if all := replayChanges101(t, b, snap.Version); all.Delta || len(all.Entries) != 3 {
			t.Fatal("did not recover a full catalog", all)
		}
	}
	checkFull()
	snap = replayRequest(t, b, "list", nil)
	replayRequest(t, a, "put", &two)
	if err := os.WriteFile(v.path("catalog.delta"), []byte(snap.Version+" "+v.changeID()+" ../../other\n"), 0600); err != nil {
		t.Fatal(err)
	}
	checkFull()
	if err := os.WriteFile(v.path("catalog.delta"), make([]byte, catalogJournalLimit), 0600); err != nil {
		t.Fatal(err)
	}
	checkFull()
	last := v.changeID()
	replayRequest(t, a, "put", &prev)
	if next := replayChanges101(t, b, last); !next.Delta || len(next.Entries) != 1 {
		t.Fatal("journal did not roll forward")
	}
	checkFull()
	replayRequest(t, a, "clear", nil)
	empty := replayChanges101(t, b, last)
	if empty.Delta || !empty.Remember || len(empty.Entries) > 0 {
		t.Fatal("stale data after clear", empty)
	}
}

func TestJobs101ClipPoll(t *testing.T) {
	root := t.TempDir()
	a, b := newVaultServer(root), newVaultServer(root)
	v := clipVault(filepath.Join(filepath.Dir(a.prefs), "Clips"))
	var token string
	poll := func(want int) {
		t.Helper()
		var reply struct {
			Version string      `json:"version"`
			Rows    []vaultClip `json:"rows"`
		}
		vaultRequest(t, b, "list?watch=1&since="+token, nil, &reply)
		if want < 0 {
			if reply.Version != token || reply.Rows != nil {
				t.Fatalf("expected version only, got %#v", reply)
			}
		} else if reply.Version == "" || reply.Version == token || reply.Rows == nil || len(reply.Rows) != want {
			t.Fatalf("expected refreshed list, got %#v", reply)
		}
		token = reply.Version
	}
	poll(0)
	poll(-1)
	var video vaultAsset
	vaultRequest(t, a, "upload?kind=video", "sample", &video)
	video.Name = "sample.mp4"
	var clip vaultClip
	vaultRequest(t, a, "put", vaultClip{Name: "Saved", Video: &video, Speed: 1, To: 20}, &clip)
	poll(1)
	poll(-1)
	first := token
	clip.Name = "Updated"
	vaultRequest(t, a, "put", clip, &clip)
	poll(1)
	if strings.Split(first, ".")[0] == strings.Split(token, ".")[0] {
		t.Fatal("clip token was not updated")
	}
	// Older versions replace documents without writing a revision.
	old := time.Now().Add(-time.Hour)
	if err := os.Chtimes(v.path("records"), old, old); err != nil {
		t.Skipf("directory times unavailable: %v", err)
	}
	poll(1)
	var ok bool
	vaultRequest(t, a, "delete", clip, &ok)
	poll(0)
	poll(-1)
	var report storageReport
	vaultRequest(t, a, "workspace", storageAction{Op: "restore", ID: clip.ID, Revision: clip.Revision + 1}, &report)
	poll(1)
	poll(-1)
}

func TestJobs101SharedSlot(t *testing.T) {
	d := t.TempDir()
	a, b := newVaultServer(d), newVaultServer(d)
	ctx, stop := context.WithTimeout(t.Context(), 4*time.Second)
	defer stop()
	held, err := jobSlot101(ctx, a.prefs, false, nil)
	if err != nil {
		t.Fatal(err)
	}
	held = sync.OnceFunc(held)
	defer held()
	if f, err := tryVaultLock(filepath.Join(renderingDir(a.prefs), "finder.lock")); !errors.Is(err, errVaultBusy) {
		if f != nil {
			f.Close()
		}
		t.Fatal("concurrent Finder slot allowed", err)
	}
	other, cancel := context.WithCancel(ctx)
	notified := false
	release, err := claimStudioJob(other, b.prefs, "", randomID(), func(string) { notified = true; cancel() })
	cancel()
	release()
	if !errors.Is(err, context.Canceled) || !notified {
		t.Fatalf("waiting job could not be stopped: %v", err)
	}
	held()
	// Unlocked files from a former process must not block new jobs.
	release, err = claimStudioJob(ctx, b.prefs, "", randomID(), func(string) {})
	if err != nil {
		t.Fatal(err)
	}
	release()
}

func TestJobs101BrowserLease(t *testing.T) {
	root := t.TempDir()
	a, b := newVaultServer(root), newVaultServer(root)
	h := httptest.NewServer(a)
	defer h.Close()
	ctx, cancel := context.WithTimeout(t.Context(), 5*time.Second)
	defer cancel()
	req, err := http.NewRequestWithContext(ctx, "POST", h.URL+"/api/jobs/hold", nil)
	if err != nil {
		t.Fatal(err)
	}
	req.Host = a.host
	req.Header.Set("X-Studio-Session", a.secret)
	r, err := h.Client().Do(req)
	if err != nil {
		t.Fatal(err)
	}
	defer r.Body.Close()
	var byte1 [1]byte
	if _, err = io.ReadFull(r.Body, byte1[:]); r.StatusCode != 200 || err != nil || byte1[0] != 1 {
		t.Fatal("no active lease", r.StatusCode, err)
	}
	cancelled := false
	release, err := claimStudioJob(ctx, b.prefs, "", randomID(), func(string) { cancelled = true; r.Body.Close() })
	if err != nil {
		t.Fatal(err)
	}
	release()
	if !cancelled {
		t.Fatal("manual work ran while browser lease was held")
	}
	if err = savePerformance(filepath.Join(filepath.Dir(b.prefs), "Performance"), "compatibility101", []byte("1")); err != nil {
		t.Fatal(err)
	}
	req2 := httptest.NewRequest("POST", "http://"+b.host+"/api/jobs/hold", nil)
	req2.Header.Set("X-Studio-Session", b.secret)
	w := httptest.NewRecorder()
	b.ServeHTTP(w, req2)
	if w.Code != 204 {
		t.Fatal("legacy lease should be disabled", w.Code)
	}
}
