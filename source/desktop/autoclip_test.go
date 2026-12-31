package main

import (
	"context"
	"crypto/sha256"
	"fmt"
	"os"
	"path/filepath"
	"slices"
	"strings"
	"testing"
)

func pickFixture(t *testing.T) (clipVault, autoCut, string, MediaResult) {
	t.Helper()
	root := t.TempDir()
	v := clipVault(filepath.Join(root, "Melee Studio", "Clips"))
	path := filepath.Join(root, "match.slp")
	rec := MediaResult{Frames: 361, Output: filepath.Join(root, "cut.mp4"), HasAudio: true}
	for file, data := range map[string]string{path: "replay", rec.Output: "video"} {
		if err := os.WriteFile(file, []byte(data), 0600); err != nil {
			t.Fatal(err)
		}
	}
	a := autoCut{ReplayID: fmt.Sprintf("%x", sha256.Sum256([]byte("replay"))), ReplayName: "game.slp",
		Name: "Edgeguard", Player: "P1", Opponent: "P2", Stage: "Battlefield", Port: 1, Start: 400, End: 520, Last: 1200}
	return v, a, path, rec
}

func TestAutoClipPaddedSource(t *testing.T) {
	v, a, source, video := pickFixture(t)
	ctx := context.Background()
	c, err := v.saveAutoCut(ctx, a, source, video, 280)
	if err != nil {
		t.Fatal(err)
	}
	if c.Name != a.Name || c.Player != a.Player || c.Opponent != a.Opponent || c.Port != 1 || c.View != "dolphin" ||
		c.Camera != "fixed" || !c.Segment || c.Generated || c.Audio != nil || c.AutoFrames != 361 || c.AutoKey != a.ReplayID+":1:400:520" ||
		c.From != 120 || c.To != 240 || c.Offset != 403.0/60 || c.Speed != 1 || c.Video == nil || c.Replay == nil || c.Replay.Key != "replay-"+a.ReplayID {
		t.Fatalf("wrong saved range or player %+v", c)
	}
	// Simulate background work cleanup. A second app must still be able to
	// open the recording and replay, even after clearing replay retention.
	for _, path := range []string{source, video.Output} {
		if err := os.Remove(path); err != nil {
			t.Fatal(err)
		}
	}
	if err := v.putReplay(replayEntry{Raw: []byte(fmt.Sprintf(`{"id":"%s"}`, a.ReplayID)), Source: *c.Replay}); err != nil {
		t.Fatal(err)
	}
	if err := v.clearReplays(); err != nil {
		t.Fatal(err)
	}
	other := newVaultServer(filepath.Dir(source))
	var rows []vaultClip
	vaultRequest(t, other, "list", nil, &rows)
	if len(rows) != 1 || rows[0].ID != c.ID || rows[0].AutoFrames != 361 {
		t.Fatalf("unexpected library %+v", rows)
	}
	for key, want := range map[string]string{c.Replay.Key: "replay", c.Video.Key: "video"} {
		w := vaultPost(other, "asset?key="+key, nil)
		if w.Code != 200 || w.Body.String() != want {
			t.Fatalf("saved source %s returned %q", key, w.Body)
		}
	}
	c.From, c.To, c.Name = 15, 322, "Adjusted"
	c.AutoKey, c.AutoFrames = "forged", 1
	vaultRequest(t, other, "put", c, &c)
	if c.AutoKey != a.key() || c.AutoFrames != 361 || c.Revision != 2 {
		t.Fatalf("lost pick on update %+v", c)
	}
	// Old app versions discard fields introduced after v5.
	c.AutoKey, c.AutoFrames = "", 0
	if err = v.writeRecord(c.ID+".json", c); err != nil {
		t.Fatal(err)
	}
	c, found, err := v.findAutoCut(ctx, a)
	if err != nil || !found || c.Name != "Adjusted" || c.AutoKey != a.key() || c.AutoFrames != 361 || c.From != 15 || c.To != 322 {
		t.Fatalf("older client lost pick %+v %v", c, err)
	}
	var deleted bool
	vaultRequest(t, other, "delete", c, &deleted)
	again, err := v.saveAutoCut(ctx, a, source, video, 280)
	if err != nil || !deleted || !again.Deleted || again.ID != c.ID || again.Revision != 3 {
		t.Fatalf("deleted pick revived %+v %v", again, err)
	}
	history, err := v.autoHistory(ctx)
	if err != nil || !slices.Equal(history, []string{a.key()}) {
		t.Fatalf("history %v %v", history, err)
	}
	c.ID, c.Revision = "", 0
	var manual vaultClip
	vaultRequest(t, other, "put", c, &manual)
	if manual.AutoKey != "" || manual.AutoFrames != 0 {
		t.Fatal("a manual cut inherited the automatic identity")
	}
}

func TestAutoClipMatchEdges(t *testing.T) {
	v, a, source, video := pickFixture(t)
	ctx := context.Background()
	a.Port, a.Start, a.End = 0, -123, 0
	video.Frames = 244
	c, err := v.saveAutoCut(ctx, a, source, video, -123)
	if err != nil || c.From != 0 || c.To != 123 || c.Offset != 0 || c.AutoFrames != 244 {
		t.Fatalf("bad opening range %+v %v", c, err)
	}
	a.Port, a.Start, a.End = 4, 1100, 1200
	video.Frames = 218
	c, err = v.saveAutoCut(ctx, a, source, video, 980)
	if err != nil || c.From != 120 || c.To != 217 || c.Offset != 1103.0/60 || c.AutoFrames != 218 {
		t.Fatalf("bad ending range %+v %v", c, err)
	}
	for _, video.Frames = range []int{217, 222} {
		if _, err = v.saveAutoCut(ctx, a, source, video, 980); err == nil {
			t.Fatalf("accepted %d frames", video.Frames)
		}
	}
}

func TestAutoClipConcurrentSaves(t *testing.T) {
	v, a, source, video := pickFixture(t)
	ctx := context.Background()
	const count = 8
	done := make(chan error, count)
	for i := 0; i < count; i++ {
		go func() {
			c, err := v.saveAutoCut(ctx, a, source, video, 280)
			if err == nil && (c.ID != autoRecordID(a.key()) || c.Revision != 1) {
				err = fmt.Errorf("duplicate or revised pick %+v", c)
			}
			done <- err
		}()
	}
	for n := 0; n < count; n++ {
		if err := <-done; err != nil {
			t.Fatal(err)
		}
	}
	if rows, err := v.list(ctx); err != nil || len(rows) != 1 {
		t.Fatalf("one clip expected %v %v", rows, err)
	}
	a.Port = 2
	if _, err := v.saveAutoCut(ctx, a, source, video, 280); err != nil {
		t.Fatal(err)
	}
	if keys, err := v.autoHistory(ctx); err != nil || len(keys) != 2 {
		t.Fatalf("different perspectives %v %v", keys, err)
	}
	if assets, err := os.ReadDir(v.path("assets")); err != nil || len(assets) != 2 {
		t.Fatalf("duplicate assets %v %v", assets, err)
	}
}

func TestAutoClipRollback(t *testing.T) {
	v, a, source, video := pickFixture(t)
	ctx, cancel := context.WithCancel(context.Background())
	cancel()
	if _, err := v.saveAutoCut(ctx, a, source, video, 280); err == nil {
		t.Fatal("canceled job published")
	}
	ctx = context.Background()
	mismatch := a
	mismatch.ReplayID = strings.Repeat("0", 64)
	if _, err := v.saveAutoCut(ctx, mismatch, source, video, 280); err == nil {
		t.Fatal("mismatched replay accepted")
	}
	key, err := v.storeAsset(ctx, "replay", strings.NewReader("replay"), "")
	if err != nil {
		t.Fatal(err)
	}
	// Force a failure after asset publication but before the document commits.
	if err = os.MkdirAll(v.path("records", autoRecordID(a.key())+".pick"), 0700); err != nil {
		t.Fatal(err)
	}
	if _, err = v.saveAutoCut(ctx, a, source, video, 280); err == nil {
		t.Fatal("pick published without durable marker")
	}
	if files, err := os.ReadDir(v.path("assets")); err != nil || len(files) != 1 || files[0].Name() != key {
		t.Fatalf("leftover or missing asset %v %v", files, err)
	}
	if keys, err := v.autoHistory(ctx); err != nil || len(keys) != 0 {
		t.Fatalf("failed pick blocked retry %v %v", keys, err)
	}
}
