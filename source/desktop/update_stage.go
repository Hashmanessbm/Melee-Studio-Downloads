package main

import (
	"archive/zip"
	"bytes"
	"context"
	"crypto/sha256"
	"encoding/hex"
	"errors"
	"io"
	"os"
	"path"
	"path/filepath"
	"strings"
)

const (
	stageManifest    = "Support Files/About/SHA256.txt"
	stageEncoder     = "Support Files/tools/ffmpeg.exe"
	stageMaxManifest = 16 << 10
	stageMaxBytes    = 1 << 30
)

var (
	errPatchBase     = errors.New("This patch needs a different copy of FFmpeg. Use the complete download.")
	errStageInvalid  = errors.New("The update contents failed verification. Download the official release again.")
	errStageWrite    = errors.New("Cannot install beside Studio. Check disk space and folder permissions or use the manual download.")
	errStageConflict = errors.New("The destination already exists with different contents. Move it or use a fresh folder for the manual download.")
)

// Always write fixed local names, never paths chosen by the archive. A patch
// omits only the bundled encoder. Its manifest still covers the entire edition.
func stageNames(full bool) []string {
	// Process the encoder first so an unusable patch can fall back promptly,
	// and the reported byte total includes it from the first progress event.
	names := []string{
		stageEncoder, "Melee Studio.exe", "README.txt", "Support Files/User Guide.txt",
		"Support Files/About/GPL-3.txt", "Support Files/About/Go License.txt",
		"Support Files/About/Imageio License.txt", "Support Files/About/Third Party.txt",
		"Support Files/About/Source.zip",
	}
	if full {
		for _, program := range []string{
			"Melee Clipper", "Combo Cinema", "Rhythm Arcade", "Ghost Inputs",
			"Combo Anatomy", "Retro Broadcast", "Theme Studio", "Vertical Arcade",
			"Montage Factory", "Melee DNA", "Rival Tracker", "Punish Optimizer",
			"Melee Wrapped", "Achievement Arcade",
		} {
			names = append(names, "Standalone Apps/"+program+".exe")
		}
	}
	return names
}

func stageLimit(name string) int64 {
	switch {
	case name == stageManifest:
		return stageMaxManifest
	case name == stageEncoder:
		return 512 << 20
	case strings.HasSuffix(name, ".exe"), strings.HasSuffix(name, ".zip"):
		return 128 << 20
	default:
		return 4 << 20
	}
}

func stageChecksums(manifest []byte, full bool) (map[string]string, error) {
	lines := strings.Split(strings.TrimSuffix(strings.ReplaceAll(string(manifest), "\r\n", "\n"), "\n"), "\n")
	names := stageNames(full)
	if len(lines) != len(names) {
		return nil, errStageInvalid
	}
	sums := make(map[string]string, len(lines)+1)
	for _, line := range lines {
		digest, name, ok := strings.Cut(line, "  ")
		if !ok || len(digest) != 64 || sums[name] != "" {
			return nil, errStageInvalid
		}
		if _, err := hex.DecodeString(digest); err != nil {
			return nil, errStageInvalid
		}
		sums[name] = strings.ToLower(digest)
	}
	for _, name := range names {
		if sums[name] == "" {
			return nil, errStageInvalid
		}
	}
	h := sha256.Sum256(manifest)
	sums[stageManifest] = hex.EncodeToString(h[:])
	return sums, nil
}

type stagePlan struct {
	entries map[string]*zip.File
	sums    map[string]string
	total   int64
}

func readStagePlan(r *zip.Reader, full, patch bool) (stagePlan, error) {
	plan := stagePlan{entries: make(map[string]*zip.File)}
	names := stageNames(full)
	if patch {
		names = names[1:]
	}
	if len(r.File) != len(names)+1 {
		return plan, errStageInvalid
	}
	for _, f := range r.File {
		if plan.entries[f.Name] != nil || !f.Mode().IsRegular() || f.Flags&1 != 0 ||
			(f.Method != zip.Store && f.Method != zip.Deflate) || f.UncompressedSize64 == 0 || f.UncompressedSize64 > uint64(stageLimit(f.Name)) {
			return plan, errStageInvalid
		}
		plan.total += int64(f.UncompressedSize64)
		if plan.total > stageMaxBytes {
			return plan, errStageInvalid
		}
		plan.entries[f.Name] = f
	}
	for _, name := range append(names, stageManifest) {
		if plan.entries[name] == nil {
			return plan, errStageInvalid
		}
	}
	f, err := plan.entries[stageManifest].Open()
	if err != nil {
		return plan, errStageInvalid
	}
	defer f.Close()
	data, err := io.ReadAll(io.LimitReader(f, stageMaxManifest+1))
	if err != nil || len(data) > stageMaxManifest {
		return plan, errStageInvalid
	}
	plan.sums, err = stageChecksums(data, full)
	return plan, err
}

// Reject links, even when they point back inside the same installation.
func openStageRoot(dir string) (*os.Root, error) {
	info, e := os.Lstat(dir)
	if e != nil || !info.IsDir() || info.Mode()&os.ModeSymlink != 0 {
		return nil, errStageInvalid
	}
	root, e := os.OpenRoot(dir)
	if e != nil {
		return nil, errStageInvalid
	}
	if actual, err := root.Stat("."); err != nil || !os.SameFile(info, actual) {
		root.Close()
		return nil, errStageInvalid
	}
	return root, nil
}

func openStageFile(root *os.Root, name string) (*os.File, int64, error) {
	for d := path.Dir(name); d != "."; d = path.Dir(d) {
		info, err := root.Lstat(d)
		if err != nil || !info.IsDir() || info.Mode()&os.ModeSymlink != 0 {
			return nil, 0, errStageInvalid
		}
	}
	info, err := root.Lstat(name)
	if err != nil || !info.Mode().IsRegular() || info.Size() < 1 || info.Size() > stageLimit(name) {
		return nil, 0, errStageInvalid
	}
	f, err := root.Open(name)
	if err != nil {
		return nil, 0, errStageInvalid
	}
	actual, err := f.Stat()
	if err != nil || !actual.Mode().IsRegular() || !os.SameFile(actual, info) || actual.Size() != info.Size() {
		f.Close()
		return nil, 0, errStageInvalid
	}
	return f, info.Size(), nil
}

func copyStageFile(ctx context.Context, dest io.Writer, src io.Reader, size int64, digest string, onBytes func(int64)) error {
	hash := sha256.New()
	out := io.MultiWriter(dest, hash)
	buf := make([]byte, 128<<10)
	// Always read through EOF to validate the ZIP entry's CRC too.
	for {
		if err := ctx.Err(); err != nil {
			return err
		}
		n, err := src.Read(buf)
		if int64(n) > size {
			return errStageInvalid
		}
		if n > 0 {
			if _, e := out.Write(buf[:n]); e != nil {
				return errStageWrite
			}
			size -= int64(n)
			if onBytes != nil {
				onBytes(int64(n))
			}
		}
		if err == io.EOF {
			break
		}
		if err != nil || n == 0 {
			return errStageInvalid
		}
	}
	if size != 0 || hex.EncodeToString(hash.Sum(nil)) != digest {
		return errStageInvalid
	}
	return ctx.Err()
}

// Enforce an exact tree. For example, a foreign DLL next to the executable
// must prevent reuse even if all the files listed in the manifest match.
func exactStageLayout(root *os.Root, full bool) error {
	dirs := map[string]map[string]bool{".": {}}
	for _, name := range append(stageNames(full), stageManifest) {
		for p := name; p != "."; p = path.Dir(p) {
			d := path.Dir(p)
			if dirs[d] == nil {
				dirs[d] = map[string]bool{}
			}
			dirs[d][path.Base(p)] = p != name
		}
	}
	for dir, expected := range dirs {
		f, e := root.Open(dir)
		if e != nil {
			return errStageInvalid
		}
		entries, e := f.ReadDir(len(expected) + 1)
		f.Close()
		if e != nil && e != io.EOF || len(entries) != len(expected) {
			return errStageInvalid
		}
		for _, entry := range entries {
			wantDir, ok := expected[entry.Name()]
			if !ok || entry.Type()&os.ModeSymlink != 0 || entry.IsDir() != wantDir {
				return errStageInvalid
			}
		}
	}
	return nil
}

// The expected manifest digest comes from the already authenticated download,
// never from the installed directory. Run this again immediately before launch.
func verifyStagedUpdate(ctx context.Context, root, manifestHash string, full bool) error {
	if err := ctx.Err(); err != nil {
		return err
	}
	dir, err := openStageRoot(root)
	if err != nil {
		return err
	}
	defer dir.Close()
	if err = exactStageLayout(dir, full); err != nil {
		return err
	}
	f, n, err := openStageFile(dir, stageManifest)
	if err != nil {
		return err
	}
	var data bytes.Buffer
	err = copyStageFile(ctx, &data, f, n, manifestHash, nil)
	f.Close()
	if err != nil {
		return err
	}
	sums, err := stageChecksums(data.Bytes(), full)
	if err != nil {
		return err
	}
	total := n
	for _, name := range stageNames(full) {
		f, n, err := openStageFile(dir, name)
		if err != nil {
			return err
		}
		total += n
		if total > stageMaxBytes {
			f.Close()
			return errStageInvalid
		}
		err = copyStageFile(ctx, io.Discard, f, n, sums[name], nil)
		f.Close()
		if err != nil {
			return err
		}
	}
	return ctx.Err()
}

func (p stagePlan) unpack(ctx context.Context, src *os.Root, target string, full, patch bool, progress func(int64, int64)) error {
	dir, err := openStageRoot(target)
	if err != nil {
		return errStageWrite
	}
	defer dir.Close()
	dirs := []string{"Support Files", "Support Files/About", "Support Files/tools"}
	if full {
		dirs = append(dirs, "Standalone Apps")
	}
	for _, d := range dirs {
		if dir.Mkdir(d, 0700) != nil {
			return errStageWrite
		}
	}
	var done int64
	report := func(n int64) {
		done += n
		if progress != nil {
			progress(done, p.total)
		}
	}
	for _, name := range append(stageNames(full), stageManifest) {
		if e := ctx.Err(); e != nil {
			return e
		}
		var input io.ReadCloser
		var size int64
		reuse := patch && name == stageEncoder
		if reuse {
			input, size, err = openStageFile(src, stageEncoder)
			if err != nil {
				return errPatchBase
			}
			p.total += size
			if p.total > stageMaxBytes {
				input.Close()
				return errStageInvalid
			}
		} else {
			entry := p.entries[name]
			size = int64(entry.UncompressedSize64)
			input, err = entry.Open()
			if err != nil {
				return errStageInvalid
			}
		}
		out, e := dir.OpenFile(name, os.O_WRONLY|os.O_CREATE|os.O_EXCL, 0600)
		if e != nil {
			input.Close()
			return errStageWrite
		}
		e = copyStageFile(ctx, out, input, size, p.sums[name], report)
		input.Close()
		closeErr := out.Close()
		if closeErr != nil {
			return errStageWrite
		}
		if reuse && errors.Is(e, errStageInvalid) {
			return errPatchBase
		}
		if e != nil {
			return e
		}
	}
	return exactStageLayout(dir, full)
}

// No updates are written into the existing app, local library or export folder.
// Stage and promote on the same volume. All handles are closed before renaming.
func stageUpdate(ctx context.Context, root, zipPath, version string, full, patch bool, progress func(int64, int64)) (string, error) {
	if err := ctx.Err(); err != nil {
		return "", err
	}
	root = filepath.Clean(root)
	if !releaseSyntax.MatchString(version) || !filepath.IsAbs(root) || filepath.Dir(root) == root {
		return "", errStageInvalid
	}
	source, err := openStageRoot(root)
	if err != nil {
		return "", err
	}
	defer source.Close()
	info, err := os.Lstat(zipPath)
	if err != nil || !info.Mode().IsRegular() || info.Size() < 1 || info.Size() > stageMaxBytes {
		return "", errStageInvalid
	}
	archive, err := os.Open(zipPath)
	if err != nil {
		return "", errStageInvalid
	}
	defer archive.Close()
	if got, err := archive.Stat(); err != nil || !os.SameFile(got, info) || got.Size() != info.Size() {
		return "", errStageInvalid
	}
	z, err := zip.NewReader(archive, info.Size())
	if err != nil {
		return "", errStageInvalid
	}
	plan, err := readStagePlan(z, full, patch)
	if err != nil {
		return "", err
	}
	label := "Melee Studio " + version
	if full {
		label += " Full"
	}
	parent := filepath.Dir(root)
	dest := filepath.Join(parent, label)
	reuse := func() (string, error) {
		if err := verifyStagedUpdate(ctx, dest, plan.sums[stageManifest], full); err != nil {
			if ctx.Err() != nil {
				return "", ctx.Err()
			}
			return "", errStageConflict
		}
		return dest, nil
	}
	if _, err := os.Lstat(dest); err == nil {
		return reuse()
	} else if !os.IsNotExist(err) {
		return "", errStageWrite
	}
	pending, err := os.MkdirTemp(parent, ".studio-update-*")
	if err != nil {
		return "", errStageWrite
	}
	defer func() {
		if pending != "" {
			os.RemoveAll(pending)
		}
	}()
	if err = plan.unpack(ctx, source, pending, full, patch, progress); err != nil {
		return "", err
	}
	if err = ctx.Err(); err != nil {
		return "", err
	}
	// Another window may have finished the same release while we unpacked it.
	if _, e := os.Lstat(dest); e == nil {
		return reuse()
	} else if !os.IsNotExist(e) {
		return "", errStageWrite
	}
	if err = os.Rename(pending, dest); err != nil {
		if _, e := os.Lstat(dest); e == nil {
			return reuse()
		}
		return "", errStageWrite
	}
	pending = ""
	return dest, nil
}
