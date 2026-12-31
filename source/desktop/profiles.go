package main

import (
	"encoding/json"
	"errors"
	"io"
	"net/http"
	"os"
	"path/filepath"
	"regexp"
	"slices"
	"strings"
	"unicode"
	"unicode/utf8"
)

// Profiles are saved filters. Replay summaries and clip records keep their
// original player data, so ungrouping accounts never rewrites the library.
type playerGroup struct {
	ID    string   `json:"id"`
	Name  string   `json:"name"`
	Codes []string `json:"codes"`
	Tags  []string `json:"tags"` // Exact names for players without a connect code.
}

type playerProfiles struct {
	Groups   []playerGroup `json:"groups"`
	Selected string        `json:"selected"`
	Revision int64         `json:"revision"`
}

var (
	playerGroupID = regexp.MustCompile(`^[A-Za-z0-9_-]{1,64}$`)
	playerCode    = regexp.MustCompile(`^[\p{L}\p{N}_.-]{1,16}#[A-Z0-9]{1,10}$`)
)

func validPlayerName(name string) bool {
	return name != "" && utf8.RuneCountInString(name) <= 64 && strings.IndexFunc(name, unicode.IsControl) < 0
}

func cleanPlayerCode(code string) string {
	return strings.ToUpper(strings.ReplaceAll(strings.TrimSpace(code), "＃", "#"))
}

func (g *playerGroup) normalize() error {
	g.Name = strings.TrimSpace(g.Name)
	if !validPlayerName(g.Name) {
		return errors.New("Give each player group a name of 1 to 64 characters.")
	}
	const memberLimit = 64
	memberError := errors.New("Choose 1 to 64 connect codes or tags per player group.")
	codes, tags := []string{}, []string{}
	seen := make(map[string]bool)
	for _, raw := range g.Codes {
		code := cleanPlayerCode(raw)
		if !playerCode.MatchString(code) {
			return errors.New("Enter the full Slippi connect code, including # and the suffix.")
		}
		if !seen[code] {
			if len(codes) == memberLimit {
				return memberError
			}
			seen[code] = true
			codes = append(codes, code)
		}
	}
	for _, raw := range g.Tags {
		name := strings.TrimSpace(raw)
		if !validPlayerName(name) {
			return errors.New("Each tag must contain 1 to 64 characters.")
		}
		if slices.ContainsFunc(tags, func(old string) bool { return strings.EqualFold(old, name) }) {
			continue
		}
		if len(codes)+len(tags) == memberLimit {
			return memberError
		}
		tags = append(tags, name)
	}
	if len(codes)+len(tags) == 0 {
		return memberError
	}
	g.Codes, g.Tags = codes, tags
	return nil
}

func decodeProfiles(data []byte) (playerProfiles, error) {
	// All three top-level fields are required, even when saving the initial
	// revision or deliberately clearing the selection.
	var raw struct {
		Groups   []playerGroup `json:"groups"`
		Selected *string       `json:"selected"`
		Revision *int64        `json:"revision"`
	}
	var state playerProfiles
	if json.Unmarshal(data, &raw) != nil || raw.Groups == nil || raw.Selected == nil ||
		raw.Revision == nil || *raw.Revision < 0 || *raw.Revision > maxProfileRevision {
		return state, errors.New("Invalid player group settings. Reopen the player list and try again.")
	}
	if len(raw.Groups) > 64 {
		return state, errors.New("You can save up to 64 player groups.")
	}
	ids := make(map[string]bool)
	for i := range raw.Groups {
		group := &raw.Groups[i]
		if !playerGroupID.MatchString(group.ID) || ids[group.ID] {
			return state, errors.New("Each player group needs a unique ID.")
		}
		ids[group.ID] = true
		if err := group.normalize(); err != nil {
			return state, err
		}
	}
	sel := *raw.Selected
	kind, value, _ := strings.Cut(sel, ":")
	switch {
	case sel == "":
	case kind == "alts" && ids[value]:
	case kind == "code" && playerCode.MatchString(cleanPlayerCode(value)):
		sel = "code:" + cleanPlayerCode(value)
	case kind == "tag" && validPlayerName(strings.TrimSpace(value)):
	case kind == "port" && (value == "1" || value == "2" || value == "3" || value == "4"):
	default:
		return state, errors.New("Choose a player or a saved group.")
	}
	return playerProfiles{raw.Groups, sel, *raw.Revision}, nil
}

const playerProfilesFile = "PlayerGroups.json"
const maxProfileRevision = (1 << 53) - 1 // Largest exact integer shared with JavaScript.

// Every edition uses the same per-user preferences folder. Hold the existing
// cross-process library lock from the revision check until the file is replaced.
func (s *server) profiles(w http.ResponseWriter, r *http.Request) {
	if !filepath.IsAbs(s.prefs) {
		http.Error(w, "The local settings folder is unavailable.", http.StatusServiceUnavailable)
		return
	}
	var next playerProfiles
	write := r.Method == http.MethodPost && r.ContentLength != 0
	if write {
		data, err := io.ReadAll(http.MaxBytesReader(w, r.Body, 2<<20))
		if err != nil {
			http.Error(w, "Could not read player groups. The size limit is 2 MB.", http.StatusRequestEntityTooLarge)
			return
		}
		next, err = decodeProfiles(data)
		if err != nil {
			fail(w, err)
			return
		}
	}
	dir := filepath.Dir(s.prefs)
	// Writers retain the existing revision lock across editions. Always
	// acquire it first, so a writer queued behind a scan cannot block reads.
	vault := clipVault(filepath.Join(dir, "Clips"))
	if write {
		lock, err := vault.lock(r.Context())
		if err != nil {
			http.Error(w, "Player settings are busy or unavailable. Please try again.", http.StatusServiceUnavailable)
			return
		}
		defer lock.Close()
	}
	current := playerProfiles{Groups: []playerGroup{}}
	// Windows can deny replacement while the destination is open, even
	// with delete sharing. Serialize just profile access across processes.
	profileLock, err := vault.lockFile(r.Context(), "profiles.lock")
	if err != nil {
		http.Error(w, "Player settings are busy or unavailable. Please try again.", http.StatusServiceUnavailable)
		return
	}
	data, err := os.ReadFile(filepath.Join(dir, playerProfilesFile))
	if write {
		defer profileLock.Close()
	} else {
		profileLock.Close()
	}
	if err == nil {
		current, err = decodeProfiles(data)
		if err != nil || current.Revision == 0 {
			http.Error(w, "Could not read PlayerGroups.json. Restore a backup to recover your player groups.", http.StatusInternalServerError)
			return
		}
	} else if !errors.Is(err, os.ErrNotExist) {
		fail(w, err)
		return
	}
	if !write {
		reply(w, current)
		return
	}
	if current.Revision != next.Revision {
		http.Error(w, "Player groups changed in another window. Refresh the player list and try again.", http.StatusConflict)
		return
	}
	if next.Revision >= maxProfileRevision {
		fail(w, errors.New("The player group revision limit has been reached."))
		return
	}
	next.Revision++
	data, err = json.Marshal(next)
	if err == nil {
		err = savePerformance(dir, playerProfilesFile, data)
	}
	if err != nil {
		fail(w, err)
		return
	}
	reply(w, next)
}
