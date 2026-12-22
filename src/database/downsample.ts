/**
 * Indices of at most `max` values that keep the shape of a line: first, last,
 * highest and lowest value, then always the value furthest from the line drawn so far.
 */
export function shapeIndices(values: number[], max: number): number[] {
  const n = values.length;
  if (n <= max) return values.map((_, i) => i);

  const kept = [...new Set([
    0, n - 1, values.indexOf(Math.max(...values)), values.indexOf(Math.min(...values)),
  ])].sort((a, b) => a - b);

  /** Furthest value strictly between two kept ones. */
  const furthest = (a: number, b: number) => {
    let at = -1, distance = -1;
    for (let i = a + 1; i < b; i++) {
      const line = values[a] + ((values[b] - values[a]) * (i - a)) / (b - a);
      const d = Math.abs(values[i] - line);
      if (d > distance) { distance = d; at = i; }
    }
    return { a, b, at, distance };
  };

  const segments = kept.slice(1).map((b, i) => furthest(kept[i], b));
  while (kept.length < max) {
    let best = 0;
    segments.forEach((s, i) => { if (s.distance > segments[best].distance) best = i; });
    const { a, b, at } = segments[best];
    if (at < 0) break;
    kept.push(at);
    segments.splice(best, 1, furthest(a, at), furthest(at, b));
  }
  return kept.sort((a, b) => a - b);
}
