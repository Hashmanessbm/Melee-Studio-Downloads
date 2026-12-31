package main

import (
	"context"
	"crypto/sha256"
	"encoding/hex"
	"encoding/json"
	"errors"
	"io"
	"net/http"
	"os"
	"path/filepath"
	"strings"
)

// Replay commits have already written, hashed and synced a fresh copy in
// the destination directory. Publish only those verified bytes. Renaming a
// staged file over an existing regular file repairs even same-size damage
// without deleting the old copy first or changing clip references.
func (a stagedAsset) publishVerifiedReplay(v clipVault) error {
	if !vaultKey.MatchString(a.key) || !strings.HasPrefix(a.key, "replay-") {
		return errStreamChanged
	}
	dst := v.path("assets", a.key)
	if fi, err := os.Lstat(dst); err == nil {
		if !fi.Mode().IsRegular() {
			return errors.New("The saved replay is not a regular file. Check the replay library folder.")
		}
	} else if !errors.Is(err, os.ErrNotExist) {
		return err
	}
	return os.Rename(a.path, dst)
}

// Hash outside the library lock. A replacement during verification is
// treated as needing a recheck rather than certifying the wrong file.
func verifyReplayCopy(ctx context.Context, v clipVault, id string, size int64, buf []byte) bool {
	name := "replay-" + id
	if !vaultKey.MatchString(name) || ctx.Err() != nil {
		return false
	}
	path := v.path("assets", name)
	info, err := os.Lstat(path)
	if err != nil || !info.Mode().IsRegular() || info.Size() < 1 || info.Size() > syncReplayLimit || (size > 0 && info.Size() != size) {
		return false
	}
	f, err := os.Open(path)
	if err != nil {
		return false
	}
	defer f.Close()
	if !sameSyncSource(f, info) {
		return false
	}
	h := sha256.New()
	n, err := io.CopyBuffer(h, syncReader{ctx, io.LimitReader(f, syncReplayLimit+1)}, buf)
	if err != nil || n != info.Size() || hex.EncodeToString(h.Sum(nil)) != id || !sameSyncSource(f, info) {
		return false
	}
	current, err := os.Lstat(path)
	return err == nil && os.SameFile(info, current)
}

type replayVerification struct {
	ID   string `json:"id"`
	Size int64  `json:"size"`
}

// The picker and the optional full verification share the same bounded
// check. An empty response array means every requested copy was intact.
func (s *server) verifyReplays(w http.ResponseWriter, r *http.Request) {
	var batch []replayVerification
	body, err := io.ReadAll(http.MaxBytesReader(w, r.Body, 8192))
	if err != nil || !filepath.IsAbs(s.prefs) || json.Unmarshal(body, &batch) != nil || len(batch) == 0 || len(batch) > syncBatchLimit {
		fail(w, errors.New("Invalid replay verification batch."))
		return
	}
	v := clipVault(filepath.Join(filepath.Dir(s.prefs), "Clips"))
	buf := make([]byte, 256<<10)
	bad := []string{}
	for _, item := range batch {
		if !vaultKey.MatchString("replay-"+item.ID) || item.Size < 0 || item.Size > syncReplayLimit {
			fail(w, errors.New("Invalid replay identifier or size."))
			return
		}
		if !verifyReplayCopy(r.Context(), v, item.ID, item.Size, buf) {
			bad = append(bad, item.ID)
		}
		if err := r.Context().Err(); err != nil {
			fail(w, err)
			return
		}
	}
	reply(w, bad)
}
