package main

import (
	"bytes"
	"context"
	"testing"
)

// Six synthetic bit columns give 60 distinguishable phases without using
// game art. The seconds block flips on the tick AFTER the zero fraction.
func clockFixture(count, origin int, gaps ...int) []byte {
	data := make([]byte, count*timerBytes)
	f := 0
	for i := origin; i < count; i++ {
		if len(gaps) > 0 && gaps[0] == i {
			f++
			gaps = gaps[1:]
		}
		img := data[i*timerBytes : (i+1)*timerBytes]
		for y := 0; y < timerHeight; y++ {
			for x := 0; x < timerWidth; x++ {
				if (x < 36 && (f+59)/60%2 == 1) || (x >= 50 && x < 110 && y > 10 && y < 40 && ((x-50)%10 < 6) && ((f%60)&(1<<((x-50)/10))) != 0) {
					img[y*timerWidth+x] = 230
				}
			}
		}
		f++
	}
	return data
}
func TestMeasuredClock(t *testing.T) {
	const count = 1300
	for _, origin := range []int{120, 121, 123} {
		data := clockFixture(count, origin, 972, 1241)
		c, ok := measureGameClock(bytes.NewReader(data), count)
		if !ok || c.origin != origin || len(c.gaps) != 2 || c.gaps[0] != 972 || c.gaps[1] != 1241 {
			t.Fatalf("misread origin %d: %+v", origin, c)
		}
	}
}
func TestUntrustedClockFallsBack(t *testing.T) {
	const n = 1100
	for _, data := range [][]byte{nil, make([]byte, n*timerBytes), clockFixture(930, 121), clockFixture(n, 121, 990, 991)} {
		if _, ok := measureGameClock(bytes.NewReader(data), n); ok {
			t.Fatal("trusted unreadable, truncated or discontinuous timer")
		}
	}
}
func TestMeasuredClockPlacement(t *testing.T) {
	// The missing picture is before source ordinal 10. A spurious empty
	// container tick before ordinal 4 must not delay the flash at ordinal 7.
	req := makeCapture(t)
	req.Videos = req.Videos[:1]
	req.StartFrame, req.EndFrame, req.FullPlaybackClock = 0, 24, true
	req.Audio = ""
	req.clockFilter = (gameClock{origin: 120, gaps: []int{10}}).filter()
	req.Videos[0] = "fractional.avi"
	captureCommand(t, req.FFmpeg, "-v", "error", "-f", "lavfi", "-i", "color=black:s=160x120:r=60:d=0.5", "-vf",
		"drawbox=color=white:t=fill:enable='eq(n,7)+eq(n,9)+eq(n,11)',setpts='N+gte(N,4)'",
		"-fps_mode", "passthrough", "-c:v", "mpeg4", "-vtag", "XVID", "-bf", "0", "-threads", "1", req.WorkDir+"/fractional.avi")
	if _, err := processCapture(context.Background(), req, nil); err != nil {
		t.Fatal(err)
	}
	pixels := captureCommand(t, req.FFmpeg, "-v", "error", "-i", req.Output, "-vf", "scale=1:1,format=gray", "-f", "rawvideo", "-")
	if len(pixels) != 24 {
		t.Fatalf("wrong length: %d", len(pixels))
	}
	for i, v := range pixels {
		if (v > 180) != (i == 10 || i == 12 || i == 13 || i == 15) {
			t.Fatalf("unexpected picture at %d: %v", i, pixels)
		}
	}
}
