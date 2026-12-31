package main

import (
	"context"
	"crypto/sha256"
	"encoding/json"
	"fmt"
	"os"
	"os/exec"
	"path/filepath"
	"strings"
	"testing"
)

func manualFixture(t *testing.T) (DolphinRequest, Settings, MediaResult) {
	t.Helper()
	ffmpeg, err := exec.LookPath("ffmpeg")
	if err != nil {
		t.Skip("FFmpeg needed to generate an MP4 fixture")
	}
	req := pbRequest(t)
	req.Height, req.StartFrame, req.EndFrame, req.MatchLast = 120, 220, 249, 2500
	c := Settings{Output: t.TempDir(), Dolphin: req.Dolphin, ISO: req.ISO, FFmpeg: testBundled(t, t.TempDir(), "test")}
	path := filepath.Join(c.Output, "Sources", "Capture_"+stamp()+manualSuffix(req))
	if err := os.MkdirAll(filepath.Dir(path), 0700); err != nil {
		t.Fatal(err)
	}
	captureCommand(t, ffmpeg, "-v", "error", "-nostdin", "-f", "lavfi", "-i", "testsrc2=s=160x120:r=60:d=0.5",
		"-f", "lavfi", "-i", "sine=frequency=660:sample_rate=48000:duration=0.5",
		"-c:v", "libx264", "-threads", "1", "-video_track_timescale", "60000", "-c:a", "aac", "-ac", "2", "-movflags", "+faststart", path)
	rec, err := captureInfo(path)
	if err != nil || !completeManualCut(rec, req) {
		t.Fatalf("invalid test fixture: %+v %v", rec, err)
	}
	rec.Output = path
	return req, c, rec
}

func TestManualCutReuse(t *testing.T) {
	req, c, rec := manualFixture(t)
	ctx := t.Context()
	key := manualCutCache(ctx, c, req)
	if key == "" {
		t.Fatal("missing capture identity")
	}
	digest, _, err := previewChecksum(ctx, rec.Output)
	if err != nil {
		t.Fatal(err)
	}
	rec.Digest = digest
	key.remember(ctx, c, req, &rec)
	if len(rec.Digest) != 64 || rec.Digest != digest {
		t.Fatal("capture was not indexed")
	}
	// Fresh window and a differently named copy of the same replay.
	req.Replay = filepath.Join(t.TempDir(), "another.slp")
	pbFile(t, req.Replay, "test")
	found, ok := trySavedMatch(ctx, c, &req, nil)
	if !ok || found.Output != rec.Output || found.Digest != rec.Digest || !found.HasAudio || found.Frames != 30 {
		t.Fatalf("missed pre-slot reuse: %+v", found)
	}
	after, hit, err := prepareMatch(ctx, c, req, nil, nil)
	if err != nil || !hit || after.Output != rec.Output || after.Digest != rec.Digest {
		t.Fatal("missed recheck after taking the slot", err)
	}
	if paths, err := filepath.Glob(filepath.Join(c.Output, "Sources", "*.mp4")); err != nil || len(paths) != 1 {
		t.Fatal("created duplicate recordings", err)
	}
	for _, change := range []func(*DolphinRequest){
		func(r *DolphinRequest) { r.PlayOnly = true },
		func(r *DolphinRequest) { r.Preview = true },
		func(r *DolphinRequest) { r.MatchLast = 0 },
		func(r *DolphinRequest) { r.MatchLast++ },
		func(r *DolphinRequest) { r.Height = 720 },
		func(r *DolphinRequest) { r.StartFrame++ },
		func(r *DolphinRequest) { r.EndFrame++ },
		func(r *DolphinRequest) { r.StartFrame, r.EndFrame = autoFirst, r.MatchLast },
	} {
		other := req
		change(&other)
		if _, ok := trySavedMatch(ctx, c, &other, nil); ok {
			t.Fatalf("wrong capture reused: %+v", other)
		}
	}
	if _, err := os.Lstat(filepath.Join(c.Output, "Sources", ".previews")); !os.IsNotExist(err) {
		t.Fatal("manual receipt changed the full-match index")
	}
	prefs := filepath.Join(t.TempDir(), "paths.json")
	profile := withPerformance(ctx, prefs)
	dir := filepath.Join(filepath.Dir(prefs), "Performance")
	pbFile(t, filepath.Join(dir, "compatibility101"), "1")
	if _, ok := trySavedMatch(profile, c, &req, nil); ok {
		t.Fatal("legacy behavior changed")
	}
	pbFile(t, filepath.Join(dir, "profile"), "custom")
	if _, ok := trySavedMatch(profile, c, &req, nil); ok {
		t.Fatal("changed performance profile reused capture")
	}
	old := manualCutCache(profile, c, req)
	pbFile(t, filepath.Join(dir, "custom101.json"), `{"height":1080,"threads":1,"syncWorkers":1,"exports":1,"superfast":true}`)
	if old == "" || old == manualCutCache(profile, c, req) {
		t.Fatal("changed CPU quality reused capture")
	}
	pbFile(t, req.Replay, "tEst")
	if _, ok := trySavedMatch(ctx, c, &req, nil); ok {
		t.Fatal("changed replay reused capture")
	}
}

func TestManualCutInvalidation(t *testing.T) {
	req, c, rec := manualFixture(t)
	ctx := t.Context()
	key := manualCutCache(ctx, c, req)
	index := filepath.Join(manualCutDir(c), key.slot())
	canceled, cancel := context.WithCancel(ctx)
	cancel()
	key.remember(canceled, c, req, &rec)
	for _, change := range []func(*MediaResult){
		func(r *MediaResult) { r.Digest = strings.Repeat("0", 64) },
		func(r *MediaResult) { r.Warning = "capture issue" },
		func(r *MediaResult) { r.Frames-- },
		func(r *MediaResult) { r.HasAudio = false },
		func(r *MediaResult) { r.audioDuration -= .1 },
		func(r *MediaResult) { r.firstPTS++ },
		func(r *MediaResult) { r.Output = filepath.Join(c.Output, "private.mp4") },
	} {
		bad := rec
		change(&bad)
		key.remember(ctx, c, req, &bad)
	}
	// A setting changed while Dolphin was running.
	ini := filepath.Join(filepath.Dir(req.Dolphin), "User", "Config", "Dolphin.ini")
	pbFile(t, ini, "[Core]\nGFXBackend = D3D\n")
	key.remember(ctx, c, req, &rec)
	if _, err := os.Stat(index); !os.IsNotExist(err) {
		t.Fatal("recorded a stale or incomplete capture")
	}
	pbFile(t, ini, "[Core]\nGFXBackend = OGL\n")
	key.remember(ctx, c, req, &rec)
	good := pbRead(t, index)
	if strings.Contains(good, "slp") || strings.ContainsAny(good, "/\\") {
		t.Fatal("receipt leaked a path")
	}
	var receipt cutReceipt
	if err := json.Unmarshal([]byte(good), &receipt); err != nil {
		t.Fatal(err)
	}
	for _, change := range []func(*cutReceipt){
		func(r *cutReceipt) { r.Stamp = "../other" },
		func(r *cutReceipt) { r.Key = key[:2] + manualCut(strings.Repeat("0", 62)) },
		func(r *cutReceipt) { r.SHA256 = "" },
		func(r *cutReceipt) { r.Size++ },
	} {
		bad := receipt
		change(&bad)
		b, _ := json.Marshal(bad)
		pbFile(t, index, string(b))
		if _, ok := trySavedMatch(ctx, c, &req, nil); ok {
			t.Fatal("invalid receipt accepted")
		}
	}
	pbFile(t, index, good+strings.Repeat(" ", cutReceiptLimit))
	if _, ok := trySavedMatch(ctx, c, &req, nil); ok {
		t.Fatal("oversized receipt accepted")
	}
	pbFile(t, index, good)
	info, err := os.Stat(rec.Output)
	if err != nil {
		t.Fatal(err)
	}
	body := []byte(pbRead(t, rec.Output))
	body[len(body)-1] ^= 1
	pbFile(t, rec.Output, string(body))
	if err = os.Chtimes(rec.Output, info.ModTime(), info.ModTime()); err != nil {
		t.Fatal(err)
	}
	if _, ok := trySavedMatch(ctx, c, &req, nil); ok || pbRead(t, rec.Output) != string(body) {
		t.Fatal("modified recording reused or overwritten")
	}
	if err := os.Rename(rec.Output, rec.Output+".moved"); err != nil {
		t.Fatal(err)
	}
	if _, ok := trySavedMatch(ctx, c, &req, nil); ok {
		t.Fatal("missing source reused")
	}
}

// v10.5.0 could save an apparently complete cut whose capture clock
// drifted. Its old hash can still match every byte of that recording.
func TestManualCutIgnoresPriorTimingRecipe(t *testing.T) {
	for _, recipe := range []string{"manual-cut-v1", "manual-cut-v2"} {
		t.Run(recipe, func(t *testing.T) { checkPriorTimingRecipe(t, recipe) })
	}
}

func checkPriorTimingRecipe(t *testing.T, recipe string) {
	t.Helper()
	req, c, rec := manualFixture(t)
	ctx := t.Context()
	base, err := makeCache(ctx, filepath.Join(c.Output, "Sources"), req, c.FFmpeg)
	if err != nil {
		t.Fatal(err)
	}
	identity := fmt.Sprintf("%s %s %d %d %s", recipe, base.Key, req.MatchLast, req.captureLead(), performanceOptions(ctx).Profile)
	old := manualCut(fmt.Sprintf("%x", sha256.Sum256([]byte(identity))))
	sum, size, err := previewChecksum(ctx, rec.Output)
	if err != nil {
		t.Fatal(err)
	}
	stamp := strings.TrimSuffix(strings.TrimPrefix(filepath.Base(rec.Output), "Capture_"), manualSuffix(req))
	receipt, err := json.Marshal(cutReceipt{Key: old, Stamp: stamp, SHA256: sum, Size: size})
	if err != nil {
		t.Fatal(err)
	}
	index := filepath.Join(manualCutDir(c), old.slot())
	pbFile(t, index, string(receipt))
	for _, ownsSlot := range []bool{false, true} {
		if _, ok := reuseManual(ctx, c, req, nil, ownsSlot); ok {
			t.Fatal("an older cut with an unverified capture clock was reused")
		}
	}
	current := manualCutCache(ctx, c, req)
	if current == "" || current == old {
		t.Fatal("manual timing revision missing from the new cache identity")
	}
	after, n, err := previewChecksum(ctx, rec.Output)
	if err != nil || n != size || after != sum || pbRead(t, index) != string(receipt) {
		t.Fatal("rejecting the old hint changed the original footage or receipt")
	}
}
