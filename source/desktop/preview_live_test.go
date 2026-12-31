package main

import (
	"bytes"
	"image"
	"image/jpeg"
	"io"
	"os/exec"
	"slices"
	"testing"
)

func TestLivePreviewAttach(t *testing.T) {
	raw := []string{"-an", "-vf", timerRegion, "-threads:v", "1", "-frames:v", "2600",
		"-fps_mode", "passthrough", "-f", "rawvideo", "pipe:1"}
	args := append([]string{"ffmpeg", "-v", "error", "-xerror", "-nostdin", "-protocol_whitelist", "pipe",
		"-threads", "1", "-filter_threads", "1", "-f", "avi", "-i", "pipe:0"}, raw...)
	cmd := &exec.Cmd{Args: args}
	var l livePreview
	l.attach(cmd)
	if cmd.Stderr != &l || cmd.Stdout != nil || cmd.Args[2] != "quiet" || args[2] != "error" {
		t.Fatal("mirror did not reserve just the diagnostic pipe")
	}
	input, output := slices.Index(cmd.Args, "-i"), slices.Index(cmd.Args, "pipe:1")
	if input < 4 || output < input+4 || !slices.Equal(cmd.Args[input-4:input+4],
		[]string{"-probesize", "32768", "-analyzeduration", "1", "-i", "pipe:0", "-map", "0:v:0"}) ||
		!slices.Equal(cmd.Args[input+4:output+1], raw) {
		t.Fatal("raw countdown output changed")
	}
	mirror := cmd.Args[output+1:]
	if !slices.Equal(mirror, []string{"-map", "0:v:0", "-an", "-sn", "-dn", "-vf",
		"select=not(mod(n\\,3)),scale=480:396:flags=fast_bilinear,format=yuvj420p",
		"-c:v", "mjpeg", "-threads:v", "1", "-q:v", "5", "-fps_mode", "passthrough",
		"-flush_packets", "1", "-f", "image2pipe", "pipe:2"}) {
		t.Fatal("unexpected preview stream", mirror)
	}
	prev := slices.Clone(cmd.Args)
	l.attach(cmd)
	if !slices.Equal(cmd.Args, prev) {
		t.Fatal("attached twice")
	}
	for _, other := range []*exec.Cmd{
		{Args: args, Stderr: io.Discard},
		{Args: []string{"ffmpeg", "-v", "error", "-i", "clip.avi", "pipe:1"}},
		{Args: []string{"ffmpeg", "-v", "error", "-i", "pipe:0", "out.mp4"}},
		{},
	} {
		old, stderr := slices.Clone(other.Args), other.Stderr
		l.attach(other)
		if other.Stderr != stderr || !slices.Equal(old, other.Args) {
			t.Fatal("modified another command")
		}
	}
}

func livePreviewJPEG(t *testing.T, w, h int, shade byte) []byte {
	t.Helper()
	img := image.NewYCbCr(image.Rect(0, 0, w, h), image.YCbCrSubsampleRatio420)
	for i := range img.Y {
		img.Y[i] = byte(i/17) + shade
	}
	for i := range img.Cb {
		img.Cb[i], img.Cr[i] = 128, 128
	}
	var out bytes.Buffer
	if err := jpeg.Encode(&out, img, nil); err != nil {
		t.Fatal(err)
	}
	return out.Bytes()
}

func TestLivePreviewFraming(t *testing.T) {
	first, second := livePreviewJPEG(t, 480, 396, 0), livePreviewJPEG(t, 480, 396, 9)
	var l livePreview
	write := func(data []byte) {
		t.Helper()
		if n, err := l.Write(data); n != len(data) || err != nil {
			t.Fatal("preview rejected pipe data")
		}
	}
	write([]byte("noise\xff"))
	write(first[1 : len(first)-1])
	if l.latest() != nil {
		t.Fatal("published before end marker")
	}
	write(first[len(first)-1:])
	old := l.latest()
	if !bytes.Equal(old, first) {
		t.Fatal("split marker lost")
	}
	chunk := append(bytes.Clone(first), second...)
	write(chunk)
	clear(chunk)
	if !bytes.Equal(l.latest(), second) || !bytes.Equal(old, first) {
		t.Fatal("published data was overwritten")
	}
	for i := range first {
		write(first[i : i+1])
	}
	if !bytes.Equal(l.latest(), first) {
		t.Fatal("could not reassemble single-byte fragments")
	}
	write(second[:len(second)/2])
	l.clear()
	write(second[len(second)/2:])
	write(first)
	if l.latest() != nil || l.partial != nil || !bytes.Equal(old, first) {
		t.Fatal("a late write restored released frames or changed a snapshot")
	}
}

func TestLivePreviewRejectsMalformed(t *testing.T) {
	var l livePreview
	good := livePreviewJPEG(t, 480, 396, 10)
	bad := append(bytes.Clone(good[:len(good)/2]), 0xff, 0xd9)
	if _, err := jpeg.DecodeConfig(bytes.NewReader(bad)); err != nil {
		t.Fatal("fixture needs valid header and damaged pixels")
	}
	for _, input := range [][]byte{
		nil, {0xff, 0xd8, 0xff, 0xd9}, bad,
		livePreviewJPEG(t, 478, 396, 0), livePreviewJPEG(t, 480, 398, 0),
		append([]byte{0xff, 0xd8}, bytes.Repeat([]byte{1}, 3*liveJPEGMax)...),
	} {
		if n, err := l.Write(input); n != len(input) || err != nil || cap(l.partial) > liveJPEGMax || l.latest() != nil {
			t.Fatal("malformed stream published or exceeded its bound")
		}
	}
	l.Write(good[:len(good)/3])
	l.Write(good)
	l.Write(bad)
	if !bytes.Equal(l.latest(), good) {
		t.Fatal("failed to resynchronize or lost a good frame on corrupt data")
	}
}

func TestLivePreviewConcurrentRelease(t *testing.T) {
	frame := livePreviewJPEG(t, 480, 396, 70)
	var l livePreview
	l.Write(frame)
	done := make(chan struct{})
	go func() {
		defer close(done)
		for i := 0; i < 4; i++ {
			l.Write(frame)
		}
	}()
	got := l.latest()
	l.clear()
	<-done
	if l.latest() != nil || !bytes.Equal(got, frame) {
		t.Fatal("capture cleanup did not preserve an in-flight response")
	}
}
