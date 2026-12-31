package main

import (
	"context"
	"fmt"
	"io"
	"os/exec"
	"sort"
	"strconv"
	"strings"
)

// The AVI clock can insert empty packets hundreds of images before a
// missing game tick. Measure positions from this match's own countdown.
// No clock artwork, stage-specific templates or fixed skip cadence.
const (
	timerRegion   = "crop=round(iw*0.40):round(ih*108/1320):round(iw*0.46):round(ih*108/1320):exact=1,scale=388:72:flags=area,format=gray,crop=114:41:74:28:exact=1"
	timerWidth    = 114
	timerHeight   = 41
	timerBytes    = timerWidth * timerHeight
	timerTraining = 13*60 + 123
)

type gameClock struct {
	origin int   // decoded image displaying the last 00 before the countdown
	gaps   []int // first decoded image AFTER each missing tick
}

func timerSecondsDelta(data []byte, i int) int {
	pos := i * timerBytes
	d := 0
	for y := 0; y < timerHeight; y++ {
		j := pos + y*timerWidth
		for p := j; p < j+36; p++ {
			v := int(data[p]) - int(data[p-timerBytes])
			d += max(v, -v)
		}
	}
	return d
}

// Read the units digit of whole seconds separately from the fractions.
// It changes on the first frame after each exact second.
func timerOrigin(data []byte) (int, bool) {
	if len(data) < timerBytes*timerTraining {
		return 0, false
	}
	var votes [124]int
	for sec := 0; sec < 12; sec++ {
		best, at := 0, 0
		for i := 112; i <= 124; i++ {
			d := timerSecondsDelta(data, i+60*sec)
			if d > best {
				best, at = d, i-1
			}
		}
		if best > 36*timerHeight*5 {
			votes[at]++
		}
	}
	for i, n := range votes {
		if n >= 10 {
			return i, true
		}
	}
	return 0, false
}

// The outline of each fractional digit stays stable even when a bright
// stage or a fighter passes behind it. Retain only edges that distinguish
// phases in the median of twelve independent cycles.
type clockEdge struct {
	pos, step int
	value     [60]int16
}

func timerEdges(data []byte, origin int) []clockEdge {
	var starts [12]int
	for i := range starts {
		starts[i] = origin + (i+1)*60
	}
	return cycleTimerEdges(data, starts[:])
}

func cycleTimerEdges(data []byte, starts []int) []clockEdge {
	var edges []clockEdge
	for _, step := range []int{1, timerWidth} {
		for y := 10; y < timerHeight-1; y++ {
			for x := 49; x < timerWidth-1; x++ {
				e := clockEdge{pos: y*timerWidth + x, step: step}
				lo, hi := 256, -256
				for phase := range e.value {
					var samples [12]int
					for cycle, start := range starts {
						p := (start+phase)*timerBytes + e.pos
						samples[cycle] = int(data[p+step]) - int(data[p])
					}
					n := len(starts)
					sort.Ints(samples[:n])
					mid := (samples[(n-1)/2] + samples[n/2]) / 2
					e.value[phase] = int16(mid)
					lo, hi = min(lo, mid), max(hi, mid)
				}
				if hi-lo > 60 {
					edges = append(edges, e)
				}
			}
		}
	}
	return edges
}

func measureGameClock(r io.Reader, count int) (gameClock, bool) {
	return measureClockFrames(r, count, nil)
}

// Only expose a picture after resolving its position on the game clock.
// A failed optional encoder does not invalidate subsequent clock readings.
func measureClockFrames(r io.Reader, count int, emit func(int, *gameClock) bool) (gameClock, bool) {
	var none gameClock
	if count < timerTraining || count > 60*60*20 {
		return none, false
	}
	initial := make([]byte, timerTraining*timerBytes)
	if _, err := io.ReadFull(r, initial); err != nil {
		return none, false
	}
	origin, ok := timerOrigin(initial)
	if !ok {
		return none, false
	}
	edges := timerEdges(initial, origin)
	if len(edges) < 100 {
		return none, false
	}
	c := gameClock{origin: origin}
	var buf [timerBytes]byte
	tick := 122
	for i := origin; tick < count-1; i++ {
		img := buf[:]
		if i < timerTraining {
			img = initial[i*timerBytes : (i+1)*timerBytes]
		} else if _, err := io.ReadFull(r, img); err != nil {
			return none, false
		}
		phase := timerPhaseNear(img, edges, (tick-122)%60)
		tick++
		switch phase {
		case (tick - 123) % 60:
		case (tick - 122) % 60:
			// Reject ambiguous or implausibly dense corrections, including
			// freezes, a non-standard clock and inconsistent training footage.
			if i < origin+13*60 || len(c.gaps) >= 64 || (len(c.gaps) > 0 && i-c.gaps[len(c.gaps)-1] < 60) {
				return none, false
			}
			c.gaps = append(c.gaps, i)
			tick++
		default:
			return none, false
		}
		if emit != nil && !emit(i, &c) {
			emit = nil
		}
	}
	return c, true
}

func (c gameClock) filter() string {
	var s strings.Builder
	fmt.Fprintf(&s, "settb=expr=1/60,setpts='N+%d", 123-c.origin)
	for _, i := range c.gaps {
		fmt.Fprintf(&s, "+gte(N,%d)", i)
	}
	s.WriteString("',fps=60:start_time=0,")
	return s.String()
}

func (req MediaRequest) readGameClock(ctx context.Context, dir, path string) (gameClock, bool) {
	if !req.FullPlaybackClock || req.StartFrame != 0 || req.EndFrame < timerTraining || req.EndFrame > 60*60*20 {
		return gameClock{}, false
	}
	// Normalize the HUD crop at the different native EFB resolutions.
	cmd := exec.CommandContext(ctx, req.FFmpeg, "-v", "error", "-nostdin", "-protocol_whitelist", "file", "-threads", "2", "-f", "avi", "-i", path, "-an", "-vf", timerRegion, "-frames:v", strconv.Itoa(req.EndFrame), "-fps_mode", "passthrough", "-f", "rawvideo", "pipe:1")
	cmd.Dir = dir
	prepareCaptureCommand(ctx, cmd)
	out, err := cmd.StdoutPipe()
	if err != nil || cmd.Start() != nil {
		return gameClock{}, false
	}
	clock, ok := measureGameClock(out, req.EndFrame)
	if !ok {
		_ = cmd.Process.Kill()
	} else {
		_, err = io.Copy(io.Discard, out)
	}
	done := cmd.Wait()
	return clock, ok && err == nil && done == nil
}
