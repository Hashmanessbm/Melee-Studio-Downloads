package main

import (
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"net/http/httptest"
	"os"
	"path/filepath"
	"reflect"
	"strings"
	"testing"
)

func TestReplayRetryAndOverlappingReads(t *testing.T) {
	s := newVaultServer(t.TempDir())
	v := clipVault(filepath.Join(filepath.Dir(s.prefs), "Clips"))
	// The real HTTP list handler and actual files. No fixture needs a game
	// or an owner profile. Keep page boundaries independent of disk speed.
	for i := range 2 * replayPageLimit {
		id := fmt.Sprintf("%064x", i)
		key := "replay-" + id
		pbFile(t, v.path("assets", key), "x")
		pbFile(t, v.path("replays", key+".json"), `{"raw":{"id":"`+id+`","players":[{},{}],"sample":1},"source":{"key":"`+key+`","name":"test.slp"}}`)
	}
	start := catalogPage(t, s, "")
	other := catalogPage(t, s, "")
	if start.Next == "" || other.Next == start.Next || len(start.Entries) != replayPageLimit {
		t.Fatal("expected two independent reads")
	}
	ctx, cancel := context.WithCancel(t.Context())
	cancel()
	r := httptest.NewRequest("POST", "/api/replays/list?page=1&next="+start.Next, nil).WithContext(ctx)
	if _, err := s.replayPage(r, v, true, nil); !errors.Is(err, context.Canceled) {
		t.Fatal("expected canceled read", err)
	}
	final := catalogPage(t, s, "&next="+start.Next)
	if final.Next != "" || len(final.Entries) != replayPageLimit || s.catalog.keys != nil || len(s.catalog.last.keys) != replayPageLimit {
		t.Fatal("retained full catalog or lost final entries")
	}
	for _, token := range []string{start.Next, other.Next, start.Next, other.Next} {
		if page := catalogPage(t, s, "&next="+token); !reflect.DeepEqual(page, final) {
			t.Fatal("retry returned a different page")
		}
	}
	// Same key and size, changed summary. A retry must never silently
	// return the newer row under a previously issued continuation.
	path := v.path("replays", final.Entries[0].Source.Key+".json")
	original := pbRead(t, path)
	pbFile(t, path, strings.Replace(original, `"sample":1`, `"sample":2`, 1))
	if w := replayCall(s, "list?page=1&next="+start.Next, nil); w.Code != 400 {
		t.Fatal("accepted changed page")
	}
	pbFile(t, path, original)
	// With more than two simultaneous reads, forget only the oldest.
	a, b, c := catalogPage(t, s, ""), catalogPage(t, s, ""), catalogPage(t, s, "")
	if w := replayCall(s, "list?page=1&next="+a.Next, nil); w.Code != 400 {
		t.Fatal("retained more than two snapshots")
	}
	catalogPage(t, s, "&next="+b.Next)
	catalogPage(t, s, "&next="+c.Next)
	pbFile(t, v.path(replayClearMarker), randomID())
	if w := replayCall(s, "list?page=1&next="+c.Next, nil); w.Code != 400 || s.catalog.last.keys != nil || s.catalog.older.last.keys != nil {
		t.Fatal("clear did not invalidate a retry")
	}
}

func TestReplayRetryMiddlePage(t *testing.T) {
	s := newVaultServer(t.TempDir())
	// Force three pages via the existing byte budget.
	for i := range 3 {
		entry := testReplayEntry(t, s, fmt.Sprint(i))
		entry.Raw = []byte(strings.TrimSuffix(string(entry.Raw), "}") + `,"extraData":"` + strings.Repeat("a", replayPageBytes/2) + `"}`)
		replayRequest(t, s, "put", &entry)
	}
	start := catalogPage(t, s, "")
	middle := catalogPage(t, s, "&next="+start.Next)
	if middle.Next == "" || !reflect.DeepEqual(middle, catalogPage(t, s, "&next="+start.Next)) {
		t.Fatal("middle page retry advanced the cursor")
	}
	final := catalogPage(t, s, "&next="+middle.Next)
	if final.Next != "" || len(final.Entries) != 1 || final.Total != 3 {
		t.Fatal("lost the final page after a retry")
	}
	if w := replayCall(s, "list?page=1&next="+start.Next, nil); w.Code != 400 {
		t.Fatal("old token remained usable past the retry window")
	}
}

func catalogPage(t *testing.T, s *server, query string) replayCatalog {
	t.Helper()
	w := replayCall(s, "list?page=1"+query, nil)
	var page replayCatalog
	if w.Code != 200 || json.Unmarshal(w.Body.Bytes(), &page) != nil || page.Entries == nil {
		t.Fatalf("unreadable page %d, %d bytes", w.Code, w.Body.Len())
	}
	return page
}

func TestReplayPagesAndDelta(t *testing.T) {
	root := t.TempDir()
	a, b := newVaultServer(root), newVaultServer(root)
	v := clipVault(filepath.Join(filepath.Dir(a.prefs), "Clips"))
	seed := testReplayEntry(t, a, "seed")
	replayRequest(t, a, "put", &seed)
	version := v.changeID()
	const count = replayPageLimit + 3
	for i := 0; i < count; i++ {
		entry := testReplayEntry(t, a, fmt.Sprint(i))
		replayRequest(t, a, "put", &entry)
	}
	all := catalogPage(t, a, "")
	if all.Delta || all.Next == "" || all.Total != count+1 || len(all.Entries) != replayPageLimit {
		t.Fatal("missing or unbounded first page")
	}
	if bad := replayCall(a, "list?page=1&next=bad-token", nil); bad.Code != 400 {
		t.Fatal("accepted invalid page token")
	}
	if bad := replayCall(b, "list?page=1&next="+all.Next, nil); bad.Code != 400 {
		t.Fatal("accepted token from another session")
	}
	// Another app imports a match during restoration. Its changes arrive
	// in the next delta, rather than invalidating an expensive snapshot.
	extra := testReplayEntry(t, b, "extra")
	replayRequest(t, b, "put", &extra)
	last := catalogPage(t, a, "&next="+all.Next)
	if last.Version != all.Version || last.Next != "" || last.Total != count+1 || last.Delta || len(last.Entries) != 4 {
		t.Fatal("snapshot was unstable")
	}
	seen := map[string]bool{}
	for _, entry := range append(all.Entries, last.Entries...) {
		seen[entry.Source.Key] = true
	}
	if len(seen) != count+1 || seen[extra.Source.Key] {
		t.Fatal("duplicate, missing or premature entry")
	}
	if a.catalog.keys != nil {
		t.Fatal("server kept old snapshot")
	}
	delta := catalogPage(t, a, "&since="+all.Version)
	if !delta.Delta || delta.Total != 1 || len(delta.Entries) != 1 || delta.Entries[0].Source != extra.Source {
		t.Fatal("lost change during snapshot")
	}
	delta = catalogPage(t, a, "&since="+version)
	last = catalogPage(t, a, "&next="+delta.Next)
	if !delta.Delta || delta.Next == "" || delta.Total != count+1 || !last.Delta || last.Next != "" || len(last.Entries) != 4 {
		t.Fatal("delta paging failed")
	}
	// Simulate an inaccessible or removed summary during a slow load.
	keys, err := v.replayKeys()
	if err != nil {
		t.Fatal(err)
	}
	all = catalogPage(t, a, "")
	if err = os.Remove(v.path("replays", keys[len(keys)-1]+".json")); err != nil {
		t.Fatal(err)
	}
	last = catalogPage(t, a, "&next="+all.Next)
	if last.Skipped != 1 || len(last.Repair) != 0 || len(last.Entries) != 4 {
		t.Fatal("one unreadable entry affected other games")
	}
	all = catalogPage(t, a, "")
	replayRequest(t, b, "clear", nil)
	if w := replayCall(a, "list?page=1&next="+all.Next, nil); w.Code != 400 {
		t.Fatal("accepted a continuation after clear")
	}
	if p := catalogPage(t, a, "&recover=1"); p.Total != 0 || p.Skipped != 0 {
		t.Fatal("clear left a recovery candidate")
	}
}

func TestReplayPageBytes(t *testing.T) {
	a := newVaultServer(t.TempDir())
	for i := 0; i < 2; i++ {
		entry := testReplayEntry(t, a, fmt.Sprint(i))
		entry.Raw = []byte(strings.TrimSuffix(string(entry.Raw), "}") + `,"extraData":"` + strings.Repeat("a", replayPageBytes) + `"}`)
		replayRequest(t, a, "put", &entry)
	}
	p := catalogPage(t, a, "")
	if len(p.Entries) != 1 || p.Total != 2 || p.Next == "" {
		t.Fatal("oversized response")
	}
	last := catalogPage(t, a, "&next="+p.Next)
	if len(last.Entries) != 1 || last.Next != "" || p.Entries[0].Source.Key == last.Entries[0].Source.Key {
		t.Fatal("failed to progress after one large game")
	}
}

func TestReplayPageRecovery(t *testing.T) {
	root := t.TempDir()
	a := newVaultServer(root)
	v := clipVault(filepath.Join(filepath.Dir(a.prefs), "Clips"))
	healthy := testReplayEntry(t, a, "healthy")
	broken := testReplayEntry(t, a, "broken summary")
	gone := testReplayEntry(t, a, "missing asset")
	lost := testReplayEntry(t, a, "interrupted upload")
	clip := testReplayEntry(t, a, "clip only")
	for _, entry := range []replayEntry{healthy, broken, gone} {
		replayRequest(t, a, "put", &entry)
	}
	if err := os.Remove(v.path("assets", gone.Source.Key)); err != nil {
		t.Fatal(err)
	}
	corruptPath := v.path("replays", broken.Source.Key+".json")
	if err := os.WriteFile(corruptPath, []byte("{"), 0600); err != nil {
		t.Fatal(err)
	}
	var row vaultClip
	vaultRequest(t, a, "put", vaultClip{Name: "Clip", Replay: &clip.Source, Speed: 1, To: 60}, &row)
	var ok bool
	vaultRequest(t, a, "delete", row, &ok)
	a = newVaultServer(root) // simulate restart
	page := catalogPage(t, a, "")
	if page.Total != 3 || page.Skipped != 2 || len(page.Entries) != 1 || page.Entries[0].Source.Key != healthy.Source.Key || len(page.Repair) != 1 || page.Repair[0].Key != broken.Source.Key {
		t.Fatal("a damaged record hid a game, or a normal load offered an orphan source")
	}
	if b, err := os.ReadFile(corruptPath); err != nil || string(b) != "{" {
		t.Fatal("a read mutated a summary")
	}
	scan := catalogPage(t, a, "&recover=1&since="+page.Version)
	if scan.Total != 4 || scan.Skipped != 3 || len(scan.Repair) != 2 || scan.Delta {
		t.Fatal("expected only recoverable non-clip assets")
	}
	for _, asset := range scan.Repair {
		if filepath.Ext(asset.Name) != ".slp" || asset.Key != broken.Source.Key && asset.Key != lost.Source.Key {
			t.Fatal("unexpected recoverable asset", asset)
		}
	}
	replayRequest(t, a, "put", &broken)
	replayRequest(t, a, "put", &lost)
	page = catalogPage(t, a, "&recover=1")
	if len(page.Repair) != 0 || len(page.Entries) != 3 || page.Skipped != 1 {
		t.Fatal("repaired records did not replace damaged ones")
	}
	for _, op := range []string{"clear", "remember?on=false"} {
		pending := v.path("pending-sync.json")
		if err := os.WriteFile(pending, []byte("{}"), 0600); err != nil {
			t.Fatal(err)
		}
		replayRequest(t, a, op, nil)
		if _, err := os.Stat(pending); !os.IsNotExist(err) {
			t.Fatal("still offering an old sync after", op)
		}
	}
	testReplayEntry(t, a, "clip while paused")
	page = catalogPage(t, a, "&recover=1")
	if page.Remember || page.Total != 0 || len(page.Repair) > 0 {
		t.Fatal("ignored the user's opt-out")
	}
	replayRequest(t, a, "remember?on=true", nil)
	page = catalogPage(t, a, "&recover=1")
	if !page.Remember || page.Total != 0 || len(page.Repair) > 0 {
		t.Fatal("offered a cleared replay")
	}
}
