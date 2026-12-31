package main

import (
	"context"
	"os"
	"path/filepath"
	"slices"
)

// Only the measured, single-file CPU path is eligible. Encoder
// settings are read again after playback. Memory and worker availability
// may fluctuate, but a change to the actual encode requires a fresh pass.
func previewMuxEligible(req MediaRequest, p performanceState) bool {
	pre := req.prepared
	if pre == nil || pre.info == nil || req.measured == nil || !req.FullPlaybackClock ||
		req.PlaybackLead || req.StartFrame != 0 || req.EndFrame < timerTraining || req.EndFrame > 60*60*20 ||
		(req.Height != 1080 && req.Height != 528) || len(req.Videos) != 1 || req.Videos[0] == "" || req.Audio == "" ||
		req.FFmpeg == "" || !filepath.IsAbs(pre.path) || req.clockFilter != req.measured.filter() {
		return false
	}
	old := pre.settings
	if p.key == "" || old.key != p.key || !p.Tested || !old.Tested || p.Legacy || old.Legacy ||
		p.Encoder != cpuEncoder || old.Encoder != p.Encoder || p.Height != req.Height || old.Height != p.Height ||
		p.Profile != old.Profile || p.Threads < 1 || p.Threads != old.Threads || p.Superfast != old.Superfast ||
		p.Custom != old.Custom {
		return false
	}
	if !(p.Profile == "quick" && p.Height == 528 || p.Profile == "balanced" && p.Height == 1080) {
		return false
	}
	r := pre.result
	return !r.HasAudio && r.Warning == "" && r.Frames == req.EndFrame && r.Height == req.Height &&
		r.Width >= 2 && r.Width%2 == 0 && r.Duration == float64(r.Frames)/60 && alignedSavedFrames(r, r.Frames) &&
		(r.Output == "" || r.Output == pre.path)
}

func samePreviewTrack(a, b MediaResult) bool {
	return a.Width == b.Width && a.Height == b.Height && a.Frames == b.Frames && a.Duration == b.Duration &&
		a.firstPTS == b.firstPTS && a.videoEdit == b.videoEdit && slices.Equal(a.syncFrames, b.syncFrames)
}

// The original dump remains available for normal encoding on every miss.
// Output is private to the caller, which owns cleanup and publication.
func tryPreviewMux(ctx context.Context, req MediaRequest, p performanceState, stage, muxed string, report func(string)) (MediaResult, bool) {
	var empty MediaResult
	if ctx.Err() != nil || !previewMuxEligible(req, p) || !filepath.IsAbs(stage) ||
		filepath.Dir(muxed) != stage || filepath.Ext(muxed) != ".mp4" {
		return empty, false
	}
	if _, err := os.Lstat(muxed); !os.IsNotExist(err) {
		return empty, false
	}
	// Match actual open handles before and after FFmpeg. Windows path stats
	// alone may defer file ID lookup until after a replacement.
	pre := req.prepared
	video := streamSource{path: pre.path, info: pre.info}
	audio := streamSource{path: req.Audio}
	unchanged := func() bool {
		for _, source := range []*streamSource{&video, &audio} {
			f, err := source.open()
			if err != nil {
				return false
			}
			f.Close()
		}
		return ctx.Err() == nil
	}
	if !unchanged() {
		return empty, false
	}
	before, err := captureInfo(pre.path)
	if err != nil || before.HasAudio || !samePreviewTrack(pre.result, before) {
		return empty, false
	}
	if report != nil {
		report("Aligning Dolphin audio with the prepared video…")
	}
	args := []string{"-xerror", "-protocol_whitelist", "file", "-f", "mov", "-i", pre.path}
	args = append(args, captureWAVInput(req.Audio)...)
	args = append(args, "-map", "0:v:0", "-map_metadata", "-1", "-c:v", "copy", "-video_track_timescale", "60000")
	// Use the normal measured-clock delay, 48 kHz trim and AAC settings.
	args = append(args, req.captureAACOutput(1, req.StartFrame, before.Frames)...)
	if ctx.Err() != nil || runCaptureFFmpeg(ctx, req.FFmpeg, stage, append(args, muxed), "audio", nil) != nil {
		return empty, false
	}
	out, err := captureInfo(muxed)
	if err != nil || !samePreviewTrack(before, out) || !validCaptureAudio(out) ||
		!alignedSavedFrames(out, req.EndFrame) || !unchanged() {
		return empty, false
	}
	out.Output = muxed
	return out, true
}
