package main

import (
	"encoding/json"
	"errors"
	"net/http"
	"os"
	"path/filepath"
	"strconv"
)

type finderPreferences struct {
	Rules   string `json:"rules,omitempty"`
	Enabled bool   `json:"enabled"`
	Limit   int    `json:"limit"`
	Minimum int    `json:"minimum"`
}

func (p finderPreferences) valid() bool {
	if len(p.Rules) > 8192 || (p.Rules != "" && !json.Valid([]byte(p.Rules))) {
		return false
	}
	switch p.Limit {
	case 1, 3, 5, 10, 20:
	default:
		return false
	}
	switch p.Minimum {
	case 40, 60, 80, 100, 125:
		return true
	}
	return false
}

// A new installation does no background work until the user enables it.
// Keep these settings separate from replay retention and capture paths.
func (s *server) autoSettings(w http.ResponseWriter, r *http.Request) {
	if !filepath.IsAbs(s.prefs) {
		fail(w, errors.New("Cannot locate your local settings."))
		return
	}
	dir := filepath.Dir(s.prefs)
	if r.URL.Path == "/api/auto/history" {
		v := clipVault(filepath.Join(dir, "Clips"))
		keys, e := v.autoHistory(r.Context())
		if e != nil {
			fail(w, e)
			return
		}
		if keys == nil {
			keys = []string{}
		}
		reply(w, keys)
		return
	}
	const filename = "AutoClips.json"
	p := finderPreferences{Limit: 5, Minimum: 60}
	if r.URL.Path == "/api/auto/set" {
		q := r.URL.Query()
		p.Limit, _ = strconv.Atoi(q.Get("limit"))
		p.Minimum, _ = strconv.Atoi(q.Get("minimum"))
		p.Rules = q.Get("rules")
		p.Enabled = q.Get("enabled") == "true"
		if !p.valid() || (!p.Enabled && q.Get("enabled") != "false") {
			fail(w, errors.New("Check your auto-render filters, highlight count and minimum score."))
			return
		}
		b, _ := json.Marshal(p)
		if e := savePerformance(dir, filename, b); e != nil {
			fail(w, e)
			return
		}
	} else {
		b, e := os.ReadFile(filepath.Join(dir, filename))
		if e == nil {
			var saved finderPreferences
			if json.Unmarshal(b, &saved) == nil && saved.valid() {
				p = saved
			}
		} else if !errors.Is(e, os.ErrNotExist) {
			fail(w, e)
			return
		}
	}
	reply(w, p)
}

func (s *server) finderEnabled() bool {
	if !filepath.IsAbs(s.prefs) {
		return false
	}
	b, err := os.ReadFile(filepath.Join(filepath.Dir(s.prefs), "AutoClips.json"))
	var p finderPreferences
	return err == nil && json.Unmarshal(b, &p) == nil && p.valid() && p.Enabled
}
