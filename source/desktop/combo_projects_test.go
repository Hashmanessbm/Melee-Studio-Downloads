package main

import (
	"encoding/json"
	"os"
	"path/filepath"
	"reflect"
	"testing"
	"time"
)

type comboRequestTest struct {
	Op string `json:"op"`
	comboProject
}

func TestComboProjectAcrossWindows(t *testing.T) {
	root := t.TempDir()
	a, b := newVaultServer(root), newVaultServer(root)
	v := clipVault(filepath.Join(filepath.Dir(a.prefs), "Clips"))
	var video, song, replay vaultAsset
	vaultRequest(t, a, "upload?kind=video", "fixture", &video)
	vaultRequest(t, a, "upload?kind=audio", "rhythm", &song)
	vaultRequest(t, a, "upload?kind=replay", "game", &replay)
	video.Name, song.Name, replay.Name = "source.webm", "song.mp3", "game.slp"
	edit := json.RawMessage(`{"from":2,"to":3.5,"comboFX":{"titles":[{"text":"Shine!"}]}}`)
	doc := comboProject{
		Version: 1, comboHeader: comboHeader{Name: "Two shots 🏆", Duration: 3.5}, Song: &song,
		Cuts:     []comboCut{{Video: &video, Replay: &replay, Edit: edit}, {Video: &video, Edit: edit}},
		Settings: json.RawMessage(`{"markers":[{"time":2,"label":"end"}],"position":1.25}`),
	}
	var first, copyDoc comboHeader
	vaultRequest(t, a, "projects", comboRequestTest{"save", doc}, &first)
	if !vaultID.MatchString(first.ID) || first.Revision != 1 || first.Updated == 0 || first.Count != 2 {
		t.Fatal("bad header", first)
	}
	var opened struct {
		Project comboProject
		Missing []vaultAsset
	}
	vaultRequest(t, b, "projects", comboRequestTest{"open", comboProject{comboHeader: first}}, &opened)
	doc.comboHeader = first
	if len(opened.Missing) != 0 || !reflect.DeepEqual(opened.Project, doc) {
		t.Fatal("project did not survive restart", opened)
	}
	older := comboRequestTest{"delete", doc}
	doc.Name = "Revised"
	vaultRequest(t, b, "projects", comboRequestTest{"save", doc}, &doc.comboHeader)
	if doc.Revision != 2 {
		t.Fatalf("missing revision %v", doc)
	}
	for _, op := range []string{"save", "delete"} {
		older.Op = op
		body, _ := json.Marshal(older)
		if got := vaultPost(a, "projects", body); got.Code != 409 {
			t.Fatal("missing conflict", got.Code, got.Body)
		}
	}
	doc.ID, doc.Revision = " ", 0
	body, _ := json.Marshal(comboRequestTest{"save", doc})
	if got := vaultPost(a, "projects", body); got.Code == 200 {
		t.Fatal("invalid ID accepted")
	}
	doc.ID = ""
	vaultRequest(t, a, "projects", comboRequestTest{"save", doc}, &copyDoc)
	if first.ID == copyDoc.ID || copyDoc.Revision != 1 {
		t.Fatal("save as reused ID", copyDoc)
	}
	var list struct {
		Rows       []comboHeader
		Unreadable int
	}
	vaultRequest(t, b, "projects", map[string]string{"op": "list"}, &list)
	if len(list.Rows) != 2 || list.Unreadable != 0 {
		t.Fatal("missing projects", list)
	}
	var ok bool
	vaultRequest(t, a, "projects", comboRequestTest{"delete", comboProject{comboHeader: copyDoc}}, &ok)
	vaultRequest(t, b, "projects", map[string]string{"op": "list"}, &list)
	if !ok || len(list.Rows) != 1 || list.Rows[0].ID != first.ID {
		t.Fatal("incorrect delete", list)
	}
	files, err := dirEntries(v.path("assets"))
	if err != nil || len(files) != 3 {
		t.Fatal("expected one copy of each source", files, err)
	}
	if err = os.Remove(v.path("assets", song.Key)); err != nil {
		t.Fatal(err)
	}
	vaultRequest(t, b, "projects", comboRequestTest{"open", comboProject{comboHeader: first}}, &opened)
	if len(opened.Missing) != 1 || opened.Missing[0].Key != song.Key {
		t.Fatal("missing source was not surfaced", opened)
	}
	restore := "projects?restore=" + song.Key
	if got := vaultPost(b, restore, []byte("wrong")); got.Code == 200 {
		t.Fatal("relinked wrong song")
	}
	if _, err = os.Stat(v.path("assets", song.Key)); !os.IsNotExist(err) {
		t.Fatal("wrong file was kept")
	}
	vaultRequest(t, b, restore, "rhythm", &ok)
	vaultRequest(t, a, "projects", comboRequestTest{"open", comboProject{comboHeader: first}}, &opened)
	if len(opened.Missing) != 0 {
		t.Fatal("failed to relink", opened)
	}
}

func TestComboProjectMediaRetention(t *testing.T) {
	server := newVaultServer(t.TempDir())
	v := clipVault(filepath.Join(filepath.Dir(server.prefs), "Clips"))
	var video, replay vaultAsset
	vaultRequest(t, server, "upload?kind=video", "footage", &video)
	vaultRequest(t, server, "upload?kind=replay", "match", &replay)
	video.Name, replay.Name = "footage.mp4", "match.slp"
	var row vaultClip
	vaultRequest(t, server, "put", vaultClip{Name: "archived", Video: &video, Speed: 1}, &row)
	var ok bool
	vaultRequest(t, server, "delete", row, &ok)
	if err := os.MkdirAll(v.path("replays"), 0700); err != nil {
		t.Fatal(err)
	}
	if err := os.WriteFile(v.path("replays", replay.Key+".json"), []byte("{}"), 0600); err != nil {
		t.Fatal(err)
	}
	empty := json.RawMessage("{}")
	doc := comboProject{Version: 1, comboHeader: comboHeader{Name: "project"}, Settings: empty,
		Cuts: []comboCut{{Video: &video, Replay: &replay, Edit: empty}}}
	var saved comboHeader
	vaultRequest(t, server, "projects", comboRequestTest{"save", doc}, &saved)
	if err := v.clearReplays(); err != nil {
		t.Fatal(err)
	}
	future := time.Now().Add(48 * time.Hour)
	report, err := v.storage("", future, true)
	if err != nil || report.Video != 7 || report.Replay != 5 || report.Files != 0 {
		t.Fatal("project media not protected", report, err)
	}
	if err = os.WriteFile(v.path("projects", randomID()+".json"), []byte("{"), 0600); err != nil {
		t.Fatal(err)
	}
	if _, err = v.storage("", future, true); err == nil {
		t.Fatal("purge accepted damaged metadata")
	}
	var list struct {
		Rows       []comboHeader
		Unreadable int
	}
	vaultRequest(t, server, "projects", map[string]string{"op": "list"}, &list)
	if len(list.Rows) != 1 || list.Unreadable != 1 {
		t.Fatal("healthy projects were hidden", list)
	}
	for _, name := range []string{"../unsafe.mp4", "C:\\invalid.mp4", ""} {
		video.Name = name
		body, _ := json.Marshal(comboRequestTest{"save", doc})
		if got := vaultPost(server, "projects", body); got.Code == 200 {
			t.Fatal("invalid source accepted", name)
		}
	}
}
