package main

import (
	"bytes"
	"encoding/json"
	"net/http/httptest"
	"os"
	"strings"
	"testing"
)

func TestReplayHeadersForSavedClips(t *testing.T) {
	v := clipVault(t.TempDir())
	if err := os.MkdirAll(v.path("assets"), 0700); err != nil {
		t.Fatal(err)
	}
	k := "replay-" + strings.Repeat("a", 64)
	payload := make([]byte, 3000)
	payload[0] = 123
	payload[15] = 53
	if err := os.WriteFile(v.path("assets", k), payload, 0600); err != nil {
		t.Fatal(err)
	}
	call := func(keys []string) (map[string][]byte, error) {
		data, _ := json.Marshal(keys)
		return v.replayHeaders(httptest.NewRecorder(), httptest.NewRequest("POST", "/api/vault/headers", bytes.NewReader(data)))
	}
	out, err := call([]string{k, k, "replay-" + strings.Repeat("b", 64)})
	if err != nil || len(out) != 1 || !bytes.Equal(out[k], payload[:2048]) {
		t.Fatalf("expected one short header, got %d, %v", len(out), err)
	}
	for _, keys := range [][]string{{"../" + k}, {"video-" + k[7:]}, make([]string, 65)} {
		if _, err := call(keys); err == nil {
			t.Errorf("accepted invalid header batch")
		}
	}
}
