package main

import (
	"context"
	"encoding/json"
	"fmt"
	"net/http/httptest"
	"os"
	"path/filepath"
	"reflect"
	"strings"
	"testing"
	"time"
)

// Use a fresh server for each request to cover independent app processes.
func profileRequest(dir, method, body string) *httptest.ResponseRecorder {
	s := &server{host: "localhost", secret: randomID(), prefs: filepath.Join(dir, "paths.json")}
	r := httptest.NewRequest(method, "http://localhost/api/profiles", strings.NewReader(body))
	r.Header.Set("X-Studio-Session", s.secret)
	w := httptest.NewRecorder()
	s.ServeHTTP(w, r)
	return w
}

func TestProfilesSharedAcrossApps(t *testing.T) {
	dir := filepath.Join(t.TempDir(), "Melee Studio")
	check := func(method, body string, want playerProfiles) {
		t.Helper()
		w := profileRequest(dir, method, body)
		var got playerProfiles
		if w.Code != 200 || json.Unmarshal(w.Body.Bytes(), &got) != nil || !reflect.DeepEqual(got, want) {
			t.Fatalf("got %d %s, want %+v", w.Code, w.Body.String(), want)
		}
	}
	check("GET", "", playerProfiles{Groups: []playerGroup{}})
	check("POST", "", playerProfiles{Groups: []playerGroup{}})
	create := `{"groups":[
		{"id":"main","name":" Falcon  ","codes":[" cOdE#720 ","CODE＃720","alt#a1"],"tags":["Ace"," ace ","二"]},
		{"id":"other","name":"Other","codes":["alt#A1"]},
		{"id":"tag-only","name":"Local","tags":["Player A"]}
	],"selected":"alts:main","revision":0}`
	want := playerProfiles{[]playerGroup{
		{"main", "Falcon", []string{"CODE#720", "ALT#A1"}, []string{"Ace", "二"}},
		{"other", "Other", []string{"ALT#A1"}, []string{}},
		{"tag-only", "Local", []string{}, []string{"Player A"}},
	}, "alts:main", 1}
	check("POST", create, want)
	check("GET", "", want)
	for _, player := range []string{"code:CODE#720", "port:1", "tag:ace", "alts:other", ""} {
		want.Selected = player
		data, err := json.Marshal(want)
		if err != nil {
			t.Fatal(err)
		}
		want.Revision++
		check("POST", string(data), want)
		check("POST", "", want)
	}
	check("POST", `{"groups":[],"selected":"","revision":6}`, playerProfiles{Groups: []playerGroup{}, Revision: 7})
	if w := profileRequest(dir, "POST", create); w.Code != 409 {
		t.Fatal("stale update restored deleted groups", w.Code, w.Body.String())
	}
	check("GET", "", playerProfiles{Groups: []playerGroup{}, Revision: 7})
}

func TestConcurrentPlayerGroups(t *testing.T) {
	dir := t.TempDir()
	const n = 10
	writes := make(chan *httptest.ResponseRecorder, n)
	for i := 0; i < n; i++ {
		go func() {
			body := fmt.Sprintf(`{"groups":[{"id":"g","name":"Player %d","codes":["P#%d"]}],"selected":"alts:g","revision":0}`, i, i)
			writes <- profileRequest(dir, "POST", body)
		}()
	}
	saved := ""
	for i := 0; i < n; i++ {
		w := <-writes
		if w.Code == 409 {
			continue
		}
		if w.Code != 200 || saved != "" {
			t.Errorf("unexpected parallel response %d: %s", w.Code, w.Body.String())
		}
		saved = w.Body.String()
	}
	if w := profileRequest(dir, "GET", ""); saved == "" || w.Code != 200 || w.Body.String() != saved {
		t.Fatal("expected exactly one successful write and identical store")
	}
}

func TestPlayerGroupValidation(t *testing.T) {
	dir := t.TempDir()
	body := `{"groups":[{"id":"g","name":"P","codes":["A#1"]}],"selected":"alts:g","revision":0}`
	replace := func(before, after string) string { return strings.Replace(body, before, after, 1) }
	many := []string{}
	for i := 0; i < 64; i++ {
		many = append(many, fmt.Sprintf(`"alt#%d"`, i))
	}
	for _, bad := range []string{
		`{`, `{}`, `{"groups":null,"selected":"","revision":0}`,
		replace(`,"revision":0`, ""), replace(`"selected":"alts:g",`, ""),
		replace(`"g"`, `"../"`), replace(`"P"`, `"  "`), replace("alts:g", "alts:missing"),
		replace("alts:g", "port:9"), replace("A#1", "A"), replace("A#1", "A##1"),
		replace("A#1", "A #1"), replace("A#1", ""), replace(`"A#1"`, ""),
		replace(`"codes":["A#1"]`, `"tags":["A\nB"]`),
		replace(`"codes":["A#1"]`, `"tags":["A"],"codes":[`+strings.Join(many, ",")+`]`),
		replace(`]}]`, `]}, {"id":"g","name":"Second","codes":["B#2"]}]`),
	} {
		if w := profileRequest(dir, "POST", bad); w.Code != 400 {
			t.Errorf("unexpected status %d for %s", w.Code, bad)
		}
	}
	if w := profileRequest(dir, "POST", strings.Repeat("X", (2<<20)+1)); w.Code != 413 {
		t.Error("missing payload size limit")
	}
	if w := profileRequest(dir, "POST", body); w.Code != 200 {
		t.Fatal("invalid request changed player groups", w.Body.String())
	}
	path := filepath.Join(dir, playerProfilesFile)
	if err := os.WriteFile(path, []byte("{"), 0600); err != nil {
		t.Fatal(err)
	}
	if w := profileRequest(dir, "POST", body); w.Code != 500 {
		t.Fatal("damaged player groups overwritten")
	}
	if b, err := os.ReadFile(path); err != nil || string(b) != "{" {
		t.Fatal("damaged settings were changed")
	}
}

func TestProfileSession(t *testing.T) {
	s := &server{host: "localhost", secret: randomID(), prefs: filepath.Join(t.TempDir(), "paths.json")}
	for _, tc := range []struct{ method, key, origin string }{
		{"GET", "", ""}, {"GET", s.secret, "https://example.com"}, {"POST", "", ""}, {"DELETE", s.secret, ""},
	} {
		r := httptest.NewRequest(tc.method, "http://localhost/api/profiles", nil)
		r.Header.Set("X-Studio-Session", tc.key)
		r.Header.Set("Origin", tc.origin)
		w := httptest.NewRecorder()
		s.ServeHTTP(w, r)
		if w.Code != 403 {
			t.Errorf("%s returned %d", tc.method, w.Code)
		}
	}
}

func TestPlayerSettingsWhileLibraryBusy(t *testing.T) {
	dir := t.TempDir()
	body := `{"groups":[],"selected":"port:1","revision":0}`
	if w := profileRequest(dir, "POST", body); w.Code != 200 {
		t.Fatal(w.Code)
	}
	held, err := clipVault(filepath.Join(dir, "Clips")).lock(context.Background())
	if err != nil {
		t.Fatal(err)
	}
	defer held.Close()
	// A library scan in another window must neither block reading the last
	// complete profile nor permit an unsynchronized write.
	s := &server{prefs: filepath.Join(dir, "paths.json")}
	for _, tc := range []struct {
		method, data string
		want         int
	}{
		{"GET", "", 200}, {"POST", "", 200}, {"POST", strings.Replace(body, "revision\":0", "revision\":1", 1), 503},
	} {
		ctx, cancel := context.WithTimeout(context.Background(), 150*time.Millisecond)
		r := httptest.NewRequestWithContext(ctx, tc.method, "/api/profiles", strings.NewReader(tc.data))
		w := httptest.NewRecorder()
		s.profiles(w, r)
		cancel()
		if w.Code != tc.want {
			t.Errorf("%s (write=%t) got %d, want %d", tc.method, tc.data != "", w.Code, tc.want)
		}
		if w.Code == 200 && !strings.Contains(w.Body.String(), `"selected":"port:1"`) {
			t.Error("lost current selection")
		}
	}
}

func TestProfileReadersDuringReplacement(t *testing.T) {
	dir := t.TempDir()
	write := func(i int) *httptest.ResponseRecorder {
		body := fmt.Sprintf(`{"groups":[{"id":"g","name":"Group %d","codes":["P#1"]}],"selected":"alts:g","revision":%d}`, i+1, i)
		return profileRequest(dir, "POST", body)
	}
	if w := write(0); w.Code != 200 {
		t.Fatal(w.Code, w.Body.String())
	}
	// Each read must observe one complete revision, even if it has the
	// previous file open when a different Studio process replaces it.
	start := make(chan struct{})
	done := make(chan struct{}, 3)
	for n := 0; n < cap(done); n++ {
		go func() {
			defer func() { done <- struct{}{} }()
			<-start
			for j := 0; j < 40; j++ {
				w := profileRequest(dir, "GET", "")
				var p playerProfiles
				if w.Code != 200 || json.Unmarshal(w.Body.Bytes(), &p) != nil ||
					len(p.Groups) != 1 || p.Groups[0].Name != fmt.Sprintf("Group %d", p.Revision) || p.Selected != "alts:g" {
					t.Errorf("incomplete profile during replacement: %d %s", w.Code, w.Body.String())
					return
				}
			}
		}()
	}
	close(start)
	for i := 1; i <= 12; i++ {
		if w := write(i); w.Code != 200 {
			t.Errorf("replacement failed: %d %s", w.Code, w.Body.String())
			break
		}
	}
	for n := 0; n < cap(done); n++ {
		<-done
	}
}
