package main

import (
	"context"
	"errors"
	"net/http"
	"os"
	"path/filepath"
	"time"
)

// One heavyweight job per Windows account. A batch can still use both
// export lanes on a capable machine. The locks live in the existing shared
// rendering folder and are released by the OS if the owning process exits.
// Browsers and benchmarks wait for an in-flight Finder job to finish instead
// of discarding its work. Manual playback retains its usual priority.
func jobSlot101(ctx context.Context, prefs string, manual bool, report func(string)) (func(), error) {
	noop := func() {}
	dir := renderingDir(prefs)
	if !filepath.IsAbs(prefs) || os.MkdirAll(dir, 0700) != nil {
		return noop, errors.New("Unable to open the shared rendering folder.")
	}
	slot := filepath.Join(dir, "studio-job.lock")
	finder := filepath.Join(dir, "finder.lock")
	for {
		if err := ctx.Err(); err != nil {
			return noop, err
		}
		guard, err := tryVaultLock(slot)
		if err == nil {
			if manual {
				return func() { guard.Close() }, nil
			}
			var gate *os.File
			gate, err = tryVaultLock(finder)
			if err == nil {
				return func() { gate.Close(); guard.Close() }, nil
			}
			guard.Close()
		}
		if !errors.Is(err, errVaultBusy) {
			return noop, errors.New("Cannot reserve a rendering slot. Check folder permissions.")
		}
		if report != nil {
			report("Waiting for another Studio job to finish…")
			report = nil
		}
		select {
		case <-ctx.Done():
			return noop, ctx.Err()
		case <-time.After(120 * time.Millisecond):
		}
	}
}

// The explicit encoder benchmark uses a nil report. Automatic encoder
// selection already holds the calling capture's slot and never reenters.
func claimStudioJob(ctx context.Context, prefs, _ string, id string, report func(string)) (func(), error) {
	manual := report != nil
	if performanceOptions(withPerformance(ctx, prefs)).Legacy {
		if manual {
			return manualPriority(ctx, prefs, id), nil
		}
		return func() {}, nil
	}
	release, err := jobSlot101(ctx, prefs, manual, report)
	if err != nil || !manual {
		return release, err
	}
	done := manualPriority(ctx, prefs, id)
	return func() { done(); release() }, ctx.Err()
}

// A browser owns its slot only while an authenticated request is connected.
// The request ends when the export releases it, the page goes away, or
// an abandoned client stops responding. No browser-controlled lock names.
func (s *server) holdStudioJob(w http.ResponseWriter, r *http.Request, c Settings) {
	ctx, cancel := context.WithTimeout(r.Context(), 2*time.Hour)
	defer cancel()
	if performanceOptions(withPerformance(ctx, s.prefs)).Legacy {
		w.WriteHeader(http.StatusNoContent)
		return
	}
	release, err := jobSlot101(ctx, s.prefs, false, nil)
	if err != nil {
		fail(w, err)
		return
	}
	defer release()
	w.Header().Set("Content-Type", "application/octet-stream")
	ctl := http.NewResponseController(w)
	ping := time.NewTicker(20 * time.Second)
	defer ping.Stop()
	for {
		if _, err := w.Write([]byte{1}); err != nil || ctl.Flush() != nil {
			return
		}
		select {
		case <-ctx.Done():
			return
		case <-ping.C:
		}
	}
}
