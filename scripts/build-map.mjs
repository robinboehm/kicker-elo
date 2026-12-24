// Builds src/data/germany-map.json (SVG paths of the German states) from Natural
// Earth admin-1 (public domain): https://www.naturalearthdata.com
//   node scripts/build-map.mjs <de.json>   (the 16 DEU features of ne_10m_admin_1_states_provinces)
import { readFileSync, writeFileSync } from 'node:fs';

const src = JSON.parse(readFileSync(process.argv[2], 'utf8'));
const W = 600, LAT0 = 51.2, K = Math.cos((LAT0 * Math.PI) / 180);
const pts = src.features.flatMap((f) => (f.geometry.type === 'Polygon' ? [f.geometry.coordinates] : f.geometry.coordinates).flat(2));
const minX = Math.min(...pts.map((p) => p[0] * K)), maxX = Math.max(...pts.map((p) => p[0] * K));
const minY = Math.min(...pts.map((p) => -p[1])), maxY = Math.max(...pts.map((p) => -p[1]));
const s = W / (maxX - minX), H = Math.round((maxY - minY) * s);
const proj = ([lon, lat]) => [(lon * K - minX) * s, (-lat - minY) * s];

function simplify(ring, tol) { // Douglas-Peucker
  if (ring.length < 4) return ring;
  const keep = new Uint8Array(ring.length); keep[0] = keep[ring.length - 1] = 1;
  const stack = [[0, ring.length - 1]];
  while (stack.length) {
    const [a, b] = stack.pop(); let best = -1, d = tol;
    const [x1, y1] = ring[a], [x2, y2] = ring[b], L = Math.hypot(x2 - x1, y2 - y1) || 1;
    for (let i = a + 1; i < b; i++) { const e = Math.abs((x2 - x1) * (y1 - ring[i][1]) - (x1 - ring[i][0]) * (y2 - y1)) / L; if (e > d) { d = e; best = i; } }
    if (best > 0) { keep[best] = 1; stack.push([a, best], [best, b]); }
  }
  return ring.filter((_, i) => keep[i]);
}
const area = (r) => Math.abs(r.reduce((a, p, i) => { const q = r[(i + 1) % r.length]; return a + p[0] * q[1] - q[0] * p[1]; }, 0) / 2);

const states = {};
for (const f of src.features) {
  const polys = f.geometry.type === 'Polygon' ? [f.geometry.coordinates] : f.geometry.coordinates;
  const small = ['DE-BE', 'DE-HB', 'DE-HH'].includes(f.properties.iso);
  let d = '';
  for (const poly of polys) {
    const outer = poly[0].map(proj);
    if (area(outer) < (small ? 2 : 6)) continue; // drop the small islands
    // closed ring: split at the point farthest from the start, simplify both halves
    let far = 0, fd = 0;
    outer.forEach((q, i) => { const e = Math.hypot(q[0] - outer[0][0], q[1] - outer[0][1]); if (e > fd) { fd = e; far = i; } });
    const tol = small ? 0.4 : 0.9;
    const r = [...simplify(outer.slice(0, far + 1), tol), ...simplify(outer.slice(far), tol).slice(1, -1)];
    d += 'M' + r.map((p) => `${p[0].toFixed(1)},${p[1].toFixed(1)}`).join('L') + 'Z';
  }
  states[f.properties.iso.slice(3)] = d;
}
writeFileSync('src/data/germany-map.json', JSON.stringify({ width: W, height: H, states }) + '\n');
console.log(W, H, JSON.stringify(states).length, 'bytes');
