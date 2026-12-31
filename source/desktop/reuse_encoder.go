package main

import (
	"context"
	"fmt"
	"os"
	"path/filepath"
	"strconv"
	"strings"
	"sync"
)

// A verified copy of the same bundled encoder can move with Studio. External
// encoders retain their existing path, timestamp and sample-based cache keys.
func isStudioEncoder(path string) bool {
	const suffix = "Support Files/tools/ffmpeg.exe"
	return filepath.IsAbs(path) && strings.HasSuffix(strings.ToLower(filepath.ToSlash(filepath.Clean(path))), "/"+strings.ToLower(suffix))
}

// Hash the encoder once per executable file, not on each UI status poll.
var bundledIdentities struct {
	sync.Mutex
	items map[string]encoderIdentity
}

type encoderIdentity struct {
	info os.FileInfo
	sum  string
}

func bundledEncoderIdentity(ctx context.Context, path string) string {
	if !isStudioEncoder(path) || ctx.Err() != nil {
		return ""
	}
	info, e := os.Lstat(path)
	if e != nil || !info.Mode().IsRegular() || info.Size() <= 0 || info.Size() > 512<<20 {
		return ""
	}
	bundledIdentities.Lock()
	defer bundledIdentities.Unlock()
	if ctx.Err() != nil {
		return ""
	}
	prior := bundledIdentities.items[path]
	same := func(other os.FileInfo) bool {
		return other != nil && os.SameFile(info, other) && info.ModTime() == other.ModTime() && info.Size() == other.Size()
	}
	if same(prior.info) {
		return prior.sum
	}
	sum, n, err := previewChecksum(ctx, path)
	if err != nil || n != info.Size() {
		return ""
	}
	if now, e := os.Lstat(path); e != nil || !same(now) {
		return ""
	}
	if len(bundledIdentities.items) >= 32 || bundledIdentities.items == nil {
		bundledIdentities.items = make(map[string]encoderIdentity)
	}
	bundledIdentities.items[path] = encoderIdentity{info, sum}
	return sum
}

type legacyEncoder struct {
	path        string
	size, nanos int64
}

func parseLegacyEncoder(key string) (legacyEncoder, bool) {
	parts := strings.Split(key, "|")
	if len(parts) != 7 || parts[0] != "v1" || !isStudioEncoder(parts[4]) || strings.HasPrefix(filepath.ToSlash(parts[4]), "//") {
		return legacyEncoder{}, false
	}
	size, e := strconv.ParseInt(parts[5], 10, 64)
	stamp, err := strconv.ParseInt(parts[6], 10, 64)
	return legacyEncoder{parts[4], size, stamp}, e == nil && err == nil && size > 0
}

// The old test record only saved the path, size and mtime. A benchmark can
// migrate only if the previous software is still available for comparison.
func matchesLegacyEncoderKey(ctx context.Context, oldKey, prefix, identity string) bool {
	if identity == "" || prefix == "" || !strings.HasPrefix(oldKey, prefix) {
		return false
	}
	old, ok := parseLegacyEncoder(oldKey)
	if !ok {
		return false
	}
	info, e := os.Stat(old.path)
	if e != nil || info.Size() != old.size || info.ModTime().UnixNano() != old.nanos {
		return false
	}
	if fmt.Sprintf("%s%s|%d|%d", prefix, old.path, old.size, old.nanos) != oldKey {
		return false
	}
	return bundledEncoderIdentity(ctx, old.path) == identity
}
