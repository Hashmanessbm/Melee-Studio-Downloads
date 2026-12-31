package main

import (
	"bytes"
	"context"
	"encoding/json"
	"errors"
	"net/http"
	"net/http/httptest"
	"os"
	"os/exec"
	"path/filepath"
	"reflect"
	"strings"
	"testing"
	"time"
)

func newVaultServer(root string) *server {
	return &server{host: "127.0.0.1:12345", prefs: filepath.Join(root, "Melee Studio", "paths.json"), secret: randomID()}
}

func vaultPost(s *server, path string, data []byte) *httptest.ResponseRecorder {
	req := httptest.NewRequest(http.MethodPost, "http://"+s.host+"/api/vault/"+path, bytes.NewReader(data))
	req.Header.Set("X-Studio-Session", s.secret)
	w := httptest.NewRecorder()
	s.ServeHTTP(w, req)
	return w
}

func vaultRequest(t *testing.T, s *server, path string, body any, result any) {
	t.Helper()
	var data []byte
	switch a := body.(type) {
	case nil:
	case string:
		data = []byte(a)
	default:
		var err error
		data, err = json.Marshal(a)
		if err != nil {
			t.Fatal(err)
		}
	}
	w := vaultPost(s, path, data)
	if w.Code != 200 {
		t.Fatalf("%s returned %d %q", path, w.Code, w.Body.String())
	}
	if err := json.Unmarshal(w.Body.Bytes(), result); err != nil {
		t.Fatal(err)
	}
}

func TestVaultAcrossEditions(t *testing.T) {
	root := t.TempDir()
	a, b := newVaultServer(root), newVaultServer(root)
	var list []vaultClip
	vaultRequest(t, b, "list", nil, &list)
	if list == nil || len(list) != 0 {
		t.Fatalf("empty list was %#v", list)
	}
	var replay, video, audio vaultAsset
	vaultRequest(t, a, "upload?kind=replay", "replay data", &replay)
	vaultRequest(t, a, "upload?kind=video", "gameplay data", &video)
	vaultRequest(t, a, "upload?kind=audio", "audio data", &audio)
	replay.Name = "match.slp"
	video.Name, video.Type, video.Modified = "match.mp4", "video/mp4", 3000
	audio.Name = "match.wav"
	c := vaultClip{Name: "Shine <→> knee 🏆", App: "Ghost Inputs", From: 110, To: 110, Speed: 0.5, Offset: -1.2, Stage: "Dream Land", Port: 2, Player: "P2", Opponent: "P1", Camera: "follow", View: "video", Replay: &replay, Video: &video, Audio: &audio, Generated: true, Segment: true}
	var saved vaultClip
	vaultRequest(t, a, "put", c, &saved)
	if !vaultID.MatchString(saved.ID) || saved.Updated <= 0 || saved.Revision != 1 {
		t.Fatalf("unexpected save %+v", saved)
	}
	c.ID, c.Updated, c.Revision = saved.ID, saved.Updated, saved.Revision
	vaultRequest(t, b, "list", nil, &list)
	if !reflect.DeepEqual([]vaultClip{c}, list) {
		t.Fatalf("roundtrip mismatch %+v", list)
	}
	for k, expected := range map[string]string{replay.Key: "replay data", video.Key: "gameplay data", audio.Key: "audio data"} {
		w := vaultPost(b, "asset?key="+k, nil)
		if w.Code != 200 || w.Body.String() != expected || w.Header().Get("Content-Type") != "application/octet-stream" {
			t.Fatalf("source mismatch %s", w.Body)
		}
	}
	saved.Name = "Double knee"
	saved.To += 20
	var edited vaultClip
	vaultRequest(t, b, "put", saved, &edited)
	if edited.ID != saved.ID || edited.Name != saved.Name || edited.To != 130 || edited.Revision != 2 {
		t.Fatalf("unexpected edit %+v", edited)
	}
	prior, _ := json.Marshal(c)
	for _, p := range []string{"put", "delete"} {
		if w := vaultPost(a, p, prior); w.Code != 409 {
			t.Fatalf("old revision accepted by %s: %s", p, w.Body)
		}
	}
	var removed bool
	vaultRequest(t, newVaultServer(root), "delete", map[string]any{"id": c.ID, "revision": 2}, &removed)
	vaultRequest(t, a, "list", nil, &list)
	if !removed || len(list) != 0 {
		t.Fatalf("still active: %+v", list)
	}
	editData, _ := json.Marshal(edited)
	if w := vaultPost(b, "put", editData); w.Code != 409 {
		t.Fatal("a deleted record was overwritten")
	}
	v := clipVault(filepath.Join(root, "Melee Studio", "Clips"))
	tombstone, err := v.read(c.ID)
	if err != nil || !tombstone.Deleted || tombstone.Name != edited.Name || tombstone.Revision != 3 {
		t.Fatal("soft deletion did not retain previous data")
	}
}

func TestVaultConcurrentWriters(t *testing.T) {
	root := t.TempDir()
	s := newVaultServer(root)
	const workers = 10
	done := make(chan *httptest.ResponseRecorder, workers)
	for i := 0; i < workers; i++ {
		go func() { done <- vaultPost(newVaultServer(root), "upload?kind=video", []byte("identical source")) }()
	}
	var video vaultAsset
	for i := 0; i < workers; i++ {
		w := <-done
		var temp vaultAsset
		if w.Code != 200 || json.Unmarshal(w.Body.Bytes(), &temp) != nil || (i > 0 && temp.Key != video.Key) {
			t.Fatalf("upload: %d %s", w.Code, w.Body)
		}
		video = temp
	}
	dir := filepath.Join(root, "Melee Studio", "Clips", "assets")
	files, err := os.ReadDir(dir)
	if err != nil || len(files) != 1 || files[0].Name() != video.Key {
		t.Fatalf("duplicate assets: %v %v", files, err)
	}
	video.Name = "source.mp4"
	c := vaultClip{Name: "Combo", Video: &video, Speed: 1, From: 40, To: 99}
	for round := 0; round < 2; round++ {
		before, _ := json.Marshal(c)
		for i := 0; i < workers; i++ {
			go func() { done <- vaultPost(newVaultServer(root), "put", before) }()
		}
		count := 0
		for i := 0; i < workers; i++ {
			w := <-done
			if w.Code == 200 {
				count++
				if err := json.Unmarshal(w.Body.Bytes(), &c); err != nil {
					t.Fatal(err)
				}
			} else if w.Code != 409 {
				t.Fatalf("put returned %d %s", w.Code, w.Body)
			}
		}
		if (round == 0 && count != workers) || (round == 1 && count != 1) {
			t.Fatalf("round %d, %d writers won", round, count)
		}
	}
	var list []vaultClip
	vaultRequest(t, s, "list", nil, &list)
	if len(list) != workers {
		t.Fatal("lost unrelated records")
	}
}

func TestVaultRejectsBadRequests(t *testing.T) {
	s := newVaultServer(t.TempDir())
	var a vaultAsset
	vaultRequest(t, s, "upload?kind=replay", "raw", &a)
	for path, inputs := range map[string][]string{
		"upload?kind=game":          {"data"},
		"upload?kind=video":         {""},
		"asset?key=..%2Fpaths.json": {""},
		"put": {
			"{}", `{"id":"bad"}`, `{}{}`,
			`{"name":"Test","from":0,"to":9}`,
			`{"name":"Test","from":4,"to":1,"replay":{"name":"game.slp","key":"` + a.Key + `"}}`,
			`{"name":"Test","from":0,"to":1,"video":{"name":"game.mp4","key":"` + a.Key + `"}}`,
			`{"name":"Test","from":0,"to":1,"replay":{"name":"../game.slp","key":"` + a.Key + `"}}`,
			`{"name":"Test","from":0,"to":1,"replay":{"name":"game.slp","key":"replay-` + strings.Repeat("0", 64) + `"}}`,
			`{"name":"Test","from":0,"to":1,"id":"../paths","replay":{"name":"game.slp","key":"` + a.Key + `"}}`,
		},
		"delete": {`{"id":"../paths","revision":1}`},
	} {
		for _, data := range inputs {
			if w := vaultPost(s, path, []byte(data)); w.Code != 400 {
				t.Errorf("%s %s got %d %s", path, data, w.Code, w.Body)
			}
		}
	}
	if w := vaultPost(s, "put", make([]byte, 65537)); w.Code != 413 {
		t.Fatal("oversize clip record accepted")
	}
	req := httptest.NewRequest("POST", "http://"+s.host+"/api/vault/list", nil)
	w := httptest.NewRecorder()
	s.ServeHTTP(w, req)
	if w.Code != 403 {
		t.Fatal("unauthenticated request accepted")
	}
}

// Model two app processes sharing one settings directory. The child should
// see contention until the parent's exclusive OS handle is released.
func TestVaultProcessLock(t *testing.T) {
	const child = "MELEE_VAULT_TEST_LOCK_PATH"
	if path := os.Getenv(child); path != "" {
		ctx, cancel := context.WithTimeout(context.Background(), 100*time.Millisecond)
		defer cancel()
		f, err := clipVault(path).lock(ctx)
		if f != nil {
			f.Close()
		}
		if !errors.Is(err, errVaultBusy) {
			t.Fatalf("unexpected process lock response: %v", err)
		}
		return
	}
	v := clipVault(t.TempDir())
	lock, err := v.lock(context.Background())
	if err != nil {
		t.Fatal(err)
	}
	ctx, cancel := context.WithTimeout(context.Background(), 20*time.Second)
	defer cancel()
	cmd := exec.CommandContext(ctx, os.Args[0], "-test.run=^TestVaultProcessLock$")
	cmd.Env = append(os.Environ(), child+"="+string(v))
	output, err := cmd.CombinedOutput()
	lock.Close()
	if err != nil {
		t.Fatalf("child: %s (%v)", output, err)
	}
	lock, err = v.lock(context.Background())
	if err != nil {
		t.Fatal(err)
	}
	lock.Close()
}
