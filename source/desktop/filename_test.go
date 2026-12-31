package main

import (
	"os"
	"path/filepath"
	"strings"
	"testing"
	"unicode/utf8"
)

func TestExportStem(t *testing.T) {
	for requested, want := range map[string]string{
		"  Falcon's reverse knee 🎮.MP4.mp4  ": "Falcon's reverse knee 🎮",
		"夢の泉 – 3.5":                           "夢の泉 – 3.5",
		" A  B...  ":                          "A  B",
		"":                                    "Clip",
		".mp4":                                "Clip",
		"..":                                  "Clip",
		"CON":                                 "_CON",
		"nUL .mov.mp4":                        "_nUL .mov",
		"cOm¹.mp4":                            "_cOm¹",
		"LPT9":                                "_LPT9",
		"CONOUT$":                             "_CONOUT$",
		"PRNter":                              "PRNter",
		"LPT10":                               "LPT10",
		"a\tb\nc\x00d":                        "a_b_c_d",
		`a<b>c:d"e/f\g|h?i*j`:                 "a_b_c_d_e_f_g_h_i_j",
	} {
		if got := exportStem(requested); got != want {
			t.Errorf("exportStem(%q) = %q, want %q", requested, got, want)
		}
	}
	long := exportStem(strings.Repeat("🦅", 1000) + ".mp4")
	if !utf8.ValidString(long) || len(long) > 230 || long != strings.Repeat("🦅", 57) {
		t.Errorf("unexpected truncated title %q", long)
	}
}

func TestExportNameCollision(t *testing.T) {
	dir := t.TempDir()
	data := "0000ftypisom" + strings.Repeat("a", 256)
	for _, want := range []string{"Super knee.mp4", "Super knee (2).mp4", "Super knee (3).mp4"} {
		got, err := saveVideo(dir, "Super knee.mp4", strings.NewReader(data))
		if err != nil || got != want {
			t.Fatalf("saved %q instead of %q, err=%v", got, want, err)
		}
	}
	for _, request := range []string{`..\..\out.mp4`, "../../out.mp4", `C:\Video\Clip.mp4`, `\\.\NUL`, "out:stream"} {
		got, err := saveVideo(dir, request, strings.NewReader(data))
		if err != nil || got != filepath.Base(got) || strings.ContainsAny(got, `/\:`) {
			t.Fatalf("unsafe export %q for %q, err=%v", got, request, err)
		}
		if _, err := os.Stat(filepath.Join(dir, got)); err != nil {
			t.Fatal(err)
		}
	}
}

func TestExportConcurrent(t *testing.T) {
	dir := t.TempDir()
	const n = 12
	type result struct {
		name, data string
		err        error
	}
	done := make(chan result, n)
	for i := 0; i < n; i++ {
		go func(i int) {
			data := "0000ftypisom" + strings.Repeat("X", 256+i)
			out, err := saveVideo(dir, "Same name", strings.NewReader(data))
			done <- result{out, data, err}
		}(i)
	}
	seen := make(map[string]bool)
	for i := 0; i < n; i++ {
		r := <-done
		if r.err != nil || seen[r.name] {
			t.Errorf("collision at %q, err=%v", r.name, r.err)
			continue
		}
		seen[r.name] = true
		contents, err := os.ReadFile(filepath.Join(dir, r.name))
		if err != nil || string(contents) != r.data {
			t.Errorf("export %q overwritten, err=%v", r.name, err)
		}
	}
}

func TestExportCleanUp(t *testing.T) {
	dir := t.TempDir()
	if _, err := saveVideo(dir, "Clip", strings.NewReader("0000ftypisom")); err == nil {
		t.Fatal("accepted incomplete video")
	}
	if contents, err := os.ReadDir(dir); err != nil || len(contents) != 0 {
		t.Fatalf("failed export left partial file: %v, err=%v", contents, err)
	}
}
