package main

import (
	"bufio"
	"context"
	"encoding/binary"
	"errors"
	"fmt"
	"io"
	"math"
	"os"
	"os/exec"
	"path/filepath"
	"reflect"
	"runtime"
	"strconv"
	"strings"
	"syscall"
)

// StartFrame is relative to the first dumped image, not Slippi's frame -123.
// EndFrame is exclusive. Zero means through the last actual image.
// Videos are chronological Dolphin AVI parts. Audio, if present, is the WAV
// beginning at the same instant as the first AVI. Height 0 keeps native size.
type MediaRequest struct {
	prepared                       *preparedPreview // optional video encoded while Dolphin was recording
	measured                       *gameClock       // verified while recording the same single AVI
	clockFilter                    string           // measured once, shared across encoder retries
	cutStart                       int              // first requested Slippi frame for an identified late cut
	playbackTicks                  bool             // all parts have Playback's 60 Hz XVID clock
	FullPlaybackClock              bool             // opening guard clamped at the first replay frame
	FFmpeg, WorkDir, Audio, Output string
	Videos                         []string
	Height, StartFrame, EndFrame   int
	PlaybackLead                   bool // legacy pre-roll trim for unrecognized dump clocks
	OnFrame                        func(int)
}

type MediaResult struct {
	overlapped          bool // reports where the encoder time was spent in this job
	Frames              int
	HasAudio            bool
	Output              string
	Digest              string
	Width, Height       int
	Duration            float64 // seconds at 60 fps
	Warning             string
	audioDuration       float64
	syncFrames          []int
	videoEdit, firstPTS int64
	audioSkip           float64
}

func processCapture(ctx context.Context, req MediaRequest, report func(string)) (MediaResult, error) {
	var empty MediaResult
	if err := ctx.Err(); err != nil {
		return empty, err
	}
	if report == nil {
		report = func(string) {}
	}
	if len(req.Videos) == 0 {
		return empty, errors.New("No Dolphin AVI frame dump was found. Check that playback finished and frame dumping was enabled.")
	}
	if req.StartFrame < 0 || req.EndFrame < 0 || (req.EndFrame > 0 && req.EndFrame <= req.StartFrame) {
		return empty, errors.New("Invalid capture range. Start at a nonnegative frame and end after it.")
	}
	if req.Height < 0 || req.Height%2 != 0 || req.Height > 8192 {
		return empty, errors.New("Output height must be an even number of pixels, or 0 for native size.")
	}
	if strings.TrimSpace(req.FFmpeg) == "" {
		return empty, errors.New("Select an FFmpeg executable with the libx264 encoder.")
	}
	if !strings.EqualFold(filepath.Ext(req.Output), ".mp4") {
		return empty, errors.New("Choose an output file ending in .mp4.")
	}
	out, err := filepath.Abs(req.Output)
	if err != nil {
		return empty, err
	}
	if _, err = os.Lstat(out); err == nil {
		return empty, fmt.Errorf("Output already exists. Choose a new filename for %s: %w", filepath.Base(out), os.ErrExist)
	} else if !os.IsNotExist(err) {
		return empty, err
	}
	if err = os.MkdirAll(filepath.Dir(out), 0755); err != nil {
		return empty, fmt.Errorf("Could not open the output folder: %w", err)
	}
	if strings.ContainsAny(req.FFmpeg, "/\\") {
		req.FFmpeg, err = filepath.Abs(req.FFmpeg)
		if err != nil {
			return empty, err
		}
	}
	// Stage in a new folder beside the destination. FFmpeg never receives a user's
	// existing file as its output, and -n also forbids clobbering any staged name.
	stage, err := os.MkdirTemp(filepath.Dir(out), ".ghost-media-")
	if err != nil {
		return empty, fmt.Errorf("Could not prepare the output folder: %w", err)
	}
	video := filepath.Join(stage, "frames.mp4")
	muxed := filepath.Join(stage, "capture.mp4")
	defer func() { _ = os.Remove(video); _ = os.Remove(muxed); _ = os.Remove(stage) }()
	check := func(s, kind string) (string, error) {
		if !filepath.IsAbs(s) && req.WorkDir != "" {
			s = filepath.Join(req.WorkDir, s)
		}
		path, err := filepath.Abs(s)
		if err != nil {
			return "", err
		}
		info, err := os.Stat(path)
		if err != nil {
			return "", fmt.Errorf("Cannot open %s %q: %w", kind, filepath.Base(path), err)
		}
		if !info.Mode().IsRegular() || info.Size() < 44 {
			return "", fmt.Errorf("%s %q is empty or incomplete. Wait for playback to close.", kind, filepath.Base(path))
		}
		return path, nil
	}
	var paths []string
	seen := map[string]bool{}
	for _, s := range req.Videos {
		name, err := check(s, "AVI")
		if err != nil {
			return empty, err
		}
		key := name
		if runtime.GOOS == "windows" {
			key = strings.ToLower(name)
		}
		if seen[key] {
			return empty, fmt.Errorf("The same AVI part was provided twice: %s", filepath.Base(name))
		}
		seen[key] = true
		paths = append(paths, name)
	}
	if req.Audio != "" {
		req.Audio, err = check(req.Audio, "WAV")
		if err != nil {
			return empty, err
		}
	}
	if req.FullPlaybackClock && len(paths) == 1 && req.EndFrame >= timerTraining {
		var c gameClock
		ok := req.measured != nil && req.StartFrame == 0
		if ok {
			c = *req.measured
		} else {
			report("Checking the game clock against the recording…")
			c, ok = req.readGameClock(ctx, stage, paths[0])
		}
		if ok {
			req.clockFilter = c.filter()
			report(fmt.Sprintf("Checked the game clock. Missing video frames: %d", len(c.gaps)))
		}
		if err := ctx.Err(); err != nil {
			return empty, err
		}
	}
	if req.playbackTicks && !req.FullPlaybackClock && len(paths) == 1 && req.clockFilter == "" {
		req.clockFilter = req.readCutClock(ctx, stage, paths[0])
		if err := ctx.Err(); err != nil {
			return empty, err
		}
		if req.clockFilter != "" {
			report("Aligned video with the recorded game clock.")
		}
	}
	if req.OnFrame == nil {
		req.OnFrame = func(n int) { report(fmt.Sprintf("Encoded %d frames (%.1f s)…", n, float64(n)/60)) }
	}
	p := capturePerformance(ctx, req.FFmpeg, report)
	if err := ctx.Err(); err != nil {
		return empty, err
	}
	if req.prepared != nil {
		if done, ok := tryPreviewMux(ctx, req, p, stage, muxed, report); ok {
			if err := ctx.Err(); err != nil {
				return empty, err
			}
			if err = publishCapture(ctx, muxed, out); err != nil {
				return empty, fmt.Errorf("Could not save %s. Check free space and choose a new filename: %w", filepath.Base(out), err)
			}
			done.Output = out
			done.overlapped = true
			if req.OnFrame != nil {
				req.OnFrame(done.Frames)
			}
			report(fmt.Sprintf("Saved %d frames encoded during Dolphin playback at 60 fps (%d x %d).", done.Frames, done.Width, done.Height))
			return done, nil
		}
		if err := ctx.Err(); err != nil {
			return empty, err
		}
		if err := discardCapture(muxed); err != nil {
			return empty, err
		}
		report("Encoding from the finished Dolphin recording.")
	}
	report(fmt.Sprintf("Encoding %d Dolphin AVI part(s) at 60 fps with %s…", len(paths), p.Encoder))
	// With a bounded range we can align 48 kHz audio from the outset.
	// Unbounded video and compatibility modes use the original two stages.
	combine := req.Audio != "" && req.EndFrame > 0 && !p.Legacy && p.Profile != "classic"
	if combine {
		report("Aligning Dolphin audio during video encoding…")
	}
	encode := func(p performanceState) (MediaResult, error) {
		res, err := encodeCaptureVideo(ctx, req, p, stage, video, paths, combine)
		if err != nil && combine && retryCapture(ctx, err) {
			// Retry without the WAV on the same encoder first. A combined
			// command failure alone does not mean a GPU should be disabled.
			if e := discardCapture(video); e != nil {
				return empty, e
			}
			report("Retrying with separate video and audio steps…")
			res, err = encodeCaptureVideo(ctx, req, p, stage, video, paths, false)
		}
		if err != nil {
			return empty, err
		}
		// A valid index with the wrong height or too few frames cannot
		// be fixed by removing the audio. Avoid another full transcode.
		if req.Height > 0 && res.Height != req.Height {
			return MediaResult{}, fmt.Errorf("The encoder returned %dp instead of %dp.", res.Height, req.Height)
		}
		if expected := req.EndFrame - req.StartFrame; req.EndFrame > 0 && (res.Frames > expected || expected-res.Frames > 3) {
			return MediaResult{}, fmt.Errorf("Dolphin supplied %d of %d requested frames. No clip was saved. Wait for the full replay to finish or choose an earlier end frame.", res.Frames, expected)
		}
		return res, nil
	}
	res, err := encode(p)
	retried := false
	if err != nil && p.Encoder != cpuEncoder && retryCapture(ctx, err) {
		// Keep Dolphin's AVI and WAV intact. Discard only the incomplete video
		// in the private staging folder, then repeat the identical range on CPU.
		if e := discardCapture(video); e != nil {
			return empty, e
		}
		report(fmt.Sprintf("%s failed. Retrying the same frames on CPU…", p.Encoder))
		bad := p
		p.Encoder = cpuEncoder
		res, err = encode(p)
		if err == nil {
			bad.failedEncoder()
			retried = true
		}
	}
	if err != nil {
		return empty, err
	}
	warn := func(msg string) {
		if res.Warning != "" {
			res.Warning += " "
		}
		res.Warning += msg
		report(msg)
	}
	if retried {
		warn("Used the CPU after a hardware encoder failed.")
	}
	if req.EndFrame > 0 {
		expected := req.EndFrame - req.StartFrame
		if res.Frames < expected {
			warn(fmt.Sprintf("The dump ended %d frame(s) early. Saved only the %d captured frames.", expected-res.Frames, res.Frames))
		}
	}
	final := video
	if req.Audio == "" {
		warn("No WAV was supplied. The captured video has no audio.")
	} else {
		// A dump can end a few frames early. Remux the already encoded
		// picture with the original PCM cut to its *actual* frame count.
		// Never transcode those frames again or let audio shorten them.
		if !combine || res.Frames != req.EndFrame-req.StartFrame || !validCaptureAudio(res) {
			args := []string{"-protocol_whitelist", "file", "-i", video}
			args = append(args, captureWAVInput(req.Audio)...)
			args = append(args, "-map", "0:v:0", "-map_metadata", "-1", "-c:v", "copy", "-video_track_timescale", "60000")
			args = append(args, req.captureAACOutput(1, req.StartFrame, res.Frames)...)
			args = append(args, muxed)
			report("Aligning Dolphin audio and preparing the MP4 for seeking…")
			if err = runCaptureFFmpeg(ctx, req.FFmpeg, stage, args, "audio", nil); err != nil {
				return empty, err
			}
			complete, err := captureInfo(muxed)
			if err != nil {
				return empty, fmt.Errorf("Could not verify the finished MP4: %w", err)
			}
			if res.Frames != complete.Frames {
				return empty, errors.New("The MP4 frame count changed while adding audio. No clip was saved.")
			}
			if !validCaptureAudio(complete) {
				return empty, errors.New("The WAV did not produce valid audio for this range. Check the DSP dump or export without audio.")
			}
			res.HasAudio = true
			res.audioDuration = complete.audioDuration
			res.audioSkip = complete.audioSkip
			final = muxed
		}
		if gap := res.Duration - (res.audioDuration - res.audioSkip); gap > .08 {
			warn(fmt.Sprintf("The DSP audio ends %.2f seconds before the video. All captured frames were kept.", gap))
		}
	}
	if err = ctx.Err(); err != nil {
		return empty, err
	}
	if err = publishCapture(ctx, final, out); err != nil {
		return empty, fmt.Errorf("Could not save %s. Check free space and choose a new filename: %w", filepath.Base(out), err)
	}
	res.Output = out
	report(fmt.Sprintf("Saved %d frames at 60 fps • %d × %d", res.Frames, res.Width, res.Height))
	return res, nil
}

var (
	errCaptureSpace      = errors.New("The output drive ran out of space. Choose a different drive or a shorter capture.")
	errCaptureDimensions = errors.New("Dolphin changed picture dimensions between AVI parts. Keep the window size and aspect ratio fixed during playback.")
)

func retryCapture(ctx context.Context, err error) bool {
	return ctx.Err() == nil && !errors.Is(err, errCaptureSpace) && !errors.Is(err, errCaptureDimensions)
}

func discardCapture(path string) error {
	if err := os.Remove(path); err != nil && !os.IsNotExist(err) {
		return err
	}
	return nil
}

func captureWAVInput(path string) []string {
	args := []string{"-protocol_whitelist", "file", "-f", "wav"}
	// Dolphin can leave placeholder WAV lengths in the headers.
	if unfinishedCaptureWAV(path) {
		args = append(args, "-ignore_length", "1")
	}
	return append(args, "-i", path)
}

func captureAACOutput(input, first, frames int) []string {
	return (MediaRequest{}).captureAACOutput(input, first, frames)
}

func (req MediaRequest) captureAACOutput(input, first, frames int) []string {
	start := int64(first) * 800
	end := start + int64(frames)*800
	prefix := "aresample=48000,"
	if req.FullPlaybackClock {
		// The clamped queue omits the opening tick from both dump streams.
		prefix += "adelay=800S:all=1,"
	}
	af := prefix + fmt.Sprintf("atrim=start_sample=%d:end_sample=%d,asetpts=N/SR/TB", start, end)
	return []string{"-map", fmt.Sprintf("%d:a:0", input), "-af", af, "-ar", "48000", "-ac", "2", "-c:a", "aac", "-b:a", "224k", "-movflags", "+faststart"}
}

func validCaptureAudio(r MediaResult) bool {
	// FFmpeg 9.1 can count both AAC priming and a padded last packet
	// in mdhd. Discount only the leading edit, at most one 48 kHz AAC
	// packet. Keep the same allowance for tail padding and rounding.
	const priming = 1024.0 / 48000
	duration := r.audioDuration - r.audioSkip
	return r.HasAudio && r.audioSkip >= 0 && r.audioSkip <= priming &&
		duration > 0 && duration <= r.Duration+.023
}

func encodeCaptureVideo(ctx context.Context, req MediaRequest, p performanceState, stage, video string, paths []string, combine bool) (MediaResult, error) {
	args := p.filters()
	// Large split captures open one decoder per part. Bound the per-input
	// worker count so adding AVI parts doesn't multiply the whole CPU budget.
	decoders := strconv.Itoa(min(4, max(1, p.Threads/max(2, len(paths)))))
	if p.Profile == "classic" {
		decoders = "2"
	}
	for _, name := range paths {
		args = append(args, "-protocol_whitelist", "file", "-fflags", "+genpts", "-threads", decoders, "-f", "avi", "-i", name)
	}
	if combine {
		args = append(args, captureWAVInput(req.Audio)...)
	}
	// Normally decode by ordinal. AVI timestamps can reset at a split or
	// use 59.94 Hz. Only trust the specific Playback clock identified below.
	trim := fmt.Sprintf("trim=start_frame=%d", req.StartFrame)
	if req.EndFrame > 0 {
		trim += fmt.Sprintf(":end_frame=%d", req.EndFrame)
	}
	// An empty packet advances the 60 Hz dump clock while DSP audio keeps
	// running. Restore missing ticks before trimming, including in late cuts.
	// A measured game clock takes precedence over container timestamps.
	const ticks = "fps=60:start_time=0,"
	lead := ""
	if req.clockFilter != "" {
		lead = req.clockFilter
	} else if req.FullPlaybackClock {
		// At the opening guard, restore one tick in both the AVI and WAV.
		// Keep the last available image for each missing tick, then restore
		// the clamped first tick. Do not interpolate poses or stretch audio.
		lead = ticks + "tpad=start_mode=clone:start=1,"
	} else if req.playbackTicks {
		lead = ticks
	} else if req.PlaybackLead && req.StartFrame > 0 && req.EndFrame > req.StartFrame {
		lead = fmt.Sprintf("trim=start=%.6f,", float64(req.StartFrame)/60)
		trim = fmt.Sprintf("trim=end_frame=%d", req.EndFrame-req.StartFrame)
	}
	const clock = "settb=expr=1/60,setpts=N"
	height := "trunc(ih/2)*2"
	if req.Height > 0 {
		height = strconv.Itoa(req.Height)
	}
	scale := "scale=w=trunc(oh*dar/2+0.5)*2:h=" + height + ":flags=lanczos,setsar=1,format=" + p.pixelFormat()
	if len(paths) == 1 {
		args = append(args, "-map", "0:v:0", "-vf", lead+trim+","+clock+","+scale)
	} else {
		var chain, inputs strings.Builder
		for i := range paths {
			fmt.Fprintf(&chain, "[%d:v:0]%s%s,%s[v%d];", i, lead, clock, scale, i)
			lead = "" // AVI timestamps restart at the next split.
			if req.playbackTicks {
				// Normalize every part locally. Only the first can need the
				// clamped opening tick. Trim once after concatenation.
				lead = ticks
			}
			fmt.Fprintf(&inputs, "[v%d]", i)
		}
		fmt.Fprintf(&chain, "%sconcat=n=%d:v=1:a=0,%s,%s[video]", inputs.String(), len(paths), trim, clock)
		args = append(args, "-filter_complex", chain.String(), "-map", "[video]")
	}
	for _, arg := range p.h264Args() {
		if !combine || arg != "-an" {
			args = append(args, arg)
		}
	}
	if combine {
		args = append(args, req.captureAACOutput(len(paths), req.StartFrame, req.EndFrame-req.StartFrame)...)
	} else if req.Audio == "" {
		args = append(args, "-movflags", "+faststart")
	}
	args = append(args, video)
	if err := runCaptureFFmpeg(ctx, req.FFmpeg, stage, args, "video", req.OnFrame); err != nil {
		return MediaResult{}, err
	}
	res, err := captureInfo(video)
	if err != nil {
		return MediaResult{}, fmt.Errorf("No usable footage for that range. Check the start frame and Dolphin dump. %w", err)
	}
	return res, nil
}

// Publish the completed MP4 with no replacement, even if another app created
// the requested file during encoding. Some external drives lack hard links.
func publishCapture(ctx context.Context, source, dest string) error {
	if err := os.Link(source, dest); err == nil {
		return nil
	} else if errors.Is(err, os.ErrExist) {
		return err
	}
	in, err := os.Open(source)
	if err != nil {
		return err
	}
	defer in.Close()
	dst, err := os.OpenFile(dest, os.O_CREATE|os.O_WRONLY|os.O_EXCL, 0644)
	if err != nil {
		return err
	}
	own, _ := dst.Stat()
	copied := false
	defer func() {
		_ = dst.Close()
		if !copied && own != nil {
			if now, e := os.Lstat(dest); e == nil && os.SameFile(own, now) {
				_ = os.Remove(dest)
			}
		}
	}()
	buf := make([]byte, 1024*1024)
	for {
		if err = ctx.Err(); err != nil {
			return err
		}
		n, re := in.Read(buf)
		if n > 0 {
			if _, err = dst.Write(buf[:n]); err != nil {
				return err
			}
		}
		if re == io.EOF {
			break
		}
		if re != nil {
			return re
		}
	}
	if err = dst.Close(); err != nil {
		return err
	}
	copied = true
	return nil
}

func unfinishedCaptureWAV(name string) bool {
	f, err := os.Open(name)
	if err != nil {
		return false
	}
	defer f.Close()
	var h [12]byte
	if _, err = io.ReadFull(f, h[:]); err != nil || string(h[0:4]) != "RIFF" || string(h[8:]) != "WAVE" {
		return false
	}
	if binary.LittleEndian.Uint32(h[4:8]) <= 36 {
		return true
	}
	for i := 0; i < 64; i++ {
		if _, err = io.ReadFull(f, h[:8]); err != nil {
			break
		}
		n := binary.LittleEndian.Uint32(h[4:8])
		if string(h[:4]) == "data" {
			return n == 0 || n == math.MaxUint32
		}
		if _, err = f.Seek(int64(n)+int64(n&1), io.SeekCurrent); err != nil {
			break
		}
	}
	return false
}

// Keep a bounded diagnostic tail instead of storing a whole FFmpeg log.
type captureTail []byte

func (t *captureTail) Write(p []byte) (int, error) {
	const maxTail = 4096
	n := len(p)
	if n >= maxTail {
		*t = append((*t)[:0], p[n-maxTail:]...)
	} else {
		if excess := len(*t) + n - maxTail; excess > 0 {
			*t = (*t)[excess:]
		}
		*t = append(*t, p...)
	}
	return n, nil
}

func prepareCaptureCommand(ctx context.Context, cmd *exec.Cmd) {
	if runtime.GOOS == "windows" {
		// HideWindow only exists in the Windows form of syscall.SysProcAttr.
		cmd.SysProcAttr = &syscall.SysProcAttr{}
		if h := reflect.ValueOf(cmd.SysProcAttr).Elem().FieldByName("HideWindow"); h.CanSet() {
			h.SetBool(true)
		}
	}
	applyFinderPriority(ctx, cmd)
}

func runCaptureFFmpeg(ctx context.Context, exe, dir string, args []string, phase string, onFrame func(int)) error {
	return runCaptureInput(ctx, exe, dir, args, phase, onFrame, nil)
}

func runCaptureInput(ctx context.Context, exe, dir string, args []string, phase string, onFrame func(int), input *os.File) error {
	base := []string{"-hide_banner", "-nostdin", "-n", "-loglevel", "warning", "-nostats", "-progress", "pipe:1"}
	cmd := exec.CommandContext(ctx, exe, append(base, args...)...)
	if input != nil {
		cmd.Stdin = input
	}
	cmd.Dir = dir
	prepareCaptureCommand(ctx, cmd)
	var tail captureTail
	cmd.Stderr = &tail
	stdout, err := cmd.StdoutPipe()
	if err != nil {
		return err
	}
	if err = cmd.Start(); err != nil {
		if ctx.Err() != nil {
			return ctx.Err()
		}
		return fmt.Errorf("Could not launch FFmpeg. Verify the selected executable: %w", err)
	}
	scan := bufio.NewScanner(stdout)
	prev := 0
	timingChanged := false
	for scan.Scan() {
		if key, value, ok := strings.Cut(scan.Text(), "="); ok && (key == "drop_frames" || key == "dup_frames") && phase == "video" {
			n, _ := strconv.Atoi(strings.TrimSpace(value))
			timingChanged = timingChanged || n > 0
		}
		if s, ok := strings.CutPrefix(scan.Text(), "frame="); ok && phase == "video" {
			n, _ := strconv.Atoi(strings.TrimSpace(s))
			if n > prev {
				prev = n
				if onFrame != nil {
					onFrame(n)
				}
			}
		}
	}
	if scan.Err() != nil {
		_ = cmd.Process.Kill()
	}
	err = cmd.Wait()
	if ctx.Err() != nil {
		return ctx.Err()
	}
	if scan.Err() != nil {
		return fmt.Errorf("Could not read encoding progress: %w", scan.Err())
	}
	if err != nil {
		msg := strings.TrimSpace(string(tail))
		switch {
		case strings.Contains(msg, "Unknown encoder") || strings.Contains(msg, "Encoder not found"):
			return fmt.Errorf("The selected FFmpeg needs H.264 (libx264) and AAC encoders. %s", msg)
		case strings.Contains(msg, "No space left"):
			return errCaptureSpace
		case strings.Contains(msg, "do not match the corresponding output"):
			return errCaptureDimensions
		}
		if msg == "" {
			msg = err.Error()
		}
		return fmt.Errorf("FFmpeg could not prepare %s. %s", phase, msg)
	}
	if timingChanged {
		return errors.New("FFmpeg duplicated or dropped frames. Check the AVI parts and capture again with a fixed frame rate.")
	}
	return nil
}

// Read only FFmpeg's own output index. This avoids an ffprobe dependency and
// catches an apparently successful empty encode before publication.
func captureInfo(path string) (MediaResult, error) {
	var res MediaResult
	f, err := os.Open(path)
	if err != nil {
		return res, err
	}
	defer f.Close()
	st, err := f.Stat()
	if err != nil {
		return res, err
	}
	var track string
	var h264 bool
	var w, h, timedFrames int
	var mediaSeconds float64
	var timeScale uint32
	var edit int64
	var visit func(int64, int64, int) error
	visit = func(begin, end int64, depth int) error {
		if depth > 7 {
			return errors.New("Invalid MP4 index depth.")
		}
		for at := begin; at+8 <= end; {
			var hdr [16]byte
			if _, err := f.ReadAt(hdr[:8], at); err != nil {
				return err
			}
			size := int64(binary.BigEndian.Uint32(hdr[:4]))
			data := at + 8
			if size == 1 {
				if _, err := f.ReadAt(hdr[8:], data); err != nil {
					return err
				}
				size = int64(binary.BigEndian.Uint64(hdr[8:]))
				data += 8
			}
			if size < data-at || size > end-at {
				return errors.New("Invalid MP4 index size.")
			}
			next := at + size
			kind := string(hdr[4:8])
			switch kind {
			case "trak", "moov", "mdia", "minf", "stbl":
				if kind == "trak" {
					track = ""
					w, h = 0, 0
					timeScale, mediaSeconds, edit = 0, 0, 0
				}
				if err := visit(data, next, depth+1); err != nil {
					return err
				}
			case "tkhd":
				if _, err := f.ReadAt(hdr[:8], next-8); err != nil {
					return err
				}
				w = int(binary.BigEndian.Uint32(hdr[:4]) >> 16)
				h = int(binary.BigEndian.Uint32(hdr[4:8]) >> 16)
			case "mdhd":
				if _, err := f.ReadAt(hdr[:1], data); err != nil {
					return err
				}
				pos, n := data+12, 8
				if hdr[0] == 1 {
					pos, n = data+20, 12
				}
				if _, err := f.ReadAt(hdr[:n], pos); err != nil {
					return err
				}
				timeScale = binary.BigEndian.Uint32(hdr[:4])
				if timeScale == 0 {
					return errors.New("Invalid MP4 media timescale.")
				}
				ticks := uint64(binary.BigEndian.Uint32(hdr[4:8]))
				if n == 12 {
					ticks = binary.BigEndian.Uint64(hdr[4:12])
				}
				mediaSeconds = float64(ticks) / float64(timeScale)
			case "hdlr":
				if depth == 3 {
					if _, err := f.ReadAt(hdr[:4], data+8); err != nil {
						return err
					}
					track = string(hdr[:4])
				}
			case "stsd":
				if track == "vide" {
					if data+16 > next {
						return errors.New("Incomplete MP4 video sample description.")
					}
					if _, err := f.ReadAt(hdr[:4], data+12); err != nil {
						return err
					}
					h264 = string(hdr[:4]) == "avc1" || string(hdr[:4]) == "avc3"
				}
			case "edts":
				edit = savedEdit(f, data, next)
			case "ctts":
				if track == "vide" {
					res.firstPTS = savedFirstPTS(f, data, next)
				}
			case "stss":
				if track == "vide" {
					res.syncFrames = readSyncFrames(f, data, next)
				}
			case "stts":
				if track == "vide" {
					if _, err := f.ReadAt(hdr[:12], data+4); err != nil {
						return err
					}
					records := binary.BigEndian.Uint32(hdr[:4])
					timedFrames = int(binary.BigEndian.Uint32(hdr[4:8]))
					delta := binary.BigEndian.Uint32(hdr[8:12])
					if records != 1 || uint64(delta)*60 != uint64(timeScale) {
						return errors.New("The MP4 video clock is not a constant 60 fps.")
					}
				}
			case "stsz":
				if _, err := f.ReadAt(hdr[:4], data+8); err != nil {
					return err
				}
				n := int(binary.BigEndian.Uint32(hdr[:4]))
				switch track {
				case "vide":
					res.Frames = n
					res.videoEdit = edit
					res.Width = w
					res.Height = h
					res.Duration = float64(n) / 60
				case "soun":
					res.HasAudio = n > 0
					res.audioDuration = mediaSeconds
					res.audioSkip = float64(edit) / float64(timeScale)
				}
			}
			at = next
		}
		return nil
	}
	if err := visit(0, st.Size(), 0); err != nil {
		return res, err
	}
	if res.Frames < 1 || res.Width < 2 || res.Height < 2 {
		return res, errors.New("The MP4 has no complete video track.")
	}
	if !h264 {
		return res, errors.New("The MP4 has no H.264 video track.")
	}
	if res.Frames != timedFrames {
		return res, errors.New("Incomplete MP4 frame timing table.")
	}
	return res, nil
}
