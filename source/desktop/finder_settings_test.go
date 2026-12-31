package main

import (
	"encoding/json"
	"net/http/httptest"
	"net/url"
	"os"
	"path/filepath"
	"strings"
	"testing"
)

func TestFinderOptIn(t *testing.T) {
	dir := t.TempDir()
	action := func(path string, code int) finderPreferences {
		t.Helper()
		s := &server{host: "localhost", secret: randomID(), prefs: filepath.Join(dir, "paths.json")}
		r := httptest.NewRequest("POST", "http://localhost/api/auto/"+path, nil)
		r.Header.Set("X-Studio-Session", s.secret)
		w := httptest.NewRecorder()
		s.ServeHTTP(w, r)
		if w.Code != code {
			t.Fatalf("unexpected response %d: %s", w.Code, w.Body.String())
		}
		var p finderPreferences
		if code == 200 && json.Unmarshal(w.Body.Bytes(), &p) != nil {
			t.Fatal("invalid settings")
		}
		return p
	}
	original := action("settings", 200)
	if original.Enabled || original.Limit != 5 || original.Minimum != 60 {
		t.Fatalf("not opt-in: %+v", original)
	}
	chosen := action("set?limit=3&minimum=80&enabled=true", 200)
	if !chosen.Enabled || chosen.Limit != 3 || chosen.Minimum != 80 {
		t.Fatal("did not enable")
	}
	action("set?limit=5000&minimum=80&enabled=true", 400)
	action("set?limit=5&minimum=-1&enabled=true", 400)
	action("set?limit=5&minimum=40", 400)
	if action("settings", 200) != chosen {
		t.Fatal("mode did not persist")
	}
	rule := `{"order":["Dair","Fair"],"finisher":"Fair","min":3}`
	updated := action("set?limit=3&minimum=80&enabled=true&rules="+url.QueryEscape(rule), 200)
	action("set?limit=3&minimum=80&enabled=true&rules=broken", 400)
	action("set?limit=3&minimum=80&enabled=true&rules="+strings.Repeat("1", 8200), 400)
	if updated.Rules != rule || action("settings", 200) != updated {
		t.Fatal("lost active filter")
	}
	if action("set?limit=5&minimum=60&enabled=false", 200) != original {
		t.Fatal("stop did not stick")
	}
	if err := os.WriteFile(filepath.Join(dir, "AutoClips.json"), []byte(`{"enabled":true}`), 0600); err != nil {
		t.Fatal(err)
	}
	if action("settings", 200) != original {
		t.Fatal("unsafe fallback on incomplete preference")
	}
}
