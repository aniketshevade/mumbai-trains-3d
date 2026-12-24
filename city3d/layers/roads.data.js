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

/* Is a point on the carriageway of some road other than p? Lamps, signals and hedges beside one road are left out there, both
   as drawn (roads.worker.js) and as solid (../street.world.worker.js). tiles: [{ t, dx, dz }], a decoded tile and its place;
   the answer is on(x, z, r, p, foot). A bridge counts along its whole length for what is tall, and with foot only so many metres from its
   ends, where its deck is still low. */
const CELL = 48;
function indexOf(t) {
  if (t.near) return t.near;
  const m = new Map();
  for (const p of t.pieces) {
    if (p.flags & 8 || p.cls > 9) continue;
    const q = p.pts, n = q.length; let L = 0, s = 0; for (let j = 2; j < n; j += 2) L += Math.hypot(q[j] - q[j - 2], q[j + 1] - q[j - 1]);
    for (let j = 0; j + 3 < n; j += 2) {
      const [ax, az, bx, bz] = [q[j], q[j + 1], q[j + 2], q[j + 3]], seg = [ax, az, bx, bz, p, s, L], R = p.hw + 2; s += Math.hypot(bx - ax, bz - az);
      for (let a = Math.floor((Math.min(ax, bx) - R) / CELL); a <= Math.floor((Math.max(ax, bx) + R) / CELL); a++) for (let b = Math.floor((Math.min(az, bz) - R) / CELL); b <= Math.floor((Math.max(az, bz) + R) / CELL); b++) { const k = a * 4096 + b; let l = m.get(k); if (!l) m.set(k, l = []); l.push(seg); }
    }
  }
  return t.near = m;
}
export function carriageways(tiles) {
  return (X, Z, r, self, foot) => {
    for (const { t, dx: tx, dz: tz } of tiles) {
      const x = X - tx, z = Z - tz; if (x < -12 || z < -12 || x > TILE + 12 || z > TILE + 12) continue;
      for (const [ax, az, bx, bz, p, s, L] of indexOf(t).get(Math.floor(x / CELL) * 4096 + Math.floor(z / CELL)) || []) {
        if (p === self) continue;
        const dx = bx - ax, dz = bz - az, l = Math.hypot(dx, dz), u = Math.max(0, Math.min(1, ((x - ax) * dx + (z - az) * dz) / (l * l || 1)));
        if (Math.hypot(x - ax - dx * u, z - az - dz * u) >= p.hw + r - .3) continue;
        if (!(foot && p.flags & 4) || Math.min(s + u * l, L - s - u * l) < foot) return true;
      }
    }
    return false;
  };
}
