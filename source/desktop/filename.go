package main

import (
	"errors"
	"os"
	"path/filepath"
	"regexp"
	"strconv"
	"strings"
	"unicode"
	"unicode/utf8"
)

// Device names remain reserved even before another extension or trailing spaces.
var exportDevice = regexp.MustCompile(`(?i)^(CON|PRN|AUX|NUL|CLOCK\$|CONIN\$|CONOUT\$|(COM|LPT)[0-9¹²³])$`)

func exportStem(requested string) string {
	// Treat the entire input as a title. It can never supply a path or stream.
	name := strings.Map(func(r rune) rune {
		if unicode.IsControl(r) || strings.ContainsRune(`<>:"/\|?*`, r) {
			return '_'
		}
		return r
	}, strings.TrimSpace(requested))
	trim := func(s string) string {
		return strings.TrimRightFunc(s, func(r rune) bool { return unicode.IsSpace(r) || r == '.' })
	}
	// Leave room for a duplicate suffix and extension on both NTFS and systems
	// with a 255-byte component limit. Never split a multi-byte character.
	if len(name) > 230 {
		n := 230
		for !utf8.RuneStart(name[n]) {
			n--
		}
		name = name[:n]
	}
	name = trim(name)
	for len(name) >= 4 && strings.EqualFold(name[len(name)-4:], ".mp4") {
		name = trim(name[:len(name)-4])
	}
	name = strings.TrimLeftFunc(name, func(r rune) bool { return unicode.IsSpace(r) || r == '.' })
	if name == "" {
		return "Clip"
	}
	first, _, _ := strings.Cut(name, ".")
	if exportDevice.MatchString(strings.TrimSpace(first)) {
		name = "_" + name
	}
	return name
}

// Reserve the final name atomically, including when another program exports
// the same title at the same time. Existing files are never opened for writing.
func createExport(folder, requested string) (*os.File, error) {
	stem := exportStem(requested)
	for i := 1; i <= 99999; i++ {
		suffix := ""
		if i > 1 {
			suffix = " (" + strconv.Itoa(i) + ")"
		}
		file, err := os.OpenFile(filepath.Join(folder, stem+suffix+".mp4"), os.O_CREATE|os.O_WRONLY|os.O_EXCL, 0600)
		if !errors.Is(err, os.ErrExist) {
			return file, err
		}
	}
	return nil, errors.New("Too many exports have this name. Choose another clip name.")
}
