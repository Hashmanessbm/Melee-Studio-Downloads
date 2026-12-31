package main

import (
	"bytes"
	"context"
	"encoding/binary"
	"io"
	"os"
	"path/filepath"
	"testing"
	"time"
)

func TestPreviewClockGuards(t *testing.T) {
	req := DolphinRequest{Preview: true, StartFrame: -123, EndFrame: 1200, Height: 1080}
	p := performanceState{Profile: "balanced", Height: 1080, Cores: 8, Threads: 6, FreeMB: 1100}
	if !canMeasurePreview(req, p) {
		t.Fatal("eligible preview rejected")
	}
	for _, profile := range []string{"classic", "eco", "potato", "unknown"} {
		q := p
		q.Profile = profile
		if canMeasurePreview(req, q) {
			t.Fatalf("unexpected overlap for %s", profile)
		}
	}
	for _, change := range []func(*DolphinRequest, *performanceState){
		func(r *DolphinRequest, p *performanceState) { r.StartFrame++ },
		func(r *DolphinRequest, p *performanceState) { r.PlayOnly = true },
		func(r *DolphinRequest, p *performanceState) { r.Preview = false },
		func(r *DolphinRequest, p *performanceState) { r.EndFrame = timerTraining - 125 },
		func(r *DolphinRequest, p *performanceState) { r.EndFrame = 72000 },
		func(r *DolphinRequest, p *performanceState) { p.Height = 720 },
		func(r *DolphinRequest, p *performanceState) { p.FreeMB = 1023 },
		func(r *DolphinRequest, p *performanceState) { p.Legacy = true },
		func(r *DolphinRequest, p *performanceState) { p.Threads = 2 },
	} {
		r, q := req, p
		change(&r, &q)
		if canMeasurePreview(r, q) {
			t.Fatal("unsafe preview accepted")
		}
	}
}

const testMovi = 256

// Two synthetic VOPs separated by an empty tick. The odd first picture
// crosses the initial 8192-byte read and needs a pad byte.
func previewClockAVI() []byte {
	b := make([]byte, testMovi+4)
	copy(b, "RIFF")
	copy(b[8:], "AVI ")
	copy(b[24:], "avih")
	copy(b[100:], "strh")
	copy(b[108:], "vidsXVID")
	copy(b[testMovi-8:], "LIST")
	copy(b[testMovi:], "movi")
	le := binary.LittleEndian
	le.PutUint32(b[56:], 1)
	le.PutUint32(b[64:], 1605)
	le.PutUint32(b[68:], 1320)
	le.PutUint32(b[128:], 1)
	le.PutUint32(b[132:], 60)
	for _, size := range []int{8191, 0, 6} {
		b = append(b, "00dc"...)
		b = le.AppendUint32(b, uint32(size))
		if size > 0 {
			b = append(b, 0, 0, 1, 0xb6, 0x40)
			b = append(b, make([]byte, size-5+(size&1))...)
		}
	}
	le.PutUint32(b[testMovi-4:], uint32(len(b)-testMovi))
	b = append(b, "idx1"...)
	b = le.AppendUint32(b, 48)
	b = append(b, make([]byte, 48)...)
	le.PutUint32(b[4:], uint32(len(b)-8))
	return b
}

func TestPreviewClockPackets(t *testing.T) {
	avi := previewClockAVI()
	layout, ok := previewHeader(avi[:8192], 1080)
	if !ok {
		t.Fatal("valid XVID rejected")
	}
	for _, dims := range [][3]uint32{{528, 642, 528}, {720, 963, 792}, {1080, 1605, 1320}} {
		head := bytes.Clone(avi[:8192])
		binary.LittleEndian.PutUint32(head[64:], dims[1])
		binary.LittleEndian.PutUint32(head[68:], dims[2])
		if _, ok := previewHeader(head, int(dims[0])); !ok {
			t.Fatal("missing native capture size", dims)
		}
	}
	if _, ok := previewHeader(avi[:testMovi+10], 1080); ok {
		t.Fatal("truncated header accepted")
	}
	if _, ok := previewHeader(avi[:8192], 720); ok {
		t.Fatal("mismatched recording size")
	}
	check := func(in []byte, count int, w io.Writer) bool {
		p := &previewClock{count: count}
		return p.feed(bytes.NewReader(in[8192:]), w, bytes.Clone(in[:8192]), layout)
	}
	var out bytes.Buffer
	end := len(avi) - 56
	if !check(avi, 2, &out) || !bytes.Equal(out.Bytes()[testMovi+4:], avi[testMovi+4:end]) {
		t.Fatal("damaged video or empty tick")
	}
	if check(avi, 3, io.Discard) || check(avi[:end-1], 2, io.Discard) {
		t.Fatal("accepted short stream")
	}
	second := testMovi + 12 + 8192
	for _, offset := range []int{testMovi + 16, testMovi + 11, second, second + 4} {
		b := bytes.Clone(avi)
		b[offset] = 0xff
		if check(b, 2, io.Discard) {
			t.Fatal("accepted invalid packet at", offset)
		}
	}
}

func testClockWorker(t *testing.T) *previewClock {
	t.Helper()
	ctx, cancel := context.WithCancel(context.Background())
	p := &previewClock{ctx: ctx, cancel: cancel, count: 1200, height: 1080,
		finished: make(chan struct{}), result: make(chan *previewMeasurement, 1)}
	t.Cleanup(p.stop)
	return p
}

func TestPreviewClockFinish(t *testing.T) {
	dir := t.TempDir()
	a, b := filepath.Join(dir, "a.avi"), filepath.Join(dir, "b.avi")
	data := previewClockAVI()
	for _, path := range []string{a, b} {
		if err := os.WriteFile(path, data, 0600); err != nil {
			t.Fatal(err)
		}
	}
	f, err := os.Open(a)
	if err != nil {
		t.Fatal(err)
	}
	info, err := f.Stat()
	f.Close()
	if err != nil {
		t.Fatal(err)
	}
	layout, _ := previewHeader(data, 1080)
	m := &previewMeasurement{file: info, layout: layout, consumed: int64(len(data) - 56), clock: gameClock{origin: 121}}
	req := DolphinRequest{StartFrame: -123, EndFrame: 1076, Preview: true, Height: 1080}
	dr := DolphinResult{FirstFrame: -123, TrimEnd: 1200, Videos: []string{a}}
	complete := func() *previewClock {
		p := testClockWorker(t)
		p.pictures.Store(1200)
		p.result <- m
		return p
	}
	if c := complete().finish(req, dr, nil); c == nil || c.origin != 121 {
		t.Fatal("valid measurement rejected")
	}
	if complete().finish(req, dr, context.Canceled) != nil || testClockWorker(t).finish(req, dr, nil) != nil {
		t.Fatal("used canceled or incomplete measurement")
	}
	for _, paths := range [][]string{{b}, {a, b}, nil} {
		copy := dr
		copy.Videos = paths
		if complete().finish(req, copy, nil) != nil {
			t.Fatal("used replaced or split recording")
		}
	}
	data[4] = 0
	data[5] = 0
	if err := os.WriteFile(a, data, 0600); err != nil {
		t.Fatal(err)
	}
	if complete().finish(req, dr, nil) != nil {
		t.Fatal("accepted unfinished RIFF")
	}
}

func TestPreviewClockGrowingReader(t *testing.T) {
	path := filepath.Join(t.TempDir(), "growing.avi")
	if err := os.WriteFile(path, nil, 0600); err != nil {
		t.Fatal(err)
	}
	for _, cancel := range []bool{true, false} {
		p := testClockWorker(t)
		f := p.open(path)
		if f == nil {
			t.Fatal("open")
		}
		r := &previewReader{previewClock: p, file: f, checkFree: time.Now().Add(time.Minute)}
		read := make(chan error, 1)
		var b [1]byte
		go func() { _, err := io.ReadFull(r, b[:]); read <- err }()
		if cancel {
			p.start("")
		} else {
			if err := os.WriteFile(path, []byte{42}, 0600); err != nil {
				t.Fatal(err)
			}
			close(p.finished)
		}
		select {
		case err := <-read:
			if cancel && err == nil || !cancel && (err != nil || b[0] != 42) {
				t.Fatal("unexpected reader result", err)
			}
		case <-time.After(2 * time.Second):
			t.Fatal("reader did not finish")
		}
	}
}

func TestPreviewClockFinalIndex(t *testing.T) {
	avi := previewClockAVI()
	data := bytes.Clone(avi[:len(avi)-56])
	picture := data[len(data)-14:]
	for i := 2; i < timerTraining; i++ {
		data = append(data, picture...)
	}
	end := len(data)
	le := binary.LittleEndian
	le.PutUint32(data[testMovi-4:], uint32(end-testMovi))
	data = append(data, "idx1"...)
	const indexSize = (timerTraining + 1) * 16 // one empty second packet
	data = le.AppendUint32(data, indexSize)
	data = append(data, make([]byte, indexSize)...)
	le.PutUint32(data[4:], uint32(len(data)-8))
	layout, ok := previewHeader(data[:8192], 1080)
	if !ok {
		t.Fatal("header")
	}
	check := func(b []byte, n int) bool {
		p := previewClock{count: n}
		return p.feed(bytes.NewReader(b[8192:]), io.Discard, bytes.Clone(b[:8192]), layout) && p.indexBytes == indexSize
	}
	if !check(data, timerTraining+1) || check(data, timerTraining+77) || check(data[:end+7], timerTraining+1) {
		t.Fatal("terminal packet limit")
	}
	bad := bytes.Clone(data)
	bad[end+4]++
	if check(bad, timerTraining+1) {
		t.Fatal("accepted mismatched index")
	}
	path := filepath.Join(t.TempDir(), "index.avi")
	if os.WriteFile(path, data, 0600) != nil {
		t.Fatal("fixture")
	}
	info, err := os.Stat(path)
	if err != nil {
		t.Fatal("stat")
	}
	m := previewMeasurement{file: info, layout: layout, consumed: int64(end + 8), indexBytes: indexSize}
	if !m.matches(path, 1080) {
		t.Fatal("valid final index")
	}
	m.consumed--
	if m.matches(path, 1080) {
		t.Fatal("accepted wrong boundary")
	}
	m.consumed++
	if os.WriteFile(path, bad, 0600) != nil || m.matches(path, 1080) {
		t.Fatal("accepted changed index")
	}
}

func TestOverlapEncodeProfile(t *testing.T) {
	p := performanceState{Profile: "balanced", Height: 1080, Cores: 8, Threads: 6, TotalMB: 8100, FreeMB: 1500}
	if !canEncodePreview(2600, p) || canEncodePreview(1200, p) || canEncodePreview(72001, p) {
		t.Fatal("duration gates")
	}
	for _, change := range []func(*performanceState){
		func(s *performanceState) { s.FreeMB = 1299 }, func(s *performanceState) { s.TotalMB = 6999 },
		func(s *performanceState) { s.Height = 720 }, func(s *performanceState) { s.Profile = "custom" },
		func(s *performanceState) { s.Legacy = true }, func(s *performanceState) { s.Cores = 4 },
		func(s *performanceState) { s.Threads = 2 }, func(s *performanceState) { s.Superfast = true },
	} {
		q := p
		change(&q)
		if canEncodePreview(2600, q) {
			t.Fatalf("unsafe overlap %+v", q)
		}
	}
}

func TestPreviewClockStopBeforeDump(t *testing.T) {
	p := testClockWorker(t)
	p.start(t.TempDir())
	p.start("")
	select {
	case <-p.joined:
	default:
		t.Fatal("missing dump left a worker behind")
	}
	if <-p.result != nil {
		t.Fatal("missing dump produced a result")
	}
}

func TestPreviewClockRejectsBadTrailer(t *testing.T) {
	data := previewClockAVI()
	layout, _ := previewHeader(data, 1080)
	orig := bytes.Clone(data)
	h := previewPipeHeader(data, layout)
	if !bytes.Equal(data, orig) || len(h) != testMovi+4 || bytes.Equal(h, data[:len(h)]) {
		t.Fatal("header alias or missing normalization")
	}
	end := len(data) - 56
	for i, offset := range []int{end, end + 4} {
		b := bytes.Clone(data)
		b[offset]++
		path := filepath.Join(t.TempDir(), "bad-index.avi")
		if os.WriteFile(path, b, 0600) != nil {
			t.Fatal("write")
		}
		info, _ := os.Stat(path)
		m := previewMeasurement{file: info, layout: layout, consumed: int64(end)}
		if m.matches(path, 1080) {
			t.Fatal("invalid index", i)
		}
	}
}

func TestPreviewMemoryGuard(t *testing.T) {
	for _, tc := range []struct {
		free         uint64
		launch, keep bool
	}{
		{0, false, false}, {639, false, false}, {640, false, true}, {959, false, true}, {960, true, true},
	} {
		if previewVideoMemory(tc.free, true) != tc.launch || previewVideoMemory(tc.free, false) != tc.keep {
			t.Fatal(tc.free)
		}
	}
}
