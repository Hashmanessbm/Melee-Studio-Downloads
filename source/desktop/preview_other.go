//go:build !windows

package main

import (
	"os"
	"os/exec"
)

func preparePreviewProcess(c *exec.Cmd) {}
func hidePreviewWindows(pid int)        {}
func closePlayback(proc *os.Process)    { _ = proc.Signal(os.Interrupt) }
