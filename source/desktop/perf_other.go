//go:build !windows

package main

import (
	"os"
	"strconv"
	"strings"
)

func physicalMemoryMB() (total, free uint64) {
	b, err := os.ReadFile("/proc/meminfo")
	if err != nil {
		return 0, 0
	}
	for _, row := range strings.Split(string(b), "\n") {
		fields := strings.Fields(row)
		if len(fields) != 3 || fields[2] != "kB" {
			continue
		}
		n, _ := strconv.ParseUint(fields[1], 10, 64)
		switch fields[0] {
		case "MemTotal:":
			total = n >> 10
		case "MemAvailable:":
			free = n >> 10
		}
	}
	return total, free
}

func libraryFreeMB(string) int64 { return -1 }
