package main

import (
	"encoding/json"
	"io"
	"net/http"
	"os"
	"path/filepath"
	"sync"
	"sync/atomic"
	"time"
)

// Only an explicit local soak launch sets this sampler. These are aggregate
// counters, never file paths, player data, replay IDs, errors or session keys.
type nightProbe struct {
	dir     string
	started int64
	mu      sync.Mutex
	last    int64
}

var nightBrowserPID atomic.Int64

func startNightProbe(executable string) *nightProbe {
	if os.Getenv("MELEE_STUDIO_LOCAL_SOAK") != "1" || filepath.Base(executable) != "Melee Studio.exe" {
		return nil
	}
	dir := filepath.Dir(executable)
	if filepath.Base(dir) != "Development" || filepath.Base(filepath.Dir(dir)) != "LocalQA" {
		return nil
	}
	root := filepath.Join(filepath.Dir(dir), "night")
	if actual, err := filepath.EvalSymlinks(root); err != nil || actual != root {
		return nil
	}
	return &nightProbe{dir: root, started: time.Now().UnixMilli()}
}

type nightSample struct {
	PID      int   `json:"pid"`
	EdgePID  int64 `json:"edgePid"`
	Start    int64 `json:"startedUnixMs"`
	Beat     int64 `json:"heartbeatUnixMs"`
	Ready    bool  `json:"ready"`
	Failed   bool  `json:"failed"`
	Hidden   bool  `json:"hidden"`
	Total    int   `json:"total"`
	Loaded   int   `json:"loaded"`
	Count    int   `json:"errorCount"`
	Sequence int64 `json:"seq"`
	Heap     int64 `json:"jsHeapBytes"`
}

func (s *server) recordNightSample(w http.ResponseWriter, r *http.Request) {
	p := s.night
	if p == nil || s.shared.root == "" {
		http.NotFound(w, r)
		return
	}
	var sample *nightSample
	d := json.NewDecoder(http.MaxBytesReader(w, r.Body, 1024))
	d.DisallowUnknownFields()
	if err := d.Decode(&sample); err != nil || sample == nil || d.Decode(new(any)) != io.EOF || sample.Total < 0 || sample.Loaded < 0 || sample.Count < 0 || sample.Heap < 0 {
		http.Error(w, "Invalid sample", 400)
		return
	}
	p.mu.Lock()
	defer p.mu.Unlock()
	p.last++
	sample.Sequence = p.last
	sample.PID = os.Getpid()
	sample.EdgePID = nightBrowserPID.Load()
	sample.Start = p.started
	sample.Beat = time.Now().UnixMilli()
	data, _ := json.Marshal(sample)
	if savePerformance(p.dir, "live.json", data) != nil {
		http.Error(w, "Sample unavailable", 503)
		return
	}
	reply(w, true)
}
