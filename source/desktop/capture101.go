package main

import (
	"context"
	"errors"
	"io"
	"os"
)

// Stream a manual replay to its private job folder instead of building a second
// 160 MiB in-memory copy. The caller limits the body and cleans up on failure.
func writeRenderInput(src io.Reader, path string) error {
	var head [25]byte
	if _, err := io.ReadFull(src, head[:]); err != nil || head[0] != 123 || head[15] != 53 {
		return errors.New("Expected an uncompressed Slippi replay.")
	}
	f, err := os.OpenFile(path, os.O_WRONLY|os.O_CREATE|os.O_EXCL, 0600)
	if err != nil {
		return err
	}
	if _, err = f.Write(head[:]); err == nil {
		_, err = io.Copy(f, src)
	}
	closeErr := f.Close()
	if err != nil {
		return errors.New("Could not read or save this replay. Check disk space and the 160 MB replay limit.")
	}
	return closeErr
}

func (s *server) preemptFinder(ctx context.Context, report func(string)) error {
	s.mu.Lock()
	task := s.auto
	if err := ctx.Err(); err != nil {
		s.mu.Unlock()
		return err
	}
	if task == nil || task.State != "running" {
		s.mu.Unlock()
		return nil
	}
	task.cancel()
	done := task.done
	s.mu.Unlock()
	report("Stopping a background clip…")
	select {
	case <-ctx.Done():
		return ctx.Err()
	case <-done:
		return ctx.Err()
	}
}
