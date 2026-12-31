//go:build windows

package main

import (
	"syscall"
	"unsafe"
)

var memoryStatusEx = syscall.NewLazyDLL("kernel32.dll").NewProc("GlobalMemoryStatusEx")

func physicalMemoryMB() (total, free uint64) {
	// MEMORYSTATUSEX stores all six memory sizes and the reserved field in bytes.
	var m struct {
		Length, Load         uint32
		TotalPhys, AvailPhys uint64
		Other                [5]uint64
	}
	m.Length = uint32(unsafe.Sizeof(m))
	if memoryStatusEx.Find() != nil {
		return 0, 0
	}
	ok, _, _ := memoryStatusEx.Call(uintptr(unsafe.Pointer(&m)))
	if ok == 0 {
		return 0, 0
	}
	return m.TotalPhys >> 20, m.AvailPhys >> 20
}

// Free space on the drive used for Studio's saved copies, which may
// differ from the user's Slippi folder and video output drives.
func libraryFreeMB(path string) int64 {
	var available uint64
	p, err := syscall.UTF16PtrFromString(path)
	if err != nil {
		return -1
	}
	proc := syscall.NewLazyDLL("kernel32.dll").NewProc("GetDiskFreeSpaceExW")
	if proc.Find() != nil {
		return -1
	}
	ok, _, _ := proc.Call(uintptr(unsafe.Pointer(p)), uintptr(unsafe.Pointer(&available)), 0, 0)
	if ok == 0 {
		return -1
	}
	return int64(available >> 20)
}
