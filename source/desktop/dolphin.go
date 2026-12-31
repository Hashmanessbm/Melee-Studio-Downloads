package main

// Playback protocol and INI keys checked against Slippi Ishiiruka-Playback
// v3.7.0, commit 07b2d287a1f074942811d13b3c990fa29401ba7c. See
// https://github.com/project-slippi/slippi-wiki/blob/master/COMM_SPEC.md
// and Source/Core/{DolphinWX/Main,Core/Slippi/SlippiReplayComm,
// Core/HW/EXI_DeviceSlippi,VideoCommon/AVIDump,AudioCommon/WaveFile}.cpp.
// The queue terminator is [NO_GAME], not [GAME_END_FRAME] (file metadata).
import (
	"bytes"
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"os"
	"os/exec"
	"path/filepath"
	"sort"
	"strconv"
	"strings"
	"time"
)

// StartFrame and EndFrame are inclusive, in actual Slippi frame numbers.
// The launcher's temporary WorkDir owns successful captures until encoding.
type DolphinRequest struct {
	shaders                       *previewShaders
	openGL                        bool // explicit per-window choice for full-match previews
	Dolphin, ISO, Replay, WorkDir string
	StartFrame, EndFrame, Height  int
	PlayOnly, Preview             bool
	OnFrame                       func(int)
	MatchLast                     int // Original replay end for a bounded Finder cut (foreground or background).
	checked                       *matchCache
	live                          *livePreview
	clockStage                    func(string) // optional local countdown reader for a full match
}
type DolphinResult struct {
	cleanExit              bool // a valid dump alone cannot establish that auxiliary files were flushed
	shaderStage            string
	shaderTool, shaderGame os.FileInfo
	Videos                 []string
	Audio                  string
	TrimStart, TrimEnd     int // relative to the capture; end is exclusive
	FirstFrame, LastFrame  int // [CURRENT_FRAME] telemetry includes guard frames
}

const playbackHint = "Choose Slippi Dolphin.exe in the Slippi Launcher playback folder. This feature requires the Playback build with Slippi recording support."

// Check the flags and progress protocol before launching. The netplay build has
// the same filename. This is a capability check, not a signature check.
func validatePlayback(path string) error {
	if !strings.HasSuffix(strings.ToLower(filepath.Base(path)), "dolphin.exe") {
		return errors.New(playbackHint)
	}
	f, e := os.Open(path)
	if e != nil {
		return fmt.Errorf("Could not read Playback Dolphin: %w", e)
	}
	defer f.Close()
	info, e := f.Stat()
	if e != nil || !info.Mode().IsRegular() {
		return errors.New(playbackHint)
	}
	markers := []string{"slippi-input", "hide-seekbar", "output-directory", "[CURRENT_FRAME]", "[NO_GAME]"}
	buf := make([]byte, 256*1024+32)
	carry := 0
	for {
		n, err := f.Read(buf[carry:])
		part := buf[:carry+n]
		missing := markers[:0]
		for _, s := range markers {
			if !bytes.Contains(part, []byte(s)) {
				missing = append(missing, s)
			}
		}
		markers = missing
		if len(markers) == 0 {
			break
		}
		if err == io.EOF {
			return errors.New(playbackHint)
		}
		if err != nil {
			return fmt.Errorf("Could not read Playback Dolphin: %w", err)
		}
		carry = min(32, len(part))
		copy(buf, part[len(part)-carry:])
	}
	if fi, err := os.Stat(filepath.Join(filepath.Dir(path), "Sys", "GameSettings", "GALE01r2.ini")); err != nil || !fi.Mode().IsRegular() {
		return errors.New("The Playback installation is missing Sys/GameSettings/GALE01r2.ini. Open a replay from Slippi Launcher to restore its playback files.")
	}
	return nil
}

func copyPlaybackFile(src, dst string, mode os.FileMode) error {
	in, e := os.Open(src)
	if e != nil {
		return e
	}
	defer in.Close()
	out, e := os.OpenFile(dst, os.O_CREATE|os.O_EXCL|os.O_WRONLY, mode)
	if e != nil {
		return e
	}
	_, e = io.Copy(out, in)
	closed := out.Close()
	if e != nil {
		return e
	}
	return closed
}

// Start only the isolated executable. Playback writes beside its EXE even
// with --user (e.g. v3.7.0 deletes its packaged VC runtime notice). Never copy
// a user's games, per-user INIs, account data, controller profiles or old dumps.
func stagePlayback(ctx context.Context, exe, stage string) error {
	root := filepath.Dir(exe)
	files, err := os.ReadDir(root)
	if err != nil {
		return err
	}
	for _, f := range files {
		if e := ctx.Err(); e != nil {
			return e
		}
		name := f.Name()
		src, dst := filepath.Join(root, name), filepath.Join(stage, name)
		switch {
		case f.IsDir() && (strings.EqualFold(name, "Sys") || strings.EqualFold(name, "Languages")):
			if rel, e := filepath.Rel(src, stage); e == nil && filepath.IsLocal(rel) {
				return errors.New("Choose a working folder outside the Playback system files.")
			}
			if e := os.CopyFS(dst, os.DirFS(src)); e != nil {
				return e
			}
		case f.Type().IsRegular() && strings.EqualFold(filepath.Ext(name), ".dll"):
			if e := copyPlaybackFile(src, dst, 0600); e != nil {
				return e
			}
		}
	}
	if err := os.WriteFile(filepath.Join(stage, "portable.txt"), nil, 0600); err != nil {
		return err
	}
	return copyPlaybackFile(exe, filepath.Join(stage, filepath.Base(exe)), 0700)
}

func playbackScale(height int) (int, int) {
	// EFBScale uses enum indices, not integer pixel multipliers.
	switch {
	case height <= 0:
		return 4, 22000
	case height <= 480 || height == 528:
		return 2, 10000
	case height <= 720:
		return 3, 16000
	case height <= 1080:
		return 5, 28000
	case height <= 1440:
		return 6, 40000
	default:
		return 8, 62000
	}
}

// Fast-forward can leave gaps in the first several seconds of a dump.
// Keep that warm-up outside Finder's two seconds of editable context.
// Trim both the picture and the DSP track by the same amount.
func (req DolphinRequest) captureLead() int {
	if req.PlayOnly {
		return 0
	}
	lead := 60
	if req.MatchLast > 0 && req.MatchLast >= req.EndFrame {
		lead = 6 * 60
	} else if req.Preview {
		return 0
	}
	// Reserve one start guard. When the four end guards leave less than
	// a second after a background cut, keep backgroundWindow's reserved
	// second at the start, even if that shortens the warm-up.
	earliest := autoFirst
	if req.Preview && req.MatchLast-req.EndFrame < autoGap+4 {
		earliest += autoGap
	}
	return min(lead, max(0, req.StartFrame-earliest-1))
}

func writePlaybackJob(req DolphinRequest, stage string) ([]string, error) {
	user, dump := filepath.Join(stage, "User"), filepath.Join(stage, "Dump")
	for _, dir := range []string{filepath.Join(user, "Config"), filepath.Join(user, "GameSettings"), filepath.Join(user, "Dump", "Frames"), filepath.Join(user, "Dump", "Audio"), dump} {
		if err := os.MkdirAll(dir, 0700); err != nil {
			return nil, err
		}
	}
	first, last := req.StartFrame, req.EndFrame
	enabled := "False"
	if !req.PlayOnly {
		// AVIDump and WaveFile both reject current <= start or current >= end.
		// Include a small tail for the asynchronous renderer. FFmpeg trims it.
		first -= 1 + req.captureLead()
		last += 4
		enabled = "True"
	}
	data, e := json.Marshal(map[string]any{
		"mode": "queue", "commandId": filepath.Base(stage), "isRealTimeMode": false,
		"outputOverlayFiles": false, "rollbackDisplayMethod": "off", "shouldResync": true,
		"queue": []map[string]any{{"path": req.Replay, "startFrame": first, "endFrame": last}},
	})
	if e != nil {
		return nil, e
	}
	comm := filepath.Join(stage, "queue.json")
	if e = os.WriteFile(comm, data, 0600); e != nil {
		return nil, e
	}
	scale, bitrate := playbackScale(req.Height)
	// Playback's frame limiter is independent of frame dumping. Keep all
	// drawing on, let it render as fast as the PC can handle, and mute live
	// speaker output. The DSP WAV is logged before the output volume control.
	speed, settings, volume := "1.0", "", "Volume = 0\nBackend = No audio output\n"
	if req.Preview {
		speed, settings = "0.0", "PauseOnFocusLost = False\nShowSeekbar = False\n"
	}
	config := map[string]string{
		"Config/Dolphin.ini": fmt.Sprintf(`[Interface]
ConfirmStop = False
%[3]sHideCursor = True
UsePanicHandlers = False
[Analytics]
Enabled = False
PermissionAsked = True
[Core]
SlippiEnableSpectator = False
SlippiJukeboxEnabled = False
SlippiJukeboxVolume = 0
SlippiSaveReplays = False
SlippiRegenerateReplays = False
SlippiPlaybackDisplayFrameIndex = False
AdapterRumble0 = False
AdapterRumble1 = False
AdapterRumble2 = False
AdapterRumble3 = False
FrameSkip = 0
EmulationSpeed = %[2]s
[Display]
RenderToMain = True
RenderWindowAutoSize = False
RenderWindowWidth = 960
RenderWindowHeight = 720
[Movie]
ShowInputDisplay = False
DumpFrames = %[1]s
DumpFramesSilent = True
[DSP]
DumpAudio = %[1]s
DumpAudioSilent = True
%[4]s`, enabled, speed, settings, volume),
		"Config/GFX.ini": fmt.Sprintf(`[Hardware]
VSync = False
[Settings]
ShowFPS = False
ShowInputDisplay = False
AspectRatio = 0
MSAA = 1
SSAA = False
DumpFramesAsImages = False
DumpFormat = avi
InternalResolutionFrameDumps = True
EFBScale = %d
BitrateKbps = %d
`, scale, bitrate),
		// The shipped GAL.ini forces integral scaling unless the game override
		// also requests the new internal resolution.
		"GameSettings/GAL.ini": fmt.Sprintf("[Video_Settings]\nEFBScale = %d\n", scale),
	}
	for rel, body := range config {
		if e = os.WriteFile(filepath.Join(user, filepath.FromSlash(rel)), []byte(body), 0600); e != nil {
			return nil, e
		}
	}
	args := []string{"--exec", req.ISO, "--batch", "--slippi-input", comm, "--output-directory", dump, "--user", user, "--cout"}
	if !req.PlayOnly {
		args = append(args, "--hide-seekbar")
	}
	if name := req.videoBackend(); name != "" {
		args = append(args, "--video_backend", name)
	}
	return args, nil
}

func (req DolphinRequest) videoBackend() string {
	if req.openGL && req.Preview && !req.PlayOnly && (req.Height == 1080 || req.Height == 528) && req.StartFrame == -123 {
		return "OGL"
	}
	return playbackBackend(req.Dolphin)
}

func playbackBackend(path string) string {
	// Use the renderer the user has already tested when it is known. Read only
	// the backend name, never import old dump directories or user overrides.
	if f, err := os.Open(filepath.Join(filepath.Dir(path), "User", "Config", "Dolphin.ini")); err == nil {
		b, _ := io.ReadAll(io.LimitReader(f, 1<<20))
		f.Close()
		for _, line := range strings.Split(string(b), "\n") {
			key, name, ok := strings.Cut(line, "=")
			if !ok || !strings.EqualFold(strings.TrimSpace(key), "GFXBackend") {
				continue
			}
			switch name = strings.TrimSpace(name); name {
			case "DX11", "D3D", "D3D12", "Vulkan", "OGL":
				return name
			}
			break
		}
	}
	return ""
}

// stdout and stderr are joined by os/exec. Handle partial lines, CRLF and
// ordinary log noise without retaining the whole stream for long replays.
type playbackOutput struct {
	line   []byte
	events chan string
}

func (p *playbackOutput) Write(b []byte) (int, error) {
	n := len(b)
	for len(b) > 0 {
		k := bytes.IndexByte(b, '\n')
		last := k < 0
		if last {
			k = len(b)
		}
		if len(p.line) < 4096 {
			p.line = append(p.line, b[:min(k, 4096-len(p.line))]...)
		}
		if last {
			break
		}
		s := strings.TrimSpace(string(p.line))
		p.line = p.line[:0]
		if strings.HasPrefix(s, "[CURRENT_FRAME]") || strings.HasPrefix(s, "[GAME_END_FRAME]") || strings.HasPrefix(s, "[NO_GAME]") {
			p.events <- s
		}
		b = b[k+1:]
	}
	return n, nil
}

func drivePlayback(ctx context.Context, req DolphinRequest, stage string, args []string, report func(string)) (DolphinResult, error) {
	var res DolphinResult
	res.TrimEnd = req.EndFrame - req.StartFrame + 1
	events := make(chan string, 256)
	output := &playbackOutput{events: events}
	cmd := exec.Command(filepath.Join(stage, filepath.Base(req.Dolphin)), args...)
	cmd.Dir = stage
	cmd.Stdout = output
	cmd.Stderr = output
	cmd.WaitDelay = 3 * time.Second
	if req.Preview {
		preparePreviewProcess(cmd)
	}
	applyFinderPriority(ctx, cmd)
	if e := cmd.Start(); e != nil {
		return res, fmt.Errorf("Could not start Slippi Playback Dolphin: %w", e)
	}
	finished := make(chan error, 1)
	go func() { finished <- cmd.Wait(); close(events) }()
	tick := time.NewTicker(200 * time.Millisecond)
	if req.Preview {
		hidePreviewWindows(cmd.Process.Pid)
		tick.Reset(60 * time.Millisecond)
	}
	defer tick.Stop()
	var seen, started, completed, stopping bool
	var stopAt, killAt time.Time
	var stopReason error
	deadline := time.Now().Add(2 * time.Minute)
	lastReport := time.Time{}
	highest := req.StartFrame - 2
	shortAllowance := 2
	if req.Preview {
		shortAllowance = 3
	}
	cancel := ctx.Done()
	for {
		select {
		case <-cancel:
			cancel = nil
			stopReason = ctx.Err()
			_ = cmd.Process.Kill()
			stopping = true
		case now := <-tick.C:
			if req.Preview && !stopping {
				hidePreviewWindows(cmd.Process.Pid)
			}
			switch {
			case stopping:
				if !killAt.IsZero() && now.After(killAt) {
					_ = cmd.Process.Kill()
					killAt = time.Time{}
				}
			case !stopAt.IsZero() && now.After(stopAt):
				stopping = true
				killAt = now.Add(8 * time.Second)
				closePlayback(cmd.Process)
			case !deadline.IsZero() && now.After(deadline):
				stopping = true
				stopReason = errors.New("Slippi Playback stopped reporting frames. Check the game image and test this replay in Slippi Launcher.")
				_ = cmd.Process.Kill()
			}
		case line, ok := <-events:
			if !ok {
				err := <-finished
				res.cleanExit = err == nil
				if ctx.Err() != nil {
					return res, ctx.Err()
				}
				if stopReason != nil {
					return res, stopReason
				}
				if !seen {
					why := ""
					if err != nil {
						why = " (" + err.Error() + ")"
					}
					return res, fmt.Errorf("Playback exited before reaching the chosen range%s. Check the replay, game and Slippi Launcher playback installation.", why)
				}
				if !req.PlayOnly && res.LastFrame < req.EndFrame-shortAllowance {
					return res, fmt.Errorf("Playback ended at frame %d before selected frame %d. Choose an earlier end or let playback finish.", res.LastFrame, req.EndFrame)
				}
				if err != nil && !stopping && !completed {
					return res, fmt.Errorf("Slippi Playback exited unexpectedly: %w", err)
				}
				return res, nil
			}
			if strings.HasPrefix(line, "[NO_GAME]") {
				if !started && !seen {
					continue
				}
				if !completed {
					stopAt = time.Now().Add(350 * time.Millisecond)
				}
				completed = true
				continue
			}
			parts := strings.Fields(line)
			if len(parts) < 2 {
				continue
			}
			frame, err := strconv.Atoi(parts[1])
			if err != nil {
				continue
			}
			if parts[0] == "[GAME_END_FRAME]" {
				if !started {
					started = true
					// Fast-forward is silent until the requested frame is reached.
					deadline = time.Now().Add(2*time.Minute + time.Duration(max(req.StartFrame, 0))*time.Second/15)
					if req.Preview {
						report("Preparing match video…")
					} else {
						report(fmt.Sprintf("Opening replay at frame %d…", req.StartFrame))
					}
				}
				continue
			}
			if !seen {
				res.FirstFrame = frame
				seen = true
				if req.Preview {
					tick.Reset(300 * time.Millisecond)
				}
			}
			res.LastFrame = frame
			if frame > highest {
				highest = frame
				if req.PlayOnly {
					deadline = time.Time{}
				} else {
					// Repeating the same frame while waiting on a stalled .slp
					// must not reset the watchdog.
					deadline = time.Now().Add(90 * time.Second)
				}
			}
			if frame >= req.EndFrame && stopAt.IsZero() {
				stopAt = time.Now().Add(5 * time.Second)
			} else if req.Preview && frame >= req.EndFrame-shortAllowance && stopAt.IsZero() {
				// A natural match ending sometimes lacks the NO_GAME line.
				// Allow the last pictures and the AVI index to flush.
				deadline = time.Now().Add(8 * time.Second)
				stopAt = time.Now().Add(6 * time.Second)
			}
			if req.Preview && time.Since(lastReport) >= 250*time.Millisecond {
				lastReport = time.Now()
				current := min(req.EndFrame, max(frame, req.StartFrame))
				if req.OnFrame != nil {
					req.OnFrame(current)
				}
				report(fmt.Sprintf("Preparing match video · %.0f%%", 100*float64(current-req.StartFrame+1)/float64(res.TrimEnd)))
			} else if !req.Preview && time.Since(lastReport) >= time.Second {
				lastReport = time.Now()
				action := "Recording"
				if req.PlayOnly {
					action = "Playing"
				}
				report(fmt.Sprintf("%s frame %d of %d…", action, min(req.EndFrame, max(frame, req.StartFrame)), req.EndFrame))
			}
		}
	}
}

func playbackDumps(stage string) ([]string, string, error) {
	// Check only this job's private directories, never a prior user capture.
	var videos []string
	var audio string
	for _, dir := range []string{filepath.Join(stage, "Dump"), filepath.Join(stage, "User", "Dump", "Frames"), filepath.Join(stage, "User", "Dump", "Audio")} {
		items, err := os.ReadDir(dir)
		if os.IsNotExist(err) {
			continue
		}
		if err != nil {
			return nil, "", err
		}
		var parts []string
		for _, item := range items {
			if !item.Type().IsRegular() {
				continue
			}
			name := strings.ToLower(item.Name())
			file := filepath.Join(dir, item.Name())
			info, e := item.Info()
			if e != nil {
				return nil, "", e
			}
			if name == "dspdump.wav" && info.Size() > 44 && audio == "" {
				audio = file
			}
			if strings.HasPrefix(name, "framedump") && strings.HasSuffix(name, ".avi") && info.Size() > 0 {
				if idx, e := strconv.Atoi(strings.TrimSuffix(strings.TrimPrefix(name, "framedump"), ".avi")); e == nil && idx >= 0 {
					parts = append(parts, file)
				}
			}
		}
		if len(videos) == 0 {
			videos = parts
		}
	}
	if len(videos) == 0 {
		return nil, "", errors.New("Slippi finished without a video dump. Verify that playback works in Slippi Launcher and that the destination has free space.")
	}
	part := func(p string) int {
		base := filepath.Base(p)
		idx, _ := strconv.Atoi(base[len("framedump") : len(base)-4])
		return idx
	}
	sort.Slice(videos, func(i, j int) bool { return part(videos[i]) < part(videos[j]) })
	for j, v := range videos {
		if part(v) != j {
			return nil, "", fmt.Errorf("Video dump part %d is missing. Capture the replay again.", j)
		}
	}
	return videos, audio, nil
}

func runDolphin(ctx context.Context, req DolphinRequest, report func(string)) (res DolphinResult, err error) {
	if e := ctx.Err(); e != nil {
		return res, e
	}
	if report == nil {
		report = func(string) {}
	}
	if req.StartFrame < -123 || req.EndFrame < req.StartFrame || req.EndFrame > 2147483600 {
		return res, errors.New("Choose an inclusive Slippi frame range beginning at or after -123.")
	}
	if req.WorkDir == "" {
		return res, errors.New("Specify a temporary working directory for playback.")
	}
	for _, path := range []*string{&req.Dolphin, &req.ISO, &req.Replay, &req.WorkDir} {
		if *path, err = filepath.Abs(*path); err != nil {
			return res, err
		}
	}
	if err = validatePlayback(req.Dolphin); err != nil {
		return res, err
	}
	if err = isGame(req.ISO); err != nil {
		return res, err
	}
	if info, e := os.Stat(req.Replay); e != nil || !info.Mode().IsRegular() || !strings.EqualFold(filepath.Ext(req.Replay), ".slp") {
		return res, errors.New("Select an available .slp replay file.")
	}
	if err = os.MkdirAll(req.WorkDir, 0700); err != nil {
		return res, err
	}
	stage, e := os.MkdirTemp(req.WorkDir, "pb-")
	if e != nil {
		return res, e
	}
	defer func() {
		if err != nil || req.PlayOnly {
			_ = os.RemoveAll(stage)
		}
	}()
	report("Preparing a private Slippi Playback folder…")
	if e = stagePlayback(ctx, req.Dolphin, stage); e != nil {
		return res, fmt.Errorf("Could not prepare Playback files: %w", e)
	}
	args, e := writePlaybackJob(req, stage)
	if e != nil {
		return res, e
	}
	if e = ctx.Err(); e != nil {
		return res, e
	}
	var shaderTool, shaderGame os.FileInfo
	if req.shaderCache() != nil {
		shaderTool, shaderGame = shaderFileIdentity(req.Dolphin), shaderFileIdentity(req.ISO)
		req.warmShaders(stage)
	}
	report("Starting Slippi Playback Dolphin…")
	if req.clockStage != nil {
		req.clockStage(stage)
		defer func() {
			if err != nil {
				req.clockStage("") // release the reader before removing a failed capture
			}
		}()
	}
	res, err = drivePlayback(ctx, req, stage, args, report)
	if err != nil || req.PlayOnly {
		return res, err
	}
	res.TrimStart = req.captureLead()
	res.TrimEnd += res.TrimStart
	res.Videos, res.Audio, err = playbackDumps(stage)
	if err == nil && shaderTool != nil && shaderGame != nil {
		res.shaderStage, res.shaderTool, res.shaderGame = stage, shaderTool, shaderGame
	}
	if err == nil && res.Audio == "" {
		report("Playback supplied no DSP audio. The recording will be silent.")
	}
	return res, err
}
