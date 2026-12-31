package main

import (
	"context"
	"encoding/binary"
	"fmt"
	"io"
	"os"
	"os/exec"
	"sort"
	"strconv"
	"strings"
)

// Limit the optional scan to short single-part captures. Even the longest
// accepted scan holds less than 13 MiB of normalized grayscale crops.
const maxCutClockTicks = 45 * 60

// Playback puts zero-length 00dc packets in its 60 Hz index. The index
// tells us which timestamps FFmpeg will see, but an empty packet can occur
// hundreds of ticks before the missing game picture. Trust only a complete
// index with contiguous chunk offsets and matching stream lengths.
func playbackCutPTS(path string, height, end int) []int {
	if end <= 0 || end > maxCutClockTicks {
		return nil
	}
	f, err := os.Open(path)
	if err != nil {
		return nil
	}
	defer f.Close()
	var h [8192]byte
	st, err := f.Stat()
	if err != nil {
		return nil
	}
	if _, err = io.ReadFull(f, h[:]); err != nil {
		return nil
	}
	layout, ok := previewHeader(h[:], height)
	le := binary.LittleEndian
	if !ok || int64(le.Uint32(h[4:]))+8 != st.Size() {
		return nil
	}
	span := int64(le.Uint32(h[layout.movi-4:]))
	pos := int64(layout.movi) + span
	var idx [8]byte
	if _, err = f.ReadAt(idx[:], pos); err != nil || string(idx[:4]) != "idx1" {
		return nil
	}
	size := le.Uint32(idx[4:])
	if size%16 != 0 || size/16 < uint32(end) || size/16 > maxCutClockTicks+600 || pos+8+int64(size) != st.Size() ||
		le.Uint32(h[layout.avih+24:]) != size/16 || le.Uint32(h[layout.strh+40:]) != size/16 {
		return nil
	}
	data := make([]byte, size)
	if _, err = f.ReadAt(data, pos+8); err != nil {
		return nil
	}
	off := int64(4)
	pts := make([]int, 0, end)
	for n := 0; len(data) > 0; n++ {
		length := le.Uint32(data[12:])
		if string(data[:4]) != "00dc" || int64(le.Uint32(data[8:])) != off || length > 8<<20 ||
			n == 0 && length != layout.first {
			return nil
		}
		if length != 0 && n < end {
			pts = append(pts, n)
		}
		off += 8 + int64(length+length%2)
		data = data[16:]
	}
	if off != span {
		return nil
	}
	return pts
}

// A clean interval between two consecutive whole-second changes has
// exactly 60 pictures. Each change marks phase 1, so the preceding picture
// is phase 0. Train from this cut alone, including any usable pre-roll.
func cutCycles(data []byte, pts []int, tick0 int) []int {
	var starts []int
	prev := -1
	for t := 1 + (tick0/60+1)*60; t < tick0+pts[len(pts)-1] && len(starts) < 12; t += 60 {
		best, second, at := 0, 0, -1
		for i := max(1, sort.SearchInts(pts, t-tick0-3)); i < len(pts) && pts[i] <= t-tick0+3; i++ {
			d := timerSecondsDelta(data, i)
			if d > best {
				best, second, at = d, best, i
			} else {
				second = max(second, d)
			}
		}
		if at < 1 || best <= 36*timerHeight*5 || best <= 2*second || pts[at]-pts[at-1] != 1 ||
			pts[at]+tick0 < t-1 || pts[at]+tick0 > t+1 {
			prev = -1
			continue
		}
		if prev >= 0 && at-prev == 60 {
			starts = append(starts, prev-1)
		}
		prev = at
	}
	return starts
}

// Correct only positions verified independently by horizontal and vertical
// digit edges. Keep one picture before the trim and one tick of lookahead
// to cover either direction of a boundary correction.
func cutClockFilter(data []byte, pts []int, tick0, start, end int) string {
	if tick0 < 0 || len(pts) < 3*60+1 || len(data) != len(pts)*timerBytes {
		return ""
	}
	starts := cutCycles(data, pts, tick0)
	// Require at least two independent complete cycles. Any disagreement
	// between digit axes or an implausible step rejects the entire correction.
	if len(starts) < 2 {
		return ""
	}
	edges := cycleTimerEdges(data, starts)
	split := sort.Search(len(edges), func(i int) bool { return edges[i].step == timerWidth })
	if len(edges) < 100 || split < 20 || len(edges)-split < 20 {
		return ""
	}
	first := max(0, sort.SearchInts(pts, start)-1)
	if first >= len(pts) || pts[first] > start {
		return ""
	}
	var filter strings.Builder
	filter.WriteString("settb=expr=1/60,setpts='PTS")
	runs, offset, last := 0, 0, -1
	// The game can freeze immediately after the final requested tick.
	for i := first; i < len(pts) && last < end-1; i++ {
		img := data[i*timerBytes : (i+1)*timerBytes]
		expected := (tick0 + pts[i]) % 60
		phase := timerPhaseNear(img, edges[:split], expected)
		d := (phase-expected+90)%60 - 30
		actual := pts[i] + d
		if d < -1 || d > 1 || phase != timerPhaseNear(img, edges[split:], expected) ||
			i > first && (actual <= last || actual > last+2) {
			return ""
		}
		last = actual
		if d != offset {
			runs++
			if runs > 128 {
				return ""
			}
			fmt.Fprintf(&filter, "%+d*gte(N,%d)", d-offset, i)
			offset = d
		}
	}
	if runs == 0 || last < end-1 {
		return ""
	}
	filter.WriteString("',fps=60:start_time=0,")
	return filter.String()
}

func (req MediaRequest) readCutClock(ctx context.Context, dir, path string) string {
	tick0 := req.cutStart - req.StartFrame
	if req.cutStart <= 0 || tick0 < 0 || req.EndFrame < 4*60 || req.EndFrame >= maxCutClockTicks {
		return ""
	}
	pts := playbackCutPTS(path, req.Height, req.EndFrame+1)
	if len(pts) < 3*60+1 || len(pts) == req.EndFrame+1 || len(pts) == req.EndFrame && pts[1] == 2 {
		return ""
	}
	cmd := exec.CommandContext(ctx, req.FFmpeg, "-v", "error", "-xerror", "-nostdin", "-protocol_whitelist", "file", "-threads", "1", "-filter_threads", "1", "-f", "avi", "-i", path, "-an", "-vf", timerRegion, "-frames:v", strconv.Itoa(len(pts)), "-fps_mode", "passthrough", "-f", "rawvideo", "pipe:1")
	cmd.Dir = dir
	prepareCaptureCommand(ctx, cmd)
	out, err := cmd.StdoutPipe()
	if err != nil || cmd.Start() != nil {
		return ""
	}
	data := make([]byte, len(pts)*timerBytes)
	if _, err = io.ReadFull(out, data); err != nil {
		_ = cmd.Process.Kill()
	}
	if done := cmd.Wait(); done != nil || err != nil || ctx.Err() != nil {
		return ""
	}
	return cutClockFilter(data, pts, tick0, req.StartFrame, req.EndFrame)
}
