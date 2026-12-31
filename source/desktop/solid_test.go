package main

import (
	"bytes"
	"crypto/sha256"
	"encoding/binary"
	"fmt"
	"net/http/httptest"
	"os"
	"path/filepath"
	"regexp"
	"strings"
	"testing"
)

const (
	solidTestName    = "PlQQNr.dat"
	solidTestPayload = "synthetic test payload"
	solidTestTable   = 0x2800
	solidTestOffset  = 0x3000
)

// All file contents are arbitrary, including the opaque payload. No game or
// asset is needed to exercise the complete service including the digest gate.
func solidFixture() ([]byte, solidAsset) {
	file := make([]byte, solidTestOffset+len(solidTestPayload))
	copy(file, "GALE01\x00\x02")
	put := binary.BigEndian.PutUint32
	put(file[0x1c:], 0xc2339f3d)
	put(file[0x424:], solidTestTable)
	put(file[0x428:], 96)
	fst := file[solidTestTable:]
	fst[0] = 1
	put(fst[8:], 3)
	put(fst[12:], 0)
	put(fst[16:], solidTestOffset)
	put(fst[20:], 3)
	put(fst[24:], 5)
	put(fst[28:], solidTestOffset)
	put(fst[32:], uint32(len(solidTestPayload)))
	copy(fst[36:], "test\x00"+solidTestName+"\x00")
	copy(file[solidTestOffset:], solidTestPayload)
	sum := sha256.Sum256([]byte(solidTestPayload))
	return file, solidAsset{len(solidTestPayload), fmt.Sprintf("%x", sum)}
}

func TestSolidCatalog(t *testing.T) {
	digest := regexp.MustCompile("^[0-9a-f]{64}$")
	if len(solidCatalog) != 82 {
		t.Fatal("incomplete catalog")
	}
	for name, entry := range solidCatalog {
		if !digest.MatchString(entry.digest) || entry.size <= 0 || entry.size > 4<<20 {
			t.Fatalf("Invalid entry for %s", name)
		}
	}
	for _, id := range strings.Fields("Mr Fx Ca Dk Kb Kp Lk Sk Ns Pe Pp Nn Pk Ss Ys Pr Mt Lg Ms Zd Cl Dr Fc Pc Gw Gn Fe") {
		for _, tail := range []string{".dat", "Nr.dat", "AJ.dat"} {
			if _, ok := solidCatalog["Pl"+id+tail]; !ok {
				t.Errorf("Missing %s %s", id, tail)
			}
		}
	}
	if _, ok := solidCatalog["PlCo.dat"]; !ok {
		t.Fatal("shared tables missing")
	}
}

func TestSolidDiscTable(t *testing.T) {
	fixture, spec := solidFixture()
	if data, err := readSolid(bytes.NewReader(fixture), int64(len(fixture)), solidTestName, spec); err != nil || string(data) != solidTestPayload {
		t.Fatalf("synthetic data read failed: %v", err)
	}
	for _, tc := range []struct {
		name  string
		index int
		value uint32
	}{
		{"game", 0, 1},
		{"revision", 4, 1},
		{"wrong magic", 0x1c, 5},
		{"table offset wraps", 0x424, 0xfffffff1},
		{"table length wraps", 0x428, 0xffffffff},
		{"no entries", 0x428, 11},
		{"non-directory root", solidTestTable, 0},
		{"entry count wraps", solidTestTable + 8, 0xffffffff},
		{"zero entry count", solidTestTable + 8, 0},
		{"bad name", solidTestTable + 24, 0xffffff},
		{"wrong name end", solidTestTable + 41 + len(solidTestName), 0x33333333},
		{"file offset wraps", solidTestTable + 28, 0xfffffff1},
		{"file size wraps", solidTestTable + 32, 0xffffffff},
		{"short file", solidTestTable + 32, uint32(len(solidTestPayload) - 1)},
		{"tampered resource", solidTestOffset, 0x30303030},
	} {
		t.Run(tc.name, func(t *testing.T) {
			b := bytes.Clone(fixture)
			binary.BigEndian.PutUint32(b[tc.index:], tc.value)
			if data, err := readSolid(bytes.NewReader(b), int64(len(b)), solidTestName, spec); err == nil || len(data) != 0 {
				t.Fatal("accepted invalid data")
			}
		})
	}
	for _, size := range []int{0, 0x43f, solidTestTable + 45, len(fixture) - 1} {
		if data, err := readSolid(bytes.NewReader(fixture[:size]), int64(len(fixture)), solidTestName, spec); err == nil || len(data) != 0 {
			t.Fatal("returned data from short read")
		}
	}
}

func TestSolidSession(t *testing.T) {
	fixture, spec := solidFixture()
	// This name is restricted to this test. Go serializes non-parallel tests.
	if _, ok := solidCatalog[solidTestName]; ok {
		t.Fatal("test name collides with real entry")
	}
	solidCatalog[solidTestName] = spec
	defer delete(solidCatalog, solidTestName)
	root := t.TempDir()
	image := filepath.Join(root, "fake.ISO")
	if err := os.WriteFile(image, fixture, 0600); err != nil {
		t.Fatal(err)
	}
	s := &server{host: "127.0.0.1:46231", secret: randomID(), settings: Settings{ISO: image}}
	const uri = "/api/solid?name=" + solidTestName
	request := func(method, path, key, origin string, expect int) {
		t.Helper()
		req := httptest.NewRequest(method, "http://"+s.host+path, nil)
		req.Header.Set("X-Studio-Session", key)
		req.Header.Set("Origin", origin)
		w := httptest.NewRecorder()
		s.ServeHTTP(w, req)
		if w.Code != expect || w.Header().Get("Cache-Control") != "no-store" {
			t.Fatalf("%s %s got %d", method, path, w.Code)
		}
		if expect == 200 {
			if w.Body.String() != solidTestPayload || w.Header().Get("Content-Type") != "application/octet-stream" || w.Header().Get("Cross-Origin-Resource-Policy") != "same-origin" {
				t.Fatal("Incorrect private binary response")
			}
		} else if strings.Contains(w.Body.String(), root) || strings.Contains(w.Body.String(), solidTestPayload) || strings.Contains(w.Body.String(), s.secret) {
			t.Fatal("sensitive data leaked in error")
		}
	}
	request("POST", uri, s.secret, "http://"+s.host, 200)
	request("GET", uri, s.secret, "", 403)
	request("POST", uri, "", "", 403)
	request("POST", uri, s.secret, "https://elsewhere.invalid", 403)
	for _, q := range []string{"", "../PlCa.dat", "PlCaNr.dat/..", "PlCaNr.dat%00", "GrNBa.dat", "PlCaBu.dat", solidTestName + "&name=PlCo.dat", solidTestName + "&path=alternate.iso"} {
		request("POST", "/api/solid?name="+q, s.secret, "", 404)
	}
	request("POST", "/api/solid?name=PlCaNr.dat", s.secret, "", 400)
	if data, err := os.ReadFile(image); err != nil || !bytes.Equal(data, fixture) {
		t.Fatal("image modified")
	}
	if files, err := os.ReadDir(root); err != nil || len(files) != 1 {
		t.Fatal("created additional disk files")
	}
	fixture[solidTestOffset] ^= 1
	if err := os.WriteFile(image, fixture, 0600); err != nil {
		t.Fatal(err)
	}
	request("POST", uri, s.secret, "", 400)
	for _, path := range []string{"", "relative.iso", image + ".ciso", image + ".gcz", image + ".missing.iso"} {
		s.settings.ISO = path
		request("POST", uri, s.secret, "", 400)
	}
}
