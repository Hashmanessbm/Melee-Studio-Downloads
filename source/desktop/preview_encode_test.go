package main

import (
	"bytes"
	"encoding/binary"
	"io"
	"os"
	"path/filepath"
	"slices"
	"strings"
	"testing"
)

type previewEncodeSink struct {
	bytes.Buffer
	closed bool
}

func (s *previewEncodeSink) Close() error {
	s.closed = true
	return nil
}

func syntheticEncoder(t *testing.T, source []byte, count int) (*previewEncode, *previewEncodeSink) {
	t.Helper()
	header := previewClockAVI()[:testMovi+4]
	binary.LittleEndian.PutUint32(header[4:], ^uint32(0))
	binary.LittleEndian.PutUint32(header[testMovi-4:], ^uint32(0))
	p := performanceState{Profile: "balanced", Encoder: cpuEncoder, Height: 1080, Threads: 6}
	dir := t.TempDir()
	e := newPreviewEncode(t.Context(), filepath.Join(dir, "unused"), dir, p, count, bytes.NewReader(source), header)
	if e == nil {
		t.Fatal("normalized synthetic header rejected")
	}
	// Supply the pipe and completion result directly. No executable is run.
	s := &previewEncodeSink{}
	e.pipe = s
	e.done <- nil
	t.Cleanup(func() { e.finish(false) })
	return e, s
}

func previewEncodePacket(payload []byte) []byte {
	b := binary.LittleEndian.AppendUint32([]byte("00dc"), uint32(len(payload)))
	b = append(b, payload...)
	if len(payload)%2 != 0 {
		b = append(b, 0xaa)
	}
	return b
}

// Minimal in-memory index for the same reader used by the final mux.
func previewEncodeIndex(count uint32) []byte {
	box := func(kind string, data ...[]byte) []byte {
		buf := append(make([]byte, 4), kind...)
		for _, part := range data {
			buf = append(buf, part...)
		}
		binary.BigEndian.PutUint32(buf, uint32(len(buf)))
		return buf
	}
	nums := func(values ...uint32) []byte {
		var b []byte
		for _, n := range values {
			b = binary.BigEndian.AppendUint32(b, n)
		}
		return b
	}
	return box("moov", box("trak", box("tkhd", nums(1314<<16, 1080<<16)),
		box("mdia", box("mdhd", nums(0, 0, 0, 60000, count*1000)), box("hdlr", nums(0, 0), []byte("vide")),
			box("minf", box("stbl", box("stsd", nums(0, 1, 8), []byte("avc1")),
				box("stts", nums(0, 1, count, 1000)), box("stsz", nums(0, 1, count)))))))
}

func TestPreviewEncodeClock(t *testing.T) {
	const count = 1050
	c := gameClock{origin: 121}
	var src, want bytes.Buffer
	for i := 0; i < count-4; i++ {
		if i == 1 || i == 412 || i == 910 {
			src.Write(previewEncodePacket(nil))
		}
		if i == 918 || i == 1002 {
			want.Write(previewEncodePacket(nil))
		}
		payload := []byte{0, 0, 1, 0xb6, 0x40, byte(i), byte(i >> 8)}
		if i == 0 {
			payload[4] = 0
			payload = append(payload, make([]byte, 128<<10)...)
		}
		packet := previewEncodePacket(payload)
		src.Write(packet)
		want.Write(packet)
	}
	e, sink := syntheticEncoder(t, src.Bytes(), count)
	for i := c.origin; i < count-4; i++ {
		if i == 918 || i == 1002 {
			c.gaps = append(c.gaps, i)
		}
		if !e.emit(i, &c) {
			t.Fatal("valid clock rejected at ordinal", i)
		}
	}
	if !bytes.Equal(sink.Bytes(), append(bytes.Clone(e.header), want.Bytes()...)) {
		t.Fatal("packet order, padding or measured gaps changed")
	}
	args := e.args()
	opts := e.settings.h264Args()
	if !slices.Equal(args[len(args)-1-len(opts):len(args)-1], opts) ||
		!strings.Contains(strings.Join(args, " "), "fps=60:start_time=0,tpad=start_mode=clone:start=2,trim=start_frame=0:end_frame=1050,") {
		t.Fatal("encoder quality or countdown alignment changed")
	}
	if err := os.WriteFile(e.path, previewEncodeIndex(count), 0600); err != nil {
		t.Fatal(err)
	}
	got := e.finish(true)
	if got == nil || !sink.closed || got.path != e.path || got.info.Size() == 0 || got.result.Frames != count ||
		got.result.HasAudio || got.settings.Height != 1080 || e.finish(true) != nil || e.emit(count, &c) {
		t.Fatal("invalid prepared preview lifetime or metadata")
	}
}

func TestPreviewEncodeRejectsPackets(t *testing.T) {
	vop := []byte{0, 0, 1, 0xb6, 0}
	good := previewEncodePacket(vop)
	packed := make([]byte, (128<<10)+3)
	copy(packed, vop)
	copy(packed[len(packed)-len(vop):], vop)
	for name, b := range map[string][]byte{
		"truncated": good[:len(good)-1],
		"oversize":  binary.LittleEndian.AppendUint32([]byte("00dc"), (8<<20)+1),
		"short":     previewEncodePacket(vop[:4]),
		"missing":   previewEncodePacket([]byte{1, 2, 3, 4, 5}),
		"B":         previewEncodePacket([]byte{0, 0, 1, 0xb6, 0x80}),
		"S":         previewEncodePacket([]byte{0, 0, 1, 0xb6, 0xc0}),
		"packed":    previewEncodePacket(packed),
		"empty":     append(bytes.Repeat(previewEncodePacket(nil), 9), good...),
		"index":     []byte("idx1\x00\x00\x00\x00"),
	} {
		t.Run(name, func(t *testing.T) {
			e, _ := syntheticEncoder(t, b, timerTraining)
			e.buf = make([]byte, 3+(128<<10))
			if e.picture() {
				t.Fatal("unsafe packet accepted")
			}
		})
	}
}

func TestPreviewEncodeBadClock(t *testing.T) {
	src := bytes.Repeat(previewEncodePacket([]byte{0, 0, 1, 0xb6, 0x40}), 1050)
	for _, bad := range []gameClock{
		{origin: 122}, {origin: 121, gaps: []int{122}}, {origin: 121, gaps: []int{121, 122}},
	} {
		e, sink := syntheticEncoder(t, src, 1050)
		c := gameClock{origin: 121}
		if !e.emit(121, &c) || e.emit(122, &bad) || e.emit(122, &c) ||
			e.ctx.Err() == nil || t.Context().Err() != nil || e.finish(true) != nil || !sink.closed {
			t.Fatal("inconsistent clock did not abort only the optional encode")
		}
	}
	e, _ := syntheticEncoder(t, src, 1050)
	c := gameClock{origin: 121}
	for i := c.origin; i <= 918; i++ {
		if i == 918 {
			c.gaps = []int{i}
		}
		if !e.emit(i, &c) {
			t.Fatal("valid ordinal rejected", i)
		}
	}
	c.gaps[0]--
	if e.emit(919, &c) {
		t.Fatal("retroactive gap accepted")
	}
}

func TestPreviewEncodeFailure(t *testing.T) {
	src := bytes.Repeat(previewEncodePacket([]byte{0, 0, 1, 0xb6, 0x40}), timerTraining)
	for _, failure := range []string{"short", "cancel", "encoder", "index", "clock"} {
		t.Run(failure, func(t *testing.T) {
			e, sink := syntheticEncoder(t, src, timerTraining)
			c := gameClock{origin: 123}
			for i := c.origin; i < timerTraining; i++ {
				if failure == "short" && i == timerTraining-1 {
					break
				}
				if !e.emit(i, &c) {
					t.Fatal("valid packet rejected")
				}
			}
			n := uint32(timerTraining)
			switch failure {
			case "cancel":
				e.cancel()
			case "encoder":
				<-e.done
				e.done <- io.ErrClosedPipe
			case "index":
				n--
			}
			if err := os.WriteFile(e.path, previewEncodeIndex(n), 0600); err != nil {
				t.Fatal(err)
			}
			if e.finish(failure != "clock") != nil || !sink.closed || len(e.done) != 0 {
				t.Fatal("incomplete stream was reused or writer not joined")
			}
		})
	}
}
