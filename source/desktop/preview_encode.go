package main

import (
	"bytes"
	"context"
	"encoding/binary"
	"fmt"
	"io"
	"os"
	"path/filepath"
	"slices"
	"strconv"
	"time"
)

// Only a complete, silent intermediate. The normal mux still uses the
// finalized WAV and verifies the resulting capture.
type preparedPreview struct {
	path     string
	info     os.FileInfo
	settings performanceState
	result   MediaResult
}

// The clock reader drives this second pass synchronously, so a slow encoder
// applies pipe backpressure instead of accumulating pictures in memory.
type previewEncode struct {
	ctx      context.Context
	cancel   context.CancelFunc
	exe, dir string
	path     string
	settings performanceState
	count    int
	input    io.Reader
	header   []byte
	buf      []byte
	pipe     io.WriteCloser
	done     chan error
	stall    *time.Timer
	next     int
	clock    gameClock
}

func newPreviewEncode(ctx context.Context, exe, dir string, p performanceState, count int, input io.Reader, header []byte) *previewEncode {
	if ctx.Err() != nil || input == nil || exe == "" || dir == "" || count < timerTraining || count > 60*60*20 ||
		p.Legacy || p.Profile == "classic" || p.Height <= 0 || p.Height > 1080 || p.Height%2 != 0 ||
		len(header) < 24 || len(header) > 8192 || string(header[:4]) != "RIFF" || string(header[8:12]) != "AVI " ||
		string(header[len(header)-4:]) != "movi" || binary.LittleEndian.Uint32(header[4:]) != ^uint32(0) ||
		binary.LittleEndian.Uint32(header[len(header)-8:]) != ^uint32(0) {
		return nil
	}
	ctx, cancel := context.WithCancel(ctx)
	return &previewEncode{ctx: ctx, cancel: cancel, exe: exe, dir: dir, path: filepath.Join(dir, "clock-preview.mp4"),
		settings: p, count: count, input: input, header: bytes.Clone(header), done: make(chan error, 1)}
}

func (e *previewEncode) args() []string {
	p := e.settings
	args := p.filters()
	args = append(args, "-xerror", "-protocol_whitelist", "pipe", "-fflags", "+genpts",
		"-threads", strconv.Itoa(min(4, max(1, p.Threads/2))), "-f", "avi", "-i", "pipe:0")
	vf := fmt.Sprintf("fps=60:start_time=0,tpad=start_mode=clone:start=%d,trim=start_frame=0:end_frame=%d,settb=expr=1/60,setpts=N,scale=w=trunc(oh*dar/2+0.5)*2:h=%d:flags=lanczos,setsar=1,format=%s",
		123-e.clock.origin, e.count, p.Height, p.pixelFormat())
	args = append(args, "-map", "0:v:0", "-vf", vf)
	args = append(args, p.h264Args()...)
	return append(args, e.path)
}

func (e *previewEncode) start() bool {
	input, output, err := os.Pipe()
	if err != nil {
		return false
	}
	e.pipe = output
	// Cancel the child alone if FFmpeg stops draining the pipe. Its
	// CommandContext kills the process, releasing the inherited reader.
	e.stall = time.AfterFunc(30*time.Second, e.cancel)
	args := e.args()
	go func() {
		err := runCaptureInput(e.ctx, e.exe, e.dir, args, "video", nil, input)
		// A failed launch or early exit must also unblock the producer.
		input.Close()
		e.done <- err
	}()
	return true
}

func (e *previewEncode) write(b []byte) bool {
	n, err := e.pipe.Write(b)
	return n == len(b) && err == nil
}

// Playback's empty AVI packets carry unreliable timestamps. Strip them
// before restoring the missing ticks observed by the countdown reader.
func (e *previewEncode) picture() bool {
	var h [8]byte
	for empty := 0; empty <= 8; empty++ {
		if _, err := io.ReadFull(e.input, h[:]); err != nil || string(h[:4]) != "00dc" {
			return false
		}
		n := int(binary.LittleEndian.Uint32(h[4:]))
		if n == 0 {
			continue
		}
		if n < 5 || n > 8<<20 || !e.write(h[:]) {
			return false
		}
		// Exactly one forward or intra MPEG-4 picture per packet. Reject
		// B-frames and packed pictures, including a marker across blocks.
		marker := []byte{0, 0, 1, 0xb6}
		first := true
		for left := n + (n & 1); left > 0; {
			block := e.buf[3 : 3+min(left, len(e.buf)-3)]
			if _, err := io.ReadFull(e.input, block); err != nil || e.ctx.Err() != nil {
				return false
			}
			scan := e.buf[:3+len(block)]
			if first {
				at := bytes.Index(block, marker)
				if at < 0 || at+4 >= min(n, len(block)) || block[at+4] >= 128 {
					return false
				}
				scan = block[at+4:]
				first = false
			}
			if bytes.Contains(scan, marker) || !e.write(block) {
				return false
			}
			copy(e.buf[:3], block[max(0, len(block)-3):])
			left -= len(block)
		}
		return true
	}
	return false
}

// The first callback follows training and includes the pre-countdown lead.
// Thereafter only the current ordinal may introduce a single missing tick.
func (e *previewEncode) emit(i int, c *gameClock) bool {
	if e == nil || e.cancel == nil || e.ctx.Err() != nil {
		return false
	}
	if !e.advance(i, c) {
		e.cancel()
		return false
	}
	return true
}

func (e *previewEncode) advance(i int, c *gameClock) bool {
	if c == nil || i >= e.count {
		return false
	}
	if e.next == 0 {
		if i != c.origin || i < 111 || i > 123 || len(c.gaps) != 0 {
			return false
		}
		e.clock.origin = i
		if (e.pipe == nil && !e.start()) || !e.write(e.header) {
			return false
		}
		e.buf = make([]byte, 3+(128<<10))
	} else {
		n := len(e.clock.gaps)
		if i != e.next || c.origin != e.clock.origin || i+123-c.origin+n >= e.count ||
			len(c.gaps) < n || !slices.Equal(c.gaps[:n], e.clock.gaps) {
			return false
		}
		if len(c.gaps) > n {
			if len(c.gaps) != n+1 || c.gaps[n] != i || n >= 64 || i < c.origin+13*60 ||
				n > 0 && i-c.gaps[n-1] < 60 || !e.write([]byte("00dc\x00\x00\x00\x00")) {
				return false
			}
			e.clock.gaps = append(e.clock.gaps, i)
		}
	}
	for e.next <= i {
		if !e.picture() {
			return false
		}
		e.next++
		if e.stall != nil {
			e.stall.Reset(30 * time.Second)
		}
	}
	return true
}

func (e *previewEncode) finish(ok bool) *preparedPreview {
	if e == nil || e.cancel == nil {
		return nil
	}
	cancel := e.cancel
	e.cancel = nil
	defer cancel()
	if e.pipe == nil {
		return nil
	}
	if e.stall != nil {
		defer e.stall.Stop()
	}
	// A missing final tick can require one extra picture before trimming.
	frames := e.next + 123 - e.clock.origin + len(e.clock.gaps)
	if !ok || frames < e.count || frames > e.count+1 {
		cancel()
	}
	if e.pipe.Close() != nil {
		cancel()
	}
	if err := <-e.done; err != nil || e.ctx.Err() != nil {
		return nil
	}
	res, err := captureInfo(e.path)
	if err != nil || res.Frames != e.count || res.Height != e.settings.Height || res.HasAudio || e.ctx.Err() != nil {
		return nil
	}
	f, err := os.Open(e.path)
	if err != nil {
		return nil
	}
	info, err := f.Stat()
	closeErr := f.Close()
	if err != nil || closeErr != nil || !info.Mode().IsRegular() || e.ctx.Err() != nil {
		return nil
	}
	return &preparedPreview{path: e.path, info: info, settings: e.settings, result: res}
}
