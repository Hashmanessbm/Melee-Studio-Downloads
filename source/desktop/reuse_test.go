package main

import (
	"bytes"
	"context"
	"encoding/binary"
	"encoding/json"
	"fmt"
	"math"
	"os"
	"os/exec"
	"path/filepath"
	"strconv"
	"strings"
	"testing"
)

func testBundled(t *testing.T, root, version string) string {
	t.Helper()
	p := filepath.Join(root, version, "Support Files", "tools", "ffmpeg.exe")
	pbFile(t, p, "test-encoder-v1")
	return p
}

func TestReuseEncoderIdentity(t *testing.T) {
	ctx := t.Context()
	dir := t.TempDir()
	old, current := testBundled(t, dir, "v10"), testBundled(t, dir, "v10.1")
	id := bundledEncoderIdentity(ctx, current)
	if id == "" || bundledEncoderIdentity(ctx, old) != id {
		t.Fatal("identical bundles have different encoder identities")
	}
	fi, err := os.Stat(old)
	if err != nil {
		t.Fatal(err)
	}
	prefix := "v1|machine|4|3|"
	key := fmt.Sprintf("%s%s|%d|%d", prefix, old, fi.Size(), fi.ModTime().UnixNano())
	if !matchesLegacyEncoderKey(ctx, key, prefix, id) || matchesLegacyEncoderKey(ctx, key, prefix+"other", id) {
		t.Fatal("wrong benchmark eligibility")
	}
	other := filepath.Join(dir, "custom.exe")
	pbFile(t, other, pbRead(t, old))
	if bundledEncoderIdentity(ctx, other) != "" {
		t.Fatal("unexpected custom encoder eligibility")
	}
	pbFile(t, old, "a different encoder")
	if matchesLegacyEncoderKey(ctx, key, prefix, id) || bundledEncoderIdentity(ctx, old) == id {
		t.Fatal("reused changed encoder")
	}
	if err = os.Remove(old); err != nil {
		t.Fatal(err)
	}
	if matchesLegacyEncoderKey(ctx, key, prefix, id) {
		t.Fatal("reused unverifiable benchmark")
	}
}

func reuseFixture(t *testing.T, withAudio bool) (DolphinRequest, Settings, string) {
	t.Helper()
	ff, err := exec.LookPath("ffmpeg")
	if err != nil {
		t.Skip("FFmpeg needed")
	}
	if _, err = exec.LookPath("ffprobe"); err != nil {
		t.Skip("ffprobe for verification")
	}
	req := pbRequest(t)
	dir := t.TempDir()
	req.StartFrame, req.EndFrame, req.Preview, req.Height = autoFirst, autoFirst+720-1, true, 120
	data, _ := backgroundSample()
	pbFile(t, req.Replay, string(data))
	if e := os.MkdirAll(req.WorkDir, 0700); e != nil {
		t.Fatal(e)
	}
	source := filepath.Join(dir, "fixture.mp4")
	args := []string{"-hide_banner", "-v", "error", "-f", "lavfi", "-i", "testsrc2=size=160x120:rate=60:duration=12"}
	if withAudio {
		args = append(args, "-f", "lavfi", "-i", "anoisesrc=sample_rate=48000:amplitude=0.2:duration=12:seed=19", "-ac", "2", "-c:a", "aac", "-b:a", "224k")
	}
	args = append(args, "-c:v", "libx264", "-threads", "2", "-preset", "veryfast", "-crf", "15", "-g", "30", "-sc_threshold", "0", "-video_track_timescale", "60000", "-movflags", "+faststart", source)
	captureCommand(t, ff, args...)
	return req, Settings{FFmpeg: ff, Dolphin: req.Dolphin, ISO: req.ISO, Output: dir}, source
}

func rememberFixture(t *testing.T, ctx context.Context, source string, cache matchCache) string {
	t.Helper()
	dest := filepath.Join(cache.Folder, cache.prefix()+"fixture.mp4")
	pbFile(t, dest, pbRead(t, source))
	rec := MediaResult{Output: dest}
	if e := cache.remember(ctx, &rec); e != nil {
		t.Fatal(e)
	}
	return dest
}

func TestReuseV10Migration(t *testing.T) {
	req, c, source := reuseFixture(t, false)
	old := testBundled(t, c.Output, "v10")
	current := testBundled(t, c.Output, "v10.1")
	c.FFmpeg = current
	folder := filepath.Join(c.Output, "Sources")
	prefs := filepath.Join(t.TempDir(), "paths.json")
	ctx := withPerformance(t.Context(), prefs)
	fi, e := os.Stat(old)
	if e != nil {
		t.Fatal(e)
	}
	rec := benchmarkRecord{Key: fmt.Sprintf("v1|machine|4|3|%s|%d|%d", old, fi.Size(), fi.ModTime().UnixNano())}
	b, _ := json.Marshal(rec)
	prev := filepath.Join(filepath.Dir(prefs), "Performance", "balanced.json")
	pbFile(t, prev, string(b))
	v10, e := buildCache(ctx, folder, req, old, "", nil, false)
	if e != nil {
		t.Fatal(e)
	}
	stable, e := makeCache(ctx, folder, req, current)
	if e != nil || stable.Key == v10.Key {
		t.Fatal(e, "expected stable key distinct from v10")
	}
	fromOld, e := makeCache(ctx, folder, req, old)
	if e != nil || stable.Key != fromOld.Key {
		t.Fatal("matching encoders invalidated full match")
	}
	video := rememberFixture(t, ctx, source, v10)
	if e = os.Remove(old); e != nil {
		t.Fatal(e)
	}
	newHit, ok := trySavedMatch(ctx, c, &req, nil)
	if !ok || newHit.Output != video {
		t.Fatal("failed to migrate deleted encoder using verified legacy identity")
	}
	if e = os.Remove(prev); e != nil {
		t.Fatal(e)
	}
	if got, ok := stable.lookup(ctx, req); !ok || got.Output != video {
		t.Fatal("durable index not available after migration")
	}
	if _, ok := v10.lookup(ctx, req); !ok {
		t.Fatal("old index damaged")
	}
	pbFile(t, current, "different encoder")
	if _, ok := trySavedMatch(ctx, c, &req, nil); ok {
		t.Fatal("different bundle used migrated cache")
	}
	pbFile(t, video, strings.Repeat("x", len(pbRead(t, video))))
	if _, ok := stable.lookup(ctx, req); ok {
		t.Fatal("modified media accepted")
	}
}

func TestReuseCachedCuts(t *testing.T) {
	req, c, source := reuseFixture(t, true)
	prefs := filepath.Join(t.TempDir(), "paths.json")
	ctx := withPerformance(t.Context(), prefs)
	cache, e := makeCache(ctx, filepath.Join(c.Output, "Sources"), req, c.FFmpeg)
	if e != nil {
		t.Fatal(e)
	}
	video := rememberFixture(t, ctx, source, cache)
	_, a := backgroundSample()
	a.Start, a.End, a.Last = autoFirst+257, autoFirst+388, req.EndFrame
	f, l, _ := backgroundWindow(a)
	req.StartFrame, req.EndFrame = f, l
	if _, _, ok := trySavedCut(ctx, c, req, autoCut{}, nil); ok {
		t.Fatal("invalid range")
	}
	rec, first, ok := trySavedCut(ctx, c, req, a, nil)
	if !ok || first != autoFirst+120 || rec.Frames != 390 {
		t.Fatalf("lost copy bounds: ok=%v first=%d frames=%d", ok, first, rec.Frames)
	}
	verifyCaptureStream(t, rec.Output, rec.Frames, true)
	getFrames := func(path string, start, count int) []byte {
		t.Helper()
		frames := captureCommand(t, c.FFmpeg, "-v", "error", "-i", path, "-map", "0:v:0", "-vf", fmt.Sprintf("trim=start_frame=%d:end_frame=%d", start, start+count), "-fps_mode", "passthrough", "-threads", "2", "-pix_fmt", "gray", "-f", "rawvideo", "-")
		if len(frames) != count*160*120 {
			t.Fatalf("decoded %d bytes, expected %d", len(frames), count*160*120)
		}
		return frames
	}
	off := first - autoFirst
	if !bytes.Equal(getFrames(video, off, rec.Frames), getFrames(rec.Output, 0, rec.Frames)) {
		t.Fatal("lossless copy returned different frames")
	}
	assertAudio := func(file string, start, count int) {
		samples := func(f string) []byte {
			return captureCommand(t, c.FFmpeg, "-v", "error", "-i", f, "-map", "0:a:0", "-ac", "1", "-ar", "48000", "-f", "s16le", "-")
		}
		x, y := samples(video), samples(file)
		if len(y) < 2*count*800 || len(x) < 2*(start+count)*800 {
			t.Fatal("truncated requested audio")
		}
		value := func(b []byte, i int) float64 { return float64(int16(binary.LittleEndian.Uint16(b[i*2:]))) }
		for _, i := range []int{1600, len(y)/2 - 6000} {
			var xy, xx, yy float64
			for k := i; k < i+4096; k++ {
				a, b := value(x, k+start*800), value(y, k)
				xx += a * a
				yy += b * b
				xy += a * b
			}
			if xy <= 0 || xy/math.Sqrt(xx*yy) < 0.8 {
				t.Fatalf("unaligned audio at %d (%.2f)", i, xy/math.Sqrt(xx*yy))
			}
		}
	}
	assertAudio(rec.Output, off, rec.Frames)
	v := clipVault(t.TempDir())
	if _, e = v.saveAutoCut(ctx, a, req.Replay, rec, first); e == nil {
		t.Fatal("unverified padding accepted by regular capture")
	}
	clip, e := v.saveReusedAutoCut(ctx, a, req.Replay, rec, first)
	if e != nil || clip.From != int64(a.Start-first) || clip.To != int64(a.End-first) || clip.Offset != float64(off)/60 {
		t.Fatal(clip, e)
	}
	if _, e = v.saveReusedAutoCut(ctx, a, req.Replay, rec, f-30); e == nil {
		t.Fatal("excessive padding accepted")
	}
	if _, e = v.saveReusedAutoCut(ctx, a, req.Replay, MediaResult{Frames: 720}, autoFirst); e == nil {
		t.Fatal("full match accepted")
	}
	req.Preview = false
	if _, ok := trySavedMatch(ctx, c, &req, nil); ok {
		t.Fatal("trial capture reused footage")
	}
	if _, err := os.Lstat(manualCutDir(c)); !os.IsNotExist(err) {
		t.Fatal("Finder or a trial created a manual receipt")
	}
	req.MatchLast = a.Last
	cut, ok := trySavedMatch(ctx, c, &req, nil)
	if !ok || cut.Frames != l-f+1 || filepath.Dir(cut.Output) != cache.Folder {
		t.Fatal(cut, ok)
	}
	verifyCaptureStream(t, cut.Output, l-f+1, true)
	assertAudio(cut.Output, f-autoFirst, cut.Frames)
	// The first trim still uses the checked full match. Repeating it
	// before or after slot acquisition must return the very same MP4.
	for _, ownsSlot := range []bool{false, true} {
		again, found := reuseManual(ctx, c, req, func(string) {
			t.Fatal("repeated a completed saved-match trim")
		}, ownsSlot)
		if !found || again.Output != cut.Output || len(cut.Digest) != 64 || again.Digest != cut.Digest ||
			again.Frames != cut.Frames || !again.HasAudio {
			t.Fatal("lost the exact saved-match trim")
		}
	}
	wanted := getFrames(video, f-autoFirst, cut.Frames)
	actual := getFrames(cut.Output, 0, cut.Frames)
	if len(wanted) == 0 || len(wanted) != len(actual) {
		t.Fatal("invalid decoded frames")
	}
	for _, j := range []int{0, 60, cut.Frames - 1} {
		var delta int
		for i := j * 160 * 120; i < (j+1)*160*120; i++ {
			delta += int(math.Abs(float64(wanted[i]) - float64(actual[i])))
		}
		if delta > 2*160*120 {
			t.Fatalf("wrong manual frame %d, mean difference %.2f", j, float64(delta)/(160*120))
		}
	}
	req.MatchLast++
	if _, ok := trySavedMatch(ctx, c, &req, nil); ok {
		t.Fatal("invalid match length")
	}
	req.MatchLast--
	pbFile(t, filepath.Join(filepath.Dir(prefs), "Performance", "compatibility101"), "1")
	if _, ok := trySavedMatch(ctx, c, &req, nil); ok {
		t.Fatal("ignored v10 compatibility")
	}
	req.Preview = true
	if _, _, ok := trySavedCut(ctx, c, req, a, nil); ok {
		t.Fatal("finder ignored v10 compatibility")
	}
}

func TestReuseFrameTiming(t *testing.T) {
	s := MediaResult{Frames: 180, Duration: 3, HasAudio: true, videoEdit: 2000, firstPTS: 2000, audioDuration: 3.04, audioSkip: .04}
	if !alignedSavedFrames(s, 180) || alignedSavedFrames(s, 181) {
		t.Fatal("incorrect frame coverage")
	}
	s.firstPTS++
	if alignedSavedFrames(s, 180) {
		t.Fatal("accepted a shifted timeline")
	}
	s.firstPTS--
	s.audioDuration -= .02
	if alignedSavedFrames(s, 180) || !alignedSavedFrames(s, 150) {
		t.Fatal("short audio must still cover the entire cut")
	}
	s.audioSkip = -1
	if alignedSavedFrames(s, 10) {
		t.Fatal("invalid AAC edit accepted")
	}
}

func TestReuseCopyBounds(t *testing.T) {
	s := MediaResult{Frames: 180, syncFrames: []int{0, 30, 60, 90, 120, 150}}
	if _, _, ok := copyBounds(s, 9, 120, nil); ok {
		t.Fatal("manual range rounded")
	}
	if _, _, ok := copyBounds(s, 0, 180, &autoCut{Start: 0, End: 36, Last: 56}); ok {
		t.Fatal("full-game Finder copy")
	}
	for _, bad := range []int{-1, 180, 190} {
		if _, _, ok := copyBounds(s, bad, 180, nil); ok {
			t.Fatal("invalid frame " + strconv.Itoa(bad))
		}
	}
}
