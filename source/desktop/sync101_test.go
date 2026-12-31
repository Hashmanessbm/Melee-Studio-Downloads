package main

import (
	"bytes"
	"context"
	"crypto/sha256"
	"encoding/hex"
	"encoding/json"
	"errors"
	"net/http/httptest"
	"os"
	"path/filepath"
	"testing"
	"time"
)

func syncTest101(t *testing.T) (*server, clipVault, Settings) {
	t.Helper()
	root := t.TempDir()
	s := newVaultServer(root)
	s.settings.Replay = filepath.Join(root, "Replays")
	if err := os.MkdirAll(s.settings.Replay, 0700); err != nil {
		t.Fatal(err)
	}
	s.scans = map[string]string{}
	t.Cleanup(func() { s.watch101.mu.Lock(); defer s.watch101.mu.Unlock(); s.releaseWatch101() })
	return s, clipVault(filepath.Join(filepath.Dir(s.prefs), "Clips")), s.settings
}

func TestSync101AdoptAndProbe(t *testing.T) {
	s, v, c := syncTest101(t)
	f := filepath.Join(c.Replay, "game.slp")
	s.scans["one"] = f
	stamp := time.Unix(1700000000, 0)
	write := func(contents string) string {
		t.Helper()
		if err := os.WriteFile(f, []byte(contents), 0600); err != nil {
			t.Fatal(err)
		}
		if err := os.Chtimes(f, stamp, stamp); err != nil {
			t.Fatal(err)
		}
		digest := sha256.Sum256([]byte(contents))
		return hex.EncodeToString(digest[:])
	}
	probe := func(expected string) {
		t.Helper()
		ids, err := s.probeReplays(t.Context(), v, c, []string{"one", "unknown"})
		if err != nil || ids["one"] != expected || ids["unknown"] != "" {
			t.Fatal(ids, err)
		}
	}
	id := write("part1")
	key, err := s.adoptReplay(t.Context(), v, c, "one", id)
	if err != nil || key != "replay-"+id {
		t.Fatal(key, err)
	}
	probe("") // Assets referenced only by clips don't have reusable summaries.
	e := replayEntry{Raw: json.RawMessage(`{"id":"` + id + `","signatureVersion":1,"name":"game.slp","date":"2026-09-24","players":[{"tag":"One"},{"tag":"Two"}]}`), Source: vaultAsset{Key: key, Name: "game.slp"}}
	replayRequest(t, s, "put", &e)
	probe(id)
	// Replacing a file without changing its name, size or timestamp must not
	// reuse the wrong game. The vault copy must be independent of the source.
	changed := write("part2")
	probe("")
	if b, err := os.ReadFile(v.path("assets", key)); err != nil || string(b) != "part1" {
		t.Fatal(string(b), err)
	}
	if _, err = s.adoptReplay(t.Context(), v, c, "one", id); err == nil {
		t.Fatal("accepted stale content")
	}
	ctx, cancel := context.WithCancel(t.Context())
	cancel()
	if _, err = s.probeReplays(ctx, v, c, []string{"one"}); !errors.Is(err, context.Canceled) {
		t.Fatal("probe ignored cancellation", err)
	}
	if _, err = s.adoptReplay(ctx, v, c, "one", changed); !errors.Is(err, context.Canceled) {
		t.Fatal("adopt ignored cancellation", err)
	}
	replayRequest(t, s, "remember?on=false", nil)
	if _, err = s.adoptReplay(t.Context(), v, c, "one", changed); !errors.Is(err, errReplayOptOut) {
		t.Fatal("opt-out ignored", err)
	}
	if _, err = os.Stat(v.path("assets", "replay-"+changed)); !errors.Is(err, os.ErrNotExist) {
		t.Fatal("retained unwanted source")
	}
}

func TestSync101ScopeAndLimits(t *testing.T) {
	s, v, c := syncTest101(t)
	outside := filepath.Join(filepath.Dir(c.Replay), "external.slp")
	if err := os.WriteFile(outside, []byte("file"), 0600); err != nil {
		t.Fatal(err)
	}
	s.scans["outside"] = outside
	link := filepath.Join(c.Replay, "link.slp")
	if os.Symlink(outside, link) == nil {
		s.scans["link"] = link
	}
	for key := range s.scans {
		if _, err := s.adoptReplay(t.Context(), v, c, key, watchHash("file")); err == nil {
			t.Fatal("invalid source", key)
		}
	}
	probe := func(n int, auth bool) int {
		body, _ := json.Marshal(make([]string, n))
		r := httptest.NewRequest("POST", "http://"+s.host+"/api/sync/probe", bytes.NewReader(body))
		if auth {
			r.Header.Set("X-Studio-Session", s.secret)
		}
		w := httptest.NewRecorder()
		s.ServeHTTP(w, r)
		return w.Code
	}
	if probe(1, false) == 200 || probe(65, true) == 200 || probe(64, true) != 200 {
		t.Fatal("wrong session or batch limits")
	}
}

func TestSync101AutoSync(t *testing.T) {
	s, v, c := syncTest101(t)
	other := &server{prefs: s.prefs, settings: c}
	t.Cleanup(func() { other.watch101.mu.Lock(); defer other.watch101.mu.Unlock(); other.releaseWatch101() })
	now := time.Now()
	poll := func(owner *server, want int) watchStatus {
		t.Helper()
		st, err := owner.pollWatched(t.Context(), v, c, now)
		if err != nil || len(st.Files) != want {
			t.Fatalf("want %d games, got %+v (%v)", want, st, err)
		}
		return st
	}
	game := func(name string, finished bool) {
		t.Helper()
		b := make([]byte, 32)
		b[0], b[15] = '{', 53
		if finished {
			b[14], b[len(b)-1] = 5, '}'
		}
		if err := os.WriteFile(filepath.Join(c.Replay, name), b, 0600); err != nil {
			t.Fatal(err)
		}
	}
	if poll(s, 0).Enabled {
		t.Fatal("watcher must be opt-in")
	}
	game("before.slp", true)
	if st, err := s.configureWatch(t.Context(), v, c, "1"); err != nil || !st.Enabled {
		t.Fatal(st, err)
	}
	game("live.slp", false)
	game("new.SLP", true)
	poll(s, 0)
	now = now.Add(time.Second)
	poll(s, 0)
	now = now.Add(12 * time.Second)
	poll(other, 0) // A second Studio window must not parse the same batch.
	st := poll(s, 1)
	if st.Files[0].Name != "new.SLP" || st.Batch == "" {
		t.Fatal(st)
	}
	if err := s.ackWatched(v, st.Batch, nil); err != nil {
		t.Fatal(err)
	}
	now = now.Add(12 * time.Second)
	st = poll(s, 1) // An interrupted batch must be retried.
	if err := s.ackWatched(v, st.Batch, []string{st.Files[0].Key}); err != nil {
		t.Fatal(err)
	}
	if len(s.scans) != 0 {
		t.Fatal("stale scan keys")
	}
	now = now.Add(12 * time.Second)
	poll(s, 0)
	if err := savePerformance(filepath.Join(filepath.Dir(s.prefs), "Performance"), "compatibility101", []byte("1")); err != nil {
		t.Fatal(err)
	}
	game("next.slp", true)
	for range 2 {
		now = now.Add(12 * time.Second)
		poll(s, 0)
	}
	if s.watch101.lock != nil {
		t.Fatal("compatibility mode held the folder")
	}
	if err := savePerformance(filepath.Join(filepath.Dir(s.prefs), "Performance"), "compatibility101", []byte("0")); err != nil {
		t.Fatal(err)
	}
	poll(other, 0)
	now = now.Add(12 * time.Second)
	st = poll(other, 1)
	if st.Files[0].Name != "next.slp" {
		t.Fatal(st)
	}
	replayRequest(t, s, "clear", nil)
	if err := other.ackWatched(v, st.Batch, []string{st.Files[0].Key}); err != nil {
		t.Fatal(err)
	}
	if poll(s, 0).Enabled {
		t.Fatal("a stale acknowledgement undid Clear library")
	}
	replayRequest(t, s, "remember?on=false", nil)
	if _, err := s.configureWatch(t.Context(), v, c, "1"); !errors.Is(err, errReplayOptOut) {
		t.Fatal("watch requires replay retention", err)
	}
}
