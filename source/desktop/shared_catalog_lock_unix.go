//go:build !windows

package main

import (
	"errors"
	"os"
	"syscall"
)

func trySharedReadLock(path string) (*os.File, error) {
	f, err := os.Open(path)
	if err != nil {
		return nil, err
	}
	if err = syscall.Flock(int(f.Fd()), syscall.LOCK_EX|syscall.LOCK_NB); err != nil {
		f.Close()
		if errors.Is(err, syscall.EWOULDBLOCK) {
			return nil, errVaultBusy
		}
		return nil, err
	}
	return f, nil
}
