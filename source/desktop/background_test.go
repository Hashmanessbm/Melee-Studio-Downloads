package main

import (
	"bytes"
	"crypto/sha256"
	"encoding/json"
	"fmt"
	"net/http"
	"net/http/httptest"
	"net/url"
	"os"
	"os/exec"
	"path/filepath"
	"runtime"
	"strconv"
	"strings"
	"testing"
	"time"
)

func TestBackgroundWindow(t *testing.T) {
	for _, tc := range []struct {
		start, end, last, first, wantEnd int
		ok                               bool
	}{
		{520, 549, 12000, 400, 669, true},
		{-123, 27, 12000, -123, 147, true},
		{2770, 2999, 3000, 2650, 3000, true},
		{25, 160, 230, -62, 230, true},
		{-120, 100, 200, -123, 136, true},
		{-123, 100, 100, 0, 0, false},
		{-110, 450, 458, 0, 0, false},
		{0, 1799, 3000, -120, 1919, true},
		{0, 1800, 3000, 0, 0, false},
		{100, 101, 100, 0, 0, false},
		{-125, 101, 500, 0, 0, false},
	} {
		a := autoCut{Start: tc.start, End: tc.end, Last: tc.last}
		first, last, ok := backgroundWindow(a)
		if first != tc.first || last != tc.wantEnd || ok != tc.ok {
			t.Errorf("%+v => %d %d %v", tc, first, last, ok)
		}
		req := DolphinRequest{StartFrame: first, EndFrame: last, MatchLast: a.Last, Preview: true}
		queueStart := first - req.captureLead() - 1
		if ok && (first > a.Start || last < a.End || first < a.Start-120 || last > a.End+120 || first < -123 || last > a.Last || (queueStart-autoFirst < autoGap && a.Last-(last+4) < autoGap)) {
			t.Errorf("missing clip, excessive padding or almost full-game capture for %+v", tc)
		}
	}
}

func TestBackgroundLeadReserve(t *testing.T) {
	for _, tc := range []struct{ start, end, last, background, manual int }{
		{-62, 230, 230, 0, 60},    // only the reserved second fits
		{100, 230, 293, 162, 222}, // end guards leave just 59 ticks
		{100, 230, 294, 222, 222}, // exactly 60 remain after the guard
		{400, 490, 490, 360, 360}, // full warm-up still fits
	} {
		req := DolphinRequest{StartFrame: tc.start, EndFrame: tc.end, MatchLast: tc.last, Preview: true}
		if got := req.captureLead(); got != tc.background {
			t.Fatalf("background lead %d, want %d for %+v", got, tc.background, tc)
		}
		stage := t.TempDir()
		if _, err := writePlaybackJob(req, stage); err != nil {
			t.Fatal(err)
		}
		var job struct {
			Queue []struct{ StartFrame, EndFrame int }
		}
		if err := json.Unmarshal([]byte(pbRead(t, filepath.Join(stage, "queue.json"))), &job); err != nil {
			t.Fatal(err)
		}
		if len(job.Queue) != 1 || job.Queue[0].StartFrame != tc.start-tc.background-1 || job.Queue[0].EndFrame != tc.end+4 {
			t.Fatalf("unexpected queue: %+v", job)
		}
		req.Preview = false
		if got := req.captureLead(); got != tc.manual {
			t.Fatalf("manual lead %d, want %d for %+v", got, tc.manual, tc)
		}
	}
}

func backgroundSample() ([]byte, autoCut) {
	data := make([]byte, 32)
	data[0], data[15] = 123, 53
	return data, autoCut{ReplayID: fmt.Sprintf("%x", sha256.Sum256(data)), ReplayName: "Game.slp", Name: "Punch to knee", Stage: "Battlefield", Player: "Falcon", Opponent: "Fox", Start: 520, End: 549, Last: 12000, Port: 1}
}

func backgroundQuery(a autoCut) string {
	q := url.Values{"replayID": {a.ReplayID}, "replayName": {a.ReplayName}, "name": {a.Name}, "stage": {a.Stage}, "player": {a.Player}, "opponent": {a.Opponent}, "key": {a.key()},
		"port": {strconv.Itoa(a.Port)}, "start": {strconv.Itoa(a.Start)}, "end": {strconv.Itoa(a.End)}, "last": {strconv.Itoa(a.Last)}}
	return "auto/start?" + q.Encode()
}

func backgroundPOST(t *testing.T, s *server, route string, data []byte, code int, obj any) {
	t.Helper()
	r := httptest.NewRequest(http.MethodPost, "http://"+s.host+"/api/"+route, bytes.NewReader(data))
	r.Header.Set("X-Studio-Session", s.secret)
	w := httptest.NewRecorder()
	s.ServeHTTP(w, r)
	if w.Code != code || obj != nil && json.Unmarshal(w.Body.Bytes(), obj) != nil {
		t.Fatalf("%s returned %d %q", route, w.Code, w.Body.String())
	}
}

func backgroundPoll(t *testing.T, s *server, route string, data []byte) backgroundStatus {
	t.Helper()
	var st backgroundStatus
	backgroundPOST(t, s, "auto/"+route, data, 200, &st)
	return st
}

func backgroundWait(t *testing.T, s *server, want string) backgroundStatus {
	t.Helper()
	var prev float64
	deadline := time.Now().Add(25 * time.Second)
	for time.Now().Before(deadline) {
		st := backgroundPoll(t, s, "status", nil)
		if st.Progress < prev || st.Progress > 1 {
			t.Fatalf("invalid progress %.3f -> %.3f", prev, st.Progress)
		}
		prev = st.Progress
		if st.State == want {
			return st
		}
		if st.State != "running" {
			t.Fatalf("expected %s, got %+v", want, st)
		}
		time.Sleep(20 * time.Millisecond)
	}
	t.Fatalf("timed out waiting for %s", want)
	return backgroundStatus{}
}

func TestBackgroundRequestChecks(t *testing.T) {
	d := t.TempDir()
	t.Setenv("TMPDIR", d)
	s := newVaultServer(t.TempDir())
	data, a := backgroundSample()
	if st := backgroundPoll(t, s, "status", nil); st.State != "idle" {
		t.Fatal(st)
	}
	var st backgroundStatus
	backgroundPOST(t, s, backgroundQuery(a), data, 200, &st)
	if st.State != "canceled" {
		t.Fatalf("new installation accepted background work: %+v", st)
	}
	backgroundPOST(t, s, "auto/set?enabled=true&minimum=60&limit=5", nil, 200, nil)
	q := backgroundQuery(a)
	backgroundPOST(t, s, strings.Replace(q, "port=1", "port=2", 1), data, 400, nil)
	backgroundPOST(t, s, strings.Replace(q, "Game.slp", "bad%2Fname.slp", 1), data, 400, nil)
	backgroundPOST(t, s, q, data[:12], 400, nil)
	data[len(data)-1] = 1
	backgroundPOST(t, s, q, data, 400, nil)
	a.Start, a.End, a.Last = -123, 900, 900
	backgroundPOST(t, s, backgroundQuery(a), data, 200, &st)
	if st.State != "skipped" {
		t.Fatalf("accepted full match: %+v", st)
	}
	if names, _ := os.ReadDir(d); len(names) != 0 {
		t.Fatal("private work left behind", names)
	}
	if st := backgroundPoll(t, s, "status", nil); st.State != "idle" {
		t.Fatal(st)
	}
}

func TestBackgroundCaptureOnlyPaddedClip(t *testing.T) {
	if runtime.GOOS == "windows" {
		t.Skip("synthetic process fixture needs sh")
	}
	ff, err := exec.LookPath("ffmpeg")
	if err != nil {
		t.Skip("FFmpeg required")
	}
	if _, err := exec.LookPath("ffprobe"); err != nil {
		t.Skip("ffprobe required")
	}
	x := pbRequest(t)
	s := newVaultServer(t.TempDir())
	s.settings = Settings{Dolphin: x.Dolphin, ISO: x.ISO, Output: t.TempDir(), FFmpeg: ff}
	s.job = &captureJob{ID: randomID(), State: "done", path: x.Replay}
	data, a := backgroundSample()
	folder := t.TempDir()
	t.Setenv("AUTO_SAMPLE", folder)
	tmp := t.TempDir()
	t.Setenv("TMPDIR", tmp)
	// Include six seconds of warm-up and three extra guard frames.
	captureCommand(t, ff, "-v", "error", "-f", "lavfi", "-i", "color=c=red:size=160x120:rate=60", "-frames:v", "633", "-c:v", "ffv1", "-threads", "1", filepath.Join(folder, "test.avi"))
	captureCommand(t, ff, "-v", "error", "-f", "lavfi", "-i", "sine=frequency=440:sample_rate=32000:duration=10.55", "-ac", "2", "-c:a", "pcm_s16le", filepath.Join(folder, "test.wav"))
	pbFile(t, x.Dolphin, pbRead(t, x.Dolphin)+`set -eu
printf x >> "$AUTO_SAMPLE/runs"
grep -q '"startFrame":39' "$5"
grep -q '"endFrame":673' "$5"
grep -q 'Volume = 0' "$9/Config/Dolphin.ini"
grep -q 'ShowSeekbar = False' "$9/Config/Dolphin.ini"
grep -q 'FrameSkip = 0' "$9/Config/Dolphin.ini"
cp "$AUTO_SAMPLE/test.avi" "$7/framedump0.avi"
cp "$AUTO_SAMPLE/test.wav" "$7/dspdump.wav"
printf '[GAME_END_FRAME] 12000\n[CURRENT_FRAME] 39\n[CURRENT_FRAME] 670\n[NO_GAME]\n'
`)
	backgroundPOST(t, s, "performance/set?profile=classic", nil, 200, nil)
	backgroundPOST(t, s, "auto/set?enabled=true&minimum=60&limit=5", nil, 200, nil)
	var st backgroundStatus
	backgroundPOST(t, s, backgroundQuery(a), data, 200, &st)
	if st.State != "running" || st.Key != a.key() || st.ID == "" {
		t.Fatal(st)
	}
	got := backgroundWait(t, s, "done")
	if got.ID != st.ID || got.Clip == nil || got.Clip.Video == nil || got.Clip.From != 120 || got.Clip.To != 149 || got.Progress != 1 || got.Clip.Offset != float64(523)/60 {
		t.Fatalf("wrong saved trim %+v %+v", got, got.Clip)
	}
	file := filepath.Join(filepath.Dir(s.prefs), "Clips", "assets", got.Clip.Video.Key)
	verifyCaptureStream(t, file, 270, true)
	if info, e := captureInfo(file); e != nil || info.Height != 1080 {
		t.Fatal(info, e)
	}
	backgroundPOST(t, s, backgroundQuery(a), data, 200, &st)
	if st.State != "done" || st.Clip == nil || st.Clip.ID != got.Clip.ID || pbRead(t, filepath.Join(folder, "runs")) != "x" {
		t.Fatalf("duplicate capture %+v", st)
	}
	if _, e := os.Stat(filepath.Join(s.settings.Output, "Sources")); !os.IsNotExist(e) {
		t.Fatal("background used the full-match cache")
	}
	if names, _ := os.ReadDir(tmp); len(names) != 0 {
		t.Fatal("private work left behind", names)
	}
	if s.job.path != x.Replay || s.job.State != "done" {
		t.Fatal("lost foreground source")
	}
}

func TestBackgroundPreemption(t *testing.T) {
	if runtime.GOOS == "windows" {
		t.Skip("synthetic process fixture needs sh")
	}
	x := pbRequest(t)
	root := t.TempDir()
	data, a := backgroundSample()
	dir := t.TempDir()
	t.Setenv("AUTO_WORK", dir)
	work := t.TempDir()
	t.Setenv("TMPDIR", work)
	pbFile(t, x.Dolphin, pbRead(t, x.Dolphin)+`set -eu
if grep -q 'DumpFrames = True' "$9/Config/Dolphin.ini"; then
  pwd > "$AUTO_WORK/active"
  printf '[GAME_END_FRAME] 12000\n[CURRENT_FRAME] 410\n'
  exec sleep 30
fi
test ! -d "$(cat "$AUTO_WORK/active")"
printf '[GAME_END_FRAME] 12000\n[CURRENT_FRAME] 520\n[CURRENT_FRAME] 549\n[NO_GAME]\n'
`)
	for _, mode := range []string{"stop", "quit", "other-window-disabled", "same-window-priority", "other-window-priority"} {
		t.Run(mode, func(t *testing.T) {
			s, other := newVaultServer(root), newVaultServer(root)
			s.settings = Settings{Dolphin: x.Dolphin, ISO: x.ISO, Output: dir, FFmpeg: x.Dolphin}
			other.settings = s.settings
			marker := filepath.Join(dir, "active")
			os.Remove(marker)
			backgroundPOST(t, s, "auto/set?enabled=true&minimum=60&limit=5", nil, 200, nil)
			var st, otherState backgroundStatus
			backgroundPOST(t, s, backgroundQuery(a), data, 200, &st)
			if st.State != "running" {
				t.Fatalf("failed to start: %+v", st)
			}
			defer backgroundPoll(t, s, "stop", nil)
			deadline := time.Now().Add(5 * time.Second)
			for {
				if f, e := os.Stat(marker); e == nil && f.Size() > 0 {
					break
				}
				if time.Now().After(deadline) {
					t.Fatal("worker never launched", backgroundPoll(t, s, "status", nil))
				}
				time.Sleep(10 * time.Millisecond)
			}
			backgroundPOST(t, other, backgroundQuery(a), data, 200, &otherState)
			if otherState.State != "busy" {
				t.Fatalf("another app started duplicate work: %+v", otherState)
			}
			if x := backgroundPoll(t, s, "stop?job=stale", nil); x.State != "running" {
				t.Fatal("stale stop canceled job", x)
			}
			switch mode {
			case "stop":
				backgroundPoll(t, s, "stop?job="+st.ID, nil)
			case "quit":
				backgroundPOST(t, s, "quit", nil, 200, nil)
			case "other-window-disabled":
				backgroundPOST(t, other, "auto/set?enabled=false&minimum=60&limit=5", nil, 200, nil)
			default:
				user := s
				if mode == "other-window-priority" {
					user = other
				}
				var manual captureJob
				backgroundPOST(t, user, "start?mode=play&start=520&end=549&height=1080", data, 200, &manual)
				if manual.ID == "" {
					t.Fatal("manual capture blocked")
				}
				for {
					backgroundPOST(t, user, "job?id="+manual.ID, nil, 200, &manual)
					if manual.State == "done" {
						break
					}
					if manual.State != "running" || time.Now().After(deadline) {
						t.Fatalf("manual job did not preempt: %+v", manual)
					}
					time.Sleep(20 * time.Millisecond)
				}
			}
			got := backgroundWait(t, s, "canceled")
			if got.ID != st.ID || got.Clip != nil || time.Now().After(deadline) {
				t.Fatalf("interrupted job %+v", got)
			}
			var rows []vaultClip
			vaultRequest(t, s, "list", nil, &rows)
			if len(rows) != 0 {
				t.Fatal("saved interrupted capture", rows)
			}
			if names, _ := os.ReadDir(work); len(names) != 0 {
				t.Fatal("private work left behind", names)
			}
		})
	}
}
