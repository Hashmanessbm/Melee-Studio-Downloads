//go:build !windows

package main

import (
	"context"
	"os/exec"
)

func applyFinderPriority(ctx context.Context, cmd *exec.Cmd) {}
