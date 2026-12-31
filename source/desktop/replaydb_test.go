package main

import (
	"bytes"
	"encoding/json"
	"net/http/httptest"
	"os"
	"path/filepath"
	"strings"
	"testing"
)

func replayCall(s *server, path string, data []byte) *httptest.ResponseRecorder {
	r := httptest.NewRequest("POST", "http://"+s.host+"/api/replays/"+path, bytes.NewReader(data))
	r.Header.Set("X-Studio-Session", s.secret)
	w := httptest.NewRecorder()
	s.ServeHTTP(w, r)
	return w
}
func replayRequest(t *testing.T, s *server, path string, e *replayEntry) replayCatalog {
	t.Helper()
	var data []byte
	if e != nil {
		var err error
		data, err = json.Marshal(e)
		if err != nil {
			t.Fatal(err)
		}
	}
	if path == "put" {
		v := clipVault(filepath.Join(filepath.Dir(s.prefs), "Clips"))
		generation, err := v.replayGeneration()
		if err != nil {
			t.Fatal(err)
		}
		path += "?generation=" + generation
	}
	w := replayCall(s, path, data)
	if w.Code != 200 {
		t.Fatalf("%s failed with %d %s", path, w.Code, w.Body)
	}
	var result replayCatalog
	if path == "list" || path == "status" {
		if err := json.Unmarshal(w.Body.Bytes(), &result); err != nil {
			t.Fatal(err)
		}
	} else if strings.TrimSpace(w.Body.String()) != "true" {
		t.Fatalf("%s returned %s", path, w.Body)
	}
	return result
}
func testReplayEntry(t *testing.T, s *server, contents string) replayEntry {
	t.Helper()
	var source vaultAsset
	vaultRequest(t, s, "upload?kind=replay", contents, &source)
	source.Name = "match.SLP"
	source.Modified = 4683000
	id := strings.TrimPrefix(source.Key, "replay-")
	raw := json.RawMessage(`{"id":"` + id + `","players":[{"tag":"Hash","combos":[{"last":38}]},{"tag":"Fox"}],"extra":98877665544332211}`)
	return replayEntry{Raw: raw, Source: source, Size: 999}
}

func TestReplayDBDefaultAndOptOut(t *testing.T) {
	d := t.TempDir()
	a, b := newVaultServer(d), newVaultServer(d)
	view := replayRequest(t, a, "list", nil)
	if !view.Remember || view.Entries == nil || len(view.Entries) != 0 {
		t.Fatalf("unexpected first launch %+v", view)
	}
	if !replayRequest(t, b, "status", nil).Remember {
		t.Fatal("remember must default to enabled")
	}
	const content = "replay a"
	e := testReplayEntry(t, a, content)
	replayRequest(t, a, "put", &e)
	replayRequest(t, b, "put", &e)
	view = replayRequest(t, newVaultServer(d), "list", nil)
	if len(view.Entries) != 1 || view.Entries[0].Size != int64(len(content)) || view.Entries[0].Source != e.Source || !bytes.Equal(view.Entries[0].Raw, e.Raw) {
		t.Fatalf("lost or duplicated summary %+v", view)
	}
	replayRequest(t, b, "remember?on=false", nil)
	view = replayRequest(t, newVaultServer(d), "list", nil)
	if view.Remember || len(view.Entries) != 0 || replayRequest(t, a, "status", nil).Remember {
		t.Fatal("opt-out did not persist across editions")
	}
	data, _ := json.Marshal(e)
	if w := replayCall(a, "put", data); w.Code != 409 {
		t.Fatalf("opt-out ignored: %d %s", w.Code, w.Body)
	}
	if w := vaultPost(a, "asset?key="+e.Source.Key, nil); w.Code != 404 {
		t.Fatal("unreferenced remembered copy still present")
	}
	replayRequest(t, b, "clear", nil)
	if replayRequest(t, a, "status", nil).Remember {
		t.Fatal("clear overwrote opt-out")
	}
	replayRequest(t, a, "remember?on=true", nil)
	if !replayRequest(t, b, "status", nil).Remember {
		t.Fatal("enable did not propagate")
	}
	e = testReplayEntry(t, b, content)
	replayRequest(t, b, "put", &e)
	replayRequest(t, a, "clear", nil)
	view = replayRequest(t, b, "list", nil)
	if !view.Remember || len(view.Entries) != 0 {
		t.Fatal("clear should not disable remembering")
	}
}

func TestReplayDBPreservesClipSources(t *testing.T) {
	d := t.TempDir()
	a, b := newVaultServer(d), newVaultServer(d)
	keys := map[string]string{}
	for _, content := range []string{"active", "archived", "unreferenced", "unrelated"} {
		entry := testReplayEntry(t, a, content)
		keys[content] = entry.Source.Key
		if content == "unrelated" {
			continue
		}
		replayRequest(t, a, "put", &entry)
		if content == "unreferenced" {
			continue
		}
		c := vaultClip{Name: content, Replay: &entry.Source, Speed: 1, To: 12}
		var saved vaultClip
		vaultRequest(t, b, "put", c, &saved)
		if content == "archived" {
			var ok bool
			vaultRequest(t, b, "delete", saved, &ok)
		}
	}
	replayRequest(t, b, "clear", nil)
	if len(replayRequest(t, a, "list", nil).Entries) != 0 {
		t.Fatal("replay list was not emptied")
	}
	for content, key := range keys {
		w := vaultPost(a, "asset?key="+key, nil)
		if content == "unreferenced" {
			if w.Code != 404 {
				t.Fatal("orphaned copy retained")
			}
		} else if w.Code != 200 || w.Body.String() != content {
			t.Errorf("lost %s clip data", content)
		}
	}
}

func TestReplayDBRejectsInvalidSource(t *testing.T) {
	d := t.TempDir()
	a := newVaultServer(d)
	e := testReplayEntry(t, a, "real")
	for _, raw := range []string{`{}`, `{"id":"../match"}`, `{"id":"` + strings.Repeat("0", 64) + `"}`} {
		e.Raw = json.RawMessage(raw)
		body, _ := json.Marshal(e)
		if w := replayCall(a, "put?generation=initial", body); w.Code != 400 {
			t.Fatalf("accepted %s", raw)
		}
	}
	if w := replayCall(a, "remember?on=0", nil); w.Code != 400 {
		t.Fatal("accepted invalid preference")
	}
	e = testReplayEntry(t, a, "real")
	replayRequest(t, a, "put", &e)
	dir := filepath.Join(d, "Melee Studio", "Clips", "records")
	if err := os.MkdirAll(dir, 0700); err != nil {
		t.Fatal(err)
	}
	if err := os.WriteFile(filepath.Join(dir, randomID()+".json"), []byte("damaged"), 0600); err != nil {
		t.Fatal(err)
	}
	replayRequest(t, a, "clear", nil)
	if w := vaultPost(a, "asset?key="+e.Source.Key, nil); w.Code != 200 {
		t.Fatal("unverified clip source was deleted")
	}
}

func TestReplayDBSaveVersusClear(t *testing.T) {
	root := t.TempDir()
	a, b := newVaultServer(root), newVaultServer(root)
	for i := 0; i < 8; i++ {
		e := testReplayEntry(t, a, "match"+string(rune('A'+i)))
		replayRequest(t, a, "put", &e)
		done := make(chan *httptest.ResponseRecorder, 1)
		data, _ := json.Marshal(vaultClip{Name: "vs Fox", Replay: &e.Source, Speed: 1, To: 1})
		go func() { done <- vaultPost(b, "put", data) }()
		replayRequest(t, a, "clear", nil)
		r := <-done
		source := vaultPost(b, "asset?key="+e.Source.Key, nil)
		if r.Code == 200 {
			if source.Code != 200 {
				t.Fatal("committed clip has missing source")
			}
		} else if r.Code != 400 || source.Code != 404 {
			t.Fatalf("bad result from simultaneous save and clear: %d, %d", r.Code, source.Code)
		}
	}
}
