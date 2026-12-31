package main

import (
	"os"
	"os/exec"
	"path/filepath"
	"testing"
)

func TestCutClockCorrections(t *testing.T) {
	const count = 622
	for _, tc := range []struct {
		name            string
		packet, missing int
		want            string
	}{
		{"early packet", 200, 333, "PTS-1*gte(N,200)+1*gte(N,333)"},
		{"late packet", 403, 380, "PTS+1*gte(N,380)-1*gte(N,403)"},
		{"correct packets", 310, 310, ""},
	} {
		t.Run(tc.name, func(t *testing.T) {
			pts := make([]int, count)
			for i := range pts {
				pts[i] = i
				if i >= tc.packet {
					pts[i]++
				}
			}
			data := clockFixture(count, 0, tc.missing)
			// A frozen surplus picture after the final game tick is not part of the trim.
			copy(data[(count-1)*timerBytes:], data[(count-2)*timerBytes:])
			got := cutClockFilter(data, pts, 1800, 60, count)
			if tc.want != "" {
				tc.want = "settb=expr=1/60,setpts='" + tc.want + "',fps=60:start_time=0,"
			}
			if got != tc.want {
				t.Fatalf("filter %q, want %q", got, tc.want)
			}
		})
	}
}

func TestCutClockRejectsUncertainPictures(t *testing.T) {
	const count = 480
	pts := make([]int, count)
	for i := range pts {
		pts[i] = i
		if i >= 320 {
			pts[i]++
		}
	}
	good := clockFixture(count, 0, 270)
	if cutClockFilter(good, pts, 1200, 60, count) == "" {
		t.Fatal("fixture not readable")
	}
	frozen := append([]byte(nil), good...)
	copy(frozen[345*timerBytes:346*timerBytes], frozen[344*timerBytes:])
	// Remove only vertical digit edges. The seconds transitions and
	// horizontal bit pattern remain readable but cannot corroborate a change.
	oneAxis := append([]byte(nil), good...)
	for i := range pts {
		p := i*timerBytes + 10*timerWidth
		copy(oneAxis[p:p+timerWidth], oneAxis[p+timerWidth:])
		p = (i+1)*timerBytes - timerWidth
		copy(oneAxis[p:p+timerWidth], oneAxis[p-timerWidth:])
	}
	for i, data := range [][]byte{nil, make([]byte, count*timerBytes), good[:len(good)-1], frozen, oneAxis, clockFixture(count, 0, 120, 160)} {
		if cutClockFilter(data, pts, 1200, 60, count) != "" {
			t.Fatalf("accepted an ambiguous or broken clock in case %d", i)
		}
	}
}

func TestCutClockIndexAndNoHUD(t *testing.T) {
	ff, err := exec.LookPath("ffmpeg")
	if err != nil {
		t.Skip("needs FFmpeg")
	}
	dir := t.TempDir()
	path := filepath.Join(dir, "clock.avi")
	captureCommand(t, ff, "-v", "error", "-nostdin", "-n", "-f", "lavfi", "-i", "color=black:s=642x528:r=60:d=5",
		"-vf", "setpts='N+gte(N,1)+gte(N,156)'", "-fps_mode", "passthrough", "-c:v", "mpeg4", "-vtag", "XVID", "-bf", "0", "-threads", "1", path)
	pts := playbackCutPTS(path, 528, 285)
	if len(pts) != 283 || pts[0] != 0 || pts[1] != 2 || pts[155] != 156 || pts[156] != 158 || pts[len(pts)-1] != 284 {
		t.Fatal("unexpected packet timestamps")
	}
	req := MediaRequest{FFmpeg: ff, Height: 528, StartFrame: 60, EndFrame: 284, cutStart: 2100}
	if req.readCutClock(t.Context(), dir, path) != "" {
		t.Fatal("blank HUD must retain the original packet timestamps")
	}
	if playbackCutPTS(path, 720, 285) != nil || playbackCutPTS(path, 528, 0) != nil || playbackCutPTS(path, 528, maxCutClockTicks+1) != nil {
		t.Fatal("unexpected dimensions or tick limit accepted")
	}
	st, err := os.Stat(path)
	if err != nil {
		t.Fatal(err)
	}
	if err = os.Truncate(path, st.Size()-16); err != nil {
		t.Fatal(err)
	}
	if playbackCutPTS(path, 528, 285) != nil {
		t.Fatal("trusted truncated index")
	}
}
