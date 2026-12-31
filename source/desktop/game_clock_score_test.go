package main

import (
	"math/rand"
	"testing"
)

// Full search reference for exact results, including phase ties.
func timerPhase(img []byte, edges []clockEdge) int {
	var loss [60]int
	for i := range edges {
		e := &edges[i]
		v := int(img[e.pos+e.step]) - int(img[e.pos])
		for k := range loss {
			d := v - int(e.value[k])
			loss[k] += d * d
		}
	}
	best := 0
	for i := range loss {
		if loss[i] < loss[best] {
			best = i
		}
	}
	return best
}

func TestTimerPhaseNearTies(t *testing.T) {
	img := []byte{0, 0}
	edges := make([]clockEdge, 300)
	for i := range edges {
		e := &edges[i]
		e.step = 1
		for k := range e.value {
			e.value[k] = 4
		}
		e.value[1], e.value[2], e.value[41] = 0, 0, 0
	}
	// The first block ties two lower phases with the prediction. The
	// final edge disqualifies phase 1 but phase 2 must still win the tie.
	edges[0].value[1], edges[0].value[2], edges[0].value[41] = 3, 3, -3
	last := &edges[len(edges)-1]
	last.value[1] = 1
	check := func(want int) {
		t.Helper()
		if got := timerPhase(img, edges); got != want {
			t.Fatalf("fixture returned %d, want %d", got, want)
		}
		for expected := -1; expected <= 60; expected++ {
			if got := timerPhaseNear(img, edges, expected); got != want {
				t.Fatalf("expected phase %d: got %d, want %d", expected, got, want)
			}
		}
	}
	check(2)
	last.value[2] = -1
	check(41)
	last.value[41] = 1
	check(1)
	edges = nil
	check(0)
}

func timerScoreFixture(r *rand.Rand, n, phase int, kind string) ([]byte, []clockEdge) {
	img := make([]byte, timerBytes)
	for i := range img {
		img[i] = byte(r.Intn(256))
	}
	edges := make([]clockEdge, n)
	for i := range edges {
		e := &edges[i]
		e.step = 1
		if r.Intn(2) == 0 {
			e.step = timerWidth
		}
		e.pos = r.Intn(len(img) - e.step)
		for k := range e.value {
			e.value[k] = int16(r.Intn(511) - 255)
		}
		v := int(img[e.pos+e.step]) - int(img[e.pos])
		switch kind {
		case "matching":
			e.value[phase] = int16(v)
		case "noisy":
			e.value[phase] = int16(max(-255, min(255, v+r.Intn(33)-16)))
		case "gap":
			e.value[(phase+1)%60] = int16(v)
		case "ambiguous":
			for k := range e.value {
				e.value[k] = e.value[k%4]
			}
		}
	}
	return img, edges
}

func TestTimerPhaseNearRandom(t *testing.T) {
	r := rand.New(rand.NewSource(117))
	for _, kind := range []string{"matching", "noisy", "gap", "ambiguous", "unmatched"} {
		for expected := 0; expected < 60; expected++ {
			n := r.Intn(1800)
			if expected < 9 {
				n = [...]int{1, 31, 32, 33, 95, 96, 97, 224, 3840}[expected]
			}
			img, edges := timerScoreFixture(r, n, expected, kind)
			want := timerPhase(img, edges)
			if got := timerPhaseNear(img, edges, expected); got != want {
				t.Fatalf("%s, %d edges, prediction %d: got %d, want %d", kind, n, expected, got, want)
			}
		}
	}
}

func TestTimerPhaseNearClock(t *testing.T) {
	const count, origin = 1330, 121
	data := clockFixture(count, origin, 972, 1241)
	edges := timerEdges(data[:timerTraining*timerBytes], origin)
	if len(edges) < 100 {
		t.Fatal("too few trained edges")
	}
	expected := 0
	for i := origin; i < count; i++ {
		img := data[i*timerBytes : (i+1)*timerBytes]
		want := timerPhase(img, edges)
		if got := timerPhaseNear(img, edges, expected); got != want {
			t.Fatalf("image %d, prediction %d: got %d, want %d", i, expected, got, want)
		}
		expected = (want + 1) % 60
	}
}

var timerScoreSink int

func BenchmarkTimerPhaseNear(b *testing.B) {
	const expected = 37
	for _, kind := range []string{"matching", "noisy", "gap", "ambiguous", "unmatched"} {
		img, edges := timerScoreFixture(rand.New(rand.NewSource(117)), 1024, expected, kind)
		b.Run(kind+"/baseline", func(b *testing.B) {
			b.ReportAllocs()
			for i := 0; i < b.N; i++ {
				timerScoreSink = timerPhase(img, edges)
			}
		})
		b.Run(kind+"/near", func(b *testing.B) {
			b.ReportAllocs()
			for i := 0; i < b.N; i++ {
				timerScoreSink = timerPhaseNear(img, edges, expected)
			}
		})
	}
}
