package main

import (
	"context"
	"os"
	"path/filepath"
	"testing"
)

// Build real MP4 edit lists. The receipt, digest, height, frame count and
// 60 Hz track timing all match, even when the track begins two seconds late.
func TestReuseMatchPresentationTimes(t *testing.T) {
	req, c, source := reuseFixture(t, true)
	ctx := withPerformance(t.Context(), filepath.Join(t.TempDir(), "paths.json"))
	cache, err := makeCache(ctx, filepath.Join(c.Output, "Sources"), req, c.FFmpeg)
	if err != nil {
		t.Fatal(err)
	}
	for _, test := range []struct {
		name, video, audio string
	}{
		{"late-video", "1:v:0", "0:a:0"},
		{"late-audio", "0:v:0", "1:a:0"},
	} {
		t.Run(test.name, func(t *testing.T) {
			file := filepath.Join(t.TempDir(), "late.mp4")
			captureCommand(t, c.FFmpeg, "-v", "error", "-i", source, "-itsoffset", "2", "-i", source,
				"-map", test.video, "-map", test.audio, "-c", "copy", "-video_track_timescale", "60000", "-movflags", "+faststart", file)
			inspect, err := captureInfo(file)
			if err != nil || inspect.Frames != 720 || inspect.Height != req.Height || !inspect.HasAudio || alignedSavedFrames(inspect, inspect.Frames) {
				t.Fatalf("expected a full-length file with a displaced track, got %+v (%v)", inspect, err)
			}
			preserved := rememberFixture(t, ctx, file, cache)
			if _, ok := trySavedMatch(ctx, c, &req, nil); ok {
				t.Error("reopened a saved match whose presentation timeline is shifted")
			}
			if _, ok := cache.findSaved(ctx, req, c.FFmpeg, false); ok {
				t.Error("post-slot lookup reopened a shifted match")
			}
			if pbRead(t, preserved) != pbRead(t, file) {
				t.Error("a cache miss changed the original footage")
			}
		})
	}
	rememberFixture(t, ctx, source, cache)
	if _, ok := trySavedMatch(ctx, c, &req, nil); !ok {
		t.Fatal("valid match should still be reusable")
	}
	canceled, cancel := context.WithCancel(ctx)
	cancel()
	if _, ok := cache.findSaved(canceled, req, c.FFmpeg, false); ok {
		t.Error("reused a canceled match")
	}
}

func TestReuseMatchAudioCoverage(t *testing.T) {
	req, c, source := reuseFixture(t, true)
	ctx := t.Context()
	cache, err := makeCache(ctx, filepath.Join(c.Output, "Sources"), req, c.FFmpeg)
	if err != nil {
		t.Fatal(err)
	}
	file := filepath.Join(t.TempDir(), "short.mp4")
	captureCommand(t, c.FFmpeg, "-v", "error", "-i", source, "-t", "5", "-i", source,
		"-map", "0:v:0", "-map", "1:a:0", "-c", "copy", "-video_track_timescale", "60000", file)
	inspect, err := captureInfo(file)
	if err != nil || inspect.Frames != 720 || !inspect.HasAudio || !alignedSavedFrames(inspect, 240) || alignedSavedFrames(inspect, 360) {
		t.Fatalf("expected 12 seconds of video and 5 seconds of audio, got %+v (%v)", inspect, err)
	}
	rememberFixture(t, ctx, file, cache)
	if _, ok := trySavedMatch(ctx, c, &req, nil); ok {
		t.Fatal("reused a full match with a missing audio tail")
	}
	req.MatchLast, req.Preview = req.EndFrame, false
	req.StartFrame, req.EndFrame = autoFirst+120, autoFirst+239
	rec, ok := trySavedMatch(ctx, c, &req, nil)
	if !ok || !rec.HasAudio || rec.Frames != 120 || !alignedSavedFrames(rec, rec.Frames) {
		t.Fatal("lost a usable cut entirely before the missing audio")
	}
	req.EndFrame = autoFirst + 359
	if _, ok := trySavedMatch(ctx, c, &req, nil); ok {
		t.Fatal("reused an interval with a missing audio tail")
	}
	if _, err := os.Stat(cache.indexPath()); err != nil {
		t.Fatal("the full-match receipt must remain on disk")
	}
}
