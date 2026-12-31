package main

import (
	"bytes"
	"context"
	"net/http"
	"net/http/httptest"
	"net/url"
	"os"
	"path/filepath"
	"strconv"
	"strings"
	"testing"
)

// Both libraries are disposable. The owner side holds a real content-keyed
// source and its catalog record. Only the header is needed for these tests.
func sharedAssetFixture(t *testing.T) (*server, clipVault, string, string) {
	t.Helper()
	base := t.TempDir()
	s := newVaultServer(filepath.Join(base, "dev"))
	v := clipVault(filepath.Join(base, "owner", "Clips"))
	s.shared.root = v
	data := "{" + strings.Repeat("\x00", 14) + "5" + strings.Repeat("x", 200)
	key, summary := syncFixture(data)
	for _, dir := range []string{"assets", "replays"} {
		if err := os.MkdirAll(v.path(dir), 0700); err != nil {
			t.Fatal(err)
		}
	}
	for file, payload := range map[string]string{
		v.path("library.lock"):         "unchanged",
		v.path("replays", key+".json"): string(summary),
		v.path("assets", key):          data,
	} {
		if err := os.WriteFile(file, []byte(payload), 0600); err != nil {
			t.Fatal(err)
		}
	}
	return s, v, key, data
}

func sharedAssetCall(s *server, query string) *httptest.ResponseRecorder {
	r := httptest.NewRequest(http.MethodPost, "http://"+s.host+"/api/shared/asset?"+query, nil)
	r.Header.Set("X-Studio-Session", s.secret)
	w := httptest.NewRecorder()
	s.ServeHTTP(w, r)
	return w
}

func TestSharedReplayAssetReadOnly(t *testing.T) {
	s, v, key, data := sharedAssetFixture(t)
	for range 2 {
		w := sharedAssetCall(s, "key="+key)
		if w.Code != http.StatusOK || w.Body.String() != data || w.Header().Get("Content-Type") != "application/octet-stream" ||
			w.Header().Get("Content-Length") != strconv.Itoa(len(data)) || w.Header().Get("Cache-Control") != "no-store" {
			t.Fatalf("incorrect replay response (%d)", w.Code)
		}
	}
	if _, err := os.Lstat(filepath.Dir(s.prefs)); !os.IsNotExist(err) {
		t.Fatal("a read created or accessed a local settings folder")
	}
	if b, err := os.ReadFile(v.path("library.lock")); err != nil || string(b) != "unchanged" {
		t.Fatal("a read modified the owner's lock")
	}
	if entries, err := os.ReadDir(string(v)); err != nil || len(entries) != 3 {
		t.Fatal("unexpected shared library files")
	}
	for _, method := range []string{http.MethodGet, http.MethodPost} {
		r := httptest.NewRequest(method, "http://"+s.host+"/api/shared/asset?key="+key, nil)
		if method == http.MethodGet {
			r.Header.Set("X-Studio-Session", s.secret)
		}
		w := httptest.NewRecorder()
		s.ServeHTTP(w, r)
		if w.Code != http.StatusForbidden {
			t.Fatal("accepted unauthenticated or non-POST read")
		}
	}
	s.shared.root = ""
	if w := sharedAssetCall(s, "key="+key); w.Code != http.StatusNotFound {
		t.Fatal("shared read enabled without a trusted root")
	}
}

func TestSharedReplayAssetRejectsOtherFiles(t *testing.T) {
	s, v, key, data := sharedAssetFixture(t)
	for _, query := range []string{"", "key=..%2F" + key, "key=..%5C" + key, "key=" + key + "%3Adata", "key=video-" + key[7:], "key=audio-" + key[7:],
		"key=" + strings.ToUpper(key), "key=" + key + "&key=" + key, "key=" + key + "&path=" + url.QueryEscape(string(v))} {
		if w := sharedAssetCall(s, query); w.Code != http.StatusBadRequest || strings.Contains(w.Body.String(), string(v)) {
			t.Fatalf("invalid source query returned %d", w.Code)
		}
	}
	asset, summary := v.path("assets", key), v.path("replays", key+".json")
	check := func(want int) {
		t.Helper()
		w := sharedAssetCall(s, "key="+key)
		if w.Code != want || strings.Contains(w.Body.String(), string(v)) || strings.Contains(w.Body.String(), key) || strings.Contains(w.Body.String(), data) {
			t.Fatalf("unavailable replay returned %d, wanted %d", w.Code, want)
		}
	}
	write := func(path, contents string) {
		t.Helper()
		if err := os.WriteFile(path, []byte(contents), 0600); err != nil {
			t.Fatal(err)
		}
	}
	write(v.path("replays.off"), "")
	check(http.StatusForbidden)
	if err := os.Remove(v.path("replays.off")); err != nil {
		t.Fatal(err)
	}
	write(asset, data[:len(data)-1]+"z")
	check(http.StatusNotFound)
	write(asset, data)
	_, wrong := syncFixture("different")
	write(summary, string(wrong))
	check(http.StatusNotFound)
	if err := os.Remove(summary); err != nil {
		t.Fatal(err)
	}
	check(http.StatusNotFound) // Retained solely for a clip.
	for _, bad := range []string{data[:24], strings.Repeat("z", len(data))} {
		var meta []byte
		key, meta = syncFixture(bad)
		write(v.path("assets", key), bad)
		write(v.path("replays", key+".json"), string(meta))
		check(http.StatusNotFound)
	}
}

func TestSharedReplayAssetCancellation(t *testing.T) {
	s, _, key, _ := sharedAssetFixture(t)
	ctx, cancel := context.WithCancel(t.Context())
	cancel()
	r := httptest.NewRequestWithContext(ctx, http.MethodPost, "http://"+s.host+"/api/shared/asset?key="+key, nil)
	r.Header.Set("X-Studio-Session", s.secret)
	w := httptest.NewRecorder()
	s.ServeHTTP(w, r)
	if w.Code == http.StatusOK || bytes.HasPrefix(w.Body.Bytes(), []byte{123}) {
		t.Fatal("canceled read returned a payload")
	}
}

type sharedReplayResponse struct {
	*httptest.ResponseRecorder
	onWrite func()
}

func (w sharedReplayResponse) Write(p []byte) (int, error) {
	w.onWrite()
	return w.ResponseRecorder.Write(p)
}

func TestSharedReplayAssetReleasesLockBeforeResponse(t *testing.T) {
	s, v, key, data := sharedAssetFixture(t)
	r := httptest.NewRequest(http.MethodPost, "http://"+s.host+"/api/shared/asset?key="+key, nil)
	r.Header.Set("X-Studio-Session", s.secret)
	checked := false
	w := sharedReplayResponse{httptest.NewRecorder(), func() {
		// Simulate a slow reader. The installed app must remain able to
		// acquire its existing lock while the client receives the replay.
		lock, err := tryVaultLock(v.path("library.lock"))
		if err != nil {
			t.Fatal("another app was blocked during transmission")
		}
		lock.Close()
		checked = true
	}}
	s.ServeHTTP(w, r)
	if !checked || w.Code != http.StatusOK || w.Body.String() != data {
		t.Fatal("expected a complete unlocked response")
	}
}

func TestSharedReplayAssetRejectsSymlink(t *testing.T) {
	s, v, key, data := sharedAssetFixture(t)
	link, target := v.path("assets", key), filepath.Join(t.TempDir(), "outside.slp")
	if err := os.WriteFile(target, []byte(data), 0600); err != nil {
		t.Fatal(err)
	}
	if err := os.Remove(link); err != nil {
		t.Fatal(err)
	}
	if err := os.Symlink(target, link); err != nil {
		t.Skip("symlinks unavailable")
	}
	if w := sharedAssetCall(s, "key="+key); w.Code == http.StatusOK {
		t.Fatal("followed link outside replay library")
	}
}
