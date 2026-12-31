package main

import (
	"bytes"
	"context"
	"fmt"
	"os"
	"path/filepath"
	"runtime"
	"strings"
	"testing"
)

// Exercise real AVIs and WAVs through FFmpeg and count which routes run.
// The wrapper can mimic a tool unable to combine inputs in one invocation.
func TestEncoding101Routes(t *testing.T) {
	if runtime.GOOS == "windows" {
		t.Skip("The FFmpeg instrumentation is a POSIX shell script.")
	}
	base := makeCapture(t)
	log := filepath.Join(base.WorkDir, "steps")
	t.Setenv("STUDIO_FF_REAL", base.FFmpeg)
	t.Setenv("STUDIO_FF_LOG", log)
	ff := filepath.Join(base.WorkDir, "capture-wrapper")
	script := `#!/bin/sh
mode=video
for arg in "$@"; do
  if [ "$arg" = wav ]; then mode=combined; fi
  if [ "$arg" = copy ]; then mode=remux; fi
done
echo "$mode" >> "$STUDIO_FF_LOG"
if [ "$mode" = combined ] && [ "$STUDIO_FF_SPLIT" = 1 ]; then
    echo partial > "$arg"
    exit 1
fi
exec "$STUDIO_FF_REAL" "$@"
`
	if err := os.WriteFile(ff, []byte(script), 0700); err != nil {
		t.Fatal(err)
	}
	var combined []byte
	for _, tc := range []struct {
		name  string
		end   int
		steps string
	}{
		{"bounded", 45, "combined"},
		{"retry", 45, "combined video remux"},
		{"short", 62, "combined remux"},
		{"truncated", 67, "combined"},
		{"unknown", 0, "video remux"},
		{"classic", 45, "video remux"},
		{"v10", 45, "video remux"},
	} {
		t.Run(tc.name, func(t *testing.T) {
			r := base
			r.FFmpeg, r.EndFrame = ff, tc.end
			r.Output = filepath.Join(r.WorkDir, tc.name+".mp4")
			t.Setenv("STUDIO_FF_SPLIT", "0")
			if tc.name == "retry" {
				t.Setenv("STUDIO_FF_SPLIT", "1")
			}
			ctx := t.Context()
			if tc.name == "classic" || tc.name == "v10" {
				prefs := t.TempDir()
				key, setting := "profile", "classic"
				if tc.name == "v10" {
					key, setting = "compatibility101", "1"
				}
				if err := savePerformance(filepath.Join(prefs, "Performance"), key, []byte(setting)); err != nil {
					t.Fatal(err)
				}
				ctx = withPerformance(ctx, filepath.Join(prefs, "paths.json"))
				// Keep benchmark invocations separate from this count.
				p := loadPerformance(ctx, ff)
				for _, name := range encoders {
					p.Results = append(p.Results, encoderResult{Encoder: name, OK: name == cpuEncoder, MS: 1000, FPS: 60})
				}
				if err := p.saveResults(); err != nil {
					t.Fatal(err)
				}
			}
			if err := os.WriteFile(log, nil, 0600); err != nil {
				t.Fatal(err)
			}
			got, captureErr := processCapture(ctx, r, nil)
			steps, err := os.ReadFile(log)
			if err != nil || strings.Join(strings.Fields(string(steps)), " ") != tc.steps {
				t.Fatalf("wanted %s, got %q (%v)", tc.steps, steps, err)
			}
			if tc.name == "truncated" {
				if _, err := os.Stat(r.Output); !os.IsNotExist(err) || captureErr == nil {
					t.Fatalf("truncated capture result %v, file %v", captureErr, err)
				}
				return
			}
			if captureErr != nil {
				t.Fatal(captureErr)
			}
			want := 30
			if tc.end == 0 || tc.end > 60 {
				want = 45
			}
			if got.Frames != want || !got.HasAudio || got.Output != r.Output {
				t.Fatal(got)
			}
			if tc.name == "short" && !strings.Contains(got.Warning, "2 frame") {
				t.Error("no early-ending warning")
			}
			verifyCaptureStream(t, r.Output, want, true)
			if tc.name == "bounded" || tc.name == "retry" {
				decoded := captureCommand(t, base.FFmpeg, "-v", "error", "-i", r.Output, "-map", "0:v:0", "-map", "0:a:0", "-c:v", "rawvideo", "-threads", "1", "-c:a", "pcm_s16le", "-f", "framemd5", "-")
				if tc.name == "bounded" {
					combined = decoded
				} else if combined != nil && !bytes.Equal(combined, decoded) {
					t.Fatal("combined and fallback audio/video changed")
				}
			}
		})
	}
}

func TestEncoding101RejectsInvalidAudio(t *testing.T) {
	r := makeCapture(t)
	for i, contents := range [][]byte{make([]byte, 80), []byte(strings.Repeat("unreadable", 12))} {
		r.Output = filepath.Join(r.WorkDir, fmt.Sprintf("bad%d.mp4", i))
		if err := os.WriteFile(filepath.Join(r.WorkDir, r.Audio), contents, 0600); err != nil {
			t.Fatal(err)
		}
		if _, err := processCapture(context.Background(), r, nil); err == nil {
			t.Fatal("invalid WAV was accepted")
		}
		if _, err := os.Stat(r.Output); !os.IsNotExist(err) {
			t.Fatalf("invalid WAV published: %v", err)
		}
	}
}
