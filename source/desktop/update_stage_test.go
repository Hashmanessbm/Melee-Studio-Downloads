package main

import (
	"archive/zip"
	"bytes"
	"context"
	"crypto/sha256"
	"errors"
	"fmt"
	"os"
	"path/filepath"
	"strings"
	"testing"
)

type stageTestEntry struct {
	name string
	data []byte
	mode os.FileMode
}

func stageTestWrite(t *testing.T, name string, data []byte) {
	t.Helper()
	if err := os.MkdirAll(filepath.Dir(name), 0700); err != nil {
		t.Fatal(err)
	}
	if err := os.WriteFile(name, data, 0600); err != nil {
		t.Fatal(err)
	}
}

func stageTestCurrent(t *testing.T) string {
	t.Helper()
	root := filepath.Join(t.TempDir(), "Original Studio")
	stageTestWrite(t, filepath.Join(root, "Melee Studio.exe"), []byte("Original"))
	stageTestWrite(t, filepath.Join(root, "Private.slp"), []byte("Replay"))
	return root
}

func stageTestArchive(t *testing.T, full, patch bool, edit func([]stageTestEntry)) (file, manifestHash string) {
	t.Helper()
	var entries []stageTestEntry
	var manifest bytes.Buffer
	for _, name := range stageNames(full) {
		data := []byte(name)
		fmt.Fprintf(&manifest, "%x  %s\r\n", sha256.Sum256(data), name)
		if name != stageEncoder || !patch {
			entries = append(entries, stageTestEntry{name, data, 0644})
		}
	}
	entries = append(entries, stageTestEntry{stageManifest, manifest.Bytes(), 0644})
	if edit != nil {
		edit(entries)
	}
	var buf bytes.Buffer
	zw := zip.NewWriter(&buf)
	for _, entry := range entries {
		h := &zip.FileHeader{Name: entry.name, Method: zip.Deflate}
		h.SetMode(entry.mode)
		w, err := zw.CreateHeader(h)
		if err != nil {
			t.Fatal(err)
		}
		if _, err := w.Write(entry.data); err != nil {
			t.Fatal(err)
		}
	}
	if err := zw.Close(); err != nil {
		t.Fatal(err)
	}
	file = filepath.Join(t.TempDir(), "update.zip")
	stageTestWrite(t, file, buf.Bytes())
	return file, fmt.Sprintf("%x", sha256.Sum256(manifest.Bytes()))
}

func stageTestUnchanged(t *testing.T, root string) {
	t.Helper()
	for name, want := range map[string]string{"Melee Studio.exe": "Original", "Private.slp": "Replay"} {
		got, err := os.ReadFile(filepath.Join(root, name))
		if err != nil || string(got) != want {
			t.Errorf("changed current installation file %q", name)
		}
	}
	list, err := os.ReadDir(filepath.Dir(root))
	if err != nil || len(list) != 1 || list[0].Name() != filepath.Base(root) {
		t.Errorf("unexpected leftover files %v (%v)", list, err)
	}
}

func TestUpdateStageEditions(t *testing.T) {
	for _, full := range []bool{false, true} {
		for _, patch := range []bool{false, true} {
			t.Run(fmt.Sprintf("full=%t/patch=%t", full, patch), func(t *testing.T) {
				root := stageTestCurrent(t)
				if patch {
					stageTestWrite(t, filepath.Join(root, stageEncoder), []byte(stageEncoder))
				}
				file, sum := stageTestArchive(t, full, patch, nil)
				var done, total int64
				dest, err := stageUpdate(t.Context(), root, file, "10.1.0", full, patch, func(d, n int64) {
					if d <= done || d > n || total != 0 && total != n {
						t.Errorf("incorrect progress %d of %d", d, n)
					}
					done, total = d, n
				})
				label := "Melee Studio 10.1.0"
				if full {
					label += " Full"
				}
				if err != nil || dest != filepath.Join(filepath.Dir(root), label) || done != total || done == 0 {
					t.Fatalf("stage %q %v (%d/%d)", dest, err, done, total)
				}
				if err = verifyStagedUpdate(t.Context(), dest, sum, full); err != nil {
					t.Fatal(err)
				}
				if patch {
					original, e := os.Stat(filepath.Join(root, stageEncoder))
					if e != nil {
						t.Fatal(e)
					}
					copy, e := os.Stat(filepath.Join(dest, stageEncoder))
					if e != nil || os.SameFile(original, copy) {
						t.Fatal("encoder not copied independently")
					}
				}
				again, err := stageUpdate(t.Context(), root, file, "10.1.0", full, patch, nil)
				if err != nil || again != dest {
					t.Fatalf("idempotent retry %q %v", again, err)
				}
				if verifyStagedUpdate(t.Context(), dest, strings.Repeat("0", 64), full) == nil {
					t.Fatal("accepted an unauthenticated manifest")
				}
				stageTestWrite(t, filepath.Join(dest, "Melee Studio.exe"), []byte("changed"))
				if verifyStagedUpdate(t.Context(), dest, sum, full) == nil {
					t.Fatal("accepted a changed executable")
				}
				if _, err = stageUpdate(t.Context(), root, file, "10.1.0", full, patch, nil); !errors.Is(err, errStageConflict) {
					t.Fatalf("unexpected conflict result %v", err)
				}
				if got, e := os.ReadFile(filepath.Join(dest, "Melee Studio.exe")); e != nil || string(got) != "changed" {
					t.Fatal("overwrote conflicting file")
				}
				if err = os.RemoveAll(dest); err != nil {
					t.Fatal(err)
				}
				stageTestUnchanged(t, root)
			})
		}
	}
}

func TestUpdateStageRejectsBadArchives(t *testing.T) {
	for name, edit := range map[string]func([]stageTestEntry){
		"traversal":      func(e []stageTestEntry) { e[1].name = "../Original Studio/Melee Studio.exe" },
		"drive":          func(e []stageTestEntry) { e[1].name = "C:/Melee Studio.exe" },
		"backslashes":    func(e []stageTestEntry) { e[1].name = "..\\Original Studio\\Melee Studio.exe" },
		"stream":         func(e []stageTestEntry) { e[1].name += ":data" },
		"duplicate":      func(e []stageTestEntry) { e[1].name = e[2].name },
		"case alias":     func(e []stageTestEntry) { e[1].name = strings.ToUpper(e[2].name) },
		"link":           func(e []stageTestEntry) { e[1].mode = os.ModeSymlink | 0777 },
		"empty":          func(e []stageTestEntry) { e[1].data = nil },
		"payload":        func(e []stageTestEntry) { e[1].data = []byte("bad") },
		"manifest hash":  func(e []stageTestEntry) { e[len(e)-1].data[0] = 'x' },
		"manifest extra": func(e []stageTestEntry) { e[len(e)-1].data = append(e[len(e)-1].data, e[len(e)-1].data...) },
		"manifest name": func(e []stageTestEntry) {
			e[len(e)-1].data = bytes.Replace(e[len(e)-1].data, []byte(stageEncoder), []byte("other.exe"), 1)
		},
		"manifest duplicate": func(e []stageTestEntry) {
			e[len(e)-1].data = bytes.Replace(e[len(e)-1].data, []byte(stageEncoder), []byte(e[1].name), 1)
		},
		"manifest size": func(e []stageTestEntry) { e[len(e)-1].data = make([]byte, stageMaxManifest+1) },
		"document size": func(e []stageTestEntry) { e[2].data = make([]byte, stageLimit(e[2].name)+1) },
	} {
		t.Run(name, func(t *testing.T) {
			root := stageTestCurrent(t)
			file, _ := stageTestArchive(t, false, false, edit)
			if _, err := stageUpdate(t.Context(), root, file, "10.1.0", false, false, nil); !errors.Is(err, errStageInvalid) {
				t.Errorf("unexpected result %v", err)
			}
			stageTestUnchanged(t, root)
		})
	}
}

func TestUpdateStagePatchFallback(t *testing.T) {
	root := stageTestCurrent(t)
	patch, _ := stageTestArchive(t, false, true, nil)
	complete, _ := stageTestArchive(t, false, false, nil)
	for _, version := range []string{"../unsafe", "10.0.0/full", "010.1.0", "10.0.0-beta", "10.0", ""} {
		if _, err := stageUpdate(t.Context(), root, complete, version, false, false, nil); !errors.Is(err, errStageInvalid) {
			t.Errorf("version %q: %v", version, err)
		}
	}
	for _, test := range []struct {
		file          string
		full, partial bool
	}{{patch, false, false}, {complete, false, true}, {complete, true, false}} {
		if _, err := stageUpdate(t.Context(), root, test.file, "10.1.0", test.full, test.partial, nil); !errors.Is(err, errStageInvalid) {
			t.Errorf("accepted other package type %v", err)
		}
	}
	for _, contents := range []string{"", "old encoder"} {
		if contents != "" {
			stageTestWrite(t, filepath.Join(root, stageEncoder), []byte(contents))
		}
		if _, err := stageUpdate(t.Context(), root, patch, "10.1.0", false, true, nil); !errors.Is(err, errPatchBase) {
			t.Errorf("expected fallback signal, got %v", err)
		}
		stageTestUnchanged(t, root)
	}
	if _, err := stageUpdate(t.Context(), root, complete, "10.1.0", false, false, nil); err != nil {
		t.Fatal(err)
	}
}

func TestUpdateStageRejectsLinks(t *testing.T) {
	for _, dir := range []bool{false, true} {
		root := stageTestCurrent(t)
		file, _ := stageTestArchive(t, false, true, nil)
		original := filepath.Join(root, "real", "ffmpeg.exe")
		stageTestWrite(t, original, []byte(stageEncoder))
		link := filepath.Join(root, stageEncoder)
		if dir {
			link, original = filepath.Dir(link), filepath.Dir(original)
		}
		if err := os.MkdirAll(filepath.Dir(link), 0700); err != nil {
			t.Fatal(err)
		}
		rel, err := filepath.Rel(filepath.Dir(link), original)
		if err != nil {
			t.Fatal(err)
		}
		if err = os.Symlink(rel, link); err != nil {
			t.Skipf("symlinks unavailable: %v", err)
		}
		if _, err = stageUpdate(t.Context(), root, file, "10.1.0", false, true, nil); !errors.Is(err, errPatchBase) {
			t.Errorf("accepted linked encoder %v", err)
		}
		stageTestUnchanged(t, root)
	}
}

func TestUpdateStageCancellation(t *testing.T) {
	root := stageTestCurrent(t)
	file, _ := stageTestArchive(t, true, false, nil)
	for _, atEnd := range []bool{false, true} {
		ctx, cancel := context.WithCancel(t.Context())
		_, err := stageUpdate(ctx, root, file, "10.1.0", true, false, func(done, total int64) {
			if !atEnd || done == total {
				cancel()
			}
		})
		cancel()
		if !errors.Is(err, context.Canceled) {
			t.Fatalf("unexpected cancellation result %v", err)
		}
		stageTestUnchanged(t, root)
	}
}

func TestUpdateStageConcurrent(t *testing.T) {
	root := stageTestCurrent(t)
	file, sum := stageTestArchive(t, true, false, nil)
	dest := filepath.Join(filepath.Dir(root), "Melee Studio 10.1.0 Full")
	done := make(chan error, 2)
	for range 2 {
		go func() {
			path, err := stageUpdate(t.Context(), root, file, "10.1.0", true, false, nil)
			if path != dest && err == nil {
				err = fmt.Errorf("unexpected path %q", path)
			}
			done <- err
		}()
	}
	for range 2 {
		if err := <-done; err != nil {
			t.Error(err)
		}
	}
	if err := verifyStagedUpdate(t.Context(), dest, sum, true); err != nil {
		t.Fatal(err)
	}
	stageTestWrite(t, filepath.Join(dest, "version.dll"), []byte("unexpected"))
	if verifyStagedUpdate(t.Context(), dest, sum, true) == nil {
		t.Fatal("accepted an extra DLL")
	}
}

func TestUpdateStagePreservesExistingDestination(t *testing.T) {
	file, _ := stageTestArchive(t, false, false, nil)
	for _, when := range []string{"existing", "during extraction"} {
		t.Run(when, func(t *testing.T) {
			root := stageTestCurrent(t)
			dest := filepath.Join(filepath.Dir(root), "Melee Studio 10.1.0")
			create := func() {
				if err := os.Mkdir(dest, 0700); err != nil {
					t.Fatal(err)
				}
			}
			if when == "existing" {
				create()
			}
			_, err := stageUpdate(t.Context(), root, file, "10.1.0", false, false, func(done, total int64) {
				if when == "during extraction" && done == total {
					create()
				}
			})
			if !errors.Is(err, errStageConflict) {
				t.Fatalf("expected conflict, got %v", err)
			}
			if list, e := os.ReadDir(dest); e != nil || len(list) != 0 {
				t.Fatal("changed an existing empty directory")
			}
			if err := os.Remove(dest); err != nil {
				t.Fatal(err)
			}
			stageTestUnchanged(t, root)
		})
	}
}

func TestUpdateStageRejectsLinkedDestination(t *testing.T) {
	root := stageTestCurrent(t)
	file, sum := stageTestArchive(t, false, false, nil)
	dest, err := stageUpdate(t.Context(), root, file, "10.1.0", false, false, nil)
	if err != nil {
		t.Fatal(err)
	}
	link := filepath.Join(filepath.Dir(root), "Melee Studio 10.1.1")
	if err := os.Symlink(dest, link); err != nil {
		t.Skipf("symlinks unavailable: %v", err)
	}
	if verifyStagedUpdate(t.Context(), link, sum, false) == nil {
		t.Fatal("accepted linked destination")
	}
	if _, err := stageUpdate(t.Context(), root, file, "10.1.1", false, false, nil); !errors.Is(err, errStageConflict) {
		t.Fatalf("expected conflict for linked target, got %v", err)
	}
}
