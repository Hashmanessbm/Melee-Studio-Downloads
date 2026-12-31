package main

import (
	"context"
	"crypto/sha256"
	"encoding/hex"
	"encoding/json"
	"fmt"
	"io"
	"os"
	"path/filepath"
	"regexp"
	"strings"
)

// Only reference successful manual captures. Keep at most 256 tiny receipts
// per Sources folder. A slot collision forgets a hint, never the recording.
type manualCut string

type cutReceipt struct {
	Key           manualCut
	Stamp, SHA256 string
	Size          int64
}

func manualCutDir(c Settings) string {
	return filepath.Join(c.Output, "Sources", ".studio-cuts")
}

func manualCutCache(ctx context.Context, c Settings, req DolphinRequest) manualCut {
	// Test captures omit MatchLast. Full matches have a different playback
	// clock, and background Finder has its own ownership and padding rules.
	if req.PlayOnly || req.Preview || req.MatchLast <= 0 || req.MatchLast > 3000000 ||
		req.StartFrame < autoFirst || req.StartFrame > req.EndFrame || req.EndFrame > req.MatchLast ||
		(req.StartFrame == autoFirst && req.EndFrame == req.MatchLast) || ctx.Err() != nil {
		return ""
	}
	p := performanceOptions(ctx)
	if p.Legacy {
		return ""
	}
	base, err := makeCache(ctx, filepath.Join(c.Output, "Sources"), req, c.FFmpeg)
	if err != nil {
		return ""
	}
	// Skip pre-correction cuts even when their MP4 timing and checksum
	// still match. Leave the old recordings and saved clips untouched.
	key := fmt.Sprintf("manual-cut-v3 %s %d %d %s", base.Key, req.MatchLast, req.captureLead(), p.Profile)
	return manualCut(fmt.Sprintf("%x", sha256.Sum256([]byte(key))))
}

func (m manualCut) slot() string { return string(m[:2]) + ".json" }

// Never take a filename from disk. Only the generated stamp varies for a
// given frame range. Derive the rest from the request and current settings.
var captureStamp = regexp.MustCompile(`^[0-9]{8}_[0-9]{6}_[0-9a-f]{6}$`)

func manualSuffix(req DolphinRequest) string {
	return fmt.Sprintf("_F%d-F%d.mp4", req.StartFrame, req.EndFrame)
}

func completeManualCut(rec MediaResult, req DolphinRequest) bool {
	return rec.Warning == "" && rec.Height == req.Height && rec.Frames == req.EndFrame-req.StartFrame+1 &&
		validCaptureAudio(rec) && alignedSavedFrames(rec, rec.Frames)
}

// Sources is editable. Check the open handle throughout the bounded hash,
// re-read the MP4 timing, and refuse a replacement at the same pathname.
func verifyManualCut(ctx context.Context, path string, req DolphinRequest, receipt *cutReceipt) (MediaResult, bool) {
	var empty MediaResult
	src := streamSource{path: path}
	f, err := src.open()
	if err != nil {
		return empty, false
	}
	defer f.Close()
	size := src.info.Size()
	if size > vaultVideoLimit || (receipt.Size != 0 && size != receipt.Size) {
		return empty, false
	}
	h := sha256.New()
	if _, err = io.CopyBuffer(h, &streamReader{ctx: ctx, f: f, src: src}, make([]byte, 256<<10)); err != nil {
		return empty, false
	}
	digest := hex.EncodeToString(h.Sum(nil))
	if receipt.SHA256 != "" && receipt.SHA256 != digest {
		return empty, false
	}
	rec, err := captureInfo(path)
	if err != nil || !completeManualCut(rec, req) || ctx.Err() != nil {
		return empty, false
	}
	check, err := src.open()
	if err != nil {
		return empty, false
	}
	check.Close()
	receipt.Size, receipt.SHA256 = size, digest
	rec.Output, rec.Digest = path, digest
	return rec, true
}

const cutReceiptLimit = 1024

func (m manualCut) lookup(ctx context.Context, c Settings, req DolphinRequest) (MediaResult, bool) {
	var empty MediaResult
	if m == "" || ctx.Err() != nil {
		return empty, false
	}
	dir := manualCutDir(c)
	index := filepath.Join(dir, m.slot())
	st, err := os.Lstat(index)
	if err != nil || !st.Mode().IsRegular() || st.Size() > cutReceiptLimit {
		return empty, false
	}
	f, err := os.Open(index)
	if err != nil {
		return empty, false
	}
	b, err := io.ReadAll(io.LimitReader(f, cutReceiptLimit+1))
	f.Close()
	var r cutReceipt
	if err != nil || len(b) > cutReceiptLimit || json.Unmarshal(b, &r) != nil || r.Key != m ||
		r.Size <= 0 || r.Size > vaultVideoLimit || len(r.SHA256) != 64 || !captureStamp.MatchString(r.Stamp) {
		return empty, false
	}
	path := filepath.Join(filepath.Dir(dir), "Capture_"+r.Stamp+manualSuffix(req))
	rec, ok := verifyManualCut(ctx, path, req, &r)
	if !ok || m != manualCutCache(ctx, c, req) {
		return empty, false
	}
	return rec, true
}

func (m manualCut) remember(ctx context.Context, c Settings, req DolphinRequest, rec *MediaResult) {
	if m == "" || ctx.Err() != nil || !completeManualCut(*rec, req) {
		return
	}
	dir := manualCutDir(c)
	stamp := strings.TrimSuffix(strings.TrimPrefix(filepath.Base(rec.Output), "Capture_"), manualSuffix(req))
	if !captureStamp.MatchString(stamp) || rec.Output != filepath.Join(filepath.Dir(dir), "Capture_"+stamp+manualSuffix(req)) {
		return
	}
	// Preserve any digest from the original verification. A different
	// file at the published path must not acquire the same receipt.
	r := cutReceipt{Key: m, Stamp: stamp, SHA256: rec.Digest}
	if _, ok := verifyManualCut(ctx, rec.Output, req, &r); !ok || m != manualCutCache(ctx, c, req) {
		return
	}
	if os.MkdirAll(dir, 0700) != nil {
		return
	}
	if st, err := os.Lstat(dir); err != nil || !st.IsDir() {
		return
	}
	if b, err := json.Marshal(r); err == nil && ctx.Err() == nil {
		if savePerformance(dir, m.slot(), b) == nil {
			rec.Digest = r.SHA256
		}
	}
}
