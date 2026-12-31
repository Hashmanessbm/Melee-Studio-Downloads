package main

import (
	"bytes"
	"context"
	"encoding/binary"
	"io"
	"os"
	"os/exec"
	"path/filepath"
	"strconv"
	"sync"
	"sync/atomic"
	"time"
)

// Measure the HUD during capture and optionally prepare matching video.
// The completed AVI and WAV remain intact for normal encoding on any miss.
type previewClock struct {
	ctx        context.Context
	cancel     context.CancelFunc
	ffmpeg     string
	height     int
	count      int
	finished   chan struct{}
	result     chan *previewMeasurement
	pictures   atomic.Int32
	indexBytes uint32 // set only by the feeder upon reaching a complete idx1 header
	mu         sync.Mutex
	source     *os.File
	joined     chan struct{}
	encoder    *performanceState
	prepared   *preparedPreview
	live       *livePreview
}

func canMeasurePreview(req DolphinRequest, p performanceState) bool {
	if !req.Preview || req.PlayOnly || req.StartFrame != -123 ||
		req.EndFrame < timerTraining-124 || req.EndFrame > 60*60*20-124 ||
		req.Height != p.Height || p.Legacy || p.FreeMB < 1024 || p.Cores < 4 || p.Threads < 4 {
		return false
	}
	switch p.Profile {
	case "balanced", "quick", "performance", "maximum", "custom":
		return req.Height == 528 || req.Height == 720 || req.Height == 1080
	}
	return false
}

func startPreviewClock(ctx context.Context, req DolphinRequest, ffmpeg string) *previewClock {
	if ctx.Err() != nil || !filepath.IsAbs(ffmpeg) || !canMeasurePreview(req, performanceOptions(ctx)) {
		return nil
	}
	ctx, cancel := context.WithCancel(ctx)
	return &previewClock{live: req.live, ctx: ctx, cancel: cancel, ffmpeg: ffmpeg, height: req.Height,
		count: req.EndFrame - req.StartFrame + 1, finished: make(chan struct{}), result: make(chan *previewMeasurement, 1)}
}

// Restrict simultaneous decoding and H.264 encoding to the measured
// Balanced and Fast Dolphin profiles. Recheck memory after the clock has been calibrated.
func canEncodePreview(count int, s performanceState) bool {
	return count >= 2*timerTraining && count <= 60*60*20 && ((s.Profile == "balanced" && s.Height == 1080) || (s.Profile == "quick" && s.Height == 528)) &&
		s.Cores >= 6 && s.Threads >= 4 && s.TotalMB >= 7000 && s.FreeMB >= 1300 &&
		!s.Legacy && !s.Superfast
}

func previewVideoMemory(free uint64, starting bool) bool {
	// The simultaneous x264 process needs additional working space
	// at launch. Retain memory for the editor and Windows throughout.
	return free >= 640 && (!starting || free >= 960)
}

func (p *previewClock) enableEncoding(report func(string)) {
	if !canEncodePreview(p.count, performanceOptions(p.ctx)) {
		return
	}
	s := capturePerformance(p.ctx, p.ffmpeg, report)
	if canEncodePreview(p.count, s) && s.Tested && s.key != "" && s.Encoder == cpuEncoder {
		p.encoder = &s
	}
}

func (p *previewClock) stop() {
	p.cancel()
	// Release the Windows handle before the capture's error cleanup.
	p.mu.Lock()
	if p.source != nil {
		p.source.Close()
		p.source = nil
	}
	p.mu.Unlock()
	// An abort can remove the private work folder immediately on Windows.
	// Give both children time to release the dump and staged MP4 first.
	if p.joined != nil {
		select {
		case <-p.joined:
		case <-time.After(2 * time.Second):
		}
	}
}

func (p *previewClock) start(stage string) {
	if stage == "" {
		p.stop()
		return
	}
	p.joined = make(chan struct{})
	go func() {
		defer close(p.joined)
		defer p.live.clear() // a stalled mirror must not outlive its reader
		p.result <- p.measure(filepath.Join(stage, "Dump", "framedump0.avi"))
	}()
}

func (p *previewClock) finish(req DolphinRequest, dr DolphinResult, captureErr error) *gameClock {
	if p == nil {
		return nil
	}
	defer p.stop()
	close(p.finished)
	if captureErr != nil || p.ctx.Err() != nil || dr.TrimStart != 0 || dr.TrimEnd != p.count ||
		req.Height != p.height || req.EndFrame-req.StartFrame+1 != p.count || !fullPlaybackClock(req, dr) {
		return nil
	}
	// Only allow a brief decoder drain when the crop pass is nearly done.
	// A lagging or absent worker must not hold up the normal encode.
	if int(p.pictures.Load()) < p.count-120 {
		return nil
	}
	drain := 750 * time.Millisecond
	if p.encoder != nil {
		drain = 6 * time.Second
	}
	select {
	case m := <-p.result:
		if m != nil && p.ctx.Err() == nil && m.matches(dr.Videos[0], p.height) {
			p.prepared = m.prepared
			return &m.clock
		}
	case <-p.ctx.Done():
	case <-time.After(drain):
	}
	return nil
}

type previewMeasurement struct {
	prepared   *preparedPreview
	clock      gameClock
	file       os.FileInfo
	consumed   int64
	indexBytes uint32
	layout     previewLayout
}

type previewLayout struct {
	avih, strh, movi int
	first            uint32
}

// Only accept Playback's one 60 Hz XVID stream at a known native EFB size.
func previewHeader(b []byte, height int) (previewLayout, bool) {
	var none previewLayout
	avih := bytes.Index(b, []byte("avih"))
	strh := bytes.Index(b, []byte("strh"))
	movi := bytes.Index(b, []byte("movi"))
	le := binary.LittleEndian
	if len(b) < 12 || string(b[:4]) != "RIFF" || string(b[8:12]) != "AVI " ||
		avih < 12 || strh < avih+48 || movi < strh+56 || movi+12 > len(b) ||
		le.Uint32(b[avih+32:]) != 1 || string(b[strh+8:strh+16]) != "vidsXVID" ||
		le.Uint32(b[strh+28:]) != 1 || le.Uint32(b[strh+32:]) != 60 ||
		string(b[movi-8:movi-4]) != "LIST" || string(b[movi+4:movi+8]) != "00dc" {
		return none, false
	}
	w, h := le.Uint32(b[avih+40:]), le.Uint32(b[avih+44:])
	if !(height == 528 && w == 642 && h == 528 || height == 720 && w == 963 && h == 792 ||
		height == 1080 && w == 1605 && h == 1320) {
		return none, false
	}
	first := le.Uint32(b[movi+8:])
	return previewLayout{avih, strh, movi, first}, first > 0 && first <= 8<<20
}

func (m previewMeasurement) matches(path string, height int) bool {
	f, err := os.Open(path)
	if err != nil {
		return false
	}
	defer f.Close()
	st, err := f.Stat()
	if err != nil || !os.SameFile(m.file, st) || st.Size() < m.consumed {
		return false
	}
	var b [8192]byte
	if _, err = io.ReadFull(f, b[:]); err != nil {
		return false
	}
	layout, ok := previewHeader(b[:], height)
	if !ok || layout != m.layout {
		return false
	}
	// A placeholder length, unfinished index or split must use the serial path.
	le := binary.LittleEndian
	end := int64(layout.movi) + int64(le.Uint32(b[layout.movi-4:]))
	if int64(le.Uint32(b[4:]))+8 != st.Size() || end > st.Size() {
		return false
	}
	var idx [8]byte
	if _, err := f.ReadAt(idx[:], end); err != nil || string(idx[:4]) != "idx1" {
		return false
	}
	n := le.Uint32(idx[4:])
	if n == 0 || n%16 != 0 || end+8+int64(n) != st.Size() {
		return false
	}
	if m.indexBytes == 0 {
		return end >= m.consumed
	}
	// The countdown reached its requested tick with fewer pictures. Confirm
	// that the last read was precisely the final index, never a short file.
	return end+8 == m.consumed && n == m.indexBytes
}

// An open handle can read new bytes while Windows still reports a zero
// directory-entry size. Wait on transient EOF only during recording.
type previewReader struct {
	*previewClock
	file      *os.File
	consumed  int64
	checkFree time.Time
}

func (r *previewReader) Read(b []byte) (int, error) {
	for {
		if err := r.ctx.Err(); err != nil {
			return 0, err
		}
		if time.Now().After(r.checkFree) {
			if _, free := physicalMemoryMB(); free < 576 {
				return 0, context.Canceled
			}
			r.checkFree = time.Now().Add(2 * time.Second)
		}
		n, err := r.file.Read(b)
		r.consumed += int64(n)
		if n > 0 || err != io.EOF {
			return n, err
		}
		retry := 80 * time.Millisecond
		if r.live != nil && r.pictures.Load() < 4 {
			retry = 20 * time.Millisecond
		}
		select {
		case <-r.ctx.Done():
			return 0, r.ctx.Err()
		case <-r.finished:
			// Retry once in case the final write raced the previous read.
			n, err = r.file.Read(b)
			r.consumed += int64(n)
			return n, err
		case <-time.After(retry):
		}
	}
}

func (p *previewClock) open(path string) *os.File {
	for {
		p.mu.Lock()
		if p.ctx.Err() != nil {
			p.mu.Unlock()
			return nil
		}
		f, err := os.Open(path)
		p.source = f
		p.mu.Unlock()
		if err == nil {
			return f
		}
		if !os.IsNotExist(err) {
			return nil
		}
		select {
		case <-p.ctx.Done():
			return nil
		case <-p.finished:
			return nil
		case <-time.After(40 * time.Millisecond):
		}
	}
}

// Preserve packet order and empty timestamps. Only the pipe's header
// loses its unfinished lengths and index flags. Never modify the dump.
func previewPipeHeader(src []byte, layout previewLayout) []byte {
	header := bytes.Clone(src[:layout.movi+4])
	le := binary.LittleEndian
	le.PutUint32(header[4:], ^uint32(0))
	le.PutUint32(header[layout.movi-4:], ^uint32(0))
	le.PutUint32(header[layout.avih+20:], 0)
	le.PutUint32(header[layout.avih+24:], 0)
	le.PutUint32(header[layout.strh+40:], 0)
	return header
}

func (p *previewClock) feed(r io.Reader, w io.Writer, header []byte, layout previewLayout) bool {
	le := binary.LittleEndian
	if _, err := w.Write(previewPipeHeader(header, layout)); err != nil {
		return false
	}
	r = io.MultiReader(bytes.NewReader(header[layout.movi+4:]), r)
	var h [8]byte
	buf := make([]byte, 128<<10)
	for i, empty, packets := 0, 0, 0; i < p.count; packets++ {
		if _, err := io.ReadFull(r, h[:]); err != nil {
			return false
		}
		if string(h[:4]) == "idx1" {
			// Empty AVI packets are not pictures. Only allow the final index
			// when both the physical packet count and the complete measured
			// game clock can account for the end. The latter is checked after
			// decoding. The largest accepted correction is 12 + 64 ticks.
			if i < timerTraining || p.count-i > 76 || le.Uint32(h[4:]) != uint32(16*packets) {
				return false
			}
			p.indexBytes = uint32(16 * packets)
			return true
		}
		if string(h[:4]) != "00dc" {
			return false
		}
		n := int64(le.Uint32(h[4:]))
		if n > 8<<20 || i == 1 && empty == 0 && n != 0 {
			return false
		}
		if _, err := w.Write(h[:]); err != nil {
			return false
		}
		if n == 0 {
			empty++
			if i == 0 || empty > 8 {
				return false
			}
			continue
		}
		empty = 0
		if n < 5 {
			return false
		}
		first := true
		for n += n & 1; n > 0; {
			block := buf[:min(n, int64(len(buf)))]
			if _, err := io.ReadFull(r, block); err != nil {
				return false
			}
			if first {
				// Only use the ordinary independent or forward MPEG-4
				// pictures produced by Playback. Reject reordered streams.
				vop := bytes.Index(block, []byte{0, 0, 1, 0xb6})
				if vop < 0 || vop+4 >= len(block) || block[vop+4] >= 128 {
					return false
				}
				first = false
			}
			if _, err := w.Write(block); err != nil {
				return false
			}
			n -= int64(len(block))
		}
		i++
		p.pictures.Store(int32(i))
	}
	return true
}

func (p *previewClock) measure(path string) *previewMeasurement {
	f := p.open(path)
	if f == nil {
		return nil
	}
	defer f.Close()
	info, err := f.Stat()
	if err != nil || !info.Mode().IsRegular() {
		return nil
	}
	r := &previewReader{previewClock: p, file: f}
	var header [8192]byte
	if _, err = io.ReadFull(r, header[:]); err != nil {
		return nil
	}
	layout, ok := previewHeader(header[:], p.height)
	if !ok {
		return nil
	}
	cmd := exec.CommandContext(p.ctx, p.ffmpeg, "-v", "error", "-xerror", "-nostdin",
		"-protocol_whitelist", "pipe", "-threads", "1", "-filter_threads", "1", "-f", "avi", "-i", "pipe:0",
		"-an", "-vf", timerRegion, "-threads:v", "1", "-frames:v", strconv.Itoa(p.count),
		"-fps_mode", "passthrough", "-f", "rawvideo", "pipe:1")
	if p.live != nil {
		p.live.attach(cmd)
	}
	prepareCaptureCommand(context.WithValue(p.ctx, finderPriorityKey{}, true), cmd)
	in, err := cmd.StdinPipe()
	if err != nil {
		return nil
	}
	out, err := cmd.StdoutPipe()
	if err != nil {
		in.Close()
		return nil
	}
	if cmd.Start() != nil {
		return nil
	}
	sent := make(chan bool, 1)
	go func() {
		ok := p.feed(r, in, header[:], layout)
		in.Close()
		sent <- ok
	}()
	var video *previewEncode
	var emit func(int, *gameClock) bool
	if p.encoder != nil {
		// Independent cursors. The crop decoder has already consumed
		// every packet for an ordinal before that ordinal is emitted.
		packets := io.NewSectionReader(f, int64(layout.movi+4), 1<<50)
		video = newPreviewEncode(context.WithValue(p.ctx, finderPriorityKey{}, true), p.ffmpeg,
			filepath.Dir(filepath.Dir(path)), *p.encoder, p.count, packets, previewPipeHeader(header[:], layout))
		if video != nil {
			// Check at the actual start of encoding, after the first
			// 903 HUD samples. Drop just the optional video if needed.
			var next time.Time
			emit = func(i int, c *gameClock) bool {
				if time.Now().After(next) {
					_, free := physicalMemoryMB()
					if !previewVideoMemory(free, video.next == 0) {
						video.cancel()
						return false
					}
					next = time.Now().Add(500 * time.Millisecond)
				}
				return video.emit(i, c)
			}
		}
	}
	clock, ok := measureClockFrames(out, p.count, emit)
	if !ok {
		p.cancel()
	} else {
		_, err = io.Copy(io.Discard, out)
	}
	done := cmd.Wait()
	valid := <-sent && ok && err == nil && done == nil && p.ctx.Err() == nil
	var prepared *preparedPreview
	if video != nil {
		prepared = video.finish(valid)
	}
	if !valid {
		return nil
	}
	return &previewMeasurement{prepared: prepared, clock: clock, file: info, consumed: r.consumed, indexBytes: p.indexBytes, layout: layout}
}
