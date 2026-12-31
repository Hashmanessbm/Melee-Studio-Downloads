package main

import (
	"bytes"
	"context"
	"crypto/sha256"
	"encoding/json"
	"fmt"
	"net/http/httptest"
	"os"
	"path/filepath"
	"strconv"
	"strings"
	"testing"
)

func syncFixture(data string) (string, []byte) {
	id := fmt.Sprintf("%x", sha256.Sum256([]byte(data)))
	key := "replay-" + id
	raw := `{"id":"` + id + `","name":"対戦.slp","date":"","players":[{"tag":"青"},{"tag":"赤"}],"signatureVersion":1}`
	return key, []byte(`{"raw":` + raw + `,"source":{"key":"` + key + `","name":"対戦.slp"},"size":999}`)
}
func sendSync(ctx context.Context, s *server, query string, body []byte) *httptest.ResponseRecorder {
	r := httptest.NewRequestWithContext(ctx, "POST", "http://"+s.host+"/api/sync/commit?"+query, bytes.NewReader(body))
	r.Header.Set("X-Studio-Session", s.secret)
	w := httptest.NewRecorder()
	s.ServeHTTP(w, r)
	return w
}
func syncToken(t *testing.T, s *server) string {
	t.Helper()
	w := replayCall(s, "status?generation=1", nil)
	var row struct{ Generation string }
	if w.Code != 200 || json.Unmarshal(w.Body.Bytes(), &row) != nil || row.Generation == "" {
		t.Fatal(w.Code, w.Body)
	}
	page := replayCall(s, "list?page=1", nil)
	var listed replayCatalog
	if page.Code != 200 || json.Unmarshal(page.Body.Bytes(), &listed) != nil || listed.Generation != row.Generation {
		t.Fatal(page.Code, page.Body)
	}
	return row.Generation
}
func TestSyncCommitDirectAndFolder(t *testing.T) {
	s, v, c := syncTest101(t)
	gen := syncToken(t, s)
	data := "original bytes"
	key, meta := syncFixture(data)
	source := filepath.Join(c.Replay, "nested.slp")
	if err := os.WriteFile(source, []byte(data), 0600); err != nil {
		t.Fatal(err)
	}
	s.scans["sample"] = source
	for _, picker := range []bool{true, false} {
		q := "key=sample"
		body := meta
		if picker {
			q = "len=" + strconv.Itoa(len(meta))
			body = append(meta, data...)
		}
		before := v.changeID()
		w := sendSync(t.Context(), s, q+"&generation="+gen, body)
		var row map[string]string
		if w.Code != 200 || json.Unmarshal(w.Body.Bytes(), &row) != nil || row["key"] != key || row["before"] != before || row["after"] != v.changeID() || row["after"] == before {
			t.Fatal(w.Code, w.Body)
		}
		if syncToken(t, s) != gen {
			t.Fatal("upsert invalidated sync")
		}
		entries := replayRequest(t, s, "list", nil).Entries
		if len(entries) != 1 || entries[0].Size != int64(len(data)) || entries[0].Source.Name != "対戦.slp" {
			t.Fatal(entries)
		}
	}
	if err := os.WriteFile(source, []byte("changed source"), 0600); err != nil {
		t.Fatal(err)
	}
	w := sendSync(t.Context(), s, "key=sample&generation="+gen, meta)
	if w.Code == 200 {
		t.Fatal("stale scan accepted")
	}
	if b, err := os.ReadFile(v.path("assets", key)); err != nil || string(b) != data {
		t.Fatal(err, string(b))
	}
}
func TestSyncCommitRejectsInvalidAndCleared(t *testing.T) {
	s, v, _ := syncTest101(t)
	gen := syncToken(t, s)
	data := "game"
	key, meta := syncFixture(data)
	q := "len=" + strconv.Itoa(len(meta))
	body := append(meta, data...)
	invalid := bytes.Replace(meta, []byte(`"players"`), []byte(`"playerr"`), 1)
	for _, tc := range []struct {
		query string
		body  []byte
	}{
		{"len=0", body}, {"len=33554433", body}, {"len=-1", body}, {q, meta},
		{q, append(invalid, data...)}, {q, append(bytes.Clone(meta), "fake"...)},
		{"key=missing", meta}, {"key=missing&" + q, body}, {"", body},
	} {
		w := sendSync(t.Context(), s, tc.query+"&generation="+gen, tc.body)
		if w.Code != 400 {
			t.Fatal(tc.query, w.Code, w.Body)
		}
	}
	ctx, cancel := context.WithCancel(t.Context())
	cancel()
	if w := sendSync(ctx, s, q+"&generation="+gen, body); w.Code == 200 {
		t.Fatal("accepted canceled save")
	}
	if w := sendSync(t.Context(), s, q, body); w.Code == 200 {
		t.Fatal("missing generation")
	}
	for _, op := range []string{"clear", "remember?on=false", "remember?on=true"} {
		replayRequest(t, s, op, nil)
		w := sendSync(t.Context(), s, q+"&generation="+gen, body)
		if w.Code != 409 {
			t.Fatal(op, w.Code, w.Body)
		}
		if op == "remember?on=false" && !strings.Contains(w.Body.String(), errReplayOptOut.Error()) {
			t.Fatal(w.Body)
		}
		if syncToken(t, s) == gen {
			t.Fatal("clear did not invalidate generation")
		}
	}
	for _, dir := range []string{"assets", "replays"} {
		if files, err := dirEntries(v.path(dir)); err != nil || len(files) != 0 {
			t.Fatal(dir, err, files)
		}
	}
	w := sendSync(t.Context(), s, q+"&generation="+syncToken(t, s), body)
	if w.Code != 200 || !strings.Contains(w.Body.String(), key) {
		t.Fatal(w.Code, w.Body)
	}
}
func TestSyncCommitParallelCatalog(t *testing.T) {
	s, v, _ := syncTest101(t)
	replayRequest(t, s, "clear", nil)
	before, gen := v.changeID(), syncToken(t, s)
	const count = 12
	results := make(chan *httptest.ResponseRecorder, count)
	for i := 0; i < count; i++ {
		go func() {
			data := fmt.Sprint("game-", i)
			_, meta := syncFixture(data)
			results <- sendSync(t.Context(), s, fmt.Sprintf("len=%d&generation=%s", len(meta), gen), append(meta, data...))
		}()
	}
	for range count {
		w := <-results
		if w.Code != 200 {
			t.Error(w.Code, w.Body)
		}
	}
	if keys, ok := v.changedReplayKeys(before, v.changeID()); !ok || len(keys) != count {
		t.Fatal(keys, ok)
	}
	if got := len(replayRequest(t, s, "list", nil).Entries); got != count {
		t.Fatal(got)
	}
}
