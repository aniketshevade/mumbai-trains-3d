/* Road meshes for one cell, built off the main thread. near(): joined ribbons, junctions, footpaths, medians, lamp places.
   far(): flat ribbons that the shader widens with distance. All positions are relative to the cell's north-west corner. */
import { TILE, WORLD, MX0, MY0, gridAt } from '../geo.js';
import { roadsOf, carriageways } from './roads.data.js';

const h1 = (n) => { const s = Math.sin(n * 12.9898 + 4.1) * 43758.5453; return s - Math.floor(s); };
const hashAt = (x, z) => h1(Math.round(x * 3.1) * 0.137 + Math.round(z * 2.7) * 0.731);
const LAT = WORLD / 2 ** 14 / 32;                        // the ground lattice: 72 m
const PAVE_BY_CLS = [0, 1.8, 2.0, 1.8, 1.5, 1.2, 1.1, 0, 0, 0];

/* ---------- a growing mesh. A vertex is [x, z, lift, nx, ny, nz, t, s, dA, dB, kind, cls, flags, hash] ---------- */
const N = 14;
class Mesh {
  constructor(ground) { this.g = ground; this.pos = []; this.nor = []; this.a = []; this.k = []; this.n = 0; }
  put(v) {
    const g = this.g, y = g.at(v[0], v[1]) + v[2]; let nx = v[3], ny = v[4], nz = v[5];
    if (!g.flat && ny > 0.9) { nx = (g.at(v[0] - 4, v[1]) - g.at(v[0] + 4, v[1])) / 8; nz = (g.at(v[0], v[1] - 4) - g.at(v[0], v[1] + 4)) / 8; const l = Math.hypot(nx, 1, nz); nx /= l; ny = 1 / l; nz /= l; }
    this.pos.push(v[0], y, v[1]); this.nor.push(nx, ny, nz); this.a.push(v[6], v[7], v[8], v[9]); this.k.push(v[10], v[11], v[12], v[13]); this.n++;
  }
  // a triangle, cut along the ground lattice where the ground is not flat so that it lies exactly on it
  tri(a, b, c) {
    const g = this.g;
    if (g.flat || !g.sloped(a, b, c)) { this.put(a); this.put(b); this.put(c); return; }
    let polys = [[a, b, c]];
    for (const [fx, fz, off] of g.families) {
      const out = [];
      for (const p of polys) {
        const d = p.map((v) => (v[0] * fx + v[1] * fz + off) / LAT), lo = Math.floor(Math.min(...d) + 1e-4) + 1, hi = Math.ceil(Math.max(...d) - 1e-4) - 1;
        let rest = p, rd = d;
        for (let k = lo; k <= hi; k++) {
          const A = [], B = [], Ad = [], Bd = [];
          for (let i = 0; i < rest.length; i++) {
            const j = (i + 1) % rest.length, u = rest[i], w = rest[j], du = rd[i] - k, dw = rd[j] - k;
            if (du <= 0) { A.push(u); Ad.push(rd[i]); } if (du >= 0) { B.push(u); Bd.push(rd[i]); }
            if (du * dw < 0) { const f = du / (du - dw), m = u.map((q, i2) => q + (w[i2] - q) * f); A.push(m); Ad.push(k); B.push(m); Bd.push(k); }
          }
          if (A.length > 2) out.push(A); rest = B; rd = Bd;
        }
        if (rest.length > 2) out.push(rest);
      }
      polys = out;
    }
    for (const p of polys) for (let i = 2; i < p.length; i++) { this.put(p[0]); this.put(p[i - 1]); this.put(p[i]); }
  }
  quad(a, b, c, d) { this.tri(a, b, c); this.tri(a, c, d); }       // a-b one edge, d-c the other
  out() {
    const k = new Uint8Array(this.n * 4);
    for (let i = 0; i < this.n * 4; i += 4) { k[i] = this.k[i]; k[i + 1] = this.k[i + 1]; k[i + 2] = this.k[i + 2]; k[i + 3] = this.k[i + 3] * 255; }
    return { pos: new Float32Array(this.pos), nor: new Float32Array(this.nor), a: new Float32Array(this.a), k };
  }
}

function groundOf(cell, grid, n) {
  let lo = 1e9, hi = -1e9; for (const v of grid) { if (v < lo) lo = v; if (v > hi) hi = v; }
  const flat = hi - lo < 0.05, at = (x, z) => (flat ? lo : gridAt(grid, n, x / cell.size, z / cell.size));
  // lattice lines in this cell's frame: x = k*LAT + phase, the same for z, and the diagonals u - v
  const px = ((cell.ox + MX0 * WORLD) % LAT), pz = ((cell.oz + MY0 * WORLD) % LAT);
  return { flat, at, families: [[1, 0, px], [0, 1, pz], [1, -1, px - pz]],
    sloped: (a, b, c) => { const x0 = Math.min(a[0], b[0], c[0]), x1 = Math.max(a[0], b[0], c[0]), z0 = Math.min(a[1], b[1], c[1]), z1 = Math.max(a[1], b[1], c[1]);
      const h = at(x0, z0); return Math.abs(at(x1, z0) - h) + Math.abs(at(x0, z1) - h) + Math.abs(at(x1, z1) - h) + Math.abs(at((x0 + x1) / 2, (z0 + z1) / 2) - h) > 0.02; } };
}

/* ---------- lines: [[x, z, s], ...] ---------- */
function cut(line, a, b) {                                    // the part from s = a to s = b
  if (b - a < 0.2) return null;
  const out = [], at = (p, q, s) => { const f = (s - p[2]) / (q[2] - p[2] || 1); return [p[0] + (q[0] - p[0]) * f, p[1] + (q[1] - p[1]) * f, s]; };
  for (let i = 0; i + 1 < line.length; i++) {
    const p = line[i], q = line[i + 1];
    if (q[2] < a || p[2] > b) continue;
    if (!out.length) out.push(p[2] < a ? at(p, q, a) : p);
    out.push(q[2] > b ? at(p, q, b) : q);
  }
  return out.length > 1 ? out : null;
}
function round(line) {                                        // corners become short curves
  const out = [line[0]];
  for (let i = 1; i + 1 < line.length; i++) {
    const p = line[i - 1], v = line[i], q = line[i + 1], a = Math.hypot(v[0] - p[0], v[1] - p[1]), b = Math.hypot(q[0] - v[0], q[1] - v[1]);
    const cos = ((v[0] - p[0]) * (q[0] - v[0]) + (v[1] - p[1]) * (q[1] - v[1])) / (a * b || 1), turn = Math.acos(Math.max(-1, Math.min(1, cos)));
    if (turn < 0.14 || turn > 2.2) { out.push(v); continue; }
    const d = Math.min(9, a * 0.45, b * 0.45), m = Math.min(6, Math.ceil(turn / 0.13));
    for (let k = 0; k <= m; k++) {
      const t = k / m, u = 1 - t;
      const x = u * u * (v[0] + (p[0] - v[0]) * d / a) + 2 * u * t * v[0] + t * t * (v[0] + (q[0] - v[0]) * d / b);
      const z = u * u * (v[1] + (p[1] - v[1]) * d / a) + 2 * u * t * v[1] + t * t * (v[1] + (q[1] - v[1]) * d / b);
      out.push([x, z, v[2] + (t - 0.5) * d]);
    }
  }
  out.push(line[line.length - 1]);
  return out;
}
function clip(line, S) {                                      // the parts inside the cell, cut square at its edges
  const out = []; let cur = null;
  for (let i = 0; i + 1 < line.length; i++) {
    const p = line[i], q = line[i + 1], dx = q[0] - p[0], dz = q[1] - p[1]; let t0 = 0, t1 = 1;
    for (const [e, d] of [[-dx, p[0]], [dx, S - p[0]], [-dz, p[1]], [dz, S - p[1]]]) {
      if (e === 0) { if (d < 0) t0 = 2; } else { const t = d / e; if (e < 0) t0 = Math.max(t0, t); else t1 = Math.min(t1, t); }
    }
    if (t0 >= t1) { cur = null; continue; }
    const at = (t) => [p[0] + dx * t, p[1] + dz * t, p[2] + (q[2] - p[2]) * t];
    // a cut end keeps the direction of the segment it cuts, so both cells draw the same edge
    if (!cur || t0 > 0) { cur = [at(t0)]; out.push(cur); }
    cur.push(at(t1)); if (t1 < 1) cur = null;
  }
  return out.filter((l) => l.length > 1);
}
// right-hand normal (heading north, it points east) times the mitre length, one per point
function sides(line, head, tail) {
  const n = line.length, dir = [];
  for (let i = 0; i + 1 < n; i++) { const dx = line[i + 1][0] - line[i][0], dz = line[i + 1][1] - line[i][1], l = Math.hypot(dx, dz) || 1; dir.push([dx / l, dz / l]); }
  return line.map((_, i) => {
    const a = i ? dir[i - 1] : head || dir[0], b = i < n - 1 ? dir[i] : tail || dir[n - 2];
    let x = -a[1] - b[1], z = a[0] + b[0]; const l = Math.hypot(x, z) || 1; x /= l; z /= l;
    const m = Math.min(2, 1 / Math.max(0.3, x * -b[1] + z * b[0]));
    return [x * m, z * m];
  });
}
// a strip between lateral offsets o0 < o1 (metres right of the centre line) at heights y0, y1; face: normal is sideways
function strip(M, line, side, o0, y0, o1, y1, v, face = 0, step = 0) {
  const at = (i, o, y, n) => {
    const p = line[i];
    v[0] = p[0] + side[i][0] * o; v[1] = p[1] + side[i][1] * o; v[2] = y; v[6] = o; v[7] = p[2];
    v[8] = v.e0 === undefined ? 1000 : p[2] - v.e0; v[9] = v.e1 === undefined ? 1000 : v.e1 - p[2];
    if (face) { const l = Math.hypot(side[i][0], side[i][1]) || 1; v[3] = face * side[i][0] / l; v[4] = 0.15; v[5] = face * side[i][1] / l; } else { v[3] = 0; v[4] = 1; v[5] = 0; }
    return v.slice(0, N);
  };
  let a = at(0, o0, y0), d = at(0, o1, y1);
  for (let i = 1; i < line.length; i++) {
    const b = at(i, o0, y0), c = at(i, o1, y1);
    // counter-clockwise seen from above (or from the side the face looks to)
    M.tri(a, d, c); M.tri(a, c, b);
    a = b; d = c;
  }
}
// points every `gap` metres along a line, keyed to s so that both halves of a cut road agree
function every(line, gap, phase, fn) {
  for (let i = 0; i + 1 < line.length; i++) {
    const p = line[i], q = line[i + 1], l = q[2] - p[2]; if (l <= 0) continue;
    const L = Math.hypot(q[0] - p[0], q[1] - p[1]) || 1, ux = (q[0] - p[0]) / L, uz = (q[1] - p[1]) / L;
    for (let k = Math.ceil((p[2] - phase) / gap), s = k * gap + phase; s < q[2]; s = ++k * gap + phase) {
      const f = (s - p[2]) / l; fn(p[0] + (q[0] - p[0]) * f, p[1] + (q[1] - p[1]) * f, ux, uz, s, k);
    }
  }
}

/* ---------- what a piece is made of ---------- */
// kinds: 0 asphalt, 1 cement concrete, 2 paver blocks, 3 dirt, 4 footpath, 5 kerb, 6 planted median, 7 steps, 8 median paving, 9 metal
function surfaceOf(p, hash) {
  const c = p.cls;
  if (p.flags & 128) return 1;
  if (c === 11) return 3;
  if (c === 14) return 7;
  if (c === 10) return 2;
  if (c >= 12) return hash < 0.25 ? 3 : 2;
  if (c === 9) return hash < 0.3 ? 3 : hash < 0.45 ? 1 : 0;
  if (c >= 5) return hash < 0.2 ? 2 : hash < 0.36 ? 1 : 0;
  return 0;
}
const LIFT = (cls) => (cls >= 12 ? 0.05 : 0.14 - cls * 0.007);
export const LAMP_GAP = 32;

async function gather(root, cell, margin) {                   // every z14 tile that may reach into the cell
  const gx = (cell.ox + MX0 * WORLD) / TILE, gz = (cell.oz + MY0 * WORLD) / TILE, s = cell.size / TILE, m = margin / TILE, jobs = [];
  for (let y = Math.floor(gz - m); y <= Math.floor(gz + s + m - 1e-6); y++) for (let x = Math.floor(gx - m); x <= Math.floor(gx + s + m - 1e-6); x++)
    jobs.push(roadsOf(root, x, y).then((t) => ({ t, dx: (x - gx) * TILE, dz: (y - gz) * TILE })));
  return Promise.all(jobs);
}
function lineOf(p, dx, dz) {
  const q = p.pts, out = [[q[0] + dx, q[1] + dz, p.s0]];
  for (let i = 2; i < q.length; i += 2) { const x = q[i] + dx, z = q[i + 1] + dz, a = out[out.length - 1], l = Math.hypot(x - a[0], z - a[1]); if (l > 0.05) out.push([x, z, a[2] + l]); }
  return out;
}

/* The lengths of a line along which a hedge stands: not where that would be on another carriageway. off: from the centre, w: half width */
function planting(part, off, w, p, on) {
  const out = []; let a = null;
  every(part, 1.5, 0.75, (x, z, ux, uz, s) => { const free = !on(x - uz * off, z + ux * off, w + 0.5, p, 90); if (free && a === null) a = Math.max(part[0][2], s - 0.75); if (!free && a !== null) { out.push([a, s - 0.75]); a = null; } });
  if (a !== null) out.push([a, part[part.length - 1][2]]);
  return out.map(([a, b]) => cut(part, a, b)).filter(Boolean);
}

/* The clipped hedges of one piece as near() below draws them, for the street game to bump into: [x, z, ux, uz, half length,
   half width, top] in metres of the region. p: a piece of z14 tile (tx, ty); on: carriageways() in metres of that tile. Keep in step with the median in near(). */
export function hedges(p, tx, ty, on) {
  const out = [], w = Math.max(0.3, Math.min(4, (p.sep - 2 * p.hw) / 2));
  if (!(p.flags & 32) || !p.sep || p.flags & 12 || p.pts.length < 4 || w <= 0.9) return out;
  const S = TILE / 2, med = p.flags & 64 ? 1 : -1, q = p.pts, X = q.filter((_, i) => !(i & 1)), Z = q.filter((_, i) => i & 1);
  for (let j = Math.floor(Math.min(...Z) / S); j <= Math.floor(Math.max(...Z) / S); j++) for (let i = Math.floor(Math.min(...X) / S); i <= Math.floor(Math.max(...X) / S); i++) {
    const ox = ((tx * 2 + i) / 32768 - MX0) * WORLD, oz = ((ty * 2 + j) / 32768 - MY0) * WORLD, raw = lineOf(p, -i * S, -j * S);
    const s0 = raw[0][2] + p.trim[0], s1 = raw[raw.length - 1][2] - p.trim[1], line = s1 - s0 < 0.3 ? null : cut(raw, s0, s1); if (!line) continue;
    for (const whole of clip(round(line), S)) {
      if (hashAt(Math.floor((whole[0][0] + ox) / 400), Math.floor((whole[0][1] + oz) / 400)) >= 0.6) continue;
      const off = (p.hw + (w + 0.3) / 2) * med;
      for (const part of planting(whole, off, (w - 0.3) / 2, p, (x, z, ...a) => on(x + i * S, z + j * S, ...a))) for (let k = 0; k + 1 < part.length; k++) {
        const [ax, az] = part[k], [bx, bz] = part[k + 1], l = Math.hypot(bx - ax, bz - az); if (l < 0.05) continue; const ux = (bx - ax) / l, uz = (bz - az) / l;
        out.push([ox + (ax + bx) / 2 - uz * off, oz + (az + bz) / 2 + ux * off, ux, uz, l / 2, (w - 0.3) / 2, LIFT(p.cls) + 0.74]);
      }
    }
  }
  return out;
}

/* ---------- near ---------- */
export async function near(root, cell, grid, lod) {
  const S = cell.size, ground = groundOf(cell, grid, 16), M = new Mesh(ground), tiles = await gather(root, cell, 430), on = carriageways(tiles);
  const lamps = [], signals = [], gantries = [];
  const inCell = (x, z) => x >= 0 && z >= 0 && x < S && z < S;
  const lift = lod ? 0.14 : 0;                                // the further level sits a little higher, against depth noise
  for (const { t, dx, dz } of tiles) for (const p of t.pieces) {
    if (p.flags & 12 || (lod && p.cls >= 10) || p.pts.length < 4) continue;
    let raw = lineOf(p, dx, dz);
    let x0 = 1e9, x1 = -1e9, z0 = 1e9, z1 = -1e9; for (const [x, z] of raw) { x0 = Math.min(x0, x); x1 = Math.max(x1, x); z0 = Math.min(z0, z); z1 = Math.max(z1, z); }
    if (x1 < -30 || z1 < -30 || x0 > S + 30 || z0 > S + 30) continue;
    const s0 = raw[0][2] + p.trim[0], s1 = raw[raw.length - 1][2] - p.trim[1], hash = hashAt(raw[0][0] + cell.ox, raw[0][1] + cell.oz);
    if (s1 - s0 < 0.3) continue;
    let line = cut(raw, s0, s1); if (!line) continue;
    if (!lod) line = round(line);
    const warm = warmth(raw[0][0] + cell.ox, raw[0][1] + cell.oz, p.cls);
    const hw = p.hw, c = p.cls, kind = surfaceOf(p, hash) + 16 * warm, div = p.flags & 32, medSide = p.flags & 64 ? 1 : -1;
    const bits = (p.flags & 1 ? 1 : 0) | (div ? 2 : 0) | (medSide > 0 ? 4 : 0);
    for (const part of clip(line, S)) {
      const side = sides(part);
      const v = [0, 0, 0, 0, 1, 0, 0, 0, 0, 0, kind, c, bits, hash]; v.hw = hw;
      v.e0 = p.end[0] ? s0 - (p.end[0] === 2 ? 0 : 500) : undefined; v.e1 = p.end[1] ? s1 + (p.end[1] === 2 ? 0 : 500) : undefined;
      // lateral in units of the half width goes to the shader through flags' neighbour: hw itself in dA/dB would not do
      const y = LIFT(c) + lift + (hash - 0.5) * 0.004;
      widthStrip(M, part, side, hw, y, v);
      const gap = p.sep - 2 * hw;
      if (div && p.sep && !lod) {                             // this carriageway's half of the median
        const w = Math.max(0.3, Math.min(4, gap / 2)), a = hw * medSide, b = (hw + w) * medSide, top = y + 0.24;
        const planted = w > 0.9 && hashAt(Math.floor((part[0][0] + cell.ox) / 400), Math.floor((part[0][1] + cell.oz) / 400)) < 0.6;
        const m = [0, 0, 0, 0, 1, 0, 0, 0, 0, 0, 5, c, bits, hash];
        const lo = Math.min(a, b), hi = Math.max(a, b);
        strip(M, part, side, a, medSide > 0 ? y : top, a, medSide > 0 ? top : y, m, -medSide);
        m[10] = planted ? 6 : 8; strip(M, part, side, lo, top, hi, top, m);
        if (planted) {                                        // a clipped hedge
          const e0 = lo + (medSide > 0 ? 0.3 : 0), e1 = hi - (medSide > 0 ? 0 : 0.3); m[10] = 6;
          for (const run of planting(part, (e0 + e1) / 2, (w - 0.3) / 2, p, on)) {
            const side = sides(run); strip(M, run, side, e0, top + 0.5, e1, top + 0.5, m);
            if (medSide > 0) strip(M, run, side, e0, top, e0, top + 0.5, m, -1); else strip(M, run, side, e1, top + 0.5, e1, top, m, 1);
          }
        }
        else if (w > 0.45) {                                  // a steel railing along the middle
          const r = (hw + w - 0.06) * medSide; m[10] = 9;
          for (const [h0, h1b] of [[0.82, 0.9], [0.45, 0.5]]) strip(M, part, side, r, top + (medSide > 0 ? h0 : h1b), r, top + (medSide > 0 ? h1b : h0), m, -medSide);
          every(part, 2.4, 0, (x, z, ux, uz) => { const nx = -uz * medSide, nz = ux * medSide, px = x + nx * (hw + w - 0.06), pz = z + nz * (hw + w - 0.06);
            const q = (d, h) => [px + ux * d, pz + uz * d, h, -nx, 0.1, -nz, 0, 0, 1000, 1000, 9, c, 0, 0];
            const A = q(-0.04, top), B = q(0.04, top), C = q(0.04, top + 0.9), D = q(-0.04, top + 0.9); if (medSide > 0) M.quad(B, A, D, C); else M.quad(A, B, C, D); });
        }
      } else if (div && p.sep && gap > 0.2) {                 // further off: a flat strip
        const m = [0, 0, 0, 0, 1, 0, 0, 0, 0, 0, 6, c, bits, hash], w = Math.min(4, gap / 2), a = hw * medSide, b = (hw + w) * medSide;
        strip(M, part, side, Math.min(a, b), y + 0.02, Math.max(a, b), y + 0.02, m);
      }
      if (p.pave && !lod) for (const d of [-1, 1]) {          // footpaths: kerb face, top, outer face
        if (div && d === medSide) continue;
        const inner = part.length > 1 ? part : null; if (!inner) continue;
        const k = [0, 0, 0, 0, 1, 0, 0, 0, 0, 0, 5, c, bits | (Math.min(31, Math.round(hw * 2)) << 3), hash], top = y + 0.17, a = hw * d, b = (hw + 0.28) * d, e = (hw + p.pave) * d;
        const flat = (o0, o1, yy, kd) => { k[10] = kd + 16 * warm; strip(M, part, side, Math.min(o0, o1), yy, Math.max(o0, o1), yy, k); };
        k[10] = 5 + 16 * warm; strip(M, part, side, a, d > 0 ? y : top, a, d > 0 ? top : y, k, -d);
        flat(a, b, top, 5); flat(b, e, top, 4);
        k[10] = 4 + 16 * warm; strip(M, part, side, e, d > 0 ? top : y - 0.1, e, d > 0 ? y - 0.1 : top, k, d);
      }
      // street furniture
      if (c <= (lod ? 3 : 7) && !(p.flags & 2)) {
        const tall = c <= 4, gapL = tall ? LAMP_GAP : LAMP_GAP + 4;
        if (c <= 4 || hash < 0.8) every(part, gapL, gapL / 2, (x, z, ux, uz, s, k) => {
          let d = div ? medSide : (k & 1 ? 1 : -1); if (!div && c >= 5) d = hash < 0.4 ? 1 : -1;
          const onMedian = div && p.sep && !(p.flags & 2), o = onMedian ? p.sep / 2 : hw + (p.pave ? 0.5 : 0.25);
          if (onMedian && (Math.abs(ux) > 0.5 ? ux : uz) < 0) return;   // the twin places the double-armed lamp
          const lx = x - uz * o * d, lz = z + ux * o * d; if (!inCell(lx, lz) || on(lx, lz, 0.14, p)) return;
          // yaw turns the model's +x (the arm) towards the road
          lamps.push(lx, ground.at(lx, lz), lz, Math.atan2(ux * d, uz * d), onMedian ? 1 : tall ? 0 : 2, warm);
        });
      }
      if (!lod && c <= 1 && !(p.flags & 2) && hash < 0.5) every(part, 900, 300 + hash * 400, (x, z, ux, uz) => gantries.push(x, ground.at(x, z), z, Math.atan2(-uz, ux), hw));
    }
    if (!lod && c <= 3) for (const e of [0, 1]) {             // signals where big roads meet: on the near left, facing who arrives
      if (p.end[e] !== 2 || (e === 0 && p.flags & 1) || hashAt(raw[e ? raw.length - 1 : 0][0] + cell.ox, raw[e ? raw.length - 1 : 0][1] + cell.oz) > 0.75) continue;
      const L = cut(raw, s0, s1), a = e ? L[L.length - 1] : L[0], b = e ? L[L.length - 2] : L[1], l = Math.hypot(a[0] - b[0], a[1] - b[1]) || 1, ux = (a[0] - b[0]) / l, uz = (a[1] - b[1]) / l;
      const x = a[0] - ux * 0.6 + uz * (hw + 0.4), z = a[1] - uz * 0.6 - ux * (hw + 0.4);
      if (inCell(x, z) && !on(x, z, 0.12, p)) signals.push(x, ground.at(x, z), z, Math.atan2(uz, -ux), h1(x * 0.31 + z * 0.17));
    }
  }
  for (const { t, dx, dz } of tiles) for (const n of t.nodes) {
    const x = n.x + dx, z = n.z + dz; if (inCell(x, z)) junction(M, x, z, n, dx, dz, lod, lift, cell);
  }
  const mesh = M.out(), extra = { lamps: new Float32Array(lamps), signals: new Float32Array(signals), gantries: new Float32Array(gantries) };
  return { value: { ...mesh, ...extra }, transfer: [mesh.pos.buffer, mesh.nor.buffer, mesh.a.buffer, mesh.k.buffer] };
}
// older sodium amber in patches, white LED elsewhere and on most arterials
// main roads are white LED throughout, so the light never changes along one road; some quarters keep old amber lamps in their lanes
function warmth(x, z, cls) { return cls > 4 && h1(Math.floor(x / 1400) * 13.7 + Math.floor(z / 1400) * 7.3) < 0.4 ? 1 : 0; }

// the carriageway: t is metres right of the centre, dA/dB metres to a junction; the half width rides in the flags byte
function widthStrip(M, line, side, hw, y, v) {
  const at = (i, o) => {
    const p = line[i];
    return [p[0] + side[i][0] * o, p[1] + side[i][1] * o, y, 0, 1, 0, o, p[2], v.e0 === undefined ? 1000 : p[2] - v.e0, v.e1 === undefined ? 1000 : v.e1 - p[2], v[10], v[11], v[12] | (Math.min(31, Math.round(hw * 2)) << 3), v[13]];
  };
  let a = at(0, -hw), d = at(0, hw);
  for (let i = 1; i < line.length; i++) { const b = at(i, -hw), c = at(i, hw); M.tri(a, d, c); M.tri(a, c, b); a = b; d = c; }
}

function junction(M, x, z, n, dx, dz, lod, lift, cell) {
  const arms = n.arms.filter((a) => !(a.flags & 12) && a.cls < 12).map((a) => ({ ...a, x: a.x + dx, z: a.z + dz, ang: Math.atan2(a.dz, a.dx) })).sort((a, b) => a.ang - b.ang);
  if (arms.length < 2) return;
  const lead = arms.reduce((a, b) => (b.cls < a.cls ? b : a)), hash = hashAt(x + cell.ox, z + cell.oz);
  const warm = warmth(x + cell.ox, z + cell.oz, lead.cls), kind = surfaceOf(lead, hash) + 16 * warm, y = LIFT(lead.cls) + lift + 0.004;
  const V = (px, pz) => [px, pz, y, 0, 1, 0, 0, 0, 1000, 1000, kind, lead.cls, 0, hash];
  const poly = [], walks = [];
  arms.forEach((a, i) => {
    const b = arms[(i + 1) % arms.length];
    const L = [a.x + a.dz * a.hw, a.z - a.dx * a.hw], R = [a.x - a.dz * a.hw, a.z + a.dx * a.hw], L2 = [b.x + b.dz * b.hw, b.z - b.dx * b.hw];
    poly.push(L, R);
    // where this arm's right edge and the next arm's left edge, run back towards the node, cross
    const det = a.dx * b.dz - a.dz * b.dx, edge = [R];
    if (Math.abs(det) > 0.17) {
      const t = ((R[0] - L2[0]) * b.dz - (R[1] - L2[1]) * b.dx) / det, u = ((R[0] - L2[0]) * a.dz - (R[1] - L2[1]) * a.dx) / det;
      if (t > 0 && u > 0 && t < 90 && u < 90) { const c = [R[0] - a.dx * t, R[1] - a.dz * t]; poly.push(c); edge.push(c); }
    }
    edge.push(L2);
    if (!lod && a.flags & 16 && b.flags & 16 && !(a.flags & b.flags & 32)) walks.push([edge, Math.min(PAVE_BY_CLS[a.cls], PAVE_BY_CLS[b.cls]), a.cls]);
  });
  for (let i = 0; i < poly.length; i++) {
    const p = poly[i], q = poly[(i + 1) % poly.length];
    if ((p[0] - x) * (q[1] - z) - (p[1] - z) * (q[0] - x) > 0.01) M.tri(V(x, z), V(q[0], q[1]), V(p[0], p[1]));
  }
  for (const [edge, w, cls] of walks) {                       // the footpath carries on round the corner
    const chord = Math.hypot(edge[edge.length - 1][0] - edge[0][0], edge[edge.length - 1][1] - edge[0][1]); if (chord < 0.4 || w < 0.8) continue;
    let s = 0; const line = edge.map((p, i) => { if (i) s += Math.hypot(p[0] - edge[i - 1][0], p[1] - edge[i - 1][1]); return [p[0], p[1], s]; });
    const curve = round(line), side = sides(curve), top = y + 0.17;
    // the edge runs clockwise round the node, so the outside of the junction is on its left
    const k = [0, 0, 0, 0, 1, 0, 0, 0, 0, 0, 5 + 16 * warm, cls, 0, hash];
    strip(M, curve, side, 0, top, 0, y, k, 1); strip(M, curve, side, -0.28, top, 0, top, k); k[10] = 4 + 16 * warm; strip(M, curve, side, -w, top, -0.28, top, k); strip(M, curve, side, -w, y - 0.1, -w, top, k, -1);
  }
}

/* ---------- far: ribbons only. level 0 has the streets, level 1 the main network ---------- */
export async function far(root, cell, grid, n, level) {
  const ground = groundOf(cell, grid, n), tiles = await gather(root, cell, 0), pos = [], wid = [], info = [];
  const tol = level ? 7 : 2.5, maxCls = level ? 4 : 6;
  for (const { t, dx, dz } of tiles) for (const p of t.pieces) {
    if (p.flags & 12 || p.cls > maxCls || p.pts.length < 4) continue;
    let line = simplify(lineOf(p, dx, dz), tol);
    if (!ground.flat) {                                       // put points where the lattice bends the ground
      const out = [line[0]];
      for (let i = 1; i < line.length; i++) { const a = line[i - 1], b = line[i], m = Math.max(1, Math.ceil(Math.hypot(b[0] - a[0], b[1] - a[1]) / 40)); for (let k = 1; k <= m; k++) out.push([a[0] + (b[0] - a[0]) * k / m, a[1] + (b[1] - a[1]) * k / m, a[2] + (b[2] - a[2]) * k / m]); }
      line = out;
    }
    const side = sides(line), c = p.cls, warm = warmth(line[0][0] + cell.ox, line[0][1] + cell.oz, c), conc = p.flags & 128 ? 1 : 0;
    // a dual road reads as one wider band from far away
    const med = p.flags & 32 ? (p.flags & 64 ? 1 : -1) * Math.max(0, p.sep / 2 - p.hw) / 2 : 0, hw = p.hw + Math.abs(med);
    const y = level ? 0.35 - c * 0.02 : 0.25 - c * 0.015;
    const put = (i, d) => {
      const q = line[i], x = q[0] + side[i][0] * (med + hw * d), z = q[1] + side[i][1] * (med + hw * d);
      pos.push(x, ground.at(x, z) + y, z); wid.push(side[i][0] * d, side[i][1] * d, hw, d); info.push(q[2], c, warm, conc);
    };
    for (let i = 1; i < line.length; i++) { put(i - 1, -1); put(i - 1, 1); put(i, 1); put(i - 1, -1); put(i, 1); put(i, -1); }
  }
  const value = { pos: new Float32Array(pos), wid: new Float32Array(wid), info: new Float32Array(info) };
  return { value, transfer: [value.pos.buffer, value.wid.buffer, value.info.buffer] };
}
function simplify(line, tol) {
  if (line.length < 3) return line;
  const keep = new Uint8Array(line.length); keep[0] = keep[line.length - 1] = 1; const stack = [[0, line.length - 1]];
  while (stack.length) {
    const [i, j] = stack.pop(), a = line[i], b = line[j], dx = b[0] - a[0], dz = b[1] - a[1], L = Math.hypot(dx, dz) || 1; let best = tol, at = -1;
    for (let k = i + 1; k < j; k++) { const d = Math.abs((line[k][0] - a[0]) * dz - (line[k][1] - a[1]) * dx) / L; if (d > best) { best = d; at = k; } }
    if (at > 0) { keep[at] = 1; stack.push([i, at], [at, j]); }
  }
  return line.filter((_, i) => keep[i]);
}
