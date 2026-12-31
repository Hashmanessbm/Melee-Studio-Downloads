package main

import (
	"context"
	"encoding/hex"
	"encoding/json"
	"os"
	"path/filepath"
	"strings"
)

func (m matchCache) validName(s savedMatch) bool {
	if s.LegacyKey == "" {
		return strings.HasPrefix(s.Name, m.prefix())
	}
	if m.encoder == "" || len(s.LegacyKey) != 64 {
		return false
	}
	if _, e := hex.DecodeString(s.LegacyKey); e != nil {
		return false
	}
	return strings.HasPrefix(s.Name, "Match_"+s.LegacyKey[:20]+"_")
}

// v10 preview indexes do not contain paths to the playback tools. Rebuild
// the exact v10 key from known paths and previous encoder test records. Even
// for a removed installation, this includes the current encoder's sampled
// bytes, the old recorded size/time, the entire replay and playback inputs.
// A matching path alone never authorizes a cache hit.
func (m matchCache) findSaved(ctx context.Context, req DolphinRequest, ffmpeg string, migrate bool) (MediaResult, bool) {
	return m.findSavedThrough(ctx, req, ffmpeg, migrate, 0)
}

// A full playback needs both tracks through its last available frame. An
// earlier cut may still be usable when the DSP recording ended early. A
// zero end requests the whole match, including natural short endings.
func (m matchCache) findSavedThrough(ctx context.Context, req DolphinRequest, ffmpeg string, migrate bool, end int) (MediaResult, bool) {
	lookup := func(cache matchCache) (MediaResult, bool) {
		rec, ok := cache.lookup(ctx, req)
		if !ok {
			return MediaResult{}, false
		}
		through := end
		if through == 0 {
			through = rec.Frames
		}
		// A matching checksum verifies the stored file, including any
		// incorrect edit list it was originally encoded with.
		if ctx.Err() != nil || !alignedSavedFrames(rec, through) || rec.HasAudio && !validCaptureAudio(rec) {
			return MediaResult{}, false
		}
		return rec, true
	}
	if rec, ok := lookup(m); ok {
		return rec, true
	}
	var empty MediaResult
	if !migrate || m.encoder == "" || ctx.Err() != nil || performanceOptions(ctx).Superfast {
		return empty, false
	}
	indexDir := filepath.Dir(m.indexPath())
	if st, e := os.Lstat(indexDir); e != nil || !st.IsDir() {
		return empty, false
	}
	info, e := os.Stat(ffmpeg)
	if e != nil {
		return empty, false
	}
	seen := map[legacyEncoder]bool{}
	candidates := []legacyEncoder{}
	add := func(old legacyEncoder) {
		if old.size == info.Size() && !seen[old] && isStudioEncoder(old.path) && !strings.HasPrefix(filepath.ToSlash(old.path), "//") {
			seen[old] = true
			candidates = append(candidates, old)
		}
	}
	addFile := func(path string) {
		if !isStudioEncoder(path) || strings.HasPrefix(filepath.ToSlash(path), "//") {
			return
		}
		if st, err := os.Lstat(path); err == nil && st.Mode().IsRegular() {
			add(legacyEncoder{path, st.Size(), st.ModTime().UnixNano()})
		}
	}
	addFile(ffmpeg)
	if dir, _ := ctx.Value(performanceKey{}).(string); dir != "" {
		var paths Settings
		if b, err := os.ReadFile(filepath.Join(filepath.Dir(dir), "paths.json")); err == nil && json.Unmarshal(b, &paths) == nil {
			addFile(paths.FFmpeg)
		}
		for _, name := range []string{"balanced", "eco", "performance", "maximum", "classic"} {
			var record struct{ Key string }
			if b, err := os.ReadFile(filepath.Join(dir, name+".json")); err == nil && json.Unmarshal(b, &record) == nil {
				if old, ok := parseLegacyEncoder(record.Key); ok {
					add(old)
				}
			}
		}
	}
	for _, old := range candidates {
		if ctx.Err() != nil {
			return empty, false
		}
		v10, err := buildCache(ctx, m.Folder, req, ffmpeg, "", &old, false)
		if err != nil {
			return empty, false
		}
		if !regular(v10.indexPath()) {
			continue
		}
		if st, e := os.Lstat(old.path); e == nil {
			if !st.Mode().IsRegular() || bundledEncoderIdentity(ctx, old.path) != m.encoder {
				continue
			}
		} else if !os.IsNotExist(e) {
			continue
		}
		if rec, ok := lookup(v10); ok {
			// Keep the original v10 index and footage usable in both versions.
			// Write a small new alias only after checksum and stream verification.
			if _, e := os.Lstat(m.indexPath()); os.IsNotExist(e) {
				if st, err := os.Stat(rec.Output); err == nil {
					meta := savedMatch{Key: m.Key, Name: filepath.Base(rec.Output), Size: st.Size(), SHA256: rec.Digest, Warning: rec.Warning, LegacyKey: v10.Key}
					if b, err := json.Marshal(meta); err == nil {
						_ = savePerformance(indexDir, filepath.Base(m.indexPath()), b)
					}
				}
			}
			return rec, true
		}
	}
	return empty, false
}
