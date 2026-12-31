package main

import (
	"context"
	"encoding/json"
	"os"
	"path/filepath"
	"testing"
	"time"
)

func TestLibrary9Retention(t *testing.T) {
	s := newVaultServer(t.TempDir())
	v := clipVault(filepath.Join(filepath.Dir(s.prefs), "Clips"))
	var video, replay, audio vaultAsset
	vaultRequest(t, s, "upload?kind=video", "picture", &video)
	vaultRequest(t, s, "upload?kind=audio", "sound", &audio)
	vaultRequest(t, s, "upload?kind=replay", "replay", &replay)
	video.Name, audio.Name, replay.Name = "v.mp4", "s.wav", "g.slp"
	c := vaultClip{Name: "First", App: "Ghost Inputs", Video: &video, Audio: &audio, Replay: &replay, Port: 1, To: 30, Speed: 1, Look: json.RawMessage(`{"frameFormat":"9:16"}`)}
	var a, b vaultClip
	vaultRequest(t, s, "put", c, &a)
	c.Name = "Second"
	c.Audio = nil
	c.Replay = nil
	c.Look = nil
	vaultRequest(t, s, "put", c, &b)
	var ok bool
	vaultRequest(t, s, "delete", a, &ok)
	var r storageReport
	vaultRequest(t, s, "workspace", storageAction{Op: "purge"}, &r)
	if len(r.Archived) != 1 || r.Clips != 1 || r.Files != 0 || r.Used != 12 || r.Replay != 6 {
		t.Fatalf("recent media %#v", r)
	}
	vaultRequest(t, s, "workspace", storageAction{Op: "restore", ID: a.ID, Revision: r.Archived[0].Revision}, &r)
	restored, err := v.read(a.ID)
	if err != nil || r.Clips != 2 || restored.Deleted || string(restored.Look) != string(a.Look) {
		t.Fatal("lost saved cut", restored, err)
	}
	vaultRequest(t, s, "delete", restored, &ok)
	then := time.Now().Add(48 * time.Hour)
	before, err := v.storage("", then, false)
	if err != nil || before.Files != 1 || before.Available != 5 {
		t.Fatal("Incorrect cleanup preview", before, err)
	}
	bad := v.path("records", randomID()+".json")
	if err = os.WriteFile(bad, []byte("{"), 0600); err != nil {
		t.Fatal(err)
	}
	if _, err = v.storage("", then, true); err == nil {
		t.Fatal("purge accepted damaged metadata")
	}
	if err = os.Remove(bad); err != nil {
		t.Fatal(err)
	}
	if _, err = os.Stat(v.path("assets", audio.Key)); err != nil {
		t.Fatal(err)
	}
	after, err := v.storage("", then, true)
	if err != nil || after.Files != 0 || after.Audio != 0 || after.Video != 7 || after.Replay != 6 || after.Clips != 1 || len(after.Archived) != 0 {
		t.Fatal("cleanup touched protected bytes or kept dead clips", after, err)
	}
}
func TestLibrary9Preferences(t *testing.T) {
	s := newVaultServer(t.TempDir())
	v := clipVault(filepath.Join(filepath.Dir(s.prefs), "Clips"))
	var asset vaultAsset
	vaultRequest(t, s, "upload?kind=video", "stub", &asset)
	x := "Fox"
	if _, err := v.savePref(storageAction{Key: "bad", Value: &x}); err == nil {
		t.Fatal("invalid preference was accepted")
	}
	if _, err := v.savePref(storageAction{Key: "studio.fighters.8.key", Value: &x}); err != nil {
		t.Fatal(err)
	}
	if _, err := v.savePref(storageAction{Op: "budget", Budget: 1}); err != nil {
		t.Fatal(err)
	}
	p, err := v.workspace()
	if err != nil || p.Values["studio.fighters.8.key"] != x || p.Budget != 1 || p.Revision == "" {
		t.Fatal(p, err)
	}
	ctx := context.Background()
	if v.budgetReached(ctx) {
		t.Fatal("limit too early")
	}
	if err = os.Truncate(v.path("assets", asset.Key), 1<<30); err != nil {
		t.Fatal(err)
	}
	if !v.budgetReached(ctx) {
		t.Fatal("limit ignored")
	}
	if _, err := v.savePref(storageAction{Op: "budget", Budget: 0}); err != nil || v.budgetReached(ctx) {
		t.Fatal("could not resume", err)
	}
}
