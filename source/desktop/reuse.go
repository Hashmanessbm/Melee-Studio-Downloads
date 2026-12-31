package main

import (
	"context"
	"encoding/binary"
	"fmt"
	"os"
	"path/filepath"
	"slices"
	"sort"
	"strconv"
)

const maxExtraFrames = 29 // At most one partial GOP at each end of a Finder source.

// FFmpeg's MP4 edit list discards video reorder delay and AAC preroll.
// Refuse reuse on a nonstandard edit or a shifted first presentation time.
// No edit or composition offset table implies an offset of zero.
func savedEdit(f *os.File, data, next int64) int64 {
	var b [36]byte
	size := next - data
	if size != 28 && size != 36 {
		return -1
	}
	if _, err := f.ReadAt(b[:size], data); err != nil || string(b[4:8]) != "elst" ||
		int64(binary.BigEndian.Uint32(b[:4])) != size || binary.BigEndian.Uint32(b[12:16]) != 1 ||
		binary.BigEndian.Uint32(b[size-4:]) != 1<<16 {
		return -1
	}
	if size == 28 && b[8] == 0 {
		return int64(int32(binary.BigEndian.Uint32(b[20:24])))
	}
	if size == 36 && b[8] == 1 {
		return int64(binary.BigEndian.Uint64(b[24:32]))
	}
	return -1
}
func savedFirstPTS(f *os.File, data, next int64) int64 {
	var b [16]byte
	if _, e := f.ReadAt(b[:], data); e != nil || b[0] > 1 || next-data < 16 ||
		int64(binary.BigEndian.Uint32(b[4:8]))*8+8 != next-data || binary.BigEndian.Uint32(b[8:12]) == 0 {
		return -1
	}
	return int64(binary.BigEndian.Uint32(b[12:16]))
}
func alignedSavedFrames(rec MediaResult, end int) bool {
	if rec.videoEdit < 0 || rec.videoEdit != rec.firstPTS || end > rec.Frames {
		return false
	}
	if !rec.HasAudio {
		return true
	}
	duration := rec.audioDuration - rec.audioSkip
	// MP4 duration can be rounded to a millisecond. Only the final AAC
	// packet can run past the video, by at most 1024 samples (21.34 ms).
	return rec.audioSkip >= 0 && duration+.001 >= float64(end)/60 && duration <= rec.Duration+.023
}

// Capture metadata uses zero-based frame ordinals. MP4's sync sample table
// uses one-based sample numbers. If an index is missing or ambiguous, decode
// the selected range instead of cutting through an interdependent GOP.
func readSyncFrames(f *os.File, data, next int64) []int {
	if next-data < 12 || next-data > 4<<20 {
		return nil
	}
	b := make([]byte, next-data)
	if _, e := f.ReadAt(b, data); e != nil {
		return nil
	}
	count := int(binary.BigEndian.Uint32(b[4:8]))
	if len(b) != 8+4*count || count == 0 {
		return nil
	}
	points := make([]int, count)
	for i := range points {
		n := int(binary.BigEndian.Uint32(b[8+4*i:])) - 1
		if (i == 0 && n != 0) || (i > 0 && n <= points[i-1]) {
			return nil
		}
		points[i] = n
	}
	return points
}

// Called before reserving a renderer. Reading an already saved game should
// never discard a Finder job in any other Studio window.
func trySavedMatch(ctx context.Context, c Settings, req *DolphinRequest, report func(string)) (MediaResult, bool) {
	if req.PlayOnly || ctx.Err() != nil || performanceOptions(ctx).Legacy {
		return MediaResult{}, false
	}
	if req.Preview {
		cache, err := makeCache(ctx, filepath.Join(c.Output, "Sources"), *req, c.FFmpeg)
		if err != nil {
			return MediaResult{}, false
		}
		req.checked = &cache
		return cache.findSaved(ctx, *req, c.FFmpeg, true)
	}
	return reuseManual(ctx, c, *req, report, false)
}

func reuseManual(ctx context.Context, c Settings, req DolphinRequest, report func(string), ownsSlot bool) (MediaResult, bool) {
	if req.MatchLast == 0 || req.PlayOnly || req.Preview || ctx.Err() != nil || performanceOptions(ctx).Legacy {
		return MediaResult{}, false
	}
	folder := filepath.Join(c.Output, "Sources")
	st, err := os.Lstat(manualCutDir(c))
	haveCuts := err == nil && st.IsDir()
	if !haveCuts && !directory(filepath.Join(folder, ".previews")) {
		return MediaResult{}, false
	}
	// Capture the identity before touching a saved match. A successful
	// exact trim can be opened directly next time, without hashing the
	// entire movie and running FFmpeg again. Finder owns its own cuts.
	cut := manualCutCache(ctx, c, req)
	if haveCuts {
		if rec, ok := cut.lookup(ctx, c, req); ok {
			return rec, true
		}
	}
	path := filepath.Join(folder, fmt.Sprintf("Capture_%s_F%d-F%d.mp4", stamp(), req.StartFrame, req.EndFrame))
	rec, first, ok := reuseRange(ctx, c, req, req.MatchLast, path, report, nil, ownsSlot)
	if ok && first == req.StartFrame {
		cut.remember(ctx, c, req, &rec)
	}
	return rec, ok
}

func trySavedCut(ctx context.Context, c Settings, req DolphinRequest, a autoCut, report func(string)) (MediaResult, int, bool) {
	first, last, ok := backgroundWindow(a)
	if !ok || first != req.StartFrame || last != req.EndFrame || req.PlayOnly || ctx.Err() != nil || performanceOptions(ctx).Legacy {
		return MediaResult{}, 0, false
	}
	return reuseRange(ctx, c, req, a.Last, filepath.Join(req.WorkDir, "cached-cut.mp4"), report, &a, true)
}

// A lossless copy must start on a keyframe and stop before the next one.
// For manual trims keep the exact requested first and last frame. A Finder
// pick can have a few extra frames outside its handles. Its editable in/out
// points stay unchanged and never include the extra frames by default.
func copyBounds(src MediaResult, first, end int, a *autoCut) (int, int, bool) {
	syncs := src.syncFrames
	if len(syncs) == 0 || syncs[0] != 0 || syncs[len(syncs)-1] >= src.Frames || first < 0 || first >= end || end > src.Frames {
		return 0, 0, false
	}
	at := sort.SearchInts(syncs, first+1)
	if at == 0 {
		return 0, 0, false
	}
	lo := syncs[at-1]
	hi := src.Frames
	if j := sort.SearchInts(syncs, end); j < len(syncs) {
		hi = syncs[j]
	}
	if a == nil {
		return lo, hi, lo == first && hi == end
	}
	return lo, hi, reusableWindow(*a, lo+autoFirst, hi+autoFirst-1)
}

func reusableWindow(a autoCut, first, last int) bool {
	minFirst, minLast, ok := backgroundWindow(a)
	return ok && first >= autoFirst && last <= a.Last && first <= minFirst && last >= minLast &&
		minFirst-first <= maxExtraFrames && last-minLast <= maxExtraFrames &&
		(first-autoFirst > autoGap || a.Last-last >= autoGap+4)
}

func reuseRange(ctx context.Context, c Settings, req DolphinRequest, last int, dest string, report func(string), a *autoCut, ownsSlot bool) (MediaResult, int, bool) {
	var empty MediaResult
	if req.StartFrame < autoFirst || req.EndFrame < req.StartFrame || last < req.EndFrame || last > 3000000 {
		return empty, 0, false
	}
	full := req
	full.StartFrame, full.EndFrame = autoFirst, last
	folder := filepath.Join(c.Output, "Sources")
	if !directory(filepath.Join(folder, ".previews")) {
		return empty, 0, false
	}
	cache, err := makeCache(ctx, folder, full, c.FFmpeg)
	if err != nil {
		return empty, 0, false
	}
	first, end := req.StartFrame-autoFirst, req.EndFrame-autoFirst+1
	src, ok := cache.findSavedThrough(ctx, full, c.FFmpeg, true, end)
	if !ok || ctx.Err() != nil {
		return empty, 0, false
	}
	// Use an isolated output on the destination volume. All attempts are
	// verified before an atomic, non-overwriting publish.
	stage, err := os.MkdirTemp(filepath.Dir(dest), ".studio-trim-*")
	if err != nil {
		return empty, 0, false
	}
	defer os.RemoveAll(stage)
	source, err := os.Lstat(src.Output)
	if err != nil || !source.Mode().IsRegular() {
		return empty, 0, false
	}
	if report != nil {
		report("Preparing frames from saved gameplay…")
	}
	finish := func(rec MediaResult, offset int) (MediaResult, int, bool) {
		st, err := os.Lstat(src.Output)
		if err != nil || !os.SameFile(source, st) || source.ModTime() != st.ModTime() || source.Size() != st.Size() || ctx.Err() != nil {
			return empty, 0, false
		}
		if publishCapture(ctx, rec.Output, dest) != nil {
			return empty, 0, false
		}
		rec.Output, rec.Warning = dest, src.Warning
		return rec, offset + autoFirst, true
	}
	if lo, hi, ok := copyBounds(src, first, end, a); ok {
		rec, verified := copySavedFrames(ctx, c.FFmpeg, stage, src, lo, hi)
		if verified {
			return finish(rec, lo)
		}
	}
	if ctx.Err() != nil {
		return empty, 0, false
	}
	if !ownsSlot {
		if dir, _ := ctx.Value(performanceKey{}).(string); filepath.IsAbs(dir) {
			release, err := jobSlot101(ctx, filepath.Join(filepath.Dir(dir), "paths.json"), false, report)
			if err != nil {
				return empty, 0, false
			}
			defer release()
		}
	}
	// No safe keyframe-aligned copy. Keep exact frame/audio boundaries and
	// re-encode only the requested window, never a whole Finder match.
	p := loadPerformance(ctx, c.FFmpeg)
	rec, ok := encodeSavedFrames(ctx, c.FFmpeg, stage, p, src, first, end)
	if !ok && p.Encoder != cpuEncoder && ctx.Err() == nil {
		p.Encoder = cpuEncoder
		rec, ok = encodeSavedFrames(ctx, c.FFmpeg, stage, p, src, first, end)
	}
	if !ok {
		return empty, 0, false
	}
	return finish(rec, first)
}

func checkedSavedFrames(ctx context.Context, exe, stage string, args []string, src MediaResult, n int, name string) (MediaResult, bool) {
	path := filepath.Join(stage, name+".mp4")
	var empty MediaResult
	if ctx.Err() != nil || runCaptureFFmpeg(ctx, exe, stage, append(args, path), "video", nil) != nil {
		return empty, false
	}
	rec, e := captureInfo(path)
	if e != nil || rec.Width != src.Width || rec.Height != src.Height || rec.Frames != n || src.HasAudio != rec.HasAudio {
		return empty, false
	}
	if !alignedSavedFrames(rec, n) {
		return empty, false
	}
	rec.Output = path
	return rec, true
}
func copySavedFrames(ctx context.Context, exe, stage string, src MediaResult, lo, hi int) (MediaResult, bool) {
	args := []string{"-protocol_whitelist", "file", "-f", "mov", "-ss", strconv.FormatFloat(float64(lo)/60, 'f', 9, 64), "-i", src.Output,
		"-map", "0:v:0"}
	if src.HasAudio {
		// -frames:v may terminate before the last required AAC packet.
		// Keep all audio through the cut. Drop only excess video packets
		// (B-frame reordering means -t alone can include the next GOP).
		args = append(args, "-map", "0:a:0", "-t", strconv.FormatFloat(float64(hi-lo)/60, 'f', 9, 64),
			"-bsf:v", fmt.Sprintf("noise=amount=0:drop='gte(n,%d)'", hi-lo))
	} else {
		args = append(args, "-frames:v", strconv.Itoa(hi-lo))
	}
	args = append(args, "-map_metadata", "-1", "-c", "copy", "-video_track_timescale", "60000", "-movflags", "+faststart")
	rec, ok := checkedSavedFrames(ctx, exe, stage, args, src, hi-lo, "copy")
	if !ok {
		return MediaResult{}, false
	}
	// Verify that the seek hit the intended sync point (some encoders produce
	// irregular GOPs) and retained the exact sequence of sync samples.
	var expected []int
	for _, v := range src.syncFrames {
		if v >= hi {
			break
		}
		if v >= lo {
			expected = append(expected, v-lo)
		}
	}
	if !slices.Equal(rec.syncFrames, expected) {
		return MediaResult{}, false
	}
	return rec, true
}

func encodeSavedFrames(ctx context.Context, exe, stage string, p performanceState, src MediaResult, first, end int) (MediaResult, bool) {
	// Seek no later than the preceding whole second to avoid a fractional
	// sample offset. Trim the remainder by decoded frame and PCM ordinals.
	sec := max(0, first/60-1)
	offset := first - sec*60
	n := end - first
	args := p.filters()
	args = append(args, "-protocol_whitelist", "file", "-threads", strconv.Itoa(max(1, min(4, p.Threads/2))), "-ss", strconv.Itoa(sec), "-f", "mov", "-i", src.Output,
		"-map", "0:v:0", "-vf", fmt.Sprintf("trim=start_frame=%d:end_frame=%d,settb=expr=1/60,setpts=N,format=%s", offset, offset+n, p.pixelFormat()))
	for _, arg := range p.h264Args() {
		if !src.HasAudio || arg != "-an" {
			args = append(args, arg)
		}
	}
	if src.HasAudio {
		args = append(args, captureAACOutput(0, offset, n)...)
	} else {
		args = append(args, "-movflags", "+faststart")
	}
	name := "hardware"
	if p.Encoder == cpuEncoder {
		name = "cpu"
	}
	return checkedSavedFrames(ctx, exe, stage, args, src, n, name)
}
