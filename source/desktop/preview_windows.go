//go:build windows

package main

import (
	"os"
	"os/exec"
	"syscall"
	"unsafe"
)

// GUI libraries may show the renderer a second time after startup. Keep the
// private player's top-level window hidden while its render target stays at
// full size. A minimized window can cause a zero-area Direct3D backbuffer.
// Never enumerate by process name or touch a user's other Dolphin instance.
func preparePreviewProcess(c *exec.Cmd) { c.SysProcAttr = &syscall.SysProcAttr{HideWindow: true} }

var enumTop = user32.NewProc("EnumWindows")
var ownerPID = user32.NewProc("GetWindowThreadProcessId")
var windowVisible = user32.NewProc("IsWindowVisible")
var positionWindow = user32.NewProc("SetWindowPos")
var postWindow = user32.NewProc("PostMessageW")

func belongsToPlayback(hwnd, pid uintptr) bool {
	var owner uint32
	ownerPID.Call(hwnd, uintptr(unsafe.Pointer(&owner)))
	return owner != 0 && uintptr(owner) == pid
}

// Create the callback only once; Go holds each native callback for the
// process lifetime.
var hidePlaybackCallback = syscall.NewCallback(func(hwnd, pid uintptr) uintptr {
	if belongsToPlayback(hwnd, pid) {
		if visible, _, _ := windowVisible.Call(hwnd); visible != 0 {
			// ASYNCWINDOWPOS | HIDEWINDOW | NOACTIVATE | NOZORDER | NOMOVE | NOSIZE
			positionWindow.Call(hwnd, 0, 0, 0, 0, 0, 0x4000|0x0080|0x0010|0x0004|0x0002|0x0001)
		}
	}
	return 1
})

func hidePreviewWindows(pid int) { enumTop.Call(hidePlaybackCallback, uintptr(pid)) }

// Playback stops the emulator and flushes its dumps when its main frame
// closes. Sending WM_CLOSE to its hidden helper windows can crash shutdown.
var playbackGetMenu = user32.NewProc("GetMenu")
var playbackGetWindow = user32.NewProc("GetWindow")
var playbackStyle = user32.NewProc("GetWindowLongW")

type playbackWindows struct {
	pid           uintptr
	menu, frame   uintptr
	menus, frames int
}

func playbackFrame(hwnd, pid uintptr) bool {
	if !belongsToPlayback(hwnd, pid) {
		return false
	}
	owner, _, _ := playbackGetWindow.Call(hwnd, 4)        // GW_OWNER
	style, _, _ := playbackStyle.Call(hwnd, ^uintptr(15)) // GWL_STYLE (-16)
	const captionAndSystemMenu = 0x00c00000 | 0x00080000
	return owner == 0 && style&captionAndSystemMenu == captionAndSystemMenu
}

var closePlaybackCallback = syscall.NewCallback(func(hwnd uintptr, w *playbackWindows) uintptr {
	if playbackFrame(hwnd, w.pid) {
		w.frames++
		w.frame = hwnd
		if menu, _, _ := playbackGetMenu.Call(hwnd); menu != 0 {
			w.menus++
			w.menu = hwnd
		}
	}
	return 1
})

func (w playbackWindows) target() uintptr {
	if w.menus == 1 {
		return w.menu
	}
	// A hidden menu is safe only if there is a single possible frame.
	if w.menus == 0 && w.frames == 1 {
		return w.frame
	}
	return 0
}

func closePlayback(proc *os.Process) {
	if proc.Pid <= 0 {
		return
	}
	w := &playbackWindows{pid: uintptr(proc.Pid)}
	if ok, _, _ := enumTop.Call(closePlaybackCallback, uintptr(unsafe.Pointer(w))); ok == 0 {
		return
	}
	// Recheck ownership before posting. If the target is ambiguous or
	// disappears, drivePlayback retains its timeout on the child process.
	if target := w.target(); target != 0 && playbackFrame(target, w.pid) {
		postWindow.Call(target, 0x0010, 0, 0) // WM_CLOSE
	}
}
