package main

import (
	"bytes"
	"encoding/json"
	"io"
	"os"
	"sort"
)

// The shared catalog's opaque revision stays compatible with v9/v10.
// Keep a bounded chain of recent upserts. If the writer was an older app,
// retention changed, a journal was lost or interrupted, or a window fell
// behind, refresh the full snapshot. The journal is never authoritative.
// The caller holds library.lock for publication and reads.
// A window loading a large collection can miss many thousands of writes.
// Keep at least 13,600 recent entries after rotation. The on-disk format
// and full-snapshot fallback also work with clients using smaller limits.
const catalogJournalLimit = 4 << 20

// Read only whole lines ending at end. When we start partway through
// a line, the caller can fetch it next by backing up len(result) bytes.
func replayChangeTail(file *os.File, end, limit int64) ([]byte, error) {
	start := max(0, end-limit)
	data := make([]byte, end-start)
	if _, err := file.ReadAt(data, start); err != nil {
		return nil, err
	}
	if start != 0 {
		_, data, _ = bytes.Cut(data, []byte{'\n'})
	}
	return data, nil
}

func (v clipVault) recordReplayChange(before, after, key string) {
	path := v.path("catalog.delta")
	if key == "" || !vaultID.MatchString(before) || !vaultID.MatchString(after) || before == after {
		_ = os.Remove(path)
		return
	}
	line := before + " " + after + " " + key + "\n"
	if st, err := os.Lstat(path); err == nil {
		if !st.Mode().IsRegular() {
			return
		}
		if st.Size()+int64(len(line)) > catalogJournalLimit {
			// Retain recent changes when the journal fills, so another app
			// polling across this boundary can still request a delta. A gap
			// or an interrupted replacement falls back to the full catalog.
			var tail []byte
			if st.Size() <= catalogJournalLimit {
				if f, err := os.Open(path); err == nil {
					tail, _ = replayChangeTail(f, st.Size(), catalogJournalLimit/2)
					f.Close()
				}
			}
			if len(tail) > 0 && tail[len(tail)-1] != '\n' {
				tail = nil
			}
			_ = savePerformance(string(v), "catalog.delta", append(tail, line...))
			return
		}
	}
	f, err := os.OpenFile(path, os.O_CREATE|os.O_APPEND|os.O_WRONLY, 0600)
	if err != nil {
		return
	}
	_, err = f.WriteString(line)
	if f.Close() != nil || err != nil {
		_ = os.Remove(path)
	}
}
func (v clipVault) changedReplayKeys(before, after string) ([]string, bool) {
	if !vaultID.MatchString(before) || !vaultID.MatchString(after) {
		return nil, false
	}
	if before == after {
		return []string{}, true
	}
	path := v.path("catalog.delta")
	st, err := os.Lstat(path)
	if err != nil || !st.Mode().IsRegular() || st.Size() > catalogJournalLimit {
		return nil, false
	}
	file, err := os.Open(path)
	if err != nil {
		return nil, false
	}
	defer file.Close()
	// Polls usually need only the last few changes. Walk back one small
	// block at a time and validate the entire requested chain as before.
	seen := map[string]bool{}
	var keys []string
	for end := st.Size(); end > 0; {
		data, err := replayChangeTail(file, end, 4096)
		if err != nil || len(data) == 0 || data[len(data)-1] != '\n' {
			return nil, false
		}
		end -= int64(len(data))
		for len(data) > 0 {
			line := data[:len(data)-1]
			at := bytes.LastIndexByte(line, '\n') + 1
			data, line = data[:at], line[at:]
			from, rest, _ := bytes.Cut(line, []byte{' '})
			to, id, _ := bytes.Cut(rest, []byte{' '})
			if string(to) != after || !vaultID.Match(from) || !bytes.HasPrefix(id, []byte("replay-")) || !vaultKey.Match(id) {
				return nil, false
			}
			key := string(id)
			if !seen[key] {
				keys = append(keys, key)
				seen[key] = true
			}
			if string(from) == before {
				sort.Strings(keys)
				return keys, true
			}
			after = string(from)
		}
	}
	return nil, false
}

// Resolve and size each record before starting any concurrent reads.
// Unreadable records have errors. A corrupt or oversized record has
// no error, so explicit recovery can still rebuild it from its asset.
func (v clipVault) replaySummaryPath(key string) (string, int64, error) {
	path := v.path("replays", key+".json")
	info, err := os.Lstat(path)
	if err != nil {
		return "", 0, err
	}
	if !info.Mode().IsRegular() {
		return "", 0, os.ErrInvalid
	}
	if info.Size() > 64<<20 {
		return "", 0, nil
	}
	return path, info.Size(), nil
}

func (v clipVault) readReplaySummary(key, path string, requirePlayers bool, length int64) (replayEntry, error) {
	var e replayEntry
	// Reuse the checked size to avoid a second stat per file. The one extra
	// byte catches growth. Treat changed lengths as transient read errors
	// so recovery never rewrites those records.
	f, err := os.Open(path)
	if err != nil {
		return e, err
	}
	data := make([]byte, length+1)
	n, err := io.ReadFull(f, data)
	f.Close()
	if err != nil && err != io.ErrUnexpectedEOF && err != io.EOF {
		return e, err
	}
	if int64(n) != length {
		return e, errCatalogChanged
	}
	data = data[:n]
	// A malformed summary must never suppress an unrelated match.
	if json.Unmarshal(data, &e) != nil || v.checkReplay(&e, key, requirePlayers) != nil {
		return replayEntry{}, nil
	}
	return e, nil
}
