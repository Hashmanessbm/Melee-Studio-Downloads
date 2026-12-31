package main

import (
	"bytes"
	"encoding/binary"
	"fmt"
	"os"
	"os/exec"
	"path/filepath"
	"testing"
)

func TestGhostAudioClockLayout(t *testing.T) {
	dir := t.TempDir()
	raw := previewClockAVI()
	known := filepath.Join(dir, "part.avi")
	unknown := filepath.Join(dir, "unknown.avi")
	if err := os.WriteFile(known, raw, 0600); err != nil {
		t.Fatal(err)
	}
	other := bytes.Clone(raw)
	binary.LittleEndian.PutUint32(other[128:], 1001)
	binary.LittleEndian.PutUint32(other[132:], 60000)
	if err := os.WriteFile(unknown, other, 0600); err != nil {
		t.Fatal(err)
	}
	for _, tc := range []struct {
		name           string
		req            DolphinRequest
		dr             DolphinResult
		ticks, opening bool
	}{
		{"opening manual", DolphinRequest{StartFrame: -123}, DolphinResult{Videos: []string{known}, FirstFrame: -123}, true, true},
		{"opening Finder", DolphinRequest{StartFrame: -123, Preview: true}, DolphinResult{Videos: []string{known}, FirstFrame: -123}, true, true},
		{"unclamped", DolphinRequest{StartFrame: -123}, DolphinResult{Videos: []string{known}, FirstFrame: -124}, false, false},
		{"manual", DolphinRequest{StartFrame: 500}, DolphinResult{Videos: []string{known}, TrimStart: 60}, true, false},
		{"Finder", DolphinRequest{StartFrame: 500, Preview: true}, DolphinResult{Videos: []string{known}}, true, false},
		{"different split clocks", DolphinRequest{StartFrame: 500}, DolphinResult{Videos: []string{known, unknown}, TrimStart: 60}, false, false},
		{"no capture", DolphinRequest{PlayOnly: true}, DolphinResult{Videos: []string{known}}, false, false},
	} {
		var r MediaRequest
		r.setPlaybackClock(tc.req, tc.dr)
		if r.playbackTicks != tc.ticks || r.FullPlaybackClock != tc.opening || r.PlaybackLead != (tc.dr.TrimStart > 0) {
			t.Error("unexpected playback clock for", tc.name)
		}
	}
}

// Match the picture and the PCM impulse after decoding the final MP4.
// Counting packets or comparing track durations alone misses this drift.
func TestGhostAudioCaptureTiming(t *testing.T) {
	ff, err := exec.LookPath("ffmpeg")
	if err != nil {
		t.Skip("needs FFmpeg")
	}
	for _, tc := range []struct {
		name                              string
		first, lead, frames, flash, split int
		finder                            bool
		selection                         string
	}{
		// Seven startup holes, then 47 holes including the trim boundary.
		// Extra pictures at the end used to hide the missing time.
		{"late cut", 3000, 60, 622, 654, 0, false, "not(between(n,1,7)+eq(n,60)+between(n,120,165))"},
		{"Finder without pre-roll", 3000, 0, 240, 210, 0, true, "not(eq(n,1)+between(n,92,97))"},
		{"split in pre-roll", 3000, 60, 81, 77, 30, false, "not(between(n,1,2))"},
		{"opening cut", -123, 0, 140, 77, 0, false, "not(eq(n,1))"},
		// No readable countdown in this fixture. A failed clock measurement
		// must retain packet timing and the single opening tick on both tracks.
		{"fallback", -123, 0, 940, 905, 0, true, "not(eq(n,1)+between(n,200,209))"},
	} {
		t.Run(tc.name, func(t *testing.T) {
			dir := t.TempDir()
			dr := DolphinResult{TrimStart: tc.lead, TrimEnd: tc.lead + tc.frames, FirstFrame: tc.first - tc.lead - 1}
			if tc.first == -123 {
				dr.FirstFrame = -123
			}
			part := func(offset int, duration string) {
				output := filepath.Join(dir, fmt.Sprintf("part%d.avi", len(dr.Videos)))
				captureCommand(t, ff, "-v", "error", "-nostdin", "-n", "-f", "lavfi", "-i", "color=black:s=80x64:r=60:d="+duration,
					"-vf", fmt.Sprintf("drawbox=color=white:t=fill:enable='eq(n,%d)',select='%s'", tc.flash-offset, tc.selection),
					"-fps_mode", "passthrough", "-c:v", "mpeg4", "-vtag", "XVID", "-bf", "0", "-threads", "1", output)
				dr.Videos = append(dr.Videos, output)
			}
			if tc.split != 0 {
				part(0, "0.5")
			}
			part(tc.split, "16")
			dr.Audio = filepath.Join(dir, "dsp.wav")
			captureCommand(t, ff, "-v", "error", "-nostdin", "-n", "-f", "lavfi", "-i",
				fmt.Sprintf("aevalsrc='if(eq(n,%d),0.9,0)':s=48000:d=16", tc.flash*800+320), "-ac", "2", "-c:a", "pcm_s16le", dr.Audio)
			req := DolphinRequest{StartFrame: tc.first, EndFrame: tc.first + tc.frames - 1, Preview: tc.finder}
			mr := MediaRequest{WorkDir: dir, FFmpeg: ff, Videos: dr.Videos, Audio: dr.Audio, Output: filepath.Join(dir, "cut.mp4"),
				StartFrame: dr.TrimStart, EndFrame: dr.TrimEnd, Height: 64}
			mr.setPlaybackClock(req, dr)
			if !mr.playbackTicks {
				t.Fatal("fixture clock missing")
			}
			rec, err := processCapture(t.Context(), mr, nil)
			if err != nil || rec.Frames != tc.frames || !validCaptureAudio(rec) || rec.Warning != "" {
				t.Fatalf("unexpected capture frames=%d audio=%v warning=%q err=%v", rec.Frames, rec.HasAudio, rec.Warning, err)
			}
			want := tc.flash - tc.lead
			if tc.first == -123 {
				want++
			}
			pixels := captureCommand(t, ff, "-v", "error", "-threads", "1", "-i", rec.Output, "-map", "0:v:0", "-vf", "scale=1:1,format=gray", "-fps_mode", "passthrough", "-f", "rawvideo", "-")
			if len(pixels) != tc.frames {
				t.Fatalf("decoded %d frames", len(pixels))
			}
			for i, pixel := range pixels {
				if (pixel > 180) != (i == want) {
					t.Fatalf("flash expected at tick %d, discrepancy at %d", want, i)
				}
			}
			pcm := captureCommand(t, ff, "-v", "error", "-i", rec.Output, "-map", "0:a:0", "-ac", "1", "-ar", "48000", "-f", "s16le", "-")
			peak, at := 0, -1
			for i := 0; i < len(pcm)/2; i++ {
				v := int(int16(binary.LittleEndian.Uint16(pcm[i*2:])))
				if v = max(v, -v); v > peak {
					peak, at = v, i
				}
			}
			if delta := at - (want*800 + 320); peak < 1000 || delta < -2 || delta > 2 {
				t.Fatalf("unexpected PCM peak %d, %d samples off", peak, delta)
			}
		})
	}
}
