package main

import (
	"context"
	"crypto/sha256"
	"encoding/json"
	"errors"
	"net/http"
	"os"
	"slices"
	"strings"
	"sync"
	"time"
)

// Keep the list of keys, never all of the replay JSON, between requests.
// The revision is that of the first page. A concurrent import will show
// up on the next delta poll. A clear or opt-out invalidates the cursor.
const (
	replayClearMarker = "replays.cleared"
	replayPageLimit   = 128
	replayPageBytes   = 2 << 20
)

var errCatalogChanged = errors.New("Refresh the replay library. The saved collection changed while it was loading.")

type replayCursor struct {
	next, version, generation string
	delta                     bool
	keys                      []string
	index, summaries, readers int
	sharedLimit               int
	cleared                   time.Time
	last                      replayPageRetry
}

// Keep at most two live reads per desktop process. A second tab opening
// the library or a short poll must not discard a long restore in progress.
type replayCursors struct {
	replayCursor
	older replayCursor
}

// A reply can be lost after its cursor advances. Retain only the preceding
// page's keys and a fingerprint, including for the final page. A retry can
// reread that page but cannot silently substitute changed summary data.
type replayPageRetry struct {
	token            string
	keys             []string
	summaries, total int
	digest           [sha256.Size]byte
}

func replayPageDigest(page replayCatalog) [sha256.Size]byte {
	h := sha256.New()
	enc := json.NewEncoder(h)
	for _, row := range page.Entries {
		// Raw is already validated JSON. Avoid re-encoding all the game
		// events or allocating a second copy of a large summary.
		h.Write(row.Raw)
		row.Raw = nil
		_ = enc.Encode(row)
	}
	_ = enc.Encode(page.Skipped)
	_ = enc.Encode(page.Repair)
	return [sha256.Size]byte(h.Sum(nil))
}

func (cur replayCursor) accepts(token string) bool {
	return token != "" && (token == cur.next || token == cur.last.token)
}

func (cs *replayCursors) get(token, generation string, remember bool) replayCursor {
	var found replayCursor
	for _, cur := range []*replayCursor{&cs.replayCursor, &cs.older} {
		if !remember || cur.generation != generation {
			*cur = replayCursor{}
		} else if cur.accepts(token) {
			found = *cur
		}
	}
	return found
}

func (cs *replayCursors) keep(token string, cur replayCursor) {
	// Prefer replacing an already completed cursor over a live restore.
	if !cs.accepts(token) && (cs.older.accepts(token) || cs.next != "") {
		cs.older = cs.replayCursor
	}
	cs.replayCursor = cur
}

// Assets and metadata are separate commits. Only an explicit recovery may
// offer a replay saved just before an interruption. Do not infer membership
// from the mere presence of a clip, project or archived source.
func (v clipVault) recoveryKeys(ctx context.Context, keys []string, cleared time.Time) ([]string, error) {
	used, err := v.clipReplayReferences()
	if err != nil {
		return nil, errors.New("Could not verify all clip and project references. No recovery changes were made.")
	}
	for _, key := range keys {
		used[key] = true
	}
	start := len(keys)
	err = v.visitReplayKeys(ctx, true, func(key string) {
		if used[key] {
			return
		}
		if _, err := os.Lstat(v.path("replays", key+".json")); !os.IsNotExist(err) {
			return
		}
		info, err := os.Lstat(v.path("assets", key))
		if err == nil && info.Mode().IsRegular() && info.Size() > 0 && info.Size() <= syncReplayLimit && info.ModTime().After(cleared) {
			keys = append(keys, key)
		}
	})
	if err != nil {
		return nil, err
	}
	slices.Sort(keys[start:])
	return keys, nil
}

func (v clipVault) recoveryAsset(key string) (vaultAsset, bool) {
	info, err := os.Lstat(v.path("assets", key))
	if err != nil || !info.Mode().IsRegular() || info.Size() < 1 || info.Size() > syncReplayLimit {
		return vaultAsset{}, false
	}
	return vaultAsset{Key: key, Name: "Recovered-" + strings.TrimPrefix(key, "replay-")[:12] + ".slp", Type: "application/octet-stream", Modified: info.ModTime().UnixMilli()}, true
}

type replayRead struct {
	key, path string
	length    int64
	entry     replayEntry
	err       error
}

// Directory walks on a cold disk can block unrelated profile saves. Snapshot
// only names outside library.lock. A writer changing the generation, revision
// or directory during the scan falls back to the original locked walk.
// Never hold an open summary outside this lock: on Windows that can prevent
// the writer from atomically replacing even a file opened with delete sharing.
func (v clipVault) lockReplayRequest(r *http.Request, scan func(context.Context) ([]string, error)) (*os.File, []string, error) {
	ctx := r.Context()
	lock, err := v.lock(ctx)
	if err != nil || r.URL.Path != "/api/replays/list" {
		return lock, nil, err
	}
	q := r.URL.Query()
	if q.Get("page") != "1" || q.Get("next") != "" || q.Get("since") != "" || q.Get("recover") == "1" {
		return lock, nil, nil
	}
	if enabled, err := v.remembersReplays(); err != nil || !enabled {
		return lock, nil, nil
	}
	version := v.changeID()
	generation, err := v.replayGeneration()
	if err != nil || !vaultID.MatchString(version) {
		return lock, nil, nil
	}
	dir := v.path("replays")
	before, err := os.Lstat(dir)
	if err != nil || !before.IsDir() || before.Mode()&os.ModeSymlink != 0 {
		return lock, nil, nil
	}
	lock.Close()
	keys, scanErr := scan(ctx)
	lock, err = v.lock(ctx)
	if err != nil || scanErr != nil {
		return lock, nil, err
	}
	now, err := v.replayGeneration()
	if err != nil || generation != now || version != v.changeID() {
		return lock, nil, nil
	}
	after, err := os.Lstat(dir)
	if err != nil || !after.IsDir() || !before.ModTime().Equal(after.ModTime()) || !os.SameFile(before, after) {
		return lock, nil, nil
	}
	return lock, keys, nil
}

// Keep the count and byte limits. Also yield a partially filled page when
// slow reads would monopolize the cross-process lock. This does not cancel
// a read in flight. The next request continues at the first unclaimed key.
func (v clipVault) replayBatch(ctx context.Context, cur *replayCursor, paged bool) ([]replayRead, error) {
	if cur.sharedLimit > 1 {
		_, free := physicalMemoryMB()
		cur.readers = sharedCatalogLanes(cur.sharedLimit, free)
	}
	var until time.Time
	if paged && len(cur.keys) > 2*replayPageLimit {
		until = time.Now().Add(250 * time.Millisecond)
	}
	return v.readReplayBatch(ctx, cur, paged, until)
}

func (v clipVault) readReplayBatch(ctx context.Context, cur *replayCursor, paged bool, until time.Time) ([]replayRead, error) {
	count := min(len(cur.keys)-cur.index, replayPageLimit)
	rows := make([]replayRead, count)
	var mu sync.Mutex
	var size int64
	n := 0
	// Reserve in key order. While one lane checks the next size, another
	// can read and validate the previous record. Only the first may exceed
	// the page budget. Workers always write to distinct, fixed slots.
	next := func() *replayRead {
		mu.Lock()
		defer mu.Unlock()
		if n == count || size >= replayPageBytes || ctx.Err() != nil ||
			(n > 0 && !until.IsZero() && time.Now().After(until)) {
			return nil
		}
		row := &rows[n]
		row.key = cur.keys[cur.index]
		if cur.index < cur.summaries {
			row.path, row.length, row.err = v.replaySummaryPath(row.key)
			if n > 0 && size+row.length > replayPageBytes {
				count = n
				return nil
			}
			size += row.length
		}
		n++
		cur.index++
		return row
	}
	read := func() {
		for r := next(); r != nil; r = next() {
			if r.path != "" {
				r.entry, r.err = v.readReplaySummary(r.key, r.path, paged, r.length)
			}
		}
	}
	var wg sync.WaitGroup
	readers := min(count, max(1, cur.readers))
	for i := 1; i < readers; i++ {
		wg.Add(1)
		go func() { defer wg.Done(); read() }()
	}
	read()
	wg.Wait()
	return rows[:n], ctx.Err()
}

// Caller holds library.lock. A page cap bounds both the service's encoding
// buffer and the browser's transient JSON string. Permit one larger game to
// make progress. Older desktop clients keep the unpaged response format.
func (s *server) replayPage(r *http.Request, v clipVault, remember bool, prepared []string) (replayCatalog, error) {
	q, ctx := r.URL.Query(), r.Context()
	paged, recoverMissing := q.Get("page") == "1", q.Get("recover") == "1"
	out := replayCatalog{Remember: remember, Version: v.changeID(), Entries: []replayEntry{}}
	var cur replayCursor
	var token string
	if paged {
		generation, err := v.replayGeneration()
		if err != nil {
			return out, err
		}
		out.Generation = generation
		token = q.Get("next")
		s.mu.Lock()
		cur = s.catalog.get(token, generation, remember)
		s.mu.Unlock()
		if token != "" && !cur.accepts(token) {
			return out, errCatalogChanged
		}
	}
	if !remember {
		return out, nil
	}
	var cleared time.Time
	if info, err := os.Lstat(v.path(replayClearMarker)); err == nil {
		cleared = info.ModTime()
	} else if !os.IsNotExist(err) {
		return out, err
	}
	retry := token != "" && token == cur.last.token
	if token != "" {
		if !cleared.Equal(cur.cleared) {
			return out, errCatalogChanged
		}
		if retry {
			cur.keys, cur.index, cur.summaries = cur.last.keys, 0, cur.last.summaries
		}
	} else {
		cur.version, cur.cleared, cur.generation = out.Version, cleared, out.Generation
		if since := q.Get("since"); since != "" && !recoverMissing {
			cur.keys, cur.delta = v.changedReplayKeys(since, cur.version)
		}
		if prepared != nil {
			cur.keys = prepared
		} else if !cur.delta {
			keys, err := v.replayKeysContext(ctx)
			if err != nil {
				return out, err
			}
			cur.keys = keys
		}
		cur.summaries = len(cur.keys)
		if paged && cur.summaries >= 8 {
			// Honor Legacy and low-memory/single-worker settings. No need to
			// load the profile on the common one- or two-game delta poll.
			p := performanceOptions(withPerformance(ctx, s.prefs))
			cur.readers = probeLanes(p, 2)
			if r.URL.Path == "/api/shared/list" && cur.summaries > 2*replayPageLimit {
				cur.sharedLimit = sharedCatalogLimit(p)
				cur.readers = cur.sharedLimit
			}
		}
		if paged && recoverMissing {
			keys, err := v.recoveryKeys(ctx, cur.keys, cleared)
			if err != nil {
				return out, err
			}
			cur.keys = keys
		}
	}
	out.Version, out.Delta, out.Total = cur.version, cur.delta, len(cur.keys)
	start := cur.index
	for cur.index < out.Total {
		rows, err := v.replayBatch(ctx, &cur, paged)
		if err != nil {
			return out, err
		}
		for _, row := range rows {
			if row.err != nil || row.entry.Source.Key == "" {
				out.Skipped++
				// Never rewrite an unreadable record. A corrupt or interrupted
				// one can be rebuilt by the parser from its immutable source.
				if paged && row.err == nil {
					if asset, ok := v.recoveryAsset(row.key); ok {
						out.Repair = append(out.Repair, asset)
					}
				}
				continue
			}
			out.Entries = append(out.Entries, row.entry)
		}
		if paged {
			break
		}
	}
	if retry {
		if cur.index != out.Total || replayPageDigest(out) != cur.last.digest {
			return out, errCatalogChanged
		}
		out.Total, out.Next = cur.last.total, cur.next
		return out, nil
	}
	if token != "" {
		cur.last = replayPageRetry{
			token: token, keys: slices.Clone(cur.keys[start:cur.index]), total: out.Total,
			summaries: max(0, min(cur.summaries, cur.index)-start), digest: replayPageDigest(out),
		}
	}
	if cur.index < out.Total {
		cur.next = randomID()
		out.Next = cur.next
	} else {
		cur.next, cur.keys = "", nil
	}
	if token != "" || out.Next != "" {
		s.mu.Lock()
		s.catalog.keep(token, cur)
		s.mu.Unlock()
	}
	return out, nil
}
