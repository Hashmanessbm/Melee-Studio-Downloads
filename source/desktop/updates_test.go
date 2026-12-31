package main

import (
	"bytes"
	"context"
	"crypto/sha256"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"net/http"
	"net/http/httptest"
	"os"
	"path/filepath"
	"strings"
	"testing"
)

type updateTransport func(*http.Request) (*http.Response, error)

func (f updateTransport) RoundTrip(r *http.Request) (*http.Response, error) { return f(r) }
func updateBytes(data []byte) *http.Response {
	return &http.Response{StatusCode: 200, Body: io.NopCloser(bytes.NewReader(data)), ContentLength: int64(len(data))}
}
func updateFixture(version, edition string, complete, patch []byte) releaseRecord {
	tag := "v" + version
	owner := releasePerson{publisherID}
	r := releaseRecord{Tag: tag, Author: owner, Page: releasesBase + "tag/" + tag, Notes: "<b>Plain text</b>"}
	for i, data := range [][]byte{complete, patch} {
		if data == nil {
			continue
		}
		name := "Melee_Studio_" + edition + []string{".zip", "_Patch.zip"}[i]
		r.Assets = append(r.Assets, releaseFile{Name: name, State: "uploaded", Size: int64(len(data)), Digest: fmt.Sprintf("sha256:%x", sha256.Sum256(data)), URL: releasesBase + "download/" + tag + "/" + name, Uploader: owner})
	}
	return r
}
func feedBytes(r releaseRecord) []byte { b, _ := json.Marshal(r); return b }
func TestUpdateFeed(t *testing.T) {
	for _, pair := range [][2]string{{"10.0.1", "10.0.0"}, {"10.10.0", "10.9.9"}, {"10.0.0", "9.15.0"}} {
		r := updateFixture(pair[0], "Main", []byte("complete"), []byte("patch"))
		plan, err := decodeFeed(feedBytes(r), pair[1], "Main")
		if err != nil || plan.version != pair[0] || (plan.patch.Size > 0) != (pair[1][0] != '9') {
			t.Fatal(plan, err)
		}
		for _, v := range []string{pair[0], "11.0.0"} {
			if p, e := decodeFeed(feedBytes(r), v, "Main"); e != nil || p.version != "" {
				t.Fatal(p, e)
			}
		}
	}
	for i, alter := range []func(*releaseRecord){
		func(r *releaseRecord) { r.Prerelease = true }, func(r *releaseRecord) { r.Draft = true },
		func(r *releaseRecord) { r.Tag += "beta"; r.Page += "beta" }, func(r *releaseRecord) { r.Author.ID++ },
		func(r *releaseRecord) { r.Assets[0].Uploader.ID++ }, func(r *releaseRecord) { r.Assets[0].Digest = "" },
		func(r *releaseRecord) { r.Assets[0].URL += "?replace=true" }, func(r *releaseRecord) { r.Assets[0].Size = maxAssetSize + 1 },
		func(r *releaseRecord) { r.Assets = append(r.Assets, r.Assets[0]) }, func(r *releaseRecord) { r.Page = "https://example.org" },
		func(r *releaseRecord) { r.Assets = nil },
	} {
		r := updateFixture("10.0.1", "Full", []byte("archive"), nil)
		alter(&r)
		if _, e := decodeFeed(feedBytes(r), "10.0.0", "Full"); !errors.Is(e, errBadRelease) {
			t.Fatal("accepted invalid release", i)
		}
	}
	client := updateHTTPClient()
	src, _ := http.NewRequest("GET", releasesBase, nil)
	for _, url := range []string{"http://github.com", "https://other.invalid", "https://release-assets.githubusercontent.com.evil.invalid"} {
		req, _ := http.NewRequest("GET", url, nil)
		if client.CheckRedirect(req, []*http.Request{src}) == nil {
			t.Fatal(url)
		}
	}
}
func TestUpdateIntegrity(t *testing.T) {
	for _, payload := range []string{"XYZ", "xy", "xyzz"} {
		client := &http.Client{Transport: updateTransport(func(r *http.Request) (*http.Response, error) {
			res := updateBytes([]byte(payload))
			res.ContentLength = -1
			return res, nil
		})}
		f := updateFixture("10.0.1", "Main", []byte("xyz"), nil).Assets[0]
		if err := downloadUpdate(t.Context(), client, f, filepath.Join(t.TempDir(), "out"), func(int64, int64) {}); err != errBadDownload {
			t.Fatal(payload, err)
		}
	}
}

func fixtureManager(t *testing.T, edition string, complete, patch []byte) (*updateManager, *releaseRecord) {
	root := stageTestCurrent(t)
	exe := filepath.Join(root, "Melee Studio.exe")
	if edition == "Full" {
		exe = filepath.Join(root, "Standalone Apps", "Ghost Inputs.exe")
	}
	m := newUpdateManager(filepath.Join(t.TempDir(), "paths.json"), exe)
	m.state.Current = "10.0.0"
	if m.state.Edition != edition || m.root != root {
		t.Fatal(m.root, m.state)
	}
	t.Cleanup(m.close)
	r := updateFixture("10.0.1", edition, complete, patch)
	m.client.Transport = updateTransport(func(req *http.Request) (*http.Response, error) {
		if req.Method != "GET" || req.Header.Get("Authorization") != "" {
			t.Error("not anonymous")
		}
		switch req.URL.String() {
		case updatesAPI:
			return updateBytes(feedBytes(r)), nil
		case r.Assets[0].URL:
			return updateBytes(complete), nil
		}
		if patch != nil && req.URL.String() == r.Assets[1].URL {
			return updateBytes(patch), nil
		}
		t.Error("unexpected route")
		return nil, errBadRelease
	})
	return m, &r
}
func updateAction(t *testing.T, m *updateManager, route, mode, expected string) updateState {
	t.Helper()
	if _, err := m.action(route, mode, mode); err != nil {
		t.Fatal(route, err)
	}
	m.wg.Wait()
	s, err := m.action("status", "", "")
	if err != nil || s.Phase != expected {
		t.Fatalf("%s wanted %s, got %+v %v", route, expected, s, err)
	}
	return s
}
func updateData(t *testing.T, file string) []byte {
	t.Helper()
	b, e := os.ReadFile(file)
	if e != nil {
		t.Fatal(e)
	}
	return b
}
func TestUpdateFlow(t *testing.T) {
	for _, edition := range []string{"Main", "Full"} {
		full := edition == "Full"
		c, _ := stageTestArchive(t, full, false, nil)
		p, _ := stageTestArchive(t, full, true, nil)
		for _, mode := range []string{"auto", "full", "fallback"} {
			m, _ := fixtureManager(t, edition, updateData(t, c), updateData(t, p))
			if mode == "auto" {
				stageTestWrite(t, filepath.Join(m.root, stageEncoder), []byte(stageEncoder))
			}
			updateAction(t, m, "check", "", "available")
			if mode == "fallback" {
				s := updateAction(t, m, "start", "auto", "error")
				if s.PatchSize != 0 || s.FullSize == 0 || s.Message != errPatchBase.Error() {
					t.Fatal(s)
				}
				stageTestUnchanged(t, m.root)
				mode = "full"
			}
			s := updateAction(t, m, "start", mode, "ready")
			if s.Folder == "" || s.UsingPatch != (mode == "auto") {
				t.Fatal(s)
			}
			launched := 0
			m.launch = func(dir string) error {
				if dir != s.Folder {
					t.Error(dir)
				}
				launched++
				return nil
			}
			updateAction(t, m, "launch", "", "ready")
			stageTestWrite(t, filepath.Join(s.Folder, "Melee Studio.exe"), []byte("changed"))
			updateAction(t, m, "launch", "", "error")
			if launched != 1 {
				t.Fatal("unverified launch")
			}
		}
	}
}
func TestUpdateCacheAndChanges(t *testing.T) {
	m, r := fixtureManager(t, "Main", []byte("archive"), nil)
	m.startup()
	m.wg.Wait()
	updateAction(t, m, "snooze", "", "available")
	other := newUpdateManager(filepath.Join(filepath.Dir(m.dir), "paths.json"), filepath.Join(m.root, "Melee Studio.exe"))
	defer other.close()
	other.state.Current = "10.0.0"
	other.client.Transport = updateTransport(func(*http.Request) (*http.Response, error) {
		t.Error("unexpected startup lookup")
		return nil, errNoNetwork
	})
	other.startup()
	if !updateAction(t, other, "status", "", "available").Snoozed {
		t.Fatal("snooze did not persist")
	}
	*r = updateFixture("10.0.2", "Main", []byte("new archive"), nil)
	other.client = m.client
	if s := updateAction(t, other, "start", "full", "available"); s.Latest != "10.0.2" || s.Snoozed {
		t.Fatal(s)
	}
	updateAction(t, other, "auto", "0", "available")
	disabled := newUpdateManager(filepath.Join(filepath.Dir(m.dir), "paths.json"), filepath.Join(m.root, "Melee Studio.exe"))
	defer disabled.close()
	disabled.startup()
	if updateAction(t, disabled, "status", "", "idle").Auto {
		t.Fatal("automatic checks were re-enabled")
	}
}
func TestUpdateAPIAndCancel(t *testing.T) {
	m, _ := fixtureManager(t, "Main", []byte("archive"), nil)
	s := &server{updates: m, host: "localhost", secret: "session"}
	for _, tt := range []struct {
		method, key string
		status      int
	}{{"GET", "session", 403}, {"POST", "", 403}, {"POST", "session", 200}} {
		req := httptest.NewRequest(tt.method, "http://localhost/api/updates/status", nil)
		req.Header.Set("X-Studio-Session", tt.key)
		w := httptest.NewRecorder()
		s.ServeHTTP(w, req)
		if w.Code != tt.status {
			t.Fatal(w.Code)
		}
	}
	if _, e := m.action("start", "full", ""); e == nil {
		t.Fatal("started before checking")
	}
	updateAction(t, m, "check", "", "available")
	next := m.client.Transport
	started := make(chan struct{})
	m.client.Transport = updateTransport(func(req *http.Request) (*http.Response, error) {
		if req.URL.String() == updatesAPI {
			return next.RoundTrip(req)
		}
		close(started)
		<-req.Context().Done()
		return nil, context.Canceled
	})
	if _, e := m.action("start", "full", ""); e != nil {
		t.Fatal(e)
	}
	<-started
	if _, e := m.action("check", "", ""); e == nil {
		t.Fatal("accepted overlapping operation")
	}
	updateAction(t, m, "cancel", "", "cancelled")
	stageTestUnchanged(t, m.root)
}

// Optional network and release tests do not contact GitHub in ordinary unit tests.
func TestUpdatePublicDownload(t *testing.T) {
	if os.Getenv("STUDIO_TEST_LIVE") == "" {
		t.Skip("opt in to the live public feed")
	}
	client := updateHTTPClient()
	data, err := fetchRelease(t.Context(), client)
	if err != nil {
		t.Fatal(err)
	}
	plan, err := decodeFeed(data, "8.0.0", "Main")
	if err != nil || plan.version == "" {
		t.Fatal(plan, err)
	}
	root := stageTestCurrent(t)
	zipPath := filepath.Join(t.TempDir(), "download.zip")
	if err = downloadUpdate(t.Context(), client, plan.complete, zipPath, func(int64, int64) {}); err != nil {
		t.Fatal(err)
	}
	if _, err = stageUpdate(t.Context(), root, zipPath, plan.version, false, false, nil); err != nil {
		t.Fatal(err)
	}
	t.Log("Verified public release", plan.version)
}
func TestUpdateBuiltPackages(t *testing.T) {
	dist := os.Getenv("STUDIO_TEST_DIST")
	if dist == "" {
		t.Skip("provide a release directory")
	}
	stem := "Melee_Studio_v" + strings.TrimSuffix(strings.TrimSpace(releaseVersion), ".0.0")
	for _, edition := range []string{"Main", "Full"} {
		full := edition == "Full"
		suffix := "_Main.zip"
		if full {
			suffix = ".zip"
		}
		base := updateData(t, filepath.Join(dist, stem+suffix))
		patch := updateData(t, filepath.Join(dist, stem+"_"+edition+"_Patch.zip"))
		first, _ := fixtureManager(t, edition, base, patch)
		first.state.Current = "9.9.9"
		if updateAction(t, first, "check", "", "available").PatchSize != 0 {
			t.Fatal("major update offered a patch")
		}
		a := updateAction(t, first, "start", "full", "ready")
		next, _ := fixtureManager(t, edition, base, patch)
		stageTestWrite(t, filepath.Join(next.root, stageEncoder), updateData(t, filepath.Join(a.Folder, stageEncoder)))
		updateAction(t, next, "check", "", "available")
		b := updateAction(t, next, "start", "auto", "ready")
		if !b.UsingPatch || first.manifest != next.manifest {
			t.Fatal("different installations")
		}
		if err := verifyStagedUpdate(t.Context(), b.Folder, first.manifest, full); err != nil {
			t.Fatal(err)
		}
		t.Log(edition, len(base), len(patch))
	}
}
