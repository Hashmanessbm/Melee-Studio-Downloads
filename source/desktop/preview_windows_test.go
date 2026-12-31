//go:build windows

package main

import "testing"

func TestPlaybackCloseTarget(t *testing.T) {
	for _, tc := range []struct {
		name          string
		menus, frames int
		want          uintptr
	}{
		{"one menu among helper windows", 1, 11, 20},
		{"only main frame", 1, 1, 20},
		{"one frame with hidden menu", 0, 1, 30},
		{"multiple menus", 2, 11, 0},
		{"ambiguous frames", 0, 11, 0},
		{"no frame", 0, 0, 0},
	} {
		t.Run(tc.name, func(t *testing.T) {
			w := playbackWindows{menus: tc.menus, frames: tc.frames, menu: 20, frame: 30}
			if got := w.target(); got != tc.want {
				t.Fatalf("selected window %d, want %d", got, tc.want)
			}
		})
	}
}
