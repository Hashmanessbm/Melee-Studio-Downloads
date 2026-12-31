package main

import (
	"context"
	"time"
)

// One outstanding status request per viewer. Queue at most one wake-up.
// Readers always fetch current state again under the job lock after waking.
type captureEvents chan struct{}

func (e captureEvents) notify() {
	select {
	case e <- struct{}{}:
	default:
	}
}

func (s *server) waitCaptureUpdate(ctx context.Context, id string) {
	s.mu.Lock()
	j := s.job
	if j == nil || j.ID != id || j.State != "running" || j.events == nil {
		s.mu.Unlock()
		return
	}
	events := j.events
	s.mu.Unlock()
	select {
	case <-events:
	case <-ctx.Done():
	case <-time.After(500 * time.Millisecond):
	}
}
