package main

// timerPhaseNear gives the same minimum squared error as timerPhase. The
// expected phase supplies a complete score, never a restriction on phases.
// Each remaining edge adds a nonnegative square, so a partial score can
// only win if lower, or tied with a smaller phase index.
func timerPhaseNear(img []byte, edges []clockEdge, expected int) int {
	if expected < 0 || expected >= 60 {
		expected = 0
	}
	best, limit := expected, 0
	for i := range edges {
		e := &edges[i]
		d := int(img[e.pos+e.step]) - int(img[e.pos]) - int(e.value[expected])
		limit += d * d
	}
	if best == 0 && limit == 0 {
		return 0
	}

	// Keep the dense inner loop while many phases are plausible. Noisy
	// frames with a poor prediction then cost about one extra edge pass.
	var loss [60]int
	for block := 32; len(edges) > 0; block = min(256, block*2) {
		n := min(block, len(edges))
		for i := range edges[:n] {
			e := &edges[i]
			v := int(img[e.pos+e.step]) - int(img[e.pos])
			for k := range loss {
				d := v - int(e.value[k])
				loss[k] += d * d
			}
		}
		edges = edges[n:]
		if len(edges) == 0 {
			break
		}
		possible := 0
		for k, score := range loss {
			if k != expected && (score < limit || score == limit && k < best) {
				possible++
				if possible > 8 {
					break
				}
			}
		}
		if possible == 0 {
			return best
		}
		if possible <= 8 {
			break
		}
	}

	// Finish the few contenders individually, tightening the bound as we go.
	for k, score := range loss {
		if k == expected || score > limit || score == limit && k > best {
			continue
		}
		for i := range edges {
			e := &edges[i]
			d := int(img[e.pos+e.step]) - int(img[e.pos]) - int(e.value[k])
			score += d * d
			if score > limit || score == limit && k > best {
				break
			}
		}
		if score < limit || score == limit && k < best {
			best, limit = k, score
		}
	}
	return best
}
