package main

import (
	"bytes"
	"context"
	"encoding/binary"
	"encoding/json"
	"errors"
	"fmt"
	"math"
	"os"
	"os/exec"
	"path/filepath"
	"strconv"
	"strings"
	"testing"
	"time"
)

func captureCommand(t *testing.T, exe string, args ...string) []byte {
	t.Helper()
	cmd := exec.Command(exe, args...)
	var stderr bytes.Buffer
	cmd.Stderr = &stderr
	b, err := cmd.Output()
	if err != nil {
		t.Fatalf("%s %s: %v\n%s", exe, strings.Join(args, " "), err, stderr.String())
	}
	return b
}

func makeCapture(t *testing.T) MediaRequest {
	t.Helper()
	ff, err := exec.LookPath("ffmpeg")
	if err != nil {
		t.Skip("FFmpeg required")
	}
	if _, err := exec.LookPath("ffprobe"); err != nil {
		t.Skip("ffprobe required only to validate test output")
	}
	dir := t.TempDir()
	parts := []string{"framedump0.avi", "Melee's 2 [β] #01.avi"}
	for i, c := range []string{"red", "blue"} {
		captureCommand(t, ff, "-hide_banner", "-loglevel", "error", "-nostdin", "-n", "-f", "lavfi", "-i", "color=c="+c+":size=160x120:rate=60000/1001", "-frames:v", "30", "-c:v", "ffv1", "-threads", "2", filepath.Join(dir, parts[i]))
	}
	// 32 kHz PCM with a new tone exactly at the AVI split.
	captureCommand(t, ff, "-hide_banner", "-loglevel", "error", "-n", "-f", "lavfi", "-i", "sine=frequency=440:sample_rate=32000:duration=0.5", "-f", "lavfi", "-i", "sine=frequency=880:sample_rate=32000:duration=0.8", "-filter_complex", "[0:a][1:a]concat=n=2:v=0:a=1[a]", "-map", "[a]", "-ac", "2", "-c:a", "pcm_s16le", filepath.Join(dir, "dspdump.wav"))
	return MediaRequest{FFmpeg: ff, WorkDir: dir, Videos: parts, Audio: "dspdump.wav", Output: filepath.Join(dir, "Encoded outputs", "match α.mp4"), StartFrame: 15, EndFrame: 45, Height: 240}
}

func verifyCaptureStream(t *testing.T, file string, frames int, audio bool) {
	t.Helper()
	probe := captureCommand(t, "ffprobe", "-hide_banner", "-v", "error", "-count_frames", "-show_entries", "stream=codec_name,avg_frame_rate,nb_read_frames,pix_fmt,sample_rate,duration", "-of", "json", file)
	var x struct{ Streams []map[string]string }
	if err := json.Unmarshal(probe, &x); err != nil {
		t.Fatal(err)
	}
	if len(x.Streams) == 0 || len(x.Streams) > 2 || (len(x.Streams) == 2) != audio {
		t.Fatal(string(probe))
	}
	v := x.Streams[0]
	if v["codec_name"] != "h264" || v["pix_fmt"] != "yuv420p" || v["avg_frame_rate"] != "60/1" || v["nb_read_frames"] != strconv.Itoa(frames) {
		t.Fatal(string(probe))
	}
	d, _ := strconv.ParseFloat(v["duration"], 64)
	if math.Abs(d-float64(frames)/60) > 0.0001 {
		t.Fatal(string(probe))
	}
	if audio {
		a := x.Streams[1]
		if a["codec_name"] != "aac" || a["sample_rate"] != "48000" {
			t.Fatal(string(probe))
		}
		dt, _ := strconv.ParseFloat(a["duration"], 64)
		if math.Abs(dt-d) > .023 {
			t.Fatal(string(probe))
		}
	}
	data, err := os.ReadFile(file)
	if err != nil {
		t.Fatal(err)
	}
	if bytes.Index(data, []byte("moov")) > bytes.Index(data, []byte("mdat")) {
		t.Error("MP4 index must precede video payload")
	}
	captureCommand(t, "ffmpeg", "-loglevel", "error", "-xerror", "-i", file, "-f", "null", "-")
}

func TestFullPlaybackClock(t *testing.T) {
	req := makeCapture(t)
	video := filepath.Join(req.WorkDir, "clock.avi")
	// Simulate an absent startup packet followed by a later skipped tick.
	// A white flash at source PTS 8 belongs at output index 9.
	captureCommand(t, req.FFmpeg, "-v", "error", "-f", "lavfi", "-i", "color=black:s=160x120:r=60:d=0.5",
		"-vf", "drawbox=color=white:t=fill:enable='eq(n,8)',select='not(eq(n,1)+eq(n,5))'",
		"-fps_mode", "passthrough", "-c:v", "mpeg4", "-vtag", "XVID", "-bf", "0", "-threads", "1", video)
	dr := DolphinResult{FirstFrame: -123, Videos: []string{video}}
	replay := DolphinRequest{Preview: true, StartFrame: -123}
	if !fullPlaybackClock(replay, dr) {
		t.Fatal("missed 60 Hz Playback clock")
	}
	replay.Preview = false
	if fullPlaybackClock(replay, dr) {
		t.Fatal("changed manual clip")
	}
	replay.Preview = true
	dr.FirstFrame = -124
	if fullPlaybackClock(replay, dr) {
		t.Fatal("changed unclamped capture")
	}
	dr.FirstFrame = -123
	dr.Videos = append(dr.Videos, video)
	if fullPlaybackClock(replay, dr) {
		t.Fatal("changed split capture")
	}
	dr.Videos = []string{filepath.Join(req.WorkDir, req.Videos[0])}
	if fullPlaybackClock(replay, dr) {
		t.Fatal("changed a different clock")
	}
	req.StartFrame, req.EndFrame, req.FullPlaybackClock = 0, 25, true
	req.Videos = []string{video}
	rec, err := processCapture(context.Background(), req, nil)
	if err != nil {
		t.Fatal(err)
	}
	verifyCaptureStream(t, rec.Output, 25, true)
	pixels := captureCommand(t, req.FFmpeg, "-v", "error", "-i", rec.Output, "-vf", "scale=1:1,format=gray", "-f", "rawvideo", "-")
	for i, x := range pixels {
		if (x > 180) != (i == 9) {
			t.Fatalf("wrong flash index %v", pixels)
		}
	}
}

func TestCaptureLeadSkipsEmptyAVITicks(t *testing.T) {
	// Two absent packets before the first useful image. The selected
	// frame at t=1s is white. Trimming by decoded ordinal would miss it.
	req := makeCapture(t)
	req.Videos = []string{"lead.avi"}
	req.PlaybackLead = true
	req.StartFrame, req.EndFrame = 60, 72
	captureCommand(t, req.FFmpeg, "-v", "error", "-f", "lavfi", "-i", "color=black:s=160x120:r=60:d=1.3",
		"-vf", "drawbox=color=white:t=fill:enable='eq(n,60)',select='not(between(n,1,2))'",
		"-fps_mode", "passthrough", "-c:v", "ffv1", "-threads", "1", filepath.Join(req.WorkDir, req.Videos[0]))
	rec, err := processCapture(context.Background(), req, nil)
	if err != nil {
		t.Fatal(err)
	}
	verifyCaptureStream(t, rec.Output, 12, true)
	pixels := captureCommand(t, req.FFmpeg, "-v", "error", "-i", rec.Output, "-frames:v", "2", "-vf", "scale=1:1,format=gray", "-f", "rawvideo", "-")
	if len(pixels) != 2 || pixels[0] < 200 || pixels[1] > 40 {
		t.Fatalf("wrong opening frames %v", pixels)
	}
}

func TestCaptureAACPadding(t *testing.T) {
	// FFmpeg 9.1 stores 25 complete AAC packets for 30 frames, including
	// one packet the MP4 edit list skips and 576 samples of tail padding.
	const packet = 1024.0 / 48000
	for _, tc := range []struct {
		name                 string
		video, encoded, skip float64
		want                 bool
	}{
		{"full packets", .5, 25 * packet, packet, true},
		{"single frame", 1.0 / 60, 2 * packet, packet, true},
		{"trimmed last packet", .5, .5 + packet, packet, true},
		{"no edit", .5, .5, 0, true},
		{"short audio", .5, .2 + packet, packet, true},
		{"no presentation samples", .5, packet, packet, false},
		{"unexplained overrun", .5, 25 * packet, 0, false},
		{"extra tail packet", .5, 26 * packet, packet, false},
		{"invalid edit", .5, .5, -1, false},
		{"oversized edit", .5, .5 + 2*packet, 2 * packet, false},
	} {
		r := MediaResult{HasAudio: true, Duration: tc.video, audioDuration: tc.encoded, audioSkip: tc.skip}
		if got := validCaptureAudio(r); got != tc.want {
			t.Errorf("%s: validCaptureAudio = %v, want %v", tc.name, got, tc.want)
		}
	}
}

func TestCaptureSplitTrimSync(t *testing.T) {
	r := makeCapture(t)
	ctx, cancel := context.WithTimeout(context.Background(), time.Minute)
	defer cancel()
	var log []string
	res, err := processCapture(ctx, r, func(s string) { log = append(log, s) })
	if err != nil {
		t.Fatal(err)
	}
	if res.Frames != 30 || !res.HasAudio || res.Width != 320 || res.Height != 240 || res.Duration != .5 || res.Output != r.Output || res.Warning != "" || len(log) < 3 {
		t.Fatalf("%+v %v", res, log)
	}
	verifyCaptureStream(t, r.Output, res.Frames, true)
	pixels := captureCommand(t, r.FFmpeg, "-v", "error", "-i", r.Output, "-map", "0:v:0", "-vf", "scale=2:2,format=rgb24", "-f", "rawvideo", "-threads", "1", "-")
	if len(pixels) != 30*12 {
		t.Fatalf("wrong image count %d", len(pixels)/12)
	}
	for i := 0; i < 30; i++ {
		red, blue := pixels[i*12], pixels[i*12+2]
		if (i < 15 && red < 220) || (i >= 15 && blue < 220) {
			t.Fatalf("bad split on frame %d: %d/%d", i, red, blue)
		}
	}
	audio := captureCommand(t, r.FFmpeg, "-v", "error", "-i", r.Output, "-map", "0:a:0", "-ac", "1", "-ar", "48000", "-f", "s16le", "-")
	if len(audio) < 47000 {
		t.Fatalf("short audio: %d bytes", len(audio))
	}
	for i, frequency := range []int{440, 880} {
		crossed := 0
		begin := 12000*i + 1200
		for n := begin; n < begin+9600; n++ {
			if int16(binary.LittleEndian.Uint16(audio[n*2:])) < 0 && int16(binary.LittleEndian.Uint16(audio[n*2+2:])) >= 0 {
				crossed++
			}
		}
		if math.Abs(float64(crossed*5-frequency)) > 10 {
			t.Fatalf("wrong audio near segment %d: %d Hz", i, crossed*5)
		}
	}
}

func TestCaptureNativeAndPartial(t *testing.T) {
	r := makeCapture(t)
	r.Videos = r.Videos[:1]
	r.Audio = ""
	r.StartFrame = 0
	r.Height = 0
	r.EndFrame = 32
	result, err := processCapture(context.Background(), r, nil)
	if err != nil {
		t.Fatal(err)
	}
	if result.Frames != 30 || result.Width != 160 || result.Height != 120 || result.HasAudio || !strings.Contains(result.Warning, "2 frame") {
		t.Fatalf("%+v", result)
	}
	verifyCaptureStream(t, r.Output, 30, false)
	r.Output = filepath.Join(r.WorkDir, "missing.mp4")
	r.EndFrame = 37
	if _, err = processCapture(context.Background(), r, nil); err == nil {
		t.Error("must reject substantially truncated dump")
	}
	if _, err = os.Stat(r.Output); !os.IsNotExist(err) {
		t.Errorf("partial output published: %v", err)
	}
	r.StartFrame = 200
	r.EndFrame = 0
	if _, err = processCapture(context.Background(), r, nil); err == nil {
		t.Error("must reject empty frame range beyond source")
	}
	if _, err = os.Stat(r.Output); !os.IsNotExist(err) {
		t.Errorf("empty output published: %v", err)
	}
}

func TestCaptureUnfinishedHeaders(t *testing.T) {
	r := makeCapture(t)
	r.Videos = r.Videos[:1]
	r.StartFrame = 0
	r.EndFrame = 0
	wav := filepath.Join(r.WorkDir, r.Audio)
	b, err := os.ReadFile(wav)
	if err != nil {
		t.Fatal(err)
	}
	off := bytes.Index(b, []byte("data"))
	if off < 12 {
		t.Fatal("invalid fixture WAV")
	}
	clear(b[4:8])
	clear(b[off+4 : off+8])
	if err = os.WriteFile(wav, b, 0600); err != nil {
		t.Fatal(err)
	}
	if !unfinishedCaptureWAV(wav) {
		t.Fatal("did not detect open WAV")
	}
	// Simulate an AVI with no final index after playback exits.
	avi := filepath.Join(r.WorkDir, r.Videos[0])
	a, err := os.ReadFile(avi)
	if err != nil {
		t.Fatal(err)
	}
	end := bytes.LastIndex(a, []byte("idx1"))
	if end < 12 {
		t.Fatal("expected AVI index")
	}
	a = a[:end]
	clear(a[4:8])
	if err = os.WriteFile(avi, a, 0600); err != nil {
		t.Fatal(err)
	}
	result, err := processCapture(context.Background(), r, nil)
	if err != nil {
		t.Fatal(err)
	}
	if !result.HasAudio || result.Frames != 30 {
		t.Fatalf("%+v", result)
	}
	verifyCaptureStream(t, r.Output, 30, true)
	b2, _ := os.ReadFile(wav)
	a2, _ := os.ReadFile(avi)
	if !bytes.Equal(a, a2) || !bytes.Equal(b, b2) {
		t.Error("source changed")
	}
}

func TestCapturePublicationAndCancel(t *testing.T) {
	r := makeCapture(t)
	r.Output = filepath.Join(r.WorkDir, "output.mp4")
	const original = "existing video"
	safelyCreate := func() {
		f, err := os.OpenFile(r.Output, os.O_WRONLY|os.O_CREATE|os.O_EXCL, 0600)
		if err != nil {
			t.Fatal(err)
		}
		fmt.Fprint(f, original)
		if err = f.Close(); err != nil {
			t.Fatal(err)
		}
	}
	ctx, cancel := context.WithCancel(context.Background())
	_, err := processCapture(ctx, r, func(string) { cancel() })
	if !errors.Is(err, context.Canceled) {
		t.Fatalf("cancel: %v", err)
	}
	if _, err = os.Stat(r.Output); !os.IsNotExist(err) {
		t.Error("canceled output exists")
	}
	created := false
	_, err = processCapture(context.Background(), r, func(string) {
		if !created {
			safelyCreate()
			created = true
		}
	})
	if !errors.Is(err, os.ErrExist) {
		t.Fatalf("expected publication conflict: %v", err)
	}
	_, err = processCapture(context.Background(), r, nil)
	if !errors.Is(err, os.ErrExist) {
		t.Errorf("expected existing output conflict: %v", err)
	}
	b, err := os.ReadFile(r.Output)
	if err != nil || string(b) != original {
		t.Fatalf("existing output changed: %q %v", string(b), err)
	}
	parts, _ := filepath.Glob(filepath.Join(r.WorkDir, ".ghost-media-*"))
	if len(parts) > 0 {
		t.Fatalf("temporary capture files left behind: %v", parts)
	}
}

func TestCaptureRequestedSizesAndShortAudio(t *testing.T) {
	r := makeCapture(t)
	for _, height := range []int{720, 1080} {
		r.Output = filepath.Join(r.WorkDir, fmt.Sprintf("single-%d.mp4", height))
		r.StartFrame, r.EndFrame, r.Height = 30, 31, height
		res, err := processCapture(context.Background(), r, nil)
		if err != nil {
			t.Fatal(err)
		}
		if res.Width != 4*height/3 || res.Height != height || res.Frames != 1 {
			t.Fatalf("%+v", res)
		}
		verifyCaptureStream(t, r.Output, 1, true)
	}
	r.Audio = "short.wav"
	r.Height = 0
	r.StartFrame = 0
	r.EndFrame = 60
	r.Output = filepath.Join(r.WorkDir, "short-sound.mp4")
	captureCommand(t, r.FFmpeg, "-v", "error", "-f", "lavfi", "-i", "sine=frequency=880:sample_rate=48000:duration=0.2", "-ac", "2", "-c:a", "pcm_s16le", filepath.Join(r.WorkDir, r.Audio))
	res, err := processCapture(context.Background(), r, nil)
	if err != nil {
		t.Fatal(err)
	}
	if res.Frames != 60 || !res.HasAudio || !strings.Contains(res.Warning, "DSP audio") {
		t.Fatalf("%+v", res)
	}
}
