package main

import (
	"context"
	"errors"
	"fmt"
	"net/http/httptest"
	"os"
	"path/filepath"
	"strings"
	"testing"
	"time"
)

func TestCatalogRolloverKeepsRecentChanges(t *testing.T) {
	root := t.TempDir()
	writer, reader := newVaultServer(root), newVaultServer(root)
	v := clipVault(filepath.Join(filepath.Dir(writer.prefs), "Clips"))
	old := testReplayEntry(t, writer, "not in the delta")
	a := testReplayEntry(t, writer, "updated before rotation")
	b := testReplayEntry(t, writer, "updated after rotation")
	replayRequest(t, writer, "put", &old)
	replayRequest(t, writer, "put", &a)

	// Fill the journal with updates to the same replay. Make the latest
	// revision match the app's actual current revision, then rotate via put.
	rev := func(n int) string { return fmt.Sprintf("%040x", n) }
	change := func(before, after string) string { return before + " " + after + " " + a.Source.Key + "\n" }
	n := catalogJournalLimit / len(change(rev(0), rev(1)))
	var journal strings.Builder
	journal.Grow(catalogJournalLimit)
	for i := 0; i < n-1; i++ {
		journal.WriteString(change(rev(i), rev(i+1)))
	}
	journal.WriteString(change(rev(n-1), v.changeID()))
	path := v.path("catalog.delta")
	if err := os.WriteFile(path, []byte(journal.String()), 0600); err != nil {
		t.Fatal(err)
	}
	replayRequest(t, writer, "put", &b)
	if info, err := os.Stat(path); err != nil || info.Size() > catalogJournalLimit {
		t.Fatal("journal grew beyond its limit", err)
	}

	for _, since := range []string{rev(n - 1), rev(n - 80), rev(n - 12000)} {
		page := catalogPage(t, reader, "&since="+since)
		if !page.Delta || len(page.Entries) != 2 || page.Total != 2 || page.Entries[0].Source.Key >= page.Entries[1].Source.Key {
			t.Fatalf("lost changes, returned duplicates or forced full refresh at %s", since)
		}
		for _, e := range page.Entries {
			if e.Source != a.Source && e.Source != b.Source {
				t.Fatal("included an unchanged replay")
			}
		}
	}
	// Older cursors and gaps in prior blocks must still get the full library.
	requireFull := func(since string) {
		t.Helper()
		if p := catalogPage(t, reader, "&since="+since); p.Delta || p.Total != 3 {
			t.Fatal("trusted an incomplete chain")
		}
	}
	requireFull(rev(0))
	data, err := os.ReadFile(path)
	if err != nil {
		t.Fatal(err)
	}
	broken := strings.Replace(string(data), change(rev(n-50), rev(n-49)), change(rev(n-50), rev(1)), 1)
	if err := os.WriteFile(path, []byte(broken), 0600); err != nil {
		t.Fatal(err)
	}
	requireFull(rev(n - 80))
}

func TestReplayReadOrderAndBounds(t *testing.T) {
	s := newVaultServer(t.TempDir())
	v := clipVault(filepath.Join(filepath.Dir(s.prefs), "Clips"))
	var keys []string
	for i := range 10 {
		e := testReplayEntry(t, s, fmt.Sprint(i))
		if i == 3 {
			e.Raw = []byte(strings.TrimSuffix(string(e.Raw), "}") + `,"large":"` + strings.Repeat("a", replayPageBytes) + `"}`)
		}
		replayRequest(t, s, "put", &e)
		keys = append(keys, e.Source.Key)
	}
	if err := os.Remove(v.path("replays", keys[6]+".json")); err != nil {
		t.Fatal(err)
	}
	if err := os.WriteFile(v.path("replays", keys[8]+".json"), []byte("{"), 0600); err != nil {
		t.Fatal(err)
	}
	for _, readers := range []int{1, 2, 4} {
		cur := replayCursor{keys: keys, summaries: len(keys), readers: readers}
		ctx, cancel := context.WithCancel(context.Background())
		cancel()
		if _, err := v.replayBatch(ctx, &cur, true); !errors.Is(err, context.Canceled) || cur.index != 0 {
			t.Fatal("ignored cancelled request")
		}
		for _, want := range []int{3, 1, 6} {
			start := cur.index
			rows, err := v.replayBatch(context.Background(), &cur, true)
			if err != nil || len(rows) != want || cur.index != start+want {
				t.Fatalf("expected %d rows, got %d: %v", want, len(rows), err)
			}
			for i, row := range rows {
				index := start + i
				if row.key != keys[index] {
					t.Fatal("records reordered")
				}
				if index == 6 {
					if !os.IsNotExist(row.err) {
						t.Fatal("unreadable summary offered for recovery")
					}
				} else if index == 8 {
					if row.err != nil || row.entry.Source.Key != "" {
						t.Fatal("damaged summary not eligible for explicit recovery")
					}
				} else if row.err != nil || row.entry.Source.Key != row.key {
					t.Fatal("a healthy record was lost")
				}
			}
		}
	}
}

func TestWatchIndexCacheFollowsAtomicChanges(t *testing.T) {
	s, v, c := syncTest101(t)
	w := &s.watch101
	stamp := time.Unix(1730000000, 0)
	write := func() string {
		t.Helper()
		state := watchIndex{ID: randomID(), Root: watchRoot(c.Replay), Seen: map[string]watchStamp{"key": {Size: 34, Modified: 55}}}
		if err := v.writeWatch101(state); err != nil {
			t.Fatal(err)
		}
		if err := os.Chtimes(v.path(watchFile101), stamp, stamp); err != nil {
			t.Fatal(err)
		}
		return state.ID
	}
	id := write()
	if st, err := s.configureWatch(t.Context(), v, c, ""); err != nil || !st.Enabled || st.OtherFolder {
		t.Fatal("watch control did not see initial index", st, err)
	}
	if entry := w.cache.Load(); entry == nil || entry.state.Seen != nil {
		t.Fatal("idle window retained the full folder index")
	}
	if state, err := w.readWatch(v, true); err != nil || state.ID != id || state.Seen["key"].Size != 34 {
		t.Fatal("poll used a header without its seen list")
	}
	first := w.cache.Load()
	if _, err := s.configureWatch(t.Context(), v, c, ""); err != nil || first != w.cache.Load() {
		t.Fatal("unchanged status replaced the current snapshot")
	}
	// The other app may re-enable the same folder in the same clock tick.
	id = write()
	if state, err := w.readWatch(v, true); err != nil || state.ID != id || w.cache.Load() == first {
		t.Fatal("ignored replacement with identical size and timestamp")
	}
	if err := savePerformance(string(v), watchFile101, []byte("{")); err != nil {
		t.Fatal(err)
	}
	if _, err := w.readWatch(v, true); err == nil {
		t.Fatal("kept using a cached index after corruption")
	}
	if err := v.stopReplayWatcher(); err != nil {
		t.Fatal(err)
	}
	if state, err := w.readWatch(v, true); err != nil || state.ID != "" || w.cache.Load() != nil {
		t.Fatal("watch remained active after another window stopped it")
	}
}

func TestReplayDirectoryBatches(t *testing.T) {
	v := clipVault(t.TempDir())
	if err := os.Mkdir(v.path("replays"), 0700); err != nil {
		t.Fatal(err)
	}
	key := func(i int) string { return fmt.Sprintf("replay-%064x", i) }
	const count = 1031
	for i := count; i > 0; i-- {
		if err := os.WriteFile(v.path("replays", key(i)+".json"), nil, 0600); err != nil {
			t.Fatal(err)
		}
	}
	for _, name := range []string{key(0), key(0) + ".json.tmp", "replay-short.json"} {
		if err := os.WriteFile(v.path("replays", name), nil, 0600); err != nil {
			t.Fatal(err)
		}
	}
	if err := os.Mkdir(v.path("replays", key(count+1)+".json"), 0700); err != nil {
		t.Fatal(err)
	}
	keys, err := v.replayKeys()
	if err != nil || len(keys) != count {
		t.Fatal("unexpected replay count", len(keys), err)
	}
	for i, k := range keys {
		if k != key(i+1) {
			t.Fatal("skipped, duplicated or unsorted replay key", i)
		}
	}
	ctx, cancel := context.WithCancel(t.Context())
	defer cancel()
	seen := 0
	err = v.visitReplayKeys(ctx, false, func(string) { seen++; cancel() })
	if !errors.Is(err, context.Canceled) || seen >= count {
		t.Fatal("ignored cancellation")
	}
}

func TestReplayUnlockedWalkRechecksWriters(t *testing.T) {
	for _, change := range []string{"none", "save", "clear", "disable", "scan failure"} {
		t.Run(change, func(t *testing.T) {
			root := t.TempDir()
			reader, writer := newVaultServer(root), newVaultServer(root)
			v := clipVault(filepath.Join(filepath.Dir(reader.prefs), "Clips"))
			first := testReplayEntry(t, writer, "one")
			second := testReplayEntry(t, writer, "two")
			replayRequest(t, writer, "put", &first)
			req := httptest.NewRequest("POST", "/api/replays/list?page=1", nil)
			scanned := false
			// Interleave an actual writer after enumeration, before publication.
			// Acquiring the other handle also checks that profile saves can run.
			lock, prepared, err := v.lockReplayRequest(req, func(ctx context.Context) ([]string, error) {
				scanned = true
				keys, err := v.replayKeysContext(ctx)
				if err != nil || len(keys) != 1 {
					t.Fatal("could not enumerate saved row", err)
				}
				free, err := tryVaultLock(v.path("library.lock"))
				if err != nil {
					t.Fatal("directory scan blocked another app", err)
				}
				free.Close()
				switch change {
				case "save":
					replayRequest(t, writer, "put", &second)
				case "clear":
					replayRequest(t, writer, "clear", nil)
				case "disable":
					replayRequest(t, writer, "remember?on=false", nil)
				case "scan failure":
					return keys, os.ErrPermission
				}
				return keys, nil
			})
			if err != nil {
				t.Fatal(err)
			}
			defer lock.Close()
			if !scanned || (prepared != nil) != (change == "none") {
				t.Fatal("reused an invalid snapshot or did not scan")
			}
			remember, err := v.remembersReplays()
			if err != nil {
				t.Fatal(err)
			}
			page, err := reader.replayPage(req, v, remember, prepared)
			want := map[string]int{"none": 1, "save": 2, "scan failure": 1}[change]
			if err != nil || page.Total != want || len(page.Entries) != want || page.Skipped != 0 || page.Remember != (change != "disable") {
				t.Fatal("stale index after concurrent edit", err)
			}
		})
	}
}

func TestReplayPageYieldsWithoutLosingKeys(t *testing.T) {
	s := newVaultServer(t.TempDir())
	v := clipVault(filepath.Join(filepath.Dir(s.prefs), "Clips"))
	for i := range 5 {
		entry := testReplayEntry(t, s, fmt.Sprint(i))
		replayRequest(t, s, "put", &entry)
	}
	keys, err := v.replayKeys()
	if err != nil {
		t.Fatal(err)
	}
	cur := replayCursor{keys: keys, summaries: len(keys), readers: 2}
	for i, key := range keys {
		rows, err := v.readReplayBatch(t.Context(), &cur, true, time.Now().Add(-time.Second))
		if err != nil || len(rows) != 1 || cur.index != i+1 || rows[0].entry.Source.Key != key {
			t.Fatal("lost, reordered or skipped an entry while yielding", i, err)
		}
	}
}

func TestReplayReadRejectsChangedSize(t *testing.T) {
	s := newVaultServer(t.TempDir())
	v := clipVault(filepath.Join(filepath.Dir(s.prefs), "Clips"))
	e := testReplayEntry(t, s, "saved")
	replayRequest(t, s, "put", &e)
	path, n, err := v.replaySummaryPath(e.Source.Key)
	if err != nil || n < 2 {
		t.Fatal(err)
	}
	// Valid JSON with trailing whitespace must still match the reservation.
	for _, reserved := range []int64{n - 1, n + 1} {
		if _, err := v.readReplaySummary(e.Source.Key, path, true, reserved); !errors.Is(err, errCatalogChanged) {
			t.Fatal("a changed file exceeded or underfilled the reserved length", err)
		}
	}
	if row, err := v.readReplaySummary(e.Source.Key, path, true, n); err != nil || row.Source.Key != e.Source.Key {
		t.Fatal("valid summary did not survive the length check", err)
	}
}
