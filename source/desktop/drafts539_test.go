package main

import (
	"bytes"
	"encoding/json"
	"testing"
)

func TestEditorDraftIsolationAndRecovery(t *testing.T) {
	root := t.TempDir()
	a, b := newVaultServer(root), newVaultServer(root)
	id, other := randomID(), randomID()
	path := func(op, key string) string { return "drafts?mode=ghost&op=" + op + "&id=" + key }
	first := `{"version":1,"mode":"ghost","items":[{"name":"first","replayPort":2,"from":355,"to":594}]}`
	second := `{"version":1,"mode":"ghost","items":[{"name":"second","replayPort":1,"from":120,"to":120}]}`
	var ok bool
	vaultRequest(t, a, path("put", id), first, &ok)
	vaultRequest(t, b, path("put", other), second, &ok)
	var summaries []draftSummary
	vaultRequest(t, b, path("list", ""), nil, &summaries)
	if len(summaries) != 2 {
		t.Fatal("Lost one of two editor sessions")
	}
	vaultRequest(t, b, "drafts?mode=montage&op=list", nil, &summaries)
	if len(summaries) != 0 {
		t.Fatal("Draft leaked to another tool")
	}
	for _, bad := range []string{`{"version":1}`, `{"version":1,"mode":"ghost","items":[]}`, `{"version":1,"mode":"clipper","items":[{}]}`, "{broken"} {
		if vaultPost(a, path("put", id), []byte(bad)).Code == 200 {
			t.Fatal("invalid draft accepted")
		}
	}
	if vaultPost(a, path("put", id), bytes.Repeat([]byte("a"), draftMaxSize+1)).Code != 413 {
		t.Fatal("expected a draft size limit")
	}
	if vaultPost(a, path("remove", "../bad"), nil).Code == 200 {
		t.Fatal("invalid draft id accepted")
	}
	var old json.RawMessage
	vaultRequest(t, newVaultServer(root), path("get", id), nil, &old)
	if string(old) != first {
		t.Fatalf("draft changed after invalid save: %s", old)
	}
	vaultRequest(t, a, path("remove", id), nil, &ok)
	if vaultPost(b, path("get", id), nil).Code != 404 {
		t.Fatal("removed draft survived")
	}
	vaultRequest(t, a, path("get", other), nil, &old)
	if string(old) != second {
		t.Fatal("another draft was modified")
	}
}
