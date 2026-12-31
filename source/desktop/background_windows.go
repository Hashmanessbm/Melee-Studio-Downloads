//go:build windows

package main

import (
	"context"
	"os/exec"
	"syscall"
)

// Set priority at process creation rather than changing a system setting
// or an unrelated running copy of Dolphin. Preserve existing launch flags.
const finderBelowNormal uint32 = 0x00004000 // BELOW_NORMAL_PRIORITY_CLASS

func applyFinderPriority(ctx context.Context, cmd *exec.Cmd) {
	if ctx.Value(finderPriorityKey{}) != true {
		return
	}
	if cmd.SysProcAttr == nil {
		cmd.SysProcAttr = &syscall.SysProcAttr{}
	}
	cmd.SysProcAttr.CreationFlags |= finderBelowNormal
}
