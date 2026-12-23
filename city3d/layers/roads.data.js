/* Reads the baked road centre lines (format: CONTRACT.md "Roads"). Pure JS: works in workers, no three. */
import { TILE, gunzip } from '../geo.js';

const UNIT = TILE / 8192, cache = new Map(); let index = null;
export async function roadsOf(asset, x, y) {
  const url = typeof asset === 'function' ? asset : (p) => new URL(p, asset).href, key = `${x}_${y}`;
  index ||= fetch(url('data/3d/roads/index.json')).then((r) => r.json()).then((j) => new Set(j.tiles));
  if (!(await index).has(key)) return { pieces: [], nodes: [] };
  let t = cache.get(key);
  if (!t) { t = gunzip(url(`data/3d/roads/${key}.bin`)).then(decodeRoads); cache.set(key, t); if (cache.size > 40) cache.delete(cache.keys().next().value); }
  return t;
}

export function decodeRoads(buf) {
  const b = new Uint8Array(buf); let i = 1;
  const vint = () => { let v = 0, m = 1, c; do { c = b[i++]; v += (c & 127) * m; m *= 128; } while (c >= 128); return v; };
  const sint = () => { const v = vint(); return v % 2 ? -(v + 1) / 2 : v / 2; };
  const np = vint(), nn = vint(), pieces = new Array(np), nodes = new Array(nn);
  for (let k = 0; k < np; k++) {
    const cls = b[i++], flags = b[i++], hw = b[i++] / 10, pave = b[i++] / 10, sep = b[i++] / 5, t0 = b[i++] / 4, t1 = b[i++] / 4, e = b[i++];
    const s0 = vint(), n = vint(), pts = new Float32Array(n * 2);
    for (let j = 0, x = 0, z = 0; j < n; j++) { x += sint(); z += sint(); pts[2 * j] = x * UNIT; pts[2 * j + 1] = z * UNIT; }
    pieces[k] = { cls, hw, flags, pts, pave, sep, s0, trim: [t0, t1], end: [e & 3, e >> 2] };
  }
  for (let k = 0; k < nn; k++) {
    const x = sint(), z = sint(), deg = b[i++], na = b[i++], arms = new Array(na);
    for (let a = 0; a < na; a++) {
      const ax = x + sint(), az = z + sint(), h = b[i++] / 256 * 2 * Math.PI;
      arms[a] = { x: ax * UNIT, z: az * UNIT, dx: Math.cos(h), dz: Math.sin(h), hw: b[i++] / 10, cls: b[i++], flags: b[i++] };
    }
    nodes[k] = { x: x * UNIT, z: z * UNIT, deg, arms };
  }
  return { pieces, nodes };
}
