package main

import (
	"context"
	"crypto/sha256"
	"encoding/json"
	"errors"
	"fmt"
	"net/http"
	"net/http/httptest"
	"os"
	"path/filepath"
	"reflect"
	"strings"
	"testing"
	"time"
)

func sharedCatalogCall(s *server, route string) *httptest.ResponseRecorder {
	r := httptest.NewRequest(http.MethodPost, "http://"+s.host+"/api/shared/"+route, nil)
	r.Header.Set("X-Studio-Session", s.secret)
	w := httptest.NewRecorder()
	s.ServeHTTP(w, r)
	return w
}

func sharedCatalogPage(t *testing.T, s *server, suffix string) replayCatalog {
	t.Helper()
	w := sharedCatalogCall(s, "list?page=1"+suffix)
	var page replayCatalog
	if w.Code != 200 || json.Unmarshal(w.Body.Bytes(), &page) != nil || page.Entries == nil {
		t.Fatalf("could not load shared replay page: %d", w.Code)
	}
	return page
}

func sharedCatalogFixture(t *testing.T) (*server, *server, clipVault) {
	t.Helper()
	owner, dev := newVaultServer(t.TempDir()), newVaultServer(t.TempDir())
	v := clipVault(filepath.Join(filepath.Dir(owner.prefs), "Clips"))
	dev.shared.root = v
	return owner, dev, v
}

func sharedTree(t *testing.T, root string) map[string]string {
	t.Helper()
	snapshot := make(map[string]string)
	err := filepath.Walk(root, func(path string, info os.FileInfo, err error) error {
		if err != nil {
			return err
		}
		value := fmt.Sprintf("%d %v", info.ModTime().UnixNano(), info.Mode())
		if !info.IsDir() {
			value += fmt.Sprintf(" %x", sha256.Sum256([]byte(pbRead(t, path))))
		}
		snapshot[path] = value
		return nil
	})
	if err != nil {
		t.Fatal(err)
	}
	return snapshot
}

func TestSharedCatalogNoCreationOrExposure(t *testing.T) {
	owner, dev, v := sharedCatalogFixture(t)
	for _, s := range []*server{owner, dev} {
		if w := sharedCatalogCall(s, "status"); w.Code != 404 {
			t.Fatal("inactive or missing source did not stay private", w.Code)
		}
	}
	if _, err := os.Stat(string(v)); !os.IsNotExist(err) {
		t.Fatal("created an installed directory")
	}
	pbFile(t, v.path("records", "private.json"), "unrelated")
	if w := sharedCatalogCall(dev, "list?page=1"); w.Code != 404 {
		t.Fatal("opened a library without a lock", w.Code)
	}
	if _, err := os.Stat(v.path("library.lock")); !os.IsNotExist(err) {
		t.Fatal("created a library lock")
	}
	pbFile(t, v.path("library.lock"), "intact")
	pbFile(t, v.path("catalog.rev"), strings.Repeat("z", 40))
	if w := sharedCatalogCall(dev, "status"); w.Code != 503 || strings.Contains(w.Body.String(), "zzzz") {
		t.Fatal("reflected a malformed revision")
	}
	pbFile(t, v.path("catalog.rev"), randomID())
	for _, route := range []string{"list", "list?page=0", "list?page=1&recover=1", "list?page=1&path=other",
		"list?page=1&next=bad", "list?page=1&page=1", "status?dir=other", "list?page=1&since=bad"} {
		if w := sharedCatalogCall(dev, route); w.Code != 400 {
			t.Fatal("accepted an unsupported query", route, w.Code)
		}
	}
	for _, method := range []string{http.MethodGet, http.MethodPost} {
		req := httptest.NewRequest(method, "http://"+dev.host+"/api/shared/list?page=1", nil)
		if method == http.MethodGet {
			req.Header.Set("X-Studio-Session", dev.secret)
		}
		w := httptest.NewRecorder()
		dev.ServeHTTP(w, req)
		if w.Code != 403 {
			t.Fatal("expected authenticated POST only", w.Code)
		}
	}
	if page := sharedCatalogPage(t, dev, ""); !page.Remember || page.Total != 0 || page.Generation != "initial" {
		t.Fatal("empty library reported data")
	}
	if _, err := os.Stat(filepath.Dir(dev.prefs)); !os.IsNotExist(err) {
		t.Fatal("shared read created private settings")
	}
}

func TestSharedCatalogPaginationAndLiveDelta(t *testing.T) {
	owner, dev, v := sharedCatalogFixture(t)
	pbFile(t, v.path("library.lock"), "")
	pbFile(t, v.path("catalog.rev"), randomID())
	pbFile(t, v.path("records", "protected.json"), "private-clip")
	pbFile(t, v.path("drafts", "draft.json"), "private-draft")
	pbFile(t, owner.prefs, "private-settings")
	for i := range replayPageLimit + 3 {
		id := fmt.Sprintf("%064x", i)
		key := "replay-" + id
		pbFile(t, v.path("assets", key), "x")
		pbFile(t, v.path("replays", key+".json"), `{"raw":{"id":"`+id+`","players":[{},{}]},"source":{"key":"`+key+`","name":"test.slp"}}`)
	}
	orphan := "replay-" + strings.Repeat("d", 64)
	pbFile(t, v.path("assets", orphan), "clip-only")
	broken := "replay-" + strings.Repeat("e", 64)
	pbFile(t, v.path("replays", broken+".json"), "{")
	pbFile(t, v.path("assets", broken), "invalid")
	before := sharedTree(t, filepath.Dir(owner.prefs))
	w := sharedCatalogCall(dev, "status")
	var status sharedCatalogStatus
	if w.Code != 200 || json.Unmarshal(w.Body.Bytes(), &status) != nil || !status.Remember || status.Generation != "initial" || status.Version != v.changeID() {
		t.Fatal("incorrect shared status")
	}
	a := sharedCatalogPage(t, dev, "")
	if a.Total != replayPageLimit+4 || len(a.Entries) != replayPageLimit || a.Next == "" || a.Version != status.Version {
		t.Fatal("unbounded page or exposed a clip-only source")
	}
	if w := replayCall(dev, "list?page=1&next="+a.Next, nil); w.Code != 400 {
		t.Fatal("shared cursor crossed into the development library")
	}
	b := sharedCatalogPage(t, dev, "&next="+a.Next)
	if b.Next != "" || len(b.Entries) != 3 || b.Skipped != 1 || len(b.Repair) != 0 ||
		!reflect.DeepEqual(b, sharedCatalogPage(t, dev, "&next="+a.Next)) {
		t.Fatal("shared retry, skip count or isolation failed")
	}
	if !reflect.DeepEqual(before, sharedTree(t, filepath.Dir(owner.prefs))) {
		t.Fatal("shared reads changed installed files")
	}
	added := testReplayEntry(t, owner, "new replay")
	replayRequest(t, owner, "put", &added)
	delta := sharedCatalogPage(t, dev, "&since="+a.Version)
	if !delta.Delta || delta.Total != 1 || len(delta.Entries) != 1 || delta.Entries[0].Source.Key != added.Source.Key {
		t.Fatal("missed a new installed replay")
	}
	if same := sharedCatalogPage(t, dev, "&since="+delta.Version); !same.Delta || same.Total != 0 {
		t.Fatal("unchanged catalog forced a reload")
	}
	pending := sharedCatalogPage(t, dev, "")
	pbFile(t, v.path(replayClearMarker), randomID())
	if w := sharedCatalogCall(dev, "list?page=1&next="+pending.Next); w.Code != 400 {
		t.Fatal("clear did not invalidate shared cursor")
	}
	pbFile(t, v.path("replays.off"), "")
	if off := sharedCatalogPage(t, dev, ""); off.Remember || off.Total != 0 || len(off.Entries) != 0 {
		t.Fatal("opt-out exposed entries")
	}
	if _, lock, err := dev.sharedRead(t.Context()); lock != nil || !errors.Is(err, errReplayOptOut) {
		t.Fatal("opt-out exposed an asset")
	}
}

func TestSharedCatalogReadLock(t *testing.T) {
	_, dev, v := sharedCatalogFixture(t)
	pbFile(t, v.path("library.lock"), "keep this")
	_, reader, err := dev.sharedRead(t.Context())
	if err != nil {
		t.Fatal(err)
	}
	if _, err = reader.Write([]byte("no")); err == nil {
		reader.Close()
		t.Fatal("installed lock opened for writing")
	}
	if f, err := tryVaultLock(v.path("library.lock")); !errors.Is(err, errVaultBusy) {
		if f != nil {
			f.Close()
		}
		reader.Close()
		t.Fatal("reader failed to exclude a writer", err)
	}
	reader.Close()
	writer, err := v.lock(t.Context())
	if err != nil {
		t.Fatal(err)
	}
	ctx, cancel := context.WithTimeout(t.Context(), 30*time.Millisecond)
	defer cancel()
	_, handle, err := dev.sharedRead(ctx)
	writer.Close()
	if handle != nil || !errors.Is(err, errVaultBusy) {
		t.Fatal("read did not honor a writer or cancellation", err)
	}
	if pbRead(t, v.path("library.lock")) != "keep this" {
		t.Fatal("lock contents changed")
	}
}

func TestSharedCatalogReaders(t *testing.T) {
	for _, tc := range []struct {
		profile        string
		cores, workers int
		legacy         bool
		want           int
	}{
		{"balanced", 8, 1, false, 4}, {"performance", 3, 2, false, 3},
		{"quick", 1, 1, false, 1}, {"maximum", 64, 4, false, 4},
		{"balanced", 8, 2, true, 1}, {"classic", 8, 1, false, 1},
		{"eco", 8, 1, false, 1}, {"potato", 8, 1, false, 1},
		{"custom", 8, 1, false, 1}, {"custom", 8, 2, false, 2},
		{"custom", 8, 4, false, 4}, {"unknown", 8, 4, false, 1},
	} {
		p := performanceState{Profile: tc.profile, Cores: tc.cores, SyncWorkers: tc.workers, Legacy: tc.legacy}
		if got := sharedCatalogLimit(p); got != tc.want {
			t.Fatalf("reader policy %+v returned %d", tc, got)
		}
	}
	for _, tc := range []struct {
		free uint64
		want int
	}{
		{0, 1}, {511, 1}, {512, 2}, {639, 2}, {640, 4}, {4096, 4}, {490, 1}, {900, 4},
	} {
		if got := sharedCatalogLanes(4, tc.free); got != tc.want || sharedCatalogLanes(1, tc.free) != 1 || sharedCatalogLanes(2, tc.free) > 2 {
			t.Fatalf("available %d MiB returned %d readers", tc.free, got)
		}
	}
}
