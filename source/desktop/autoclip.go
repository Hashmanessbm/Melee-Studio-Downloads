package main

import (
	"context"
	"crypto/sha256"
	"encoding/hex"
	"errors"
	"fmt"
	"os"
	"path/filepath"
	"strings"
)

// Start, End and Last are inclusive Slippi frames. The saved source starts
// earlier than Start so an editor can move either trim handle immediately.
type autoCut struct {
	ReplayID, ReplayName, Name, Stage, Player, Opponent string
	Port, Start, End, Last                              int
}

type pickMarker struct {
	Key    string
	Frames int
}

func (a autoCut) key() string {
	return fmt.Sprintf("%s:%d:%d:%d", a.ReplayID, a.Port, a.Start, a.End)
}

// Derive an ordinary 40-hex-character vault ID from the *original* range.
// Naming, editing, or archiving a pick can never schedule that pick again.
// The prefix allows history queries to skip all manually created clips.
const autoPrefix = "ac06"

func autoRecordID(key string) string {
	sum := sha256.Sum256([]byte(key))
	return autoPrefix + hex.EncodeToString(sum[:18])
}

// Include soft-deleted records. Library clients still see live clips only.
func (v clipVault) autoHistory(ctx context.Context) ([]string, error) {
	rows, err := v.records(ctx, true)
	if err != nil {
		return nil, err
	}
	keys := make([]string, 0, len(rows))
	for _, row := range rows {
		keys = append(keys, row.AutoKey)
	}
	return keys, nil
}

func (v clipVault) findAutoCut(ctx context.Context, a autoCut) (vaultClip, bool, error) {
	lock, err := v.lock(ctx)
	if err != nil {
		return vaultClip{}, false, err
	}
	defer lock.Close()
	return v.readAutoCut(a.key())
}

// Caller holds library.lock.
func (v clipVault) readAutoCut(key string) (vaultClip, bool, error) {
	c, err := v.read(autoRecordID(key))
	if errors.Is(err, os.ErrNotExist) {
		return vaultClip{}, false, nil
	}
	if err != nil {
		return vaultClip{}, false, err
	}
	if c.AutoKey != key {
		return vaultClip{}, false, errVaultConflict
	}
	return c, true, nil
}

func (v clipVault) stagePickFile(ctx context.Context, kind, path, digest string, limit int64) (stagedAsset, error) {
	src := streamSource{path: path}
	f, err := src.open()
	if err != nil {
		return stagedAsset{}, err
	}
	defer f.Close()
	if src.info.Size() > limit {
		return stagedAsset{}, errors.New("The source exceeds the clip library size limit.")
	}
	return v.stageAsset(kind, &streamReader{ctx: ctx, f: f, src: src}, digest)
}

func (v clipVault) saveAutoCut(ctx context.Context, a autoCut, slp string, rec MediaResult, first int) (vaultClip, error) {
	return v.publishAutoCut(ctx, a, slp, rec, first, false)
}

func (v clipVault) saveReusedAutoCut(ctx context.Context, a autoCut, slp string, rec MediaResult, first int) (vaultClip, error) {
	return v.publishAutoCut(ctx, a, slp, rec, first, true)
}

func (v clipVault) publishAutoCut(ctx context.Context, a autoCut, slp string, rec MediaResult, first int, fromCache bool) (vaultClip, error) {
	wantFirst, wantLast, ok := backgroundWindow(a)
	validRange := first == wantFirst && rec.Frames <= wantLast-first+1
	if fromCache {
		validRange = reusableWindow(a, first, first+rec.Frames-1)
	}
	if !ok || !vaultKey.MatchString("replay-"+a.ReplayID) || a.Port < 0 || a.Port > 4 ||
		rec.Frames < 1 || !validRange {
		return vaultClip{}, errors.New("Invalid background clip range or source.")
	}
	// Dolphin sometimes omits a few frames at the natural end of a game.
	// Keep both handles on recorded frames and reject a truncated combo.
	last := first + rec.Frames - 1
	if last < a.Start || last < min(a.End, a.Last-3) {
		return vaultClip{}, errors.New("The recording did not match the requested highlight.")
	}
	if existing, ok, err := v.findAutoCut(ctx, a); ok || err != nil {
		return existing, err
	}
	name := strings.TrimSpace(a.Name)
	if name == "" {
		name = fmt.Sprintf("Highlight · F%d–%d", a.Start, a.End)
	}
	filename := a.ReplayName
	if !strings.EqualFold(filepath.Ext(filename), ".slp") || strings.ContainsAny(filename, "/\\\x00") {
		filename = "Match.slp"
	}

	// Stage the sources without holding the shared lock during disk I/O.
	replay, err := v.stagePickFile(ctx, "replay", slp, a.ReplayID, 160<<20)
	if err != nil {
		return vaultClip{}, err
	}
	defer os.Remove(replay.path)
	video, err := v.stagePickFile(ctx, "video", rec.Output, rec.Digest, vaultVideoLimit)
	if err != nil {
		return vaultClip{}, err
	}
	defer os.Remove(video.path)

	key := a.key()
	clip := vaultClip{
		ID: autoRecordID(key), AutoKey: key, AutoFrames: rec.Frames, Name: name, App: "Combo finder",
		From: int64(a.Start - first), To: int64(min(a.End, last) - first),
		Offset: float64(first-autoFirst) / 60, Speed: 1, View: "dolphin", Camera: "fixed",
		Port: a.Port, Stage: a.Stage, Player: a.Player, Opponent: a.Opponent,
		Replay: &vaultAsset{Key: replay.key, Name: filename, Type: "application/octet-stream"},
		Video:  &vaultAsset{Key: video.key, Name: fmt.Sprintf("Highlight_F%d-F%d.mp4", first, last), Type: "video/mp4"},
		// The MP4 already contains game audio. A separate generated audio
		// file would cause the editor to override that track.
		Segment: true,
	}
	lock, err := v.lock(ctx)
	if err != nil {
		return vaultClip{}, err
	}
	defer lock.Close()
	// Another process could have finished the same pick while we copied.
	if existing, ok, err := v.readAutoCut(key); ok || err != nil {
		return existing, err
	}

	committed := false
	var added []string
	defer func() {
		if !committed {
			for _, path := range added {
				_ = os.Remove(path)
			}
		}
	}()
	for _, src := range []stagedAsset{replay, video} {
		created, e := src.publish(v)
		if e != nil {
			return vaultClip{}, e
		}
		if created {
			added = append(added, v.path("assets", src.key))
		}
	}
	if err = v.validate(&clip); err != nil {
		return vaultClip{}, err
	}
	// The small sidecar restores the identity if v4 or v5 later rewrites
	// this document without copying the new autoKey field.
	marker := clip.ID + ".pick"
	if err = v.writeRecord(marker, pickMarker{key, rec.Frames}); err != nil {
		return vaultClip{}, err
	}
	added = append(added, v.path("records", marker))
	if err = ctx.Err(); err != nil {
		return vaultClip{}, err
	}
	saved, err := v.writeClip(clip)
	committed = err == nil
	return saved, err
}
