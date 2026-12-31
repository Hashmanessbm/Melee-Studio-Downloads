package main

import (
	"bytes"
	"context"
	"encoding/binary"
	"os"
	"os/exec"
	"path/filepath"
	"testing"
)

func previewMuxFixture(t *testing.T) (MediaRequest, performanceState) {
	t.Helper()
	dir := t.TempDir()
	clock := &gameClock{origin: 122}
	p := performanceState{Profile: "balanced", Encoder: cpuEncoder, Height: 1080, Threads: 4, Tested: true, key: "tested"}
	pre := &preparedPreview{path: filepath.Join(dir, "prepared.mp4"), settings: p,
		result: MediaResult{Width: 32, Height: 1080, Frames: 960, Duration: 16}}
	pbFile(t, pre.path, "guard fixture")
	pre.info = previewMuxStat(t, pre.path)
	req := MediaRequest{prepared: pre, measured: clock, clockFilter: clock.filter(), FullPlaybackClock: true,
		FFmpeg: "ffmpeg", Videos: []string{"capture.avi"}, Height: 1080, EndFrame: 960,
		Audio: filepath.Join(dir, "audio.wav")}
	return req, p
}

func previewMuxStat(t *testing.T, path string) os.FileInfo {
	t.Helper()
	f, err := os.Open(path)
	if err != nil {
		t.Fatal(err)
	}
	defer f.Close()
	st, err := f.Stat()
	if err != nil {
		t.Fatal(err)
	}
	return st
}

func TestPreviewMuxGuards(t *testing.T) {
	req, settings := previewMuxFixture(t)
	if !previewMuxEligible(req, settings) {
		t.Fatal("rejected eligible video")
	}
	for name, change := range map[string]func(*MediaRequest, *performanceState){
		"missing":       func(r *MediaRequest, p *performanceState) { r.prepared = nil },
		"identity":      func(r *MediaRequest, p *performanceState) { r.prepared.info = nil },
		"unmeasured":    func(r *MediaRequest, p *performanceState) { r.measured = nil },
		"wrong clock":   func(r *MediaRequest, p *performanceState) { r.clockFilter = "" },
		"ordinary":      func(r *MediaRequest, p *performanceState) { r.FullPlaybackClock = false },
		"lead":          func(r *MediaRequest, p *performanceState) { r.PlaybackLead = true },
		"trim":          func(r *MediaRequest, p *performanceState) { r.StartFrame++ },
		"split":         func(r *MediaRequest, p *performanceState) { r.Videos = []string{"a.avi", "b.avi"} },
		"missing audio": func(r *MediaRequest, p *performanceState) { r.Audio = "" },
		"count":         func(r *MediaRequest, p *performanceState) { r.EndFrame-- },
		"warning":       func(r *MediaRequest, p *performanceState) { r.prepared.result.Warning = "short" },
		"audio present": func(r *MediaRequest, p *performanceState) { r.prepared.result.HasAudio = true },
		"shift":         func(r *MediaRequest, p *performanceState) { r.prepared.result.firstPTS++ },
		"duration":      func(r *MediaRequest, p *performanceState) { r.prepared.result.Duration-- },
		"requested":     func(r *MediaRequest, p *performanceState) { r.Height = 720 },
		"height":        func(r *MediaRequest, p *performanceState) { p.Height = 720 },
		"profile":       func(r *MediaRequest, p *performanceState) { p.Profile = "maximum" },
		"untested":      func(r *MediaRequest, p *performanceState) { p.Tested = false },
		"old untested":  func(r *MediaRequest, p *performanceState) { r.prepared.settings.Tested = false },
		"encoder":       func(r *MediaRequest, p *performanceState) { p.Encoder = "h264_nvenc" },
		"gpu": func(r *MediaRequest, p *performanceState) {
			p.Encoder, r.prepared.settings.Encoder = "h264_nvenc", "h264_nvenc"
		},
		"key":       func(r *MediaRequest, p *performanceState) { p.key = "changed" },
		"threads":   func(r *MediaRequest, p *performanceState) { p.Threads++ },
		"custom":    func(r *MediaRequest, p *performanceState) { p.Custom.Threads++ },
		"legacy":    func(r *MediaRequest, p *performanceState) { p.Legacy = true },
		"superfast": func(r *MediaRequest, p *performanceState) { p.Superfast = true },
	} {
		r, p, original := req, settings, *req.prepared
		r.prepared = &original
		change(&r, &p)
		if previewMuxEligible(r, p) {
			t.Errorf("accepted %s", name)
		}
	}
}

func TestPreviewMuxAudioAndVideo(t *testing.T) {
	ff, err := exec.LookPath("ffmpeg")
	if err != nil {
		t.Skip("FFmpeg required for synthetic video and sound")
	}
	req, p := previewMuxFixture(t)
	req.FFmpeg = ff
	pre := req.prepared
	pre.path = filepath.Join(filepath.Dir(pre.path), "encoded.mp4")
	// A narrow synthetic stream keeps the CPU cost small while exercising
	// the full 1080-high, 60 Hz, measured-clock length and AAC edit list.
	captureCommand(t, ff, "-v", "error", "-nostdin", "-n", "-f", "lavfi", "-i", "color=blue:s=32x1080:r=60:d=16",
		"-c:v", cpuEncoder, "-preset", "ultrafast", "-bf", "2", "-threads", "1", "-g", "30", "-video_track_timescale", "60000", pre.path)
	captureCommand(t, ff, "-v", "error", "-nostdin", "-n", "-f", "lavfi", "-i", "sine=frequency=660:sample_rate=48000:duration=16", req.Audio)
	pre.info = previewMuxStat(t, pre.path)
	pre.result, err = captureInfo(pre.path)
	if err != nil {
		t.Fatal(err)
	}
	stage := t.TempDir()
	target := filepath.Join(stage, "mux.mp4")
	result, ok := tryPreviewMux(t.Context(), req, p, stage, target, nil)
	if !ok || result.Output != target || result.Frames != 960 || !result.HasAudio || !alignedSavedFrames(result, 960) {
		t.Fatal("prepared mux failed", result)
	}
	stream := func(path string) []byte {
		return captureCommand(t, ff, "-v", "error", "-i", path, "-map", "0:v:0", "-c:v", "copy", "-f", "h264", "-")
	}
	if before := stream(pre.path); len(before) == 0 || !bytes.Equal(before, stream(target)) {
		t.Fatal("video packets changed")
	}
	pcm := captureCommand(t, ff, "-v", "error", "-i", target, "-map", "0:a:0", "-ac", "1", "-ar", "48000", "-t", "0.05", "-f", "s16le", "-")
	if len(pcm) < 4000 {
		t.Fatal("short audio")
	}
	energy := func(start int) int64 {
		var sum int64
		for i := start; i < start+600; i++ {
			v := int64(int16(binary.LittleEndian.Uint16(pcm[i*2:])))
			sum += v * v
		}
		return sum
	}
	if sound := energy(1200); sound == 0 || energy(0)*100 >= sound {
		t.Fatal("missing measured-clock audio delay")
	}
	ctx, cancel := context.WithCancel(t.Context())
	cancel()
	next := filepath.Join(stage, "next.mp4")
	if _, ok := tryPreviewMux(ctx, req, p, stage, next, nil); ok {
		t.Fatal("accepted canceled mux")
	}
	short := req
	short.Audio = filepath.Join(stage, "short.wav")
	captureCommand(t, ff, "-v", "error", "-nostdin", "-n", "-f", "lavfi", "-i", "sine=duration=1", short.Audio)
	if _, ok := tryPreviewMux(t.Context(), short, p, stage, filepath.Join(stage, "short.mp4"), nil); ok {
		t.Fatal("accepted audio that stopped before the last video frame")
	}
	// Even a byte-for-byte replacement with matching mtime must miss.
	original := pre.path + ".old"
	if err = os.Rename(pre.path, original); err != nil {
		t.Fatal(err)
	}
	pbFile(t, pre.path, pbRead(t, original))
	if err = os.Chtimes(pre.path, pre.info.ModTime(), pre.info.ModTime()); err != nil {
		t.Fatal(err)
	}
	if _, ok := tryPreviewMux(t.Context(), req, p, stage, next, nil); ok {
		t.Fatal("accepted replaced recording")
	}
	if _, err := os.Stat(next); !os.IsNotExist(err) {
		t.Fatal("invalid input started a mux")
	}
}
