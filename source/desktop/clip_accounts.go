package main

import (
	"encoding/json"
	"errors"
	"io"
	"net/http"
	"os"
	"strings"
)

// An older cut can outlive its replay library entry. Return only the
// Slippi start event prefix of its saved .slp so the same client reader
// can resolve the original port. Neither the clip nor the catalog changes.
func (v clipVault) replayHeaders(w http.ResponseWriter, r *http.Request) (map[string][]byte, error) {
	var keys []string
	body, err := io.ReadAll(http.MaxBytesReader(w, r.Body, 8192))
	if err != nil || json.Unmarshal(body, &keys) != nil || len(keys) > 64 {
		return nil, errors.New("Choose up to 64 replay headers.")
	}
	out := make(map[string][]byte, len(keys))
	for _, k := range keys {
		if !strings.HasPrefix(k, "replay-") || !vaultKey.MatchString(k) {
			return nil, errors.New("Invalid replay source.")
		}
		if _, ok := out[k]; ok {
			continue
		}
		path := v.path("assets", k)
		info, err := os.Lstat(path)
		if err != nil || !info.Mode().IsRegular() {
			continue
		}
		f, err := os.Open(path)
		if err != nil {
			continue
		}
		b, err := io.ReadAll(io.LimitReader(f, 2048))
		f.Close()
		if err == nil && len(b) >= 25 && b[0] == 123 && b[15] == 53 {
			out[k] = b
		}
	}
	return out, nil
}
