//go:build windows

package main

import (
	"context"
	"os/exec"
	"syscall"
	"testing"
)

func TestBackgroundPriorityOnlyForFinder(t *testing.T) {
	ctx := context.Background()
	tagged := context.WithValue(ctx, finderPriorityKey{}, true)
	// Both a playback process and an encoder can start with window flags.
	for _, opts := range []*syscall.SysProcAttr{nil, {HideWindow: true, CreationFlags: syscall.CREATE_NEW_PROCESS_GROUP}} {
		cmd := &exec.Cmd{SysProcAttr: opts}
		var original uint32
		if opts != nil {
			original = opts.CreationFlags
		}
		applyFinderPriority(ctx, cmd)
		if cmd.SysProcAttr != opts || opts != nil && opts.CreationFlags != original {
			t.Fatal("foreground process priority changed")
		}
		applyFinderPriority(tagged, cmd)
		if cmd.SysProcAttr == nil || cmd.SysProcAttr.CreationFlags != original|finderBelowNormal ||
			opts != nil && (!cmd.SysProcAttr.HideWindow || cmd.SysProcAttr != opts) {
			t.Fatalf("incorrect process flags: %+v", cmd.SysProcAttr)
		}
	}
}
