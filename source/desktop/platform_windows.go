//go:build windows

package main

import (
	"errors"
	"os"
	"os/exec"
	"path/filepath"
	"runtime"
	"strings"
	"syscall"
	"unsafe"
)

var shell32 = syscall.NewLazyDLL("shell32.dll")
var user32 = syscall.NewLazyDLL("user32.dll")

func wide(v string) *uint16 { p, _ := syscall.UTF16PtrFromString(v); return p }
func notifyProblem(msg string) {
	user32.NewProc("MessageBoxW").Call(0, uintptr(unsafe.Pointer(wide(msg))), uintptr(unsafe.Pointer(wide("Melee Studio"))), 0x10)
}
func shellFolder(id int, fallback string) string {
	var buf [260]uint16
	h, _, _ := shell32.NewProc("SHGetFolderPathW").Call(0, uintptr(id), 0, 0, uintptr(unsafe.Pointer(&buf[0])))
	if h == 0 && buf[0] != 0 {
		return syscall.UTF16ToString(buf[:])
	}
	return fallback
}
func startWindow(url string) error {
	var browsers []string
	for _, key := range []string{"ProgramFiles(x86)", "ProgramFiles", "LocalAppData"} {
		if base := os.Getenv(key); base != "" {
			browsers = append(browsers, filepath.Join(base, "Microsoft", "Edge", "Application", "msedge.exe"), filepath.Join(base, "Google", "Chrome", "Application", "chrome.exe"))
		}
	}
	for _, p := range browsers {
		if regular(p) {
			cmd := exec.Command(p, "--app="+url, "--window-size=1480,990")
			if e := cmd.Start(); e == nil {
				go cmd.Wait()
				return nil
			}
		}
	}
	r, _, _ := shell32.NewProc("ShellExecuteW").Call(0, uintptr(unsafe.Pointer(wide("open"))), uintptr(unsafe.Pointer(wide(url))), 0, 0, 1)
	if r <= 32 {
		return errors.New("Unable to open a desktop window. Install Microsoft Edge or Google Chrome.")
	}
	return nil
}
func openDirectory(p string) error {
	cmd := exec.Command(filepath.Join(os.Getenv("WINDIR"), "explorer.exe"), p)
	if e := cmd.Start(); e != nil {
		return e
	}
	go cmd.Wait()
	return nil
}

type openFileName struct {
	Size                   uint32
	Owner, Instance        uintptr
	Filter, Custom         *uint16
	MaxCustom, FilterIndex uint32
	File                   *uint16
	MaxFile                uint32
	FileTitle              *uint16
	MaxTitle               uint32
	InitialDir, Title      *uint16
	Flags                  uint32
	FileOffset, Extension  uint16
	DefaultExtension       *uint16
	Data, Hook             uintptr
	Template               *uint16
	Reserved               uintptr
	Reserved2, FlagsEx     uint32
}
type browseInfo struct {
	Owner, Root     uintptr
	Display, Title  *uint16
	Flags           uint32
	Callback, Param uintptr
	Image           int32
}

func pickPath(kind, prior string) (string, error) {
	runtime.LockOSThread()
	defer runtime.UnlockOSThread()
	ole := syscall.NewLazyDLL("ole32.dll")
	ok, _, _ := ole.NewProc("CoInitializeEx").Call(0, 2)
	if ok <= 1 {
		defer ole.NewProc("CoUninitialize").Call()
	}
	owner, _, _ := user32.NewProc("GetForegroundWindow").Call()
	var buf [32768]uint16
	title := "Select " + map[string]string{"dolphin": "Slippi Playback Dolphin", "iso": "your Melee NTSC 1.02 game image", "ffmpeg": "FFmpeg", "replay": "your Slippi replays folder", "output": "the export folder"}[kind]
	if kind == "replay" || kind == "output" {
		b := browseInfo{Owner: owner, Display: &buf[0], Title: wide(title), Flags: 0x51}
		pid, _, _ := shell32.NewProc("SHBrowseForFolderW").Call(uintptr(unsafe.Pointer(&b)))
		if pid == 0 {
			return "", nil
		}
		defer ole.NewProc("CoTaskMemFree").Call(pid)
		r, _, _ := shell32.NewProc("SHGetPathFromIDListW").Call(pid, uintptr(unsafe.Pointer(&buf[0])))
		if r == 0 {
			return "", errors.New("Select a folder on this PC.")
		}
	} else {
		filterText := map[string]string{"iso": "Melee disc image|*.iso;*.gcm;*.gcz;*.ciso|", "dolphin": "Playback Dolphin|*Dolphin.exe|", "ffmpeg": "FFmpeg|ffmpeg.exe|"}[kind]
		if filterText == "" {
			return "", errors.New("Invalid file type.")
		}
		filter, _ := syscall.UTF16FromString(filterText)
		for i, c := range filter {
			if c == '|' {
				filter[i] = 0
			}
		}
		var initial *uint16
		if prior != "" {
			initial = wide(filepath.Dir(prior))
		}
		d := openFileName{Owner: owner, Title: wide(title), File: &buf[0], MaxFile: uint32(len(buf)), Filter: &filter[0], FilterIndex: 1, InitialDir: initial, Flags: 0x00080000 | 0x1000 | 0x800 | 0x00000008}
		d.Size = uint32(unsafe.Sizeof(d))
		r, _, _ := syscall.NewLazyDLL("comdlg32.dll").NewProc("GetOpenFileNameW").Call(uintptr(unsafe.Pointer(&d)))
		if r == 0 {
			return "", nil
		}
	}
	p := syscall.UTF16ToString(buf[:])
	name := strings.ToLower(filepath.Base(p))
	if (kind == "ffmpeg" && name != "ffmpeg.exe") || (kind == "dolphin" && !strings.HasSuffix(name, "dolphin.exe")) {
		return "", errors.New("Choose the correct executable for this tool.")
	}
	if !filepath.IsAbs(p) {
		return "", errors.New("Select an absolute path.")
	}
	return p, nil
}
