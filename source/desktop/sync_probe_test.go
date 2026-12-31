package main

import (
	"encoding/json"
	"errors"
	"maps"
	"os"
	"path/filepath"
	"strings"
	"testing"
)

func TestProbeProfiles(t *testing.T) {
	for _, tc := range []struct {
		profile             string
		legacy              bool
		freeMB, count, want int
	}{
		{"performance", false, 8192, 64, 4},
		{"performance", false, 8192, 2, 2},
		{"performance", false, 512, 64, 1},
		{"performance", true, 8192, 64, 1},
		{"balanced", false, 8192, 64, 2},
		{"eco", false, 8192, 64, 1},
		{"classic", true, 8192, 0, 0},
	} {
		p := performanceState{Profile: tc.profile, Legacy: tc.legacy, Cores: 8, FreeMB: uint64(tc.freeMB)}
		p.applyLimits()
		if got := probeLanes(p, tc.count); got != tc.want {
			t.Errorf("%+v got %d workers", tc, got)
		}
	}
}

func TestProbeMixedBatch(t *testing.T) {
	s, v, c := syncTest101(t)
	other := newVaultServer(filepath.Dir(filepath.Dir(s.prefs)))
	write := func(path, contents string) {
		t.Helper()
		if err := os.WriteFile(path, []byte(contents), 0600); err != nil {
			t.Fatal(err)
		}
	}
	add := func(name string) string {
		t.Helper()
		s.scans[name] = filepath.Join(c.Replay, name+".slp")
		write(s.scans[name], name)
		id := watchHash(name)
		key, err := s.adoptReplay(t.Context(), v, c, name, id)
		if err != nil {
			t.Fatal(err)
		}
		e := replayEntry{Raw: json.RawMessage(`{"id":"` + id + `","name":"game.slp","date":"2026","players":[{"tag":"one"},{"tag":"two"}]}`), Source: vaultAsset{Key: key, Name: name + ".slp"}}
		replayRequest(t, s, "put", &e)
		return id
	}
	moved := add("moved")
	s.scans["new"] = filepath.Join(c.Replay, "new.SLP")
	if err := os.Rename(s.scans["moved"], s.scans["new"]); err != nil {
		t.Fatal(err)
	}
	want := map[string]string{"new": moved, "first": add("first"), "second": add("second")}
	if err := os.Remove(v.path("assets", "replay-"+add("missing"))); err != nil {
		t.Fatal(err)
	}
	write(v.path("assets", "replay-"+add("truncated")), "x")
	write(v.path("replays", "replay-"+add("broken")+".json"), "{")
	bad := v.path("replays", "replay-"+add("invalid")+".json")
	body, err := os.ReadFile(bad)
	if err != nil {
		t.Fatal(err)
	}
	write(bad, strings.Replace(string(body), `"tag":"one"`, `"tag":null`, 1))
	keys := []string{"unknown", "first", "broken", "moved", "new", "second", "missing", "invalid", "first", "truncated"}
	probe := func(expected map[string]string) {
		t.Helper()
		got, err := s.probeReplays(t.Context(), v, c, keys)
		if err != nil || !maps.Equal(got, expected) {
			t.Fatalf("probe returned %v, want %v, err %v", got, expected, err)
		}
	}
	probe(want)
	// The second app can change retention or clear the shared library.
	replayRequest(t, other, "remember?on=false", nil)
	probe(nil)
	if _, err := v.probeGeneration(t.Context()); !errors.Is(err, errReplayOptOut) {
		t.Fatal("ignored opt-out", err)
	}
	replayRequest(t, other, "remember?on=true", nil)
	probe(nil) // Opting back in must not restore previously forgotten matches.
	probe(map[string]string{"first": add("first")})
	before, err := v.probeGeneration(t.Context())
	if err != nil {
		t.Fatal(err)
	}
	replayRequest(t, other, "clear", nil)
	after, err := v.probeGeneration(t.Context())
	if err != nil || after == before {
		t.Fatal("missed Clear library", before, after, err)
	}
	probe(nil)
}
