package main

import (
	"bytes"
	"context"
	"crypto/sha256"
	"encoding/binary"
	"encoding/hex"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"net/http"
	"os"
	"path/filepath"
	"strconv"
	"strings"
	"time"
)

// A saved match contains only clean video and sound. The selected player,
// controller theme, cuts and render effects can change without recapturing.
type matchCache struct {
	Folder  string
	Key     string
	encoder string
}

type savedMatch struct {
	Key, Name, SHA256, Warning string
	LegacyKey                  string `json:",omitempty"`
	Size                       int64
}

func (m matchCache) indexPath() string { return filepath.Join(m.Folder, ".previews", m.Key+".json") }
func (m matchCache) prefix() string    { return "Match_" + m.Key[:20] + "_" }

// Hash the entire replay, not the filename. Include the native tools, selected
// disc identity, playback settings and render recipe so changes invalidate a
// stale match. Only sample the local ISO to avoid rereading gigabytes each time.
func makeCache(ctx context.Context, folder string, req DolphinRequest, ffmpeg string) (matchCache, error) {
	identity := bundledEncoderIdentity(ctx, ffmpeg)
	return buildCache(ctx, folder, req, ffmpeg, identity, nil, performanceOptions(ctx).Superfast)
}

func buildCache(ctx context.Context, folder string, req DolphinRequest, ffmpeg, identity string, legacy *legacyEncoder, superfast bool) (matchCache, error) {
	h := sha256.New()
	if superfast {
		fmt.Fprintln(h, "cpu-superfast")
	}
	// Keep previously rendered footage intact but never serve a stale
	// full-match clock for a new request using the corrected recipe.
	if req.StartFrame == -123 && req.EndFrame-req.StartFrame+1 >= timerTraining {
		fmt.Fprintln(h, "measured-clock-v1")
	}
	fmt.Fprintf(h, "ghost-match-v1\x00%d %d %d\n", req.StartFrame, req.EndFrame, req.Height)
	root := filepath.Dir(req.Dolphin)
	fmt.Fprintln(h, req.videoBackend())
	paths := []string{req.Replay, req.ISO, req.Dolphin, ffmpeg, filepath.Join(root, "Sys", "GameSettings", "GALE01r2.ini")}
	for i, path := range paths {
		err := func() error {
			if e := ctx.Err(); e != nil {
				return e
			}
			f, e := os.Open(path)
			if e != nil {
				return e
			}
			defer f.Close()
			st, e := f.Stat()
			if e != nil {
				return e
			}
			if !st.Mode().IsRegular() {
				return errors.New("A playback component is unavailable.")
			}
			if i == 3 && identity != "" {
				fmt.Fprintf(h, "bundled-sha256 %s\n", identity)
			} else if i == 3 && legacy != nil {
				fmt.Fprintf(h, "%q %d %d\n", filepath.Clean(legacy.path), legacy.size, legacy.nanos)
			} else if i == 0 {
				fmt.Fprintf(h, "replay %d\n", st.Size())
			} else {
				fmt.Fprintf(h, "%q %d %d\n", filepath.Clean(path), st.Size(), st.ModTime().UnixNano())
			}
			const span = 64 << 10
			if i == 0 || st.Size() <= span*3 {
				_, e = io.Copy(h, f)
				return e
			}
			for _, pos := range []int64{0, (st.Size() - span) / 2, st.Size() - span} {
				if _, e = io.CopyN(h, io.NewSectionReader(f, pos, span), span); e != nil {
					return e
				}
			}
			return nil
		}()
		if err != nil {
			return matchCache{}, err
		}
	}
	return matchCache{Folder: folder, Key: hex.EncodeToString(h.Sum(nil)), encoder: identity}, nil
}

// A changed or partial cached file is ignored, never deleted or overwritten.
func previewChecksum(ctx context.Context, path string) (sum string, size int64, err error) {
	f, e := os.Open(path)
	if e != nil {
		return "", 0, e
	}
	defer f.Close()
	h := sha256.New()
	buf := make([]byte, 512<<10)
	for {
		if e := ctx.Err(); e != nil {
			return "", 0, e
		}
		n, e := f.Read(buf)
		if n > 0 {
			h.Write(buf[:n])
			size += int64(n)
		}
		if e == io.EOF {
			break
		}
		if e != nil {
			return "", 0, e
		}
	}
	return hex.EncodeToString(h.Sum(nil)), size, nil
}

func (m matchCache) lookup(ctx context.Context, req DolphinRequest) (MediaResult, bool) {
	var empty MediaResult
	p := m.indexPath()
	index, e := os.Lstat(p)
	if e != nil || !index.Mode().IsRegular() || index.Size() > 8192 {
		return empty, false
	}
	b, e := os.ReadFile(p)
	var s savedMatch
	if e != nil || json.Unmarshal(b, &s) != nil || s.Key != m.Key || !m.validName(s) || !strings.HasSuffix(s.Name, ".mp4") || filepath.Base(s.Name) != s.Name || strings.ContainsAny(s.Name, "/:\\") {
		return empty, false
	}
	file := filepath.Join(m.Folder, s.Name)
	st, e := os.Lstat(file)
	if e != nil || !st.Mode().IsRegular() || st.Size() != s.Size {
		return empty, false
	}
	digest, n, e := previewChecksum(ctx, file)
	if e != nil || digest != s.SHA256 || n != s.Size {
		return empty, false
	}
	res, e := captureInfo(file)
	expected := req.EndFrame - req.StartFrame + 1
	if e != nil || res.Height != req.Height || res.Frames < expected-3 || res.Frames > expected {
		return empty, false
	}
	res.Output = file
	res.Digest = digest
	res.Warning = s.Warning
	return res, true
}

func (m matchCache) remember(ctx context.Context, rec *MediaResult) error {
	sum, size, e := previewChecksum(ctx, rec.Output)
	if e != nil {
		return e
	}
	rec.Digest = sum
	index := m.indexPath()
	dir := filepath.Dir(index)
	if e = os.MkdirAll(dir, 0700); e != nil {
		return e
	}
	st, e := os.Lstat(dir)
	if e != nil || !st.IsDir() {
		return errors.New("The preview index folder is unavailable.")
	}
	meta := savedMatch{Key: m.Key, Name: filepath.Base(rec.Output), SHA256: sum, Size: size, Warning: rec.Warning}
	f, e := os.CreateTemp(dir, "write-*.tmp")
	if e != nil {
		return e
	}
	defer os.Remove(f.Name())
	e = json.NewEncoder(f).Encode(meta)
	if ce := f.Close(); e == nil {
		e = ce
	}
	if e != nil {
		return e
	}
	return os.Rename(f.Name(), index)
}

// Playback can clamp the requested -124 guard to -123. In the tested
// Windows 60 Hz XVID dump the first image is followed by an empty tick,
// then periodic empty packets. Ignoring these shifts a long match relative
// to inputs and the uninterrupted DSP track. Only recognize this layout.
// The optional live reader additionally requires a single full preview.
func fullPlaybackClock(req DolphinRequest, dr DolphinResult) bool {
	return req.Preview && req.StartFrame == -123 && len(dr.Videos) == 1 && playbackClockLayout(req, dr)
}

// A manual or Finder cut can have the same clamped opening as a preview.
// Later cuts can also contain missing ticks, including after pre-roll.
func (mr *MediaRequest) setPlaybackClock(req DolphinRequest, dr DolphinResult) {
	mr.cutStart = req.StartFrame
	mr.PlaybackLead = dr.TrimStart > 0
	mr.playbackTicks = playbackClockLayout(req, dr)
	mr.FullPlaybackClock = mr.playbackTicks && req.StartFrame == -123
}

func playbackClockLayout(req DolphinRequest, dr DolphinResult) bool {
	opening := req.StartFrame == -123
	if req.PlayOnly || len(dr.Videos) == 0 || opening && (dr.FirstFrame != -123 || dr.TrimStart != 0) {
		return false
	}
	for i, path := range dr.Videos {
		if !playbackAVIClock(path, opening && i == 0) {
			return false
		}
	}
	return true
}

func playbackAVIClock(path string, opening bool) bool {
	f, err := os.Open(path)
	if err != nil {
		return false
	}
	defer f.Close()
	var header [8192]byte
	n, _ := io.ReadFull(f, header[:])
	h := header[:n]
	if n < 12 || string(h[:4]) != "RIFF" || string(h[8:12]) != "AVI " {
		return false
	}
	stream := bytes.Index(h, []byte("strh"))
	movi := bytes.Index(h, []byte("movi"))
	le := binary.LittleEndian
	if stream < 0 || stream+36 > movi || movi+12 > n ||
		string(h[stream+8:stream+16]) != "vidsXVID" ||
		le.Uint32(h[stream+28:]) != 1 || le.Uint32(h[stream+32:]) != 60 ||
		string(h[movi+4:movi+8]) != "00dc" {
		return false
	}
	size := int64(le.Uint32(h[movi+8:]))
	if size == 0 {
		return false
	}
	if !opening {
		return true
	}
	var next [8]byte
	_, err = f.ReadAt(next[:], int64(movi+12)+size+(size&1))
	return err == nil && string(next[:]) == "00dc\x00\x00\x00\x00"
}

func prepareMatch(ctx context.Context, c Settings, req DolphinRequest, report func(string), progress func(float64)) (MediaResult, bool, error) {
	var rec MediaResult
	var cache matchCache
	var err error
	folder := filepath.Join(c.Output, "Sources")
	if !req.PlayOnly {
		if err = os.MkdirAll(folder, 0700); err != nil {
			return rec, false, err
		}
	}
	if req.Preview {
		progress(.01)
		if req.checked != nil {
			cache = *req.checked
		} else {
			cache, err = makeCache(ctx, folder, req, c.FFmpeg)
		}
		if err != nil {
			return rec, false, err
		}
		if existing, ok := cache.findSaved(ctx, req, c.FFmpeg, req.checked == nil); ok {
			return existing, true, nil
		}
		progress(.03)
	} else if existing, ok := reuseManual(ctx, c, req, report, true); ok {
		return existing, true, nil
	}
	cut := manualCutCache(ctx, c, req)
	pc := startPreviewClock(ctx, req, c.FFmpeg)
	if pc != nil {
		pc.enableEncoding(report)
		req.clockStage = pc.start
	}
	dr, err := runDolphin(ctx, req, report)
	measured := pc.finish(req, dr, err)
	if err != nil || req.PlayOnly {
		return rec, false, err
	}
	if ctx.Err() != nil {
		return rec, false, ctx.Err()
	}
	name := fmt.Sprintf("Capture_%s_F%d-F%d.mp4", stamp(), req.StartFrame, req.EndFrame)
	if req.Preview {
		name = cache.prefix() + stamp() + ".mp4"
	}
	target := filepath.Join(folder, name)
	mr := MediaRequest{measured: measured, FFmpeg: c.FFmpeg, WorkDir: req.WorkDir, Audio: dr.Audio, Videos: dr.Videos, Output: target, StartFrame: dr.TrimStart, EndFrame: dr.TrimEnd, Height: req.Height}
	mr.setPlaybackClock(req, dr)
	if req.Preview {
		if measured != nil {
			mr.prepared = pc.prepared
		}
		progress(.74)
		mr.OnFrame = func(n int) {
			portion := min(1., float64(n)/float64(max(1, dr.TrimEnd-dr.TrimStart)))
			progress(.74 + .23*portion)
			report(fmt.Sprintf("Preparing video for seeking · %.0f%%", 100*portion))
		}
	}
	rec, err = processCapture(ctx, mr, report)
	if err == nil && !req.Preview {
		cut.remember(ctx, c, req, &rec)
	}
	if req.Preview && err == nil {
		progress(.98)
		if ctx.Err() == nil {
			req.rememberShaders(dr, rec)
		}
		report("Checking the finished match…")
		if e := cache.remember(ctx, &rec); e != nil && ctx.Err() == nil {
			rec.Warning = strings.TrimSpace(rec.Warning + " The match is ready but its saved copy may not be reused.")
		}
	}
	return rec, false, err
}

// The editor can decode a small audio-only track rather than loading the
// entire match MP4 into a JavaScript ArrayBuffer. Copy the original packets;
// no audio resampling, delay or additional lossy encoding is introduced.
func servePreviewAudio(w http.ResponseWriter, r *http.Request, j captureJob) {
	ctx, cancel := context.WithTimeout(r.Context(), 3*time.Minute)
	defer cancel()
	tmp, err := os.MkdirTemp("", "MeleeStudio-Audio-*")
	if err != nil {
		fail(w, err)
		return
	}
	defer os.RemoveAll(tmp)
	out := filepath.Join(tmp, "match.m4a")
	// Only the expected MP4 container, never an auto-detected playlist
	// that could ask the demuxer to open additional local files.
	args := []string{"-protocol_whitelist", "file", "-f", "mov", "-i", j.path, "-map", "0:a:0", "-c:a", "copy", "-map_metadata", "-1", "-movflags", "+faststart", out}
	if err = runCaptureFFmpeg(ctx, j.ffmpeg, tmp, args, "audio", nil); err != nil {
		fail(w, err)
		return
	}
	file, err := os.Open(out)
	if err != nil {
		fail(w, err)
		return
	}
	defer file.Close()
	if st, e := file.Stat(); e == nil {
		w.Header().Set("Content-Length", strconv.FormatInt(st.Size(), 10))
	}
	w.Header().Set("Content-Type", "audio/mp4")
	io.Copy(w, file)
}
