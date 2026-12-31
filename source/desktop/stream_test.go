package main

import (
	"context"
	"crypto/sha256"
	"encoding/json"
	"fmt"
	"io"
	"net/http"
	"net/http/httptest"
	"os"
	"path/filepath"
	"strings"
	"testing"
)

type streamReply struct {
	Ticket, URL, Name, Type, Key string
	Size, Modified               int64
}

func streamJob(t *testing.T, root, data string) *server {
	t.Helper()
	s := newVaultServer(root)
	path := filepath.Join(root, "Sources", "match.mp4")
	pbFile(t, path, data)
	s.job = &captureJob{ID: randomID(), State: "done", path: path, Digest: fmt.Sprintf("%x", sha256.Sum256([]byte(data)))}
	return s
}

func streamCall(s *server, method, path string, headers ...string) *httptest.ResponseRecorder {
	r := httptest.NewRequest(method, "http://"+s.host+path, nil)
	for i := 0; i < len(headers); i += 2 {
		r.Header.Set(headers[i], headers[i+1])
	}
	w := httptest.NewRecorder()
	s.ServeHTTP(w, r)
	return w
}

func streamPost(t *testing.T, s *server, path string) streamReply {
	t.Helper()
	w := streamCall(s, "POST", "/api/stream-"+path, "X-Studio-Session", s.secret)
	var got streamReply
	if w.Code != 200 || json.Unmarshal(w.Body.Bytes(), &got) != nil || strings.Contains(w.Body.String(), s.secret) || strings.Contains(w.Body.String(), "Sources") {
		t.Fatalf("%s: %d %s", path, w.Code, w.Body)
	}
	return got
}

func TestStreamTransfer(t *testing.T) {
	// Actual loopback bytes returned, with a sparse synthetic recording.
	// This measures a requested range, not browser buffering or render time.
	s := streamJob(t, t.TempDir(), "video")
	if err := os.Truncate(s.job.path, 32<<20); err != nil {
		t.Fatal(err)
	}
	s.job.Digest = ""
	ts := httptest.NewUnstartedServer(s)
	s.host = ts.Listener.Addr().String()
	ts.Start()
	defer ts.Close()
	ticket := streamPost(t, s, "ticket?id="+s.job.ID)
	if ticket.Size != 32<<20 || ticket.Type != "video/mp4" || ticket.Name != "match.mp4" || ticket.Modified == 0 || !vaultID.MatchString(ticket.Ticket) || ticket.URL != "/api/stream?ticket="+ticket.Ticket {
		t.Fatalf("invalid ticket %+v", ticket)
	}
	for _, tc := range []struct {
		method, path, span, contentRange string
		code                             int
		want                             int64
	}{
		{"POST", "/api/source?id=" + s.job.ID, "", "", 200, 32 << 20},
		{"GET", ticket.URL, "bytes=0-1048575", "bytes 0-1048575/33554432", 206, 1 << 20},
		{"GET", ticket.URL, "bytes=-4096", "bytes 33550336-33554431/33554432", 206, 4096},
		{"HEAD", ticket.URL, "", "", 200, 0},
	} {
		req, err := http.NewRequest(tc.method, ts.URL+tc.path, nil)
		if err != nil {
			t.Fatal(err)
		}
		if tc.method == "POST" {
			req.Header.Set("X-Studio-Session", s.secret)
		}
		if tc.span != "" {
			req.Header.Set("Range", tc.span)
		}
		resp, err := ts.Client().Do(req)
		if err != nil {
			t.Fatal(err)
		}
		got, err := io.Copy(io.Discard, resp.Body)
		resp.Body.Close()
		if err != nil || got != tc.want || resp.StatusCode != tc.code || resp.Header.Get("Content-Range") != tc.contentRange || resp.Header.Get("Content-Type") != "video/mp4" {
			t.Fatalf("%s %q: %d, %v, %d bytes, %v", tc.method, tc.span, resp.StatusCode, resp.Header, got, err)
		}
		if tc.method == "HEAD" && (resp.ContentLength != ticket.Size || resp.Header.Get("Accept-Ranges") != "bytes") {
			t.Fatal("invalid HEAD metadata", resp.Header)
		}
		t.Logf("%s %s returned %d bytes", tc.method, tc.span, got)
	}
}

func TestStreamGuards(t *testing.T) {
	s := streamJob(t, t.TempDir(), "video")
	ticket := streamPost(t, s, "ticket?id="+s.job.ID)
	wrongHost := s.host
	s.host = "127.0.0.1:54321"
	r := httptest.NewRequest("GET", "http://"+wrongHost+ticket.URL, nil)
	w := httptest.NewRecorder()
	s.ServeHTTP(w, r)
	if w.Code != 403 {
		t.Fatalf("unexpected host accepted: %d", w.Code)
	}
	for _, tc := range []struct {
		method, path string
		headers      []string
		code         int
	}{
		{"POST", "/api/stream-ticket?id=" + s.job.ID, nil, 403},
		{"POST", "/api/stream-adopt?ticket=" + ticket.Ticket, nil, 403},
		{"GET", ticket.URL, []string{"Origin", "http://example.org"}, 403},
		{"GET", ticket.URL, []string{"Sec-Fetch-Site", "cross-site"}, 403},
		{"GET", "/api/stream?id=" + s.job.ID, nil, 404},
		{"GET", "/api/stream?ticket=" + s.secret, nil, 404},
		{"GET", "/api/stream?path=" + s.job.path, nil, 404},
		{"GET", ticket.URL, []string{"Range", "bytes=200-"}, 416},
		{"GET", "/api/stream-ticket?id=" + s.job.ID, nil, 403},
		{"POST", "/api/stream-ticket?key=../prefs", []string{"X-Studio-Session", s.secret}, 400},
		{"POST", "/api/stream-ticket?key=replay-" + strings.Repeat("a", 64), []string{"X-Studio-Session", s.secret}, 400},
		{"POST", "/api/stream-ticket?id=other", []string{"X-Studio-Session", s.secret}, 404},
		{"POST", "/api/stream-adopt?ticket=unknown", []string{"X-Studio-Session", s.secret}, 404},
	} {
		w := streamCall(s, tc.method, tc.path, tc.headers...)
		if w.Code != tc.code {
			t.Errorf("%s %s returned %d, want %d", tc.method, tc.path, w.Code, tc.code)
		}
	}
	s.job.State = "running"
	if w := streamCall(s, "POST", "/api/stream-ticket?id="+s.job.ID, "X-Studio-Session", s.secret); w.Code != 404 {
		t.Fatal("issued ticket for unfinished job")
	}
	if _, err := s.streamPath("not-valid"); err == nil {
		t.Fatal("invalid audio ticket")
	}
}

func TestStreamAdoptAndReopen(t *testing.T) {
	root := t.TempDir()
	const data = "original gameplay"
	s := streamJob(t, root, data)
	job := *s.job
	ticket := streamPost(t, s, "ticket?id="+job.ID)
	// A new render must not retarget a video already in the timeline.
	s.job = &captureJob{ID: randomID(), State: "running"}
	adopt := streamPost(t, s, "adopt?ticket="+ticket.Ticket)
	if adopt.Key != "video-"+job.Digest {
		t.Fatalf("incorrect key %q", adopt.Key)
	}
	path, err := s.streamPath(ticket.Ticket)
	if err != nil || path == job.path || pbRead(t, path) != data {
		t.Fatalf("saved source %q %v", path, err)
	}

	peer := newVaultServer(root)
	peer.job = &job
	reused := streamPost(t, peer, "ticket?id="+job.ID)
	if actual, err := peer.streamPath(reused.Ticket); err != nil || actual != path {
		t.Fatalf("match digest was not reused: %s %v", actual, err)
	}
	pbFile(t, job.path, "changed gameplay!")
	if pbRead(t, path) != data {
		t.Fatal("editing Sources corrupted the clip library")
	}
	if err := os.Remove(job.path); err != nil {
		t.Fatal(err)
	}
	if saved := streamPost(t, s, "adopt?ticket="+ticket.Ticket); saved.Key != adopt.Key {
		t.Fatal("repeated adoption failed")
	}
	video := streamPost(t, peer, "ticket?key="+adopt.Key+"&name=saved.webm&type=text/html")
	if video.Type != "video/webm" || video.Name != "saved.webm" {
		t.Fatal("unexpected media metadata", video)
	}
	for app, url := range map[*server]string{s: ticket.URL, peer: video.URL} {
		w := streamCall(app, "GET", url, "Range", "bytes=9-12", "Sec-Fetch-Site", "same-origin")
		if w.Code != 206 || w.Body.String() != "game" || w.Header().Get("Cross-Origin-Resource-Policy") != "same-origin" {
			t.Fatal("failed to seek into saved recording", w.Body)
		}
	}
	if w := streamCall(peer, "GET", ticket.URL); w.Code != 404 {
		t.Fatal("ticket worked in a different process")
	}
	var uploaded vaultAsset
	vaultRequest(t, peer, "upload?kind=video", data, &uploaded)
	files, err := os.ReadDir(filepath.Dir(path))
	if err != nil || len(files) != 1 || uploaded.Key != adopt.Key {
		t.Fatalf("duplicate asset: %v %v", files, err)
	}
}

func TestStreamRejectsReplacedSources(t *testing.T) {
	s := streamJob(t, t.TempDir(), "video")
	ticket := streamPost(t, s, "ticket?id="+s.job.ID)
	path := s.job.path
	st, err := os.Stat(path)
	if err != nil {
		t.Fatal(err)
	}
	if err := os.Rename(path, path+".backup"); err != nil {
		t.Fatal(err)
	}
	pbFile(t, path, "other")
	if err := os.Chtimes(path, st.ModTime(), st.ModTime()); err != nil {
		t.Fatal(err)
	}
	if w := streamCall(s, "GET", ticket.URL); w.Code != 404 {
		t.Fatal("served replacement file")
	}
	if _, err := s.streamPath(ticket.Ticket); err == nil {
		t.Fatal("exposed replacement audio")
	}
	if w := streamCall(s, "POST", "/api/stream-adopt?ticket="+ticket.Ticket, "X-Studio-Session", s.secret); w.Code != 400 {
		t.Fatal("stored replacement file")
	}

	// An edit before ticket creation must also fail digest verification.
	changed := streamPost(t, s, "ticket?id="+s.job.ID)
	if w := streamCall(s, "POST", "/api/stream-adopt?ticket="+changed.Ticket, "X-Studio-Session", s.secret); w.Code != 400 {
		t.Fatal("accepted changed digest")
	}
	ctx, cancel := context.WithCancel(context.Background())
	cancel()
	src, _ := s.lookupStream(changed.Ticket)
	v := clipVault(filepath.Join(filepath.Dir(s.prefs), "Clips"))
	if _, err := s.adoptStream(ctx, v, changed.Ticket, src); err != context.Canceled {
		t.Fatal("adopt ignored cancellation", err)
	}
	if files, err := os.ReadDir(v.path("assets")); err != nil || len(files) != 0 {
		t.Fatal("partial source left behind", files, err)
	}
	if err := os.Remove(path); err != nil {
		t.Fatal(err)
	}
	if err := os.Symlink(path+".backup", path); err == nil {
		if w := streamCall(s, "POST", "/api/stream-ticket?id="+s.job.ID, "X-Studio-Session", s.secret); w.Code != 404 {
			t.Fatal("issued a symlink ticket")
		}
	}
}

func TestStreamAudioFromAdoptedMatch(t *testing.T) {
	r := makeCapture(t)
	rec, err := processCapture(context.Background(), r, nil)
	if err != nil {
		t.Fatal(err)
	}
	s := newVaultServer(t.TempDir())
	s.settings.FFmpeg = r.FFmpeg
	s.job = &captureJob{ID: randomID(), State: "done", path: rec.Output}
	ticket := streamPost(t, s, "ticket?id="+s.job.ID)
	streamPost(t, s, "adopt?ticket="+ticket.Ticket)
	packetStream := func(file string) string {
		return string(captureCommand(t, r.FFmpeg, "-v", "error", "-i", file, "-map", "0:a:0", "-c:a", "copy", "-f", "adts", "-"))
	}
	want := packetStream(rec.Output)
	if err := os.Remove(rec.Output); err != nil {
		t.Fatal(err)
	}
	s.job = nil
	w := streamCall(s, "POST", "/api/stream-audio?ticket="+ticket.Ticket, "X-Studio-Session", s.secret)
	if w.Code != 200 || w.Header().Get("Content-Type") != "audio/mp4" {
		t.Fatal("on-demand audio unavailable", w.Code, w.Body)
	}
	file := filepath.Join(t.TempDir(), "track.m4a")
	pbFile(t, file, w.Body.String())
	if want == "" || packetStream(file) != want {
		t.Fatal("audio packets changed")
	}
}
