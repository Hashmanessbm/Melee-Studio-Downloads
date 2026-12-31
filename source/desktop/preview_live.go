package main

import (
	"bytes"
	"image/jpeg"
	"os/exec"
	"slices"
	"sync"
)

// One private capture owns one livePreview. Its mirror is for feedback
// only. The countdown and final video never consume these sampled frames.
type livePreview struct {
	events  captureEvents
	mu      sync.Mutex
	partial []byte
	frame   []byte
	closed  bool
}

const liveJPEGMax = 256 << 10

// Attach before Start, only to the optional single-input countdown reader.
// Keep the raw timer filter and stdout intact. FFmpeg decodes once and
// selects before scaling the second output. Quiet mode reserves fd 2 for
// concatenated JPEGs. os/exec drains it independently of the timer reader.
func (l *livePreview) attach(cmd *exec.Cmd) {
	if l == nil || cmd == nil || cmd.Process != nil || cmd.Stderr != nil {
		return
	}
	a := cmd.Args
	log, input := slices.Index(a, "-v"), slices.Index(a, "-i")
	if log < 0 || log+1 >= input || input+2 >= len(a) || a[input+1] != "pipe:0" || a[len(a)-1] != "pipe:1" {
		return
	}
	args := slices.Clone(a[:input])
	args[log+1] = "quiet"
	args = append(args, "-probesize", "32768", "-analyzeduration", "1", "-i", "pipe:0", "-map", "0:v:0")
	args = append(args, a[input+2:]...)
	cmd.Args = append(args, "-map", "0:v:0", "-an", "-sn", "-dn",
		"-vf", "select=not(mod(n\\,3)),scale=480:396:flags=fast_bilinear,format=yuvj420p",
		"-c:v", "mjpeg", "-threads:v", "1", "-q:v", "5", "-fps_mode", "passthrough",
		"-flush_packets", "1", "-f", "image2pipe", "pipe:2")
	cmd.Stderr = l
}

// A browser can still be sending an older frame when its replacement
// arrives. Published bytes are immutable, including across clear().
func (l *livePreview) latest() []byte {
	if l == nil {
		return nil
	}
	l.mu.Lock()
	defer l.mu.Unlock()
	return l.frame
}

func (l *livePreview) clear() {
	if l == nil {
		return
	}
	l.mu.Lock()
	defer l.mu.Unlock()
	if len(l.frame) > 0 {
		l.events.notify()
	}
	l.closed = true
	l.frame, l.partial = nil, nil
}

// Drain even after cancellation or malformed packets. FFmpeg's image2pipe
// can split either marker across writes, or deliver several frames at once.
func (l *livePreview) Write(p []byte) (int, error) {
	l.mu.Lock()
	defer l.mu.Unlock()
	if l.closed || len(p) == 0 {
		return len(p), nil
	}
	if l.partial == nil {
		l.partial = make([]byte, 0, liveJPEGMax)
	}
	for _, b := range p {
		n := len(l.partial)
		marker := n > 0 && l.partial[n-1] == 0xff
		switch {
		case marker && b == 0xd8:
			l.partial = append(l.partial[:0], 0xff, 0xd8)
		case n < 2 || n == liveJPEGMax:
			l.partial = l.partial[:0]
			if b == 0xff {
				l.partial = append(l.partial, b)
			}
		case marker && b == 0xd9:
			l.partial = append(l.partial, b)
			if validLiveJPEG(l.partial) {
				if l.frame == nil {
					l.events.notify()
				}
				l.frame = bytes.Clone(l.partial)
			}
			l.partial = l.partial[:0]
		default:
			l.partial = append(l.partial, b)
		}
	}
	return len(p), nil
}

func validLiveJPEG(b []byte) bool {
	// Check dimensions before allowing the decoder to allocate pixel planes.
	config, err := jpeg.DecodeConfig(bytes.NewReader(b))
	if err != nil || config.Width != 480 || config.Height != 396 {
		return false
	}
	_, err = jpeg.Decode(bytes.NewReader(b))
	return err == nil
}
