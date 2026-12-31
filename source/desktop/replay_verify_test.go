package main

import (
	"bytes"
	"context"
	"encoding/json"
	"net/http"
	"net/http/httptest"
	"os"
	"path/filepath"
	"strings"
	"testing"
	"time"
)

func TestDelayedSummaryAfterClear(t *testing.T) {
	a, v, _ := syncTest101(t)
	b := newVaultServer(filepath.Dir(filepath.Dir(a.prefs)))
	e := testReplayEntry(t, a, "waiting for Classic")
	body, _ := json.Marshal(e)
	old, _ := v.replayGeneration()
	replayRequest(t, b, "clear", nil)
	r := replayCall(a, "put?revision=1&generation="+old, body)
	if r.Code != http.StatusConflict || len(replayRequest(t, b, "list", nil).Entries) != 0 {
		t.Fatalf("delayed save repopulated a cleared library: %d %s", r.Code, r.Body)
	}
	if replayCall(a, "put", body).Code != http.StatusBadRequest {
		t.Fatal("missing generation was accepted")
	}
	replayRequest(t, a, "put", &e)
	if len(replayRequest(t, b, "list", nil).Entries) != 1 {
		t.Fatal("fresh save rejected")
	}
}

func TestVerifyAndRepairReplay(t *testing.T) {
	s, v, c := syncTest101(t)
	const text = "valid replay"
	id := watchHash(text)
	entry := replayEntry{Raw: json.RawMessage(`{"id":"` + id + `","name":"test.slp","date":"2026","players":[{"tag":"one"},{"tag":"two"}]}`), Source: vaultAsset{Key: "replay-" + id, Name: "test.slp"}}
	source := filepath.Join(c.Replay, "test.slp")
	if err := os.WriteFile(source, []byte(text), 0600); err != nil {
		t.Fatal(err)
	}
	s.scans["x"] = source
	dst := v.path("assets", entry.Source.Key)
	gen, _ := v.replayGeneration()
	commit := func() {
		t.Helper()
		if _, _, err := s.saveSyncedReplay(t.Context(), v, c, "x", gen, entry, nil); err != nil {
			t.Fatal(err)
		}
	}
	check := func(rows []replayVerification) *httptest.ResponseRecorder {
		t.Helper()
		payload, _ := json.Marshal(rows)
		r := httptest.NewRequest("POST", "http://"+s.host+"/api/sync/verify", bytes.NewReader(payload))
		r.Header.Set("X-Studio-Session", s.secret)
		rec := httptest.NewRecorder()
		s.ServeHTTP(rec, r)
		return rec
	}
	expect := func(ok bool) {
		t.Helper()
		result := check([]replayVerification{{id, int64(len(text))}})
		var bad []string
		if result.Code != 200 || json.Unmarshal(result.Body.Bytes(), &bad) != nil || (ok && len(bad) != 0) || (!ok && (len(bad) != 1 || bad[0] != id)) {
			t.Fatalf("wrong verification result: %s", result.Body)
		}
		hits, err := s.probeReplays(t.Context(), v, c, []string{"x"})
		if err != nil || (hits["x"] == id) != ok {
			t.Fatalf("probe %v %v, want valid %t", hits, err, ok)
		}
	}
	commit()
	expect(true)
	for _, damage := range []string{"VALID REPLAY", "truncated", ""} {
		if damage == "" {
			if err := os.Remove(dst); err != nil {
				t.Fatal(err)
			}
		} else {
			if err := os.WriteFile(dst, []byte(damage), 0600); err != nil {
				t.Fatal(err)
			}
			when := time.Now().Add(time.Minute)
			if err := os.Chtimes(dst, when, when); err != nil {
				t.Fatal(err)
			}
		}
		expect(false)
		if _, _, err := s.saveSyncedReplay(t.Context(), v, c, "", gen, entry, strings.NewReader("wrong source")); err == nil {
			t.Fatal("accepted mismatched replacement")
		}
		if b, _ := os.ReadFile(dst); string(b) != damage {
			t.Fatal("invalid repair changed the old copy")
		}
		commit()
		expect(true)
		if b, err := os.ReadFile(dst); err != nil || string(b) != text {
			t.Fatal("failed to restore original contents")
		}
	}
	if check([]replayVerification{{ID: "../unrelated"}}).Code != 400 || check(make([]replayVerification, 65)).Code != 400 {
		t.Fatal("invalid verification batch accepted")
	}
}

func TestReplayScanCancellationAndSettings(t *testing.T) {
	s, _, c := syncTest101(t)
	if err := os.WriteFile(filepath.Join(c.Replay, "new.slp"), []byte("data"), 0600); err != nil {
		t.Fatal(err)
	}
	scan := func(ctx context.Context) int {
		w := httptest.NewRecorder()
		s.scan(ctx, w, c)
		return w.Code
	}
	ctx, cancel := context.WithCancel(t.Context())
	cancel()
	if scan(ctx) == 200 || len(s.scans) != 0 {
		t.Fatal("canceled scan published keys")
	}
	if scan(t.Context()) != 200 || len(s.scans) != 1 {
		t.Fatal("scan failed")
	}
	updated := c
	updated.ISO = "different"
	s.applySettings(updated)
	if len(s.scans) != 1 {
		t.Fatal("unrelated capture settings interrupted scan")
	}
	updated.Replay = t.TempDir()
	s.applySettings(updated)
	if len(s.scans) != 0 || scan(t.Context()) != 409 || len(s.scans) != 0 {
		t.Fatal("old scan survived a folder change")
	}
}

func TestAutoSyncStatusReadsOnlyHeader(t *testing.T) {
	state := watchIndex{Root: watchRoot(t.TempDir()), ID: randomID(), Seen: map[string]watchStamp{}}
	for i := 0; i < 512; i++ {
		state.Seen[randomID()] = watchStamp{int64(i), 101}
	}
	buf, _ := json.Marshal(state)
	r := bytes.NewReader(buf)
	header, err := readWatchHeader(r)
	if err != nil || header.ID != state.ID || header.Root != state.Root || header.Seen != nil || len(buf)-r.Len() > 4096 {
		t.Fatalf("status read %d bytes, header=%+v err=%v", len(buf)-r.Len(), header, err)
	}
}
