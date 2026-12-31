package main

import (
	"bytes"
	"context"
	"crypto/sha256"
	"encoding/hex"
	"errors"
	"fmt"
	"io"
	"net/http"
	"net/url"
	"os"
	"path/filepath"
	"strconv"
	"strings"
	"time"
)

// Keep finder jobs separate from server.job. The last manual job continues
// to own its source, stream ticket and audio routes even while a cut renders.
type backgroundStatus struct {
	ID       string     `json:"job,omitempty"`
	Key      string     `json:"key,omitempty"`
	State    string     `json:"state"`
	Message  string     `json:"message"`
	Progress float64    `json:"progress"`
	Clip     *vaultClip `json:"clip,omitempty"`
	Warning  string     `json:"warning,omitempty"`
}

// The priority tag follows only this finder request and its child encodes.
// A normal full-match preview also uses a hidden process, so the Preview
// flag by itself must never change the operating system priority.
type finderPriorityKey struct{}

type backgroundTask struct {
	backgroundStatus
	cancel context.CancelFunc
	done   chan struct{}
}

const (
	autoFirst = -123
	autoPad   = 2 * 60
	autoMax   = 30 * 60
	autoGap   = 60
)

// The finder sends absolute, inclusive Slippi frames, including its own
// lead-in and follow-through. Keep the original selection independent of
// extra source handles. Do not let short games turn into full-match jobs.
func backgroundWindow(a autoCut) (first, last int, ok bool) {
	if a.Start < autoFirst || a.Start > a.End || a.End > a.Last || a.Last > 3000000 || a.End-a.Start+1 > autoMax {
		return 0, 0, false
	}
	first, last = max(autoFirst, a.Start-autoPad), min(a.Last, a.End+autoPad)
	// writePlaybackJob adds one start and four end guard frames. Exclude
	// them too when reserving one second of material outside the capture.
	if first-autoFirst <= autoGap && a.Last-last < autoGap+4 {
		switch {
		case a.Start-autoFirst >= autoGap+1 && a.Start-autoFirst >= a.Last-a.End:
			first = autoFirst + autoGap + 1
		case a.Last-a.End >= autoGap+4:
			last = a.Last - autoGap - 4
		case a.Start-autoFirst >= autoGap+1:
			first = autoFirst + autoGap + 1
		default:
			return 0, 0, false
		}
	}
	return first, last, true
}

func backgroundCut(q url.Values) (autoCut, error) {
	a := autoCut{ReplayID: q.Get("replayID"), ReplayName: q.Get("replayName"), Name: q.Get("name"), Stage: q.Get("stage"), Player: q.Get("player"), Opponent: q.Get("opponent")}
	for key, dst := range map[string]*int{"port": &a.Port, "start": &a.Start, "end": &a.End, "last": &a.Last} {
		n, e := strconv.Atoi(q.Get(key))
		if e != nil {
			return a, errors.New("Choose a valid clip range and player.")
		}
		*dst = n
	}
	if a.Start < autoFirst || a.End < a.Start || a.Last < a.End || a.Last > 3000000 || a.Port < 0 || a.Port > 4 ||
		!vaultKey.MatchString("replay-"+a.ReplayID) || q.Get("key") != a.key() {
		return a, errors.New("The replay, player and clip range must match.")
	}
	if !strings.EqualFold(filepath.Ext(a.ReplayName), ".slp") || strings.ContainsAny(a.ReplayName, "/\\\x00") {
		return a, errors.New("Choose a valid replay file name.")
	}
	for _, s := range []string{a.Name, a.Stage, a.Player, a.Opponent, a.ReplayName} {
		if len(s) > 1024 {
			return a, errors.New("The clip description is too long.")
		}
	}
	return a, nil
}

// Stream the single replay to a private temporary path without retaining
// another full replay in memory. Never feed an unverified file to Dolphin.
func backgroundInput(body io.Reader, path, id string) error {
	f, err := os.OpenFile(path, os.O_WRONLY|os.O_CREATE|os.O_EXCL, 0600)
	if err != nil {
		return err
	}
	defer f.Close()
	var head [25]byte
	if _, err := io.ReadFull(body, head[:]); err != nil || head[0] != 123 || head[15] != 53 {
		return errors.New("Expected an uncompressed Slippi replay.")
	}
	h := sha256.New()
	if _, err = io.Copy(io.MultiWriter(f, h), io.MultiReader(bytes.NewReader(head[:]), body)); err != nil {
		return err
	}
	if hex.EncodeToString(h.Sum(nil)) != id {
		return errors.New("This replay changed. Refresh your library before rendering.")
	}
	return f.Close()
}

// One worker per account. Manual jobs in other v6 windows advertise their
// priority by holding a per-job lock. An abandoned file left by a crash
// does not block future renders, because its OS handle is no longer held.
func renderingDir(prefs string) string {
	return filepath.Join(filepath.Dir(prefs), "Rendering")
}
func manualRendering(dir string) bool {
	items, err := os.ReadDir(dir)
	if err != nil {
		return true
	}
	for _, e := range items {
		if !e.Type().IsRegular() || !vaultID.MatchString(e.Name()) {
			continue
		}
		path := filepath.Join(dir, e.Name())
		f, err := tryVaultLock(path)
		if err != nil {
			return true
		}
		f.Close()
		if st, err := e.Info(); err == nil && time.Since(st.ModTime()) > time.Minute {
			os.Remove(path)
		}
	}
	return false
}

func manualPriority(ctx context.Context, prefs, id string) func() {
	nothing := func() {}
	if !filepath.IsAbs(prefs) {
		return nothing
	}
	dir := renderingDir(prefs)
	if os.MkdirAll(dir, 0700) != nil {
		return nothing
	}
	path := filepath.Join(dir, id)
	f, err := tryVaultLock(path)
	if err != nil {
		return nothing
	}
	release := func() { f.Close(); os.Remove(path) }
	// Wait for any other window's worker to notice the lock, terminate
	// its isolated capture and release the encoder before starting ours.
	wait := time.NewTimer(8 * time.Second)
	defer wait.Stop()
	for {
		gate, e := tryVaultLock(filepath.Join(dir, "finder.lock"))
		if e == nil {
			gate.Close()
			break
		}
		if !errors.Is(e, errVaultBusy) {
			break
		}
		select {
		case <-time.After(50 * time.Millisecond):
		case <-wait.C:
			return release
		case <-ctx.Done():
			return release
		}
	}
	return release
}

func (s *server) backgroundAPI(w http.ResponseWriter, r *http.Request, c Settings) {
	q := r.URL.Query()
	if r.URL.Path != "/api/auto/start" {
		s.mu.Lock()
		st := backgroundStatus{State: "idle"}
		if r.URL.Path == "/api/auto/stop" && q.Get("job") == "" {
			s.autoStops++ // Also invalidate a replay upload still in progress.
		}
		if t := s.auto; t != nil {
			if r.URL.Path == "/api/auto/stop" && t.State == "running" && (q.Get("job") == "" || q.Get("job") == t.ID) {
				t.cancel()
				t.Message = "Stopping background clip…"
			}
			st = t.backgroundStatus
		}
		s.mu.Unlock()
		reply(w, st)
		return
	}
	if !filepath.IsAbs(s.prefs) {
		fail(w, errors.New("The local settings folder is unavailable."))
		return
	}
	s.mu.Lock()
	before := s.autoStops
	s.mu.Unlock()
	a, err := backgroundCut(q)
	if err != nil {
		fail(w, err)
		return
	}
	status := backgroundStatus{Key: a.key(), State: "busy", Message: "Waiting for another render…"}
	first, last, ok := backgroundWindow(a)
	if !ok {
		status.State = "skipped"
		status.Message = "This cut is too long or too close to a full match."
		reply(w, status)
		return
	}
	if !s.finderEnabled() {
		status.State, status.Message = "canceled", "Background rendering is off."
		reply(w, status)
		return
	}
	if clipVault(filepath.Join(filepath.Dir(s.prefs), "Clips")).budgetReached(r.Context()) {
		status.State, status.Message = "storage", "Clip storage limit reached. Open Storage in Replay library."
		reply(w, status)
		return
	}
	dir := renderingDir(s.prefs)
	if err = os.MkdirAll(dir, 0700); err != nil {
		fail(w, err)
		return
	}
	gate, err := tryVaultLock(filepath.Join(dir, "finder.lock"))
	if errors.Is(err, errVaultBusy) {
		reply(w, status)
		return
	}
	if err != nil {
		fail(w, err)
		return
	}
	var work string
	handed := false
	defer func() {
		if !handed {
			if work != "" {
				os.RemoveAll(work)
			}
			gate.Close()
		}
	}()
	if manualRendering(dir) {
		reply(w, status)
		return
	}
	work, err = os.MkdirTemp("", "MeleeFinder-*")
	if err != nil {
		fail(w, err)
		return
	}
	source := filepath.Join(work, "match.slp")
	if err = backgroundInput(http.MaxBytesReader(w, r.Body, 160<<20), source, a.ReplayID); err != nil {
		fail(w, err)
		return
	}
	v := clipVault(filepath.Join(filepath.Dir(s.prefs), "Clips"))
	clip, found, err := v.findAutoCut(r.Context(), a)
	if err != nil {
		fail(w, err)
		return
	}
	if found {
		status.State, status.Progress, status.Message, status.Clip = "done", 1, "Already prepared.", &clip
		if clip.Deleted {
			status.State, status.Message, status.Clip = "skipped", "This clip was removed.", nil
		}
		reply(w, status)
		return
	}
	enabled := s.finderEnabled()
	s.mu.Lock()
	if s.closing || s.autoStops != before || !enabled || r.Context().Err() != nil {
		s.mu.Unlock()
		status.State, status.Message = "canceled", "Background rendering stopped."
		reply(w, status)
		return
	}
	if s.job != nil && s.job.State == "running" || s.auto != nil && s.auto.State == "running" {
		s.mu.Unlock()
		reply(w, status)
		return
	}
	worker := context.WithValue(context.Background(), finderPriorityKey{}, true)
	ctx, cancel := context.WithTimeout(withPerformance(worker, s.prefs), time.Hour)
	status.ID, status.State, status.Message = randomID(), "running", "Preparing background clip…"
	t := &backgroundTask{backgroundStatus: status, cancel: cancel, done: make(chan struct{})}
	s.auto = t
	s.mu.Unlock()
	handed = true
	req := DolphinRequest{Dolphin: c.Dolphin, ISO: c.ISO, Replay: source, WorkDir: work, StartFrame: first, EndFrame: last, MatchLast: a.Last, Height: performanceOptions(ctx).Height, Preview: true}
	go s.runBackground(ctx, t, gate, c, v, a, req)
	reply(w, status)
}

func (s *server) runBackground(ctx context.Context, t *backgroundTask, gate *os.File, c Settings, v clipVault, a autoCut, req DolphinRequest) {
	defer close(t.done)
	defer t.cancel()
	go func() {
		tick := time.NewTicker(250 * time.Millisecond)
		checks := 0
		defer tick.Stop()
		for {
			select {
			case <-ctx.Done():
				return
			case <-tick.C:
				checks++
				if manualRendering(renderingDir(s.prefs)) || (checks%4 == 0 && !s.finderEnabled()) {
					t.cancel()
					return
				}
			}
		}
	}()
	update := func(msg string, f float64) {
		s.mu.Lock()
		if ctx.Err() == nil {
			if msg != "" {
				t.Message = msg
			}
			t.Progress = max(t.Progress, min(.99, f))
		}
		s.mu.Unlock()
	}
	clip, warning, err := v.prepareAutoCut(ctx, c, a, req, update)
	os.RemoveAll(req.WorkDir)
	gate.Close()
	s.mu.Lock()
	defer s.mu.Unlock()
	switch {
	case err == nil:
		t.State, t.Message, t.Clip, t.Warning, t.Progress = "done", "Clip ready.", &clip, warning, 1
	case errors.Is(ctx.Err(), context.Canceled):
		t.State, t.Message = "canceled", "Background rendering stopped."
	case errors.Is(ctx.Err(), context.DeadlineExceeded):
		t.State, t.Message = "error", "Background rendering timed out."
	default:
		t.State, t.Message = "error", err.Error()
	}
}

func (v clipVault) prepareAutoCut(ctx context.Context, c Settings, a autoCut, req DolphinRequest, update func(string, float64)) (vaultClip, string, error) {
	var empty vaultClip
	frames := req.EndFrame - req.StartFrame + 1
	req.OnFrame = func(frame int) {
		f := float64(frame-req.StartFrame+1) / float64(frames)
		update("Rendering gameplay…", .03+.68*f)
	}
	report := func(msg string) { update(msg, 0) }
	// Only reuse an existing, verified recording. A cache miss must always
	// keep Finder on its bounded range, never create a new full match.
	if rec, first, ok := trySavedCut(ctx, c, req, a, report); ok {
		update("Saving the prepared range…", .98)
		clip, err := v.saveReusedAutoCut(ctx, a, req.Replay, rec, first)
		return clip, rec.Warning, err
	}
	if err := ctx.Err(); err != nil {
		return empty, "", err
	}
	dr, err := runDolphin(ctx, req, report)
	if err != nil {
		return empty, "", err
	}
	update("Encoding background clip…", .72)
	mr := MediaRequest{FFmpeg: c.FFmpeg, WorkDir: req.WorkDir, Audio: dr.Audio, Videos: dr.Videos, Output: filepath.Join(req.WorkDir, "cut.mp4"),
		StartFrame: dr.TrimStart, EndFrame: dr.TrimEnd, Height: req.Height, OnFrame: func(n int) {
			update(fmt.Sprintf("Encoding background clip · %d frames", min(n, frames)), .72+.24*float64(n)/float64(frames))
		}}
	mr.setPlaybackClock(req, dr)
	rec, err := processCapture(ctx, mr, report)
	if err != nil {
		return empty, "", err
	}
	if rec.Frames > frames || req.StartFrame+rec.Frames-1 < min(a.End, a.Last-3) {
		return empty, "", errors.New("Dolphin did not return the selected clip range.")
	}
	update("Saving to Shared clips…", .98)
	clip, err := v.saveAutoCut(ctx, a, req.Replay, rec, req.StartFrame)
	return clip, rec.Warning, err
}
