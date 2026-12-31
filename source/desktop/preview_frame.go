package main

import (
	"crypto/sha256"
	"encoding/hex"
	"net/http"
)

// Called only for the active job behind the same local POST, session and
// origin checks as /api/job. A slow viewer may skip images without queuing.
func (j captureJob) servePicture(w http.ResponseWriter, r *http.Request) {
	w.Header().Set("Cache-Control", "no-store")
	if !j.preview || j.State != "running" || j.live == nil {
		w.WriteHeader(http.StatusNoContent)
		return
	}
	picture := j.live.latest()
	if len(picture) == 0 {
		w.WriteHeader(http.StatusNoContent)
		return
	}
	sum := sha256.Sum256(picture)
	tag := hex.EncodeToString(sum[:])
	if r.Header.Get("X-Studio-Frame") == tag {
		w.WriteHeader(http.StatusNoContent)
		return
	}
	w.Header().Set("X-Studio-Frame", tag)
	w.Header().Set("Content-Type", "image/jpeg")
	_, _ = w.Write(picture)
}
