package main

import (
	"context"
	"encoding/json"
	"errors"
	"net/url"
	"os"
	"path/filepath"
	"runtime"
	"strconv"
)

// Requested limits survive temporary low-memory conditions. The effective
// worker counts in performanceState are recalculated for each batch.
type customPerformance struct {
	Height      int  `json:"height"`
	Threads     int  `json:"threads"`
	SyncWorkers int  `json:"syncWorkers"`
	Exports     int  `json:"exports"`
	Superfast   bool `json:"superfast"`
}

func (o customPerformance) valid(cores int) bool {
	return (o.Height == 720 || o.Height == 1080) &&
		o.Threads > 0 && o.Threads <= min(32, cores) &&
		(o.SyncWorkers == 1 || o.SyncWorkers == 2 || o.SyncWorkers == 4) &&
		(o.Exports == 1 || o.Exports == 2)
}

func v10Profile(name string) bool {
	return name == "balanced" || name == "eco" || name == "performance" || name == "maximum"
}

// No encoder probing or media access. Safe to call from job scheduling.
func performanceOptions(ctx context.Context) performanceState {
	dir, _ := ctx.Value(performanceKey{}).(string)
	p := performanceState{dir: dir, Profile: "balanced", Cores: runtime.NumCPU(), Encoder: cpuEncoder, Results: []encoderResult{}}
	p.CustomDefaults = customPerformance{Height: 1080, Threads: profileThreads("balanced", p.Cores), SyncWorkers: 2, Exports: 1}
	p.Custom = p.CustomDefaults
	if dir != "" {
		profile, _ := os.ReadFile(filepath.Join(dir, "profile"))
		if profileThreads(string(profile), p.Cores) > 0 {
			p.Profile = string(profile)
		}
		mode, _ := os.ReadFile(filepath.Join(dir, "compatibility101"))
		p.Legacy = p.Profile == "classic" || v10Profile(p.Profile) && string(mode) == "1"
		raw, err := os.ReadFile(filepath.Join(dir, "custom101.json"))
		var custom customPerformance
		if err == nil && json.Unmarshal(raw, &custom) == nil && custom.valid(32) {
			custom.Threads = min(custom.Threads, p.Cores)
			p.Custom = custom
		}
	}
	p.TotalMB, p.FreeMB = physicalMemoryMB()
	p.applyLimits()
	return p
}

func (p *performanceState) applyLimits() {
	p.Threads = profileThreads(p.Profile, p.Cores)
	p.Height, p.SyncWorkers, p.Superfast = 1080, 2, false
	switch p.Profile {
	case "classic", "eco":
		p.SyncWorkers = 1
	case "quick":
		// One native EFB pass. Leave the encoder preset and library defaults alone.
		p.Height = 528
	case "potato":
		p.Height, p.SyncWorkers = 720, 1
	case "performance", "maximum":
		p.SyncWorkers = 4
	case "custom":
		p.Threads, p.Height = min(p.Cores, 32, p.Custom.Threads), p.Custom.Height
		p.SyncWorkers, p.Superfast = p.Custom.SyncWorkers, p.Custom.Superfast
	}
	if p.FreeMB < 1024 || p.Cores < 2 {
		p.SyncWorkers = 1
	} else if p.FreeMB <= 4096 || p.Cores < 8 {
		p.SyncWorkers = min(2, p.SyncWorkers)
	}
	p.ParallelLimit = p.parallelExports()
}

// Only save a changed setting. Other Studio windows may be editing another
// field at the same time, and a running benchmark owns its own result file.
func (p performanceState) setOptions(q url.Values) error {
	profile := q.Get("profile")
	if profileThreads(profile, p.Cores) == 0 || p.dir == "" {
		return errors.New("Choose a valid performance profile.")
	}
	if len(q) == 1 && len(q["profile"]) == 1 {
		return savePerformance(p.dir, "profile", []byte(profile))
	}
	bad := errors.New("Invalid performance setting. Reopen Performance and try again.")
	if len(q) != 2 || len(q["profile"]) != 1 || p.Profile != profile {
		return bad
	}
	if v10Profile(profile) && len(q["legacy"]) == 1 {
		if q.Get("legacy") != "0" && q.Get("legacy") != "1" {
			return bad
		}
		return savePerformance(p.dir, "compatibility101", []byte(q.Get("legacy")))
	}
	if profile != "custom" {
		return bad
	}
	for name, values := range q {
		if name == "profile" {
			continue
		}
		if len(values) != 1 {
			return bad
		}
		n, err := strconv.Atoi(values[0])
		if err != nil {
			return bad
		}
		switch name {
		case "height":
			p.Custom.Height = n
		case "threads":
			p.Custom.Threads = n
		case "syncWorkers":
			p.Custom.SyncWorkers = n
		case "exports":
			p.Custom.Exports = n
		case "superfast":
			if n != 0 && n != 1 {
				return bad
			}
			p.Custom.Superfast = n == 1
		default:
			return bad
		}
	}
	if !p.Custom.valid(p.Cores) {
		return bad
	}
	data, err := json.Marshal(p.Custom)
	if err != nil {
		return err
	}
	return savePerformance(p.dir, "custom101.json", data)
}
