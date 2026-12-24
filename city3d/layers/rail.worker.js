/* Builds all rail-layer geometry: static chunks (bridges, viaducts, stations, the far track band) and streamed cells
   (ballast, rails, sleepers, masts, wires, signals, walls, platform furniture). Everything is merged into a few buffers;
   the aK attribute says which surface a vertex is (see rail.js). */
import * as geo from '../geo.js';
import { deckIndex, resample, onSeaLink, KX, KY, SLAB, SEALINK, WALLED } from './rail.deck.js';

const RT = 0.35, PF = 1.15;                                   // rail top and platform top above the ground
const CH = 12, CE = 15;                                      // static chunk zoom, streamed cell zoom
const K = { plain: 0, conc: 1, asphalt: 2, steel: 3, roof: 4, pave: 5, tactile: 6, stripe: 7, lamp: 8, flood: 9, bed: 10, far: 11, glass: 12, rail: 13, ceil: 14, stair: 15, mesh: 16 };

const lin = (h) => [1, 3, 5].map((i) => Math.round(255 * Math.pow(parseInt(h.substr(i, 2), 16) / 255, 2.2)));
const C = Object.fromEntries(Object.entries({ white: '#e4e1d8', conc: '#bdb8ac', conc2: '#a39e93', soffit: '#8e8a82', asphalt: '#8a8a8e',
  barrier: '#d9d5c9', steel: '#6d7076', dark: '#43454a', rust: '#8a5a3c', post: '#9a9c9e', yellow: '#f2c230', bed: '#b4a48e', far: '#8a7866',
  rail: '#a9a7a4', sleeper: '#9c968a', pave: '#c9c2b2', wall: '#b9ae9a', warm: '#ffd9a0', cool: '#e8f2ff', red: '#e0352b', green: '#3ad16a',
  wood: '#8a6238', girder: '#77746e', tower: '#e8e4da', cable: '#f4f4f6', blue: '#3f7fc4', glass: '#35505f', atal: '#d9dcdd' }).map(([k, v]) => [k, lin(v)]));
const ROOFS = ['#a9adb0', '#94766a', '#8b989c', '#b8b4a8', '#848e80', '#8f6156'].map(lin);
const POSTS = ['#5d7a68', '#d8d4c6', '#8c3d34', '#4f6d8c'].map(lin);

/* ---------- a growing mesh ---------- */
class Mesh {
  constructor(fat = false) { this.p = []; this.n = []; this.c = []; this.uv = []; this.k = []; this.i = []; this.f = fat ? [] : null; this.v = 0; }
  vert(p, n, col, u, v, q, k, fat) {
    this.p.push(p[0], p[1], p[2]); this.n.push(n[0], n[1], n[2]); this.c.push(col[0], col[1], col[2]); this.uv.push(u, v, q); this.k.push(k);
    if (this.f) this.f.push(...(fat || [0, 0, 0])); this.v++;
  }
  tri(a, b, c) { this.i.push(a, b, c); }
  // four corners in order round the face, turned to face n; uv: per corner [u, v]
  quad(a, b, c, d, n, col, k = 0, uv = null, q = 0, fat = null) {
    const ux = b[0] - a[0], uy = b[1] - a[1], uz = b[2] - a[2], vx = c[0] - a[0], vy = c[1] - a[1], vz = c[2] - a[2];
    const cx = uy * vz - uz * vy, cy = uz * vx - ux * vz, cz = ux * vy - uy * vx;
    if (!n) { const l = Math.hypot(cx, cy, cz) || 1; n = [cx / l, cy / l, cz / l]; if (n[1] < 0) n = [-n[0], -n[1], -n[2]]; }
    const flip = cx * n[0] + cy * n[1] + cz * n[2] < 0, v = this.v, P = [a, b, c, d];
    for (let j = 0; j < 4; j++) this.vert(P[j], n, col, uv ? uv[j][0] : 0, uv ? uv[j][1] : 0, q, k, fat && fat[j]);
    if (flip) { this.tri(v, v + 2, v + 1); if (d !== a) this.tri(v, v + 3, v + 2); } else { this.tri(v, v + 1, v + 2); if (d !== a) this.tri(v, v + 2, v + 3); }
  }
  // a box centred at (x, z), from y0 to y1, half length hl along angle a (in x-z) and half width hw across it
  box(x, z, y0, y1, a, hl, hw, col, k = 0, bottom = false) {
    const c = Math.cos(a), s = Math.sin(a), P = (l, w, y) => [x + c * l - s * w, y, z + s * l + c * w];
    this.quad(P(-hl, -hw, y1), P(hl, -hw, y1), P(hl, hw, y1), P(-hl, hw, y1), [0, 1, 0], col, k);
    for (const e of [1, -1]) {
      this.quad(P(-hl, e * hw, y0), P(hl, e * hw, y0), P(hl, e * hw, y1), P(-hl, e * hw, y1), [-s * e, 0, c * e], col, k);
      this.quad(P(e * hl, -hw, y0), P(e * hl, hw, y0), P(e * hl, hw, y1), P(e * hl, -hw, y1), [c * e, 0, s * e], col, k);
    }
    if (bottom) this.quad(P(-hl, -hw, y0), P(hl, -hw, y0), P(hl, hw, y0), P(-hl, hw, y0), [0, -1, 0], col, k);
  }
  // round (or many sided) column, radius r0 at the foot to r1 at the head
  column(x, z, y0, y1, r0, r1, sides, col, k = 0) {
    for (let q = 0; q < sides; q++) {
      const a = q * 2 * Math.PI / sides, b = (q + 1) * 2 * Math.PI / sides, m = (a + b) / 2;
      this.quad([x + Math.cos(a) * r0, y0, z + Math.sin(a) * r0], [x + Math.cos(b) * r0, y0, z + Math.sin(b) * r0],
        [x + Math.cos(b) * r1, y1, z + Math.sin(b) * r1], [x + Math.cos(a) * r1, y1, z + Math.sin(a) * r1], [Math.cos(m), 0, Math.sin(m)], col, k, [[a * r0, y0], [b * r0, y0], [b * r0, y1], [a * r0, y1]]);
    }
  }
  // square prism from a to b, half width r0 -> r1; fat: at least this many radians wide, so cables never shimmer
  prism(a, b, r0, r1, col, k = 0, fat = 0) {
    const d = [b[0] - a[0], b[1] - a[1], b[2] - a[2]], L = Math.hypot(...d) || 1, w = d.map((v) => v / L);
    let u = Math.abs(w[1]) < 0.9 ? [w[2], 0, -w[0]] : [1, 0, 0]; const ul = Math.hypot(...u); u = u.map((v) => v / ul);
    const v = [w[1] * u[2] - w[2] * u[1], w[2] * u[0] - w[0] * u[2], w[0] * u[1] - w[1] * u[0]];
    const off = (s, t, r) => [(u[0] * s + v[0] * t) * r, (u[1] * s + v[1] * t) * r, (u[2] * s + v[2] * t) * r];
    const P = (p, o) => (fat ? p : [p[0] + o[0], p[1] + o[1], p[2] + o[2]]);
    for (const [s0, t0, s1, t1, n] of [[1, -1, 1, 1, u], [-1, 1, -1, -1, u.map((x) => -x)], [-1, 1, 1, 1, v], [1, -1, -1, -1, v.map((x) => -x)]]) {
      const o = [off(s0, t0, r0), off(s0, t0, r1), off(s1, t1, r1), off(s1, t1, r0)];
      this.quad(P(a, o[0]), P(b, o[1]), P(b, o[2]), P(a, o[3]), n, col, k, null, fat, fat ? o : null);
      if (fat) {                                              // the fat path winds by the offset corners, not the (flat) axis
        const t = this.i.length - 6, q = this.v - 4, A = o[0], B = [b[0] - a[0] + o[1][0], b[1] - a[1] + o[1][1], b[2] - a[2] + o[1][2]], Cc = [b[0] - a[0] + o[2][0], b[1] - a[1] + o[2][1], b[2] - a[2] + o[2][2]];
        const ux = B[0] - A[0], uy = B[1] - A[1], uz = B[2] - A[2], vx = Cc[0] - A[0], vy = Cc[1] - A[1], vz = Cc[2] - A[2];
        const flip = (uy * vz - uz * vy) * n[0] + (uz * vx - ux * vz) * n[1] + (ux * vy - uy * vx) * n[2] < 0;
        this.i.splice(t, 6, ...(flip ? [q, q + 2, q + 1, q, q + 3, q + 2] : [q, q + 1, q + 2, q, q + 2, q + 3]));
      }
    }
  }
  // a thin line seen from anywhere: two flat ribbons at right angles
  wire(a, b, r, col, fat) {
    const dx = b[0] - a[0], dy = b[1] - a[1], dz = b[2] - a[2], h = Math.hypot(dx, dz);
    for (const o of h > Math.abs(dy) ? [[0, r, 0], [-dz / h * r, 0, dx / h * r]] : [[r, 0, 0], [0, 0, r]]) {
      const v = this.v, m = [-o[0], -o[1], -o[2]];
      this.vert(a, [0, 1, 0], col, 0, 0, fat, 3, o); this.vert(b, [0, 1, 0], col, 0, 0, fat, 3, o); this.vert(b, [0, 1, 0], col, 0, 0, fat, 3, m); this.vert(a, [0, 1, 0], col, 0, 0, fat, 3, m);
      this.tri(v, v + 1, v + 2); this.tri(v, v + 2, v + 3); this.tri(v, v + 2, v + 1); this.tri(v, v + 3, v + 2);
    }
  }
  pack(ox, oz, indexed = true) {
    if (!this.v) return null;
    const p = new Float32Array(this.p.length); for (let i = 0; i < p.length; i += 3) { p[i] = this.p[i] - ox; p[i + 1] = this.p[i + 1]; p[i + 2] = this.p[i + 2] - oz; }
    const n = new Int8Array(this.n.length);
    for (let i = 0; i < n.length; i += 3) {
      const k = 127 / Math.sqrt(this.n[i] ** 2 + this.n[i + 1] ** 2 + this.n[i + 2] ** 2);
      for (let j = i; j < i + 3; j++) n[j] = Math.round(this.n[j] * k);
    }
    return { p, n, c: new Uint8Array(this.c), uv: new Float32Array(this.uv), k: new Uint8Array(this.k), i: indexed ? new Uint32Array(this.i) : null, f: this.f && new Float32Array(this.f) };
  }
}

/* ---------- data ---------- */
let D = null;
const cellKey = (z, x, zz) => `${Math.floor((x / geo.WORLD + geo.MX0) * 2 ** z)}_${Math.floor((zz / geo.WORLD + geo.MY0) * 2 ** z)}`;
const into = (map, key, v) => { let a = map.get(key); if (!a) map.set(key, a = []); a.push(v); };
const pts = (a) => { const out = []; for (let i = 0; i < a.length; i += 2) out.push([a[i] / 10, a[i + 1] / 10]); return out; };
const G = (x, z) => geo.groundHeight(x, z);

function load(base) {
  return D || (D = (async () => {
    const asset = (p) => new URL(p, base).href;
    const json = (p) => fetch(asset(p)).then((r) => r.json());
    const [, rail, bridges, tunnels, posts] = await Promise.all([geo.loadHeight(asset),
      geo.gunzip(asset('data/3d/rail/rail.json.gz')).then((b) => JSON.parse(new TextDecoder().decode(b))),
      json('data/3d/bridges.json'), json('data/tunnels.json'), json('data/3d/posts.json')]);
    for (const [kind, list] of [['metro', rail.metro], ['stations', rail.mstations], ['fobs', rail.fobs]]) for (const k in posts[kind]) list[k].posts = posts[kind][k];   // pillars moved out of a lane (build_3d_bridges.mjs piers)
    const d = { rail, idx: deckIndex(bridges, tunnels), chunks: new Map(), cells: new Map(), decks: new Map() };
    const chunk = (x, z) => { const key = cellKey(CH, x, z); let c = d.chunks.get(key); if (!c) d.chunks.set(key, c = { far: [], platforms: [], halls: [], fobs: [], mseg: [], mstations: [], bridges: [], special: [] }); return c; };
    const cell = (x, z) => { const key = cellKey(CE, x, z); let c = d.cells.get(key); if (!c) d.cells.set(key, c = { seg: [], portals: [], signals: [], walls: [], furn: [] }); return c; };
    const rg = new Map();                                     // surface track points, so no pier stands on a track
    d.onTrack = (x, z, r) => {
      for (let i = Math.floor((x - r) / 20); i <= Math.floor((x + r) / 20); i++) for (let j = Math.floor((z - r) / 20); j <= Math.floor((z + r) / 20); j++)
        for (const q of rg.get(i * 100000 + j) || []) if ((q[0] - x) ** 2 + (q[1] - z) ** 2 < r * r && q[2] < 1) return true;
      return false;
    };
    // deck height above ground for a track point heading (dx, dz), or -1 inside a tunnel
    d.lift = (x, z, dx, dz) => {
      const [lon, lat] = geo.toLonLat(x, z), yaw = Math.atan2(-dz, dx);
      return d.idx.lookup(lon, lat, yaw, 3) > 0 ? -1 : d.idx.lookup(lon, lat, yaw, 1);
    };
    rail.tracks.forEach(([flag, a], id) => {
      const p = pts(a); let s = 0, far = [];
      const flushFar = () => { if (far.length > 1) thin(far, 3, 70).forEach((q, i, all) => { if (i) chunk((all[i - 1][0] + q[0]) / 2, (all[i - 1][1] + q[1]) / 2).far.push([all[i - 1], q]); }); far = []; };
      for (let i = 0; i < p.length - 1; i++) {
        const dx = p[i + 1][0] - p[i][0], dz = p[i + 1][1] - p[i][1], L = Math.hypot(dx, dz);
        if (L < 0.05) continue;
        const n = Math.max(1, Math.ceil(L / 14));
        let prev = null;
        for (let k = 0; k <= n; k++) {
          const x = p[i][0] + dx * k / n, z = p[i][1] + dz * k / n, l = d.lift(x, z, dx, dz);
          const q = l < 0 ? null : [x, z, G(x, z) + l, l];
          if (prev && q) {
            const seg = [prev, q, s + L * (k - 1) / n, flag, id];
            cell((prev[0] + x) / 2, (prev[1] + z) / 2).seg.push(seg);
            if (!far.length) far.push(prev); far.push(q);
            for (let t = 0; t < 1; t += 4 / (L / n)) { const gx = prev[0] + (x - prev[0]) * t, gz = prev[1] + (z - prev[1]) * t; into(rg, Math.floor(gx / 20) * 100000 + Math.floor(gz / 20), [gx, gz, l]); }
          } else if (!q) flushFar();
          prev = q;
        }
        s += L;
      }
      flushFar();
    });
    for (const pl of rail.platforms) {
      const ax = []; for (let i = 0; i < pl.x.length; i += 3) ax.push([pl.x[i] / 100, pl.x[i + 1] / 100, pl.x[i + 2] / 100]);
      pl.ax = ax;
      // One section along the whole shed, including both end frames.
      pl.width = new Array(pl.r.length);
      for (let i = 0; i < pl.r.length;) {
        if (!pl.r[i]) { i++; continue; }
        let j = i, w = Math.min(8, ax[i][2]);
        while (pl.r[j]) w = Math.min(w, ax[++j][2]);
        if (j - i >= 2) pl.width.fill(w - 0.08, i, j);
        i = j;
      }
      const m = ax[ax.length >> 1];
      chunk(m[0], m[1]).platforms.push(pl);
      ax.forEach((q, i) => cell(q[0], q[1]).furn.push([pl, i]));
    }
    for (const a of rail.halls) chunk(a.p[0] / 10, a.p[1] / 10).halls.push(a);
    for (const f of rail.fobs) { f.s.sort((a, b) => a[0] - b[0]); chunk(f.p[0] / 10, f.p[1] / 10).fobs.push(f); }
    for (const o of rail.portals) cell(o[0] / 10, o[1] / 10).portals.push(o);
    for (const o of rail.signals) cell(o[0] / 10, o[1] / 10).signals.push(o);
    for (const [k, w] of rail.walls.entries()) { const p = pts(w); for (let i = 1; i < p.length; i++) { const a = p[i - 1], b = p[i], at = (t) => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t]; for (const [t, u] of posts.walls[k]?.[i] || [[0, 1]]) cell(b[0], b[1]).walls.push([at(t), at(u)]); } }
    for (const m of rail.metro) {
      const c = pts(m.c); let s = 0;
      for (let i = 1; i < c.length; i++) {
        const L = Math.hypot(c[i][0] - c[i - 1][0], c[i][1] - c[i - 1][1]);
        chunk(c[i][0], c[i][1]).mseg.push({ m, c, i, s });
        s += L;
      }
      m.paths.forEach((a) => { const p = pts(a); for (let i = 1; i < p.length; i++) chunk(p[i][0], p[i][1]).mseg.push({ m, path: [p[i - 1], p[i]] }); });
    }
    for (const s of rail.mstations) chunk(s.c[0] / 10, s.c[1] / 10).mstations.push(s);
    bridgeSegments(d, bridges, chunk);
    return d;
  })());
}
// Douglas-Peucker with a longest step, keeping [x, z, y]
function thin(p, tol, max) {
  const keep = new Uint8Array(p.length); keep[0] = keep[p.length - 1] = 1;
  const stack = [[0, p.length - 1]];
  while (stack.length) {
    const [a, b] = stack.pop(); if (b - a < 2) continue;
    const dx = p[b][0] - p[a][0], dz = p[b][1] - p[a][1], L = Math.hypot(dx, dz) || 1;
    let worst = 0, at = -1;
    for (let i = a + 1; i < b; i++) { const e = Math.abs((p[i][0] - p[a][0]) * dz - (p[i][1] - p[a][1]) * dx) / L + Math.abs(p[i][2] - p[a][2]) * 3; if (e > worst) { worst = e; at = i; } }
    if (worst < tol && L < max) continue;
    if (worst < tol) at = (a + b) >> 1;
    keep[at] = 1; stack.push([a, at], [at, b]);
  }
  return p.filter((_, i) => keep[i]);
}

/* ---------- bridges: the deck points as the live map draws them, cut into segments by chunk ---------- */
// Bisect the turn. On a very short inside corner the two mitres must stop before they cross.
function joins(F, width) {
  const dir = [];
  for (let i = 1; i < F.length; i++) {
    const dx = F[i].x - F[i - 1].x, dz = F[i].z - F[i - 1].z, l = Math.hypot(dx, dz);
    dir.push({ x: dx / l, z: dz / l, l });
  }
  for (let i = 0; i < F.length; i++) {
    const a = dir[i - 1] || dir[i], b = dir[i] || a, q = 1 + a.x * b.x + a.z * b.z;
    const k = 1 / Math.max(0.4, q);
    F[i].nx = -(a.z + b.z) * k; F[i].nz = (a.x + b.x) * k;
  }
  for (let i = 0; i < dir.length; i++) {
    const a = F[i], b = F[i + 1], d = dir[i];
    const turn = width * Math.abs(a.nx * b.nz - a.nz * b.nx);
    const room = 0.94 * d.l * Math.min(a.nz * d.x - a.nx * d.z, b.nz * d.x - b.nx * d.z);
    if (turn > room) for (const p of [a, b]) { p.nx *= room / turn; p.nz *= room / turn; }
  }
}

function bridgeSegments(d, list, chunk) {
  for (const [kind, w, peak, enc, cross, , joined, heights, posts] of list) {
    const line = geo.decode(enc, 1e5);
    if (peak <= 0.3 || line[0][0] < 72.72 || line[0][0] > 73.25 || line[0][1] < 18.8 || line[0][1] > 19.5) continue;
    const all = resample(line, peak, cross || [], SLAB[kind], 8, joined, heights), sea = !kind && onSeaLink(line);
    // Road polylines are rounded to whole metres. Remove that chatter before offsetting the two parapets.
    const P = all.pts.map((p, i, a) => {
      if (kind || !i || i === a.length - 1) return p;
      const at = p.at.map((x, j) => x + (a[i - 1].at[j] + a[i + 1].at[j] - 2 * x) * 0.25);
      return { ...p, at };
    }), fine = [P[0]];
    for (let i = 1; i < P.length - 1; i++) {                  // keep a point where the deck turns, changes slope or a pier stands
      const a = fine[fine.length - 1], p = P[i], q = P[i + 1];
      const ax = (p.at[0] - a.at[0]) * KX, ay = (p.at[1] - a.at[1]) * KY, bx = (q.at[0] - p.at[0]) * KX, by = (q.at[1] - p.at[1]) * KY;
      const turn = Math.abs(ax * by - ay * bx) / ((Math.hypot(ax, ay) * Math.hypot(bx, by)) || 1);
      const bend = Math.abs((p.h - a.h) / ((p.s - a.s) || 1) - (q.h - p.h) / ((q.s - p.s) || 1));
      if (turn > 0.012 || bend > 0.007 || p.s - a.s > 32 || Math.floor(p.s / (sea ? 50 : 32)) !== Math.floor(q.s / (sea ? 50 : 32))) fine.push(p);
    }
    fine.push(P[P.length - 1]);
    const mid = P[P.length >> 1].at;
    const br = { kind, peak, sea, posts, cross: kind ? [] : cross || [], atal: all.L > 7000 && mid[0] > 72.85 && mid[0] < 73.03 && mid[1] > 18.94 && mid[1] < 19.01,
      hw: sea ? SEALINK.deckHW : kind ? w / 2 : w / 2 + 0.5, aw: sea ? SEALINK.asphaltHW : w / 2 - 0.1, pt: fine.map((p) => { const [x, z] = geo.toLocal(...p.at); return { x, z, h: p.h, s: p.s, g: G(x, z) }; }) };
    br.pt = br.pt.filter((p, i, a) => !i || Math.hypot(p.x - a[i - 1].x, p.z - a[i - 1].z) > 0.05);
    if (br.pt.length < 2) continue;
    joins(br.pt, br.hw);
    if (!kind) for (let i = 0; i < br.pt.length - 1; i++) {
      const a = br.pt[i], b = br.pt[i + 1]; if (a.h < 0.02 && b.h < 0.02) continue;
      for (let x = Math.floor((Math.min(a.x, b.x) - 8) / 64); x <= Math.floor((Math.max(a.x, b.x) + 8) / 64); x++) for (let z = Math.floor((Math.min(a.z, b.z) - 8) / 64); z <= Math.floor((Math.max(a.z, b.z) + 8) / 64); z++) { const k = `${x}_${z}`; (d.decks.get(k) || d.decks.set(k, []).get(k)).push([br, a, b]); }
    }
    for (let i = 0; i < br.pt.length - 1; i++) chunk((br.pt[i].x + br.pt[i + 1].x) / 2, (br.pt[i].z + br.pt[i + 1].z) / 2).bridges.push([br, i]);
  }
}

/* the stretches [from, to] of 0..1 of a deck's side that keep their wall: where another deck lies at the same height the way is
   open (ramps joining, twin decks), as in covers() of city3d/street.world.js */
const WHOLE = [[0, 1]];
function walls(d, br, a, b, o) {
  if (br.kind) return WHOLE;
  const ax = a.x + a.nx * o, az = a.z + a.nz * o, bx = b.x + b.nx * o, bz = b.z + b.nz * o, near = new Set();
  for (const [x, z] of [[ax, az], [(ax + bx) / 2, (az + bz) / 2], [bx, bz]]) for (const s of d.decks.get(`${Math.floor(x / 64)}_${Math.floor(z / 64)}`) || []) if (s[0] !== br) near.add(s);
  if (!near.size) return WHOLE;
  const n = Math.max(1, Math.ceil(Math.hypot(bx - ax, bz - az))), out = []; let from = -1;
  for (let k = 0; k < n; k++) {
    const t = (k + 0.5) / n, x = ax + (bx - ax) * t, z = az + (bz - az) * t, y = a.g + a.h + (b.g + b.h - a.g - a.h) * t; let open = false;
    for (const [c, p, q] of near) {
      const dx = q.x - p.x, dz = q.z - p.z, u = Math.max(0, Math.min(1, ((x - p.x) * dx + (z - p.z) * dz) / (dx * dx + dz * dz || 1)));   // round at its ends, so a corner is open too
      if (Math.abs(p.g + p.h + (q.g + q.h - p.g - p.h) * u - y) < 1.2 && Math.hypot(x - p.x - dx * u, z - p.z - dz * u) < c.hw - 0.55) { open = true; break; }
    }
    if (!open && from < 0) from = k; if (open && from >= 0) { out.push([from / n, k / n]); from = -1; }
  }
  if (from >= 0) out.push([from / n, 1]);
  return out;
}

// is there a road deck over a point, less than `tall` metres up
function underDeck(d, [x, y, z], tall) {
  for (const [c, p, q] of d.decks.get(`${Math.floor(x / 64)}_${Math.floor(z / 64)}`) || []) {
    const dx = q.x - p.x, dz = q.z - p.z, u = Math.max(0, Math.min(1, ((x - p.x) * dx + (z - p.z) * dz) / (dx * dx + dz * dz || 1))), up = p.g + p.h + (q.g + q.h - p.g - p.h) * u - y;
    if (up > 1 && up < tall && Math.hypot(x - p.x - dx * u, z - p.z - dz * u) < c.hw + 0.3) return true;
  }
  return false;
}

function bridge(M, N, lamps, br, i, d) {
  const a = br.pt[i], b = br.pt[i + 1], k = br.kind, hw = br.hw, aw = br.aw;
  if (k && a.h < 0.05 && b.h < 0.05) return;
  const at = (p, o, y) => [p.x + p.nx * o, y, p.z + p.nz * o];
  const ta = a.g + a.h, tb = b.g + b.h, slab = SLAB[k], up = [0, 1, 0], down = [0, -1, 0];
  const foot = (p) => (k ? 0 : Math.max(0, 0.08 - p.h));     // a road is 11 cm thick: the deck's asphalt meets it at that height
  const fa = foot(a), fb = foot(b), strip = (o1, o2, e, col, kk, q) => M.quad(at(a, o1, ta + e + fa), at(b, o1, tb + e + fb), at(b, o2, tb + e + fb), at(a, o2, ta + e + fa), up, col, kk, [[o1, a.s], [o1, b.s], [o2, b.s], [o2, a.s]], q);
  const low = Math.max(a.h, b.h) < WALLED, rails = br.cross.some((c) => c > a.s - 5 && c < b.s + 5), deep = (p) => Math.min(slab + 0.4, Math.max(0.7, p.h - (rails ? 5 : 2.4)));   // ramp ends stand on solid walls; just above that, and over a railway, the deck is thin, so cars and trains fit under
  const face = br.atal || br.sea ? C.atal : k ? C.girder : C.barrier;
  if (k === 0) { strip(-aw, aw, 0.03, C.asphalt, K.asphalt, aw); strip(-hw, -aw, 0.02, C.barrier, K.conc); strip(aw, hw, 0.02, C.barrier, K.conc); }
  else strip(-hw, hw, -0.02, C.conc2, K.conc);
  if (a.h < 0.05 && b.h < 0.05) return;                       // the last metres are plain road, without walls
  for (const sd of [1, -1]) {
    const sn = [(a.z - b.z) * sd, 0, (b.x - a.x) * sd], o = sd * hw, og = sd * Math.max(0.6, hw - 0.9);
    const length = Math.hypot(sn[0], sn[2]); sn[0] /= length; sn[2] /= length;
    const wall = k ? 0.25 : 1;
    const uv = [[a.s, 0], [b.s, 0], [b.s, 1], [a.s, 1]];
    const foot = (p, t) => (low ? p.g - 0.2 : t - 0.55), oi = sd * (hw - 0.22), ob = sd * (hw - 0.45);
    const mix = (o, t, ya, yb) => { const p = at(a, o, ya), q = at(b, o, yb); return [p[0] + (q[0] - p[0]) * t, ya + (yb - ya) * t, p[2] + (q[2] - p[2]) * t]; };
    for (const [t0, t1] of walls(d, br, a, b, sd * (hw - 0.15))) {
      const s0 = a.s + (b.s - a.s) * t0, s1 = a.s + (b.s - a.s) * t1, uv = [[s0, 0], [s1, 0], [s1, 1], [s0, 1]];
      M.quad(mix(o, t0, foot(a, ta), foot(b, tb)), mix(o, t1, foot(a, ta), foot(b, tb)), mix(o, t1, ta + wall, tb + wall), mix(o, t0, ta + wall, tb + wall), sn, face, K.conc, uv);
      // crash barrier: a top and a sloped inner face
      N.quad(mix(o, t0, ta + wall, tb + wall), mix(o, t1, ta + wall, tb + wall), mix(oi, t1, ta + wall, tb + wall), mix(oi, t0, ta + wall, tb + wall), up, C.barrier, K.conc, uv);
      N.quad(mix(ob, t0, ta, tb), mix(ob, t1, ta, tb), mix(oi, t1, ta + wall, tb + wall), mix(oi, t0, ta + wall, tb + wall), [-sn[0], 0.3, -sn[2]], C.barrier, K.conc, uv);
    }
    if (br.sea || br.atal) M.quad(at(a, o + sd * 0.02, ta - 0.1), at(b, o + sd * 0.02, tb - 0.1), at(b, o + sd * 0.02, tb + 0.15), at(a, o + sd * 0.02, ta + 0.15), sn, br.sea ? C.cool : C.warm, K.flood);
    if (!low) {
      N.quad(at(a, o, ta - 0.55), at(b, o, tb - 0.55), at(b, og, tb - 0.7), at(a, og, ta - 0.7), down, C.soffit, K.conc, uv);
      const sa = Math.max(a.g, ta - deep(a)), sb = Math.max(b.g, tb - deep(b));
      M.quad(at(a, og, sa), at(b, og, sb), at(b, og, tb - 0.7), at(a, og, ta - 0.7), sn, k ? C.dark : br.atal ? C.atal : C.conc2, k ? K.steel : K.conc, [[a.s, 0], [b.s, 0], [b.s, 2], [a.s, 2]]);
    }
  }
  if (!low) {
    const og = Math.max(0.6, hw - 0.9), ya = Math.max(a.g, ta - deep(a)), yb = Math.max(b.g, tb - deep(b));
    M.quad(at(a, -og, ya), at(b, -og, yb), at(b, og, yb), at(a, og, ya), down, C.soffit, K.conc);
  }
  const every = br.sea ? 50 : 32;
  if (a.h > 3 && Math.floor(a.s / every) !== Math.floor(b.s / every) || br.atal && a.h > 2 && Math.floor(a.s / 32) !== Math.floor(b.s / 32)) {
    const soff = ta - slab - 0.4, capH = Math.min(1.4, (soff - a.g) * 0.3), r = br.sea ? 1.7 : br.atal ? 1.5 : Math.min(0.95, hw * 0.28);
    const cols = br.posts?.[Math.floor(b.s / every)] || (hw > 6 && !br.atal ? [hw * 0.45, -hw * 0.45] : [0]);
    let clear = true; for (const off of cols) if (d.onTrack(a.x + a.nx * off, a.z + a.nz * off, r + 2.2)) clear = false;
    const ang = Math.atan2(a.nz, a.nx);
    if (clear && cols.length && soff - capH > a.g) {
      for (const off of cols) {
        M.column(a.x + a.nx * off, a.z + a.nz * off, a.g - 0.5, soff - capH, r, r * 0.92, br.sea || br.atal ? 8 : 6, br.atal || br.sea ? C.atal : C.conc, K.conc);
        if (br.sea || br.atal) N.column(a.x + a.nx * off, a.z + a.nz * off, a.g - 1, a.g + 1.8, r * 2.3, r * 2.1, 10, C.conc2, K.conc);
      }
      const most = Math.max(1.2, hw - 0.9), lo = Math.min(-most, ...cols.map((o) => o - r)), hi = Math.max(most, ...cols.map((o) => o + r)), c = (lo + hi) / 2;
      M.box(a.x + a.nx * c, a.z + a.nz * c, soff - capH, soff, ang, (hi - lo) / 2, 1.1, C.conc2, K.conc, true);
    }
  }
  // lamp posts on road decks, one side every 30 m; none on the Sea Link's inner edge
  if (k === 0 && hw > 3 && a.h > 1.2 && Math.floor(a.s / 30) !== Math.floor(b.s / 30)) {
    const sd = 1, px = a.x + a.nx * sd * (hw - 0.15), pz = a.z + a.nz * sd * (hw - 0.15), ax = px - a.nx * sd * 1.8, az = pz - a.nz * sd * 1.8, y = ta + 8;
    N.prism([px, ta, pz], [px, y, pz], 0.14, 0.09, C.post, K.steel);
    N.prism([px, y, pz], [ax, y + 0.25, az], 0.07, 0.06, C.post, K.steel);
    N.box(ax, az, y + 0.1, y + 0.3, Math.atan2(a.nz, a.nx), 0.42, 0.2, C.warm, K.lamp, true);
    lamps.push(ax, y, az, br.atal ? 1.0 : 1.0, br.atal ? 0.82 : 0.66, br.atal ? 0.55 : 0.32);
  }
}

/* ---------- the Sea Link's towers and stays, the Coastal Road's bowstring arches (positions as bridges.js) ---------- */
const ARCHES = [[[72.811407, 19.014635], [72.81121, 19.013375]], [[72.811696, 19.014643], [72.81146, 19.013375]]];
function special(M, lamps, key, d) {
  const [A0, A1] = SEALINK.axis, ae = (A1[0] - A0[0]) * KX, an = (A1[1] - A0[1]) * KY, al = Math.hypot(ae, an), dir = [ae / al, an / al], nrm = [dir[1], -dir[0]];
  const yaw = Math.atan2(dir[1], dir[0]);
  const at = (p, along, side) => [p[0] + (dir[0] * along + nrm[0] * side) / KX, p[1] + (dir[1] * along + nrm[1] * side) / KY];
  const S = (q, y) => { const [x, z] = geo.toLocal(...q); return [x, y, z]; };
  const gnd = (q) => G(...geo.toLocal(...q));
  const deck = (q, ay = yaw) => gnd(q) + d.idx.lookup(q[0], q[1], ay, 0);
  const mine = (q) => cellKey(CH, ...geo.toLocal(...q)) === key;
  const FAT = 0.0003;
  if (mine(SEALINK.bandra)) {
    const B = SEALINK.bandra, top = 128, head = 74, g = gnd(B) - 1, dk = deck(at(B, 0, SEALINK.deckOff)) - g;
    const foot = (s) => S(at(B, s * 9, 0), g), knee = (s) => S(at(B, s * 21, 0), g + dk + 2), crown = S(B, g + head);
    for (const s of [1, -1]) { M.prism(foot(s), knee(s), 3.4, 2.6, C.tower, K.flood); M.prism(knee(s), crown, 2.6, 1.9, C.tower, K.flood); }
    M.prism(knee(1), knee(-1), 1.8, 1.8, C.tower, K.flood);
    M.prism(S(B, g + head - 5), S(B, g + top), 3.2, 1.7, C.tower, K.flood); M.prism(S(B, g + top), S(B, g + top + 5), 1.1, 0.25, C.tower, K.flood);
    lamps.push(...S(B, g + top + 6), 1, 0.15, 0.1);
    M.column(...((p) => [p[0], p[2]])(S(B, 0)), g - 1, g + 2.5, 17, 15, 12, C.conc2, K.conc);
    for (let q = 0; q < 12; q++) { const a0 = q * Math.PI / 6, c = S(B, g + 2.5); M.quad(c, [c[0] + Math.cos(a0) * 15, g + 2.5, c[2] + Math.sin(a0) * 15], [c[0] + Math.cos(a0 + Math.PI / 6) * 15, g + 2.5, c[2] + Math.sin(a0 + Math.PI / 6) * 15], c, [0, 1, 0], C.conc2, K.conc); }
    for (const side of [1, -1]) for (const lane of [1.5, 5.5]) for (const sd of [1, -1]) for (let k = 0; k < 26; k++) {
      const along = sd * (22 + k * 8.6), q = at(B, along, side * lane), hT = head + 2 + (top - head - 6) * (k / 25);
      M.prism(S(at(B, sd * 1.8, side * 1.3), g + hT), S(q, deck(at(B, along, side * SEALINK.deckOff)) + 0.6), 0.16, 0.16, C.cable, K.flood, FAT);
    }
    lamps.push(...S(at(B, 14, 0), g + 3), 0.6, 0.75, 1, ...S(at(B, -14, 0), g + 3), 0.6, 0.75, 1);
  }
  for (const W of SEALINK.worli) {
    if (!mine(W)) continue;
    const g = gnd(W) - 1, toSpan = W === SEALINK.worli[0] ? -1 : 1;
    for (const side of [1, -1]) {
      const dc = side * SEALINK.deckOff, dk = deck(at(W, 0, dc));
      for (const e of [1, -1]) {
        const off = dc + e * (SEALINK.deckHW - 0.3), leg0 = S(at(W, 0, off + e * 0.6), g), leg1 = S(at(W, 0, dc + e * (SEALINK.deckHW - 2.0)), g + 57);
        M.prism(leg0, leg1, 1.6, 1.0, C.tower, K.flood);
        for (const sd of [toSpan, -toSpan]) for (let k = 0; k < 10; k++) {
          const along = sd * (10 + k * (sd === toSpan ? 6.5 : 4.5)), hT = 36 + 19 * (k / 9);
          M.prism(S(at(W, 0, dc + e * (SEALINK.deckHW - 2.0 + 1.4 * (57 - hT) / 57)), g + hT), S(at(W, along, off), dk + 0.5), 0.12, 0.12, C.cable, K.flood, FAT);
        }
      }
      M.prism(S(at(W, 0, dc + SEALINK.deckHW - 1.5), g + 55), S(at(W, 0, dc - SEALINK.deckHW + 1.5), g + 55), 0.9, 0.9, C.tower, K.flood);
      M.prism(S(at(W, 0, dc + SEALINK.deckHW - 0.5), dk - 3), S(at(W, 0, dc - SEALINK.deckHW + 0.5), dk - 3), 1.2, 1.2, C.tower, K.conc);
    }
  }
  for (const [a0, b0] of ARCHES) {
    if (!mine(a0)) continue;
    const e = (b0[0] - a0[0]) * KX, n = (b0[1] - a0[1]) * KY, L = Math.hypot(e, n), u = [e / L, n / L], sn = [u[1], -u[0]], ay = Math.atan2(u[1], u[0]), ro = 5.2;
    const pt = (s, o) => [a0[0] + (u[0] * s + sn[0] * o) / KX, a0[1] + (u[1] * s + sn[1] * o) / KY];
    let dz = 0; for (let k = 0; k <= 10; k++) dz = Math.max(dz, deck(pt(L * k / 10, 0), ay));
    const rise = 24, N = 20, hh = (s) => dz + 0.8 + rise * 4 * (s / L) * (1 - s / L);
    for (const o of [-ro, ro]) for (let k = 0; k < N; k++) {
      M.prism(S(pt(L * k / N, o), hh(L * k / N)), S(pt(L * (k + 1) / N, o), hh(L * (k + 1) / N)), 0.75, 0.75, C.blue, K.steel);
      if (k) M.prism(S(pt(L * k / N, o), dz), S(pt(L * k / N, o), hh(L * k / N)), 0.09, 0.09, C.cable, K.steel, FAT);
    }
    for (let k = 2; k < N - 1; k += 2) M.prism(S(pt(L * k / N, -ro), hh(L * k / N)), S(pt(L * k / N, ro), hh(L * k / N)), 0.4, 0.4, C.blue, K.steel);
  }
}

/* ---------- platforms, roofs, footbridges ---------- */
// frame at axis point i: position, unit along, unit across
function frame(ax, i) {
  const a = ax[Math.max(0, i - 1)], b = ax[Math.min(ax.length - 1, i + 1)], L = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1;
  const ux = (b[0] - a[0]) / L, uz = (b[1] - a[1]) / L;
  return { x: ax[i][0], z: ax[i][1], w: ax[i][2], ux, uz, nx: -uz, nz: ux };
}
function platform(M, N, lamps, boards, pl) {
  const ax = pl.ax, n = ax.length, F = ax.map((_, i) => frame(ax, i));
  const roofCol = ROOFS[Math.floor(pl.k * 97) % ROOFS.length], postCol = POSTS[Math.floor(pl.k * 31) % POSTS.length];
  const gy = F.map((f) => G(f.x, f.z));
  let s = 0;
  for (let i = 0; i < n - 1; i++) {
    const a = F[i], b = F[i + 1], L = Math.hypot(b.x - a.x, b.z - a.z), s0 = s, s1 = (s += L);
    const at = (f, o, y) => [f.x + f.nx * o, y, f.z + f.nz * o];
    const ya = gy[i] + PF, yb = gy[i + 1] + PF;
    M.quad(at(a, -a.w, ya), at(b, -b.w, yb), at(b, b.w, yb), at(a, a.w, ya), [0, 1, 0], C.pave, K.pave, [[-a.w, s0], [-b.w, s1], [b.w, s1], [a.w, s0]], pl.width[i] ? 1 : 0);
    for (const sd of [1, -1]) {
      const uv = [[s0, 0], [s1, 0], [s1, 1], [s0, 1]], sn = [a.nx * sd, 0, a.nz * sd];
      const inset = (f, o) => at(f, sd * Math.max(0, f.w - o), f === a ? ya + 0.012 : yb + 0.012);
      N.quad(inset(a, 0.08), inset(b, 0.08), inset(b, 0.3), inset(a, 0.3), [0, 1, 0], C.white, K.plain);
      N.quad(inset(a, 0.55), inset(b, 0.55), inset(b, 0.95), inset(a, 0.95), [0, 1, 0], C.yellow, K.tactile, uv);
      M.quad(at(a, sd * a.w, ya - 0.28), at(b, sd * b.w, yb - 0.28), at(b, sd * b.w, yb), at(a, sd * a.w, ya), sn, C.white, K.stripe, uv);
      M.quad(at(a, sd * (a.w - 0.18), ya - PF - 0.1), at(b, sd * (b.w - 0.18), yb - PF - 0.1), at(b, sd * (b.w - 0.18), yb - 0.28), at(a, sd * (a.w - 0.18), ya - 0.28), sn, C.conc2, K.conc, uv);
      N.quad(at(a, sd * (a.w - 0.18), ya - 0.28), at(b, sd * (b.w - 0.18), yb - 0.28), at(b, sd * b.w, yb - 0.28), at(a, sd * a.w, ya - 0.28), [0, -1, 0], C.soffit, K.conc);
    }
    const hw = pl.width[i], prev = pl.width[i - 1], next = pl.width[i + 1];
    if (!hw) continue;
    const rise = Math.min(1.22, hw * 0.24), eave = 3.85, mid = eave + rise;
    // Each bay shares both its end section and its sheet coordinates with the next.
    for (const sd of [1, -1]) {
      const uv = [[s0, 0], [s1, 0], [s1, hw], [s0, hw]];
      const m0 = at(a, 0, ya + mid), m1 = at(b, 0, yb + mid), e1 = at(b, sd * hw, yb + eave), e0 = at(a, sd * hw, ya + eave);
      M.quad(m0, m1, e1, e0, null, roofCol, K.roof, uv);
      const low = ([x, y, z], h = 0.09) => [x, y - h, z];
      N.quad(low(m0), low(m1), low(e1), low(e0), [0, -1, 0], C.white, K.ceil, uv);
      N.quad(low(e0, 0.23), low(e1, 0.23), e1, e0, [a.nx * sd, 0, a.nz * sd], postCol, K.steel);
    }
    for (const [f, y, end] of [[a, ya, prev ? 0 : -1], [b, yb, next ? 0 : 1]]) {
      if (end) M.quad(at(f, -hw, y + eave), at(f, 0, y + mid), at(f, hw, y + eave), at(f, 0, y + eave - 0.15),
        [end * f.ux, 0, end * f.uz], C.white, K.conc);
      if (f === b && !end) continue;
      const ang = Math.atan2(f.uz, f.ux), top = y + eave - 0.1;
      N.prism(at(f, -hw, top), at(f, hw, top), 0.09, 0.09, postCol, K.steel);
      for (const o of hw > 5 ? [-hw * 0.48, hw * 0.48] : [0]) {
        N.box(f.x + f.nx * o, f.z + f.nz * o, y, top, ang, 0.1, 0.1, postCol, K.steel);
        for (const e of [-1, 1]) N.prism(at(f, o, top - 1.05), at(f, o + e * Math.min(1.7, hw * 0.8), top), 0.055, 0.055, postCol, K.steel);
      }
    }
    const cx = (a.x + b.x) / 2, cz = (a.z + b.z) / 2, ang = Math.atan2(b.z - a.z, b.x - a.x), y = (ya + yb) / 2;
    for (const sd of [-1, 1]) {
      const o = sd * hw * 0.64, ly = y + mid - rise * 0.64 - 0.15;
      N.box(cx + a.nx * o, cz + a.nz * o, ly - 0.07, ly + 0.07, ang, 0.76, 0.07, C.cool, K.lamp, true);
    }
    if (i % 2 === 0) lamps.push(cx, y + 3.5, cz, 0.85, 0.93, 1);
    if (i % 5 === 2 && pl.n) {
      N.box(cx, cz, y + 2.72, y + 3.45, ang, 0.11, 1.02, C.dark, K.steel, true);
      for (const sd of [-1, 1]) N.prism([cx - Math.sin(ang) * sd * 0.7, y + mid - rise * 0.7 / hw - 0.08, cz + Math.cos(ang) * sd * 0.7],
        [cx - Math.sin(ang) * sd * 0.7, y + 3.45, cz + Math.cos(ang) * sd * 0.7], 0.025, 0.025, C.steel, K.steel);
      boards.push([cx, y + 3.08, cz, -Math.sin(ang), Math.cos(ang), pl.n, 0.96, 0.12, true]);
    }
  }
  for (const [f, sign, i] of [[F[0], -1, 0], [F[n - 1], 1, n - 1]]) {
    const at = (o, h) => [f.x + f.nx * o, gy[i] + h, f.z + f.nz * o];
    M.quad(at(-f.w, 0), at(f.w, 0), at(f.w, PF), at(-f.w, PF), [sign * f.ux, 0, sign * f.uz], C.conc, K.conc);
    if (!pl.n || n < 5) continue;
    const q = { ...F[i - sign] }, y = gy[i - sign] + PF;
    // Halfway along the end bay, clear of the roof post.
    q.x = (q.x + f.x) / 2; q.z = (q.z + f.z) / 2;
    boards.push([q.x, y + 2.15, q.z, q.ux, q.uz, pl.n]);
    for (const e of [-1, 1]) N.box(q.x + q.ux * e * 1.45, q.z + q.uz * e * 1.45, y, y + 2.38, 0, 0.05, 0.05, C.dark, K.steel);
  }
}

// Mesh panels have a physical rail at the top. Leave a gap in both for each stair landing.
function fence(N, a, b, n, col, length) {
  const lift = (p, h) => [p[0], p[1] + h, p[2]];
  N.prism(lift(a, 1.12), lift(b, 1.12), 0.052, 0.052, col, K.steel);
  const uv = [[0, 0], [length, 0], [length, 1.1], [0, 1.1]];
  for (const s of [1, -1]) N.quad(a, b, lift(b, 1.1), lift(a, 1.1), n.map((x) => x * s), col, K.mesh, uv);
}

function stairs(M, N, top, bottom, nx, nz, w, col) {
  const dx = bottom[0] - top[0], dz = bottom[2] - top[2], L = Math.hypot(dx, dz), fall = top[1] - bottom[1];
  const at = (t, e, h = 0) => [top[0] + dx * t + nx * e * w, top[1] - fall * t + h, top[2] + dz * t + nz * e * w];
  M.quad(at(0, -1, -0.21), at(0, 1, -0.21), at(1, 1, -0.21), at(1, -1, -0.21), null, C.conc, K.stair, [[0, 0], [1, 0], [1, L], [0, L]]);
  M.quad(at(0, -1, -0.42), at(0, 1, -0.42), at(1, 1, -0.42), at(1, -1, -0.42), [0, -1, 0], C.soffit, K.conc);
  const count = Math.max(2, Math.round(fall / 0.164)), h = fall / count;
  for (let i = 0; i < count; i++) {
    const a = i / count, b = (i + 1) / count;
    N.quad(at(a, -1), at(a, 1), at(a, 1, -h), at(a, -1, -h), [dx / L, 0, dz / L], C.conc2, K.conc);
    N.quad(at(a, -1, -h), at(a, 1, -h), at(b, 1), at(b, -1), [0, 1, 0], C.pave, K.ceil);
  }
  for (const e of [-1, 1]) {
    const n = [nx * e, 0, nz * e];
    M.quad(at(0, e, -0.42), at(1, e, -0.42), at(1, e, 0.05), at(0, e, 0.05), n, col, K.steel);
    fence(N, at(0, e), at(1, e), n, col, L);
    for (let i = 0; i <= 5; i++) N.prism(at(i / 5, e), at(i / 5, e, 1.14), 0.04, 0.04, col, K.steel);
  }
}

function fob(M, N, lamps, f) {
  const path = pts(f.p), W = f.w, col = f.roof || f.p[0] % 2 ? C.blue : C.yellow;
  const F = path.map(([x, z]) => ({ x, z }));
  joins(F, W + 0.26);
  const length = f.steps && F.reduce((l, a, i) => i ? l + Math.hypot(a.x - F[i - 1].x, a.z - F[i - 1].z) : 0, 0);
  let s = 0;
  for (let i = 1; i < F.length; i++) {
    const a = F[i - 1], b = F[i], L = Math.hypot(b.x - a.x, b.z - a.z);
    if (L < 0.1) continue;
    const ux = (b.x - a.x) / L, uz = (b.z - a.z) / L, nx = -uz, nz = ux;
    const at = (l, o, h = 0) => {
      const t = l / L, y = 8.1 + h + G(a.x, a.z) * (1 - t) + G(b.x, b.z) * t;
      return [a.x + ux * l + o * (a.nx + (b.nx - a.nx) * t), y, a.z + uz * l + o * (a.nz + (b.nz - a.nz) * t)];
    };
    if (f.steps) {
      const top = at(0, 0), end = at(L, 0);
      top[1] -= 7.95 * s / length;
      end[1] -= 7.95 * (s + L) / length;
      stairs(M, N, top, end, nx, nz, W, col);
      s += L;
      continue;
    }
    const span = (T, o, h, p, k, n, c, kind) => T.quad(at(0, o, h), at(L, o, h), at(L, p, k), at(0, p, k), n, c, kind,
      [[s, 0], [s + L, 0], [s + L, 1], [s, 1]]);
    span(M, -W, 0, W, 0, null, C.conc, K.pave);
    span(M, -W, -0.48, W, -0.48, [0, -1, 0], C.soffit, K.conc);
    for (const e of [-1, 1]) {
      const n = [nx * e, 0, nz * e];
      span(M, W * e, -0.48, W * e, 0, n, col, K.steel);
      if (f.roof) {
        span(M, (W + 0.26) * e, 2.85, 0, 3.32, null, ROOFS[2], K.roof);
        span(N, (W + 0.26) * e, 2.76, 0, 3.23, [0, -1, 0], C.white, K.ceil);
        span(N, (W + 0.26) * e, 2.68, (W + 0.26) * e, 2.85, n, col, K.steel);
      }
      // The outer handrail is longer on bends. Measure its openings along the deck axis.
      const start = W * e * (a.nx * ux + a.nz * uz), finish = L + W * e * (b.nx * ux + b.nz * uz);
      const edge = (t) => Math.min(L, Math.max(0, L * (t - start) / (finish - start)));
      let last = 0;
      const rail = (start, end) => {
        if (end - start < 0.15) return;
        fence(N, at(start, W * e), at(end, W * e), n, col, end - start);
        const count = Math.ceil((end - start) / 3.8);
        for (let j = 0; j <= count; j++) {
          const l = start + (end - start) * j / count;
          N.prism(at(l, W * e), at(l, W * e, f.roof ? 2.9 : 1.16), 0.055, 0.055, col, K.steel);
        }
      };
      for (const [t, w, side, px, pz] of f.s) {
        if (side !== e || t < s || t >= s + L) continue;
        const l = edge(t - s);
        rail(last, edge(t - s - w));
        last = Math.max(last, edge(t - s + w));
        const top = at(l, W * e), end = [px / 10, 0, pz / 10];
        end[1] = G(end[0], end[2]) + PF;
        stairs(M, N, top, end, ux, uz, w, col);
        for (const side of [-1, 1]) {
          const q = at(edge(t - s + side * (w - 0.15)), W * e * 0.7);
          M.column(q[0], q[2], G(q[0], q[2]), q[1] - 0.44, 0.18, 0.18, 5, C.conc2, K.conc);
        }
      }
      rail(last, L);
    }
    for (let l = 4; l < L; l += 10) {
      const p = at(l, 0, f.roof ? 2.98 : 1);
      if (f.roof) N.box(p[0], p[2], p[1], p[1] + 0.16, Math.atan2(uz, ux), 0.74, 0.08, C.cool, K.lamp, true);
      lamps.push(...p, 0.82, 0.91, 1);
    }
    s += L;
  }
  if (!f.steps) for (const [i, [x, z]] of pts(f.piers).entries()) {
    if (f.posts?.includes(i)) continue;
    const g = G(x, z);
    M.column(x, z, g - 0.3, g + 7.64, 0.34, 0.39, 6, C.conc2, K.conc);
  }
}

// Booking windows flank a through passage. The deep chajja shades the queue.
function hall(M, N, boards, h) {
  const [x, z] = pts(h.p)[0], [ux, uz] = h.u, w = h.w, y = G(x, z), ang = Math.atan2(uz, ux);
  const box = (T, l, o, lo, hi, a, b, col, k = K.conc) => T.box(x + ux * l - uz * o, z + uz * l + ux * o, y + lo, y + hi, ang, a, b, col, k, true);
  box(M, 0, 0, -0.25, 0.32, w, 3.48, C.pave);
  box(M, 0, -0.6, 4.25, 4.62, w, 2.85, C.white);
  box(M, 0, 0, 3.47, 3.68, w, 3.47, C.white, K.ceil);
  box(M, 0, 3.41, 3.46, 3.73, w, 0.07, POSTS[2], K.steel);
  box(M, 0, 1.72, 3.68, 4.25, w, 0.06, C.glass, K.glass);
  box(M, 0, 2, 4.33, 4.68, w, 0.21, POSTS[2]);
  box(M, 0, 2.17, 3.77, 5.51, 2.76, 0.11, C.dark, K.steel);
  boards.push([x - uz * 2.17, y + 4.64, z + ux * 2.17, ux, uz, h.n, 2.72, 0.13]);
  for (const e of [-1, 1]) {
    const a = (w - 1.7) / 2, l = e * (w - a);
    box(M, l, -1.47, 0.3, 4.25, a, 1.88, C.wall);
    box(M, l, 0.43, 0.33, 1.21, a, 0.055, POSTS[2]);
    for (const d of [1.88, w - 0.25]) {
      box(M, e * d, 2.92, 0.3, 3.48, 0.16, 0.16, C.white);
      box(N, e * d, 2.92, 0.32, 1.12, 0.19, 0.19, POSTS[2]);
    }
    const bays = w > 6 ? 3 : 2;
    for (let i = 0; i < bays; i++) {
      const t = l + a * ((2 * i + 1) / bays - 1);
      box(N, t, 0.45, 1.24, 2.72, 0.68, 0.08, C.dark, K.steel);
      box(N, t, 0.54, 1.26, 2.62, 0.6, 0.04, C.glass, K.glass);
      box(N, t, 0.68, 1.19, 1.26, 0.79, 0.29, C.steel, K.steel);
      for (let j = -3; j <= 3; j++) box(N, t + j * 0.16, 0.6, j ? 1.26 : 1.6, 2.68, 0.016, 0.016, C.steel, K.steel);
    }
    box(N, l, 1.6, 3.36, 3.47, 0.9, 0.09, C.cool, K.lamp);
    box(N, 0, e * 3.24, 0.32, 0.48, 1.65, 0.24, C.conc);
  }
}

function furniture(M, pl, i) {
  const f = frame(pl.ax, i), b = pl.ax[i + 1], hw = pl.width[i];
  if (!hw || !b) return;
  const x = (f.x + b[0]) / 2, z = (f.z + b[1]) / 2, y = G(x, z) + PF, ang = Math.atan2(b[1] - f.z, b[0] - f.x);
  const box = (l, o, lo, hi, a, w, c, k = K.steel) => M.box(x + f.ux * l + f.nx * o, z + f.uz * l + f.nz * o, y + lo, y + hi, ang, a, w, c, k, true);
  if (i % 5 !== 2 && i % 2 === 0) {
    const top = 3.85 + Math.min(1.22, hw * 0.24);
    M.column(x, z, y + 3.14, y + top, 0.028, 0.028, 5, C.dark, K.steel);
    M.column(x, z, y + 2.98, y + 3.16, 0.1, 0.14, 8, C.wood, K.steel);
    for (let k = 0; k < 3; k++) {
      const a = ang + k * Math.PI * 2 / 3;
      M.box(x + Math.cos(a) * 0.4, z + Math.sin(a) * 0.4, y + 3.04, y + 3.07, a, 0.32, 0.065, C.wood, K.steel, true);
    }
  }
  if (hw > 2.75 && i % 9 === 3) {
    box(0, 0, 0, 0.93, 1.55, 0.88, POSTS[2]);
    box(0, 0, 0.93, 1.02, 1.67, 1.02, C.white);
    box(0, 0, 2.05, 2.44, 1.68, 1.02, C.blue);
    box(0, 0, 2.44, 2.55, 1.76, 1.13, C.white);
    for (const e of [-1, 1]) {
      for (const d of [-1, 1]) box(e * 1.49, d * 0.82, 1, 2.1, 0.045, 0.045, C.post);
      box(0, e * 0.87, 1.98, 2.05, 1, 0.05, C.warm, K.lamp);
      for (let j = 0; j < 4; j++) box(0.25 + j * 0.24, e * 0.66, 1.02, 1.29, 0.09, 0.09, j % 2 ? C.yellow : C.wood);
    }
    const urn = (a, b, r, c) => M.column(x - f.ux, z - f.uz, y + a, y + b, r, r, 10, c, K.steel);
    urn(1.02, 1.54, 0.22, C.post); urn(1.54, 1.59, 0.24, C.dark);
  } else if (i % 3 === 1) {
    for (const e of [-1, 1]) {
      box(0, e * 0.25, 0.41, 0.47, 1.05, 0.23, C.wood);
      box(e * 0.81, 0, 0, 0.41, 0.065, 0.43, C.dark);
      box(e * 0.81, 0, 0.46, 0.99, 0.045, 0.055, C.dark);
    }
    for (const h of [0.63, 0.83]) box(0, 0, h, h + 0.15, 1.05, 0.055, C.wood);
  }
}

/* ---------- metro viaducts and stations ---------- */
function viaduct(M, N, q, d) {
  const { m } = q, mono = m.id === 'MONO', y = m.y, col = lin(m.color);
  if (q.path) {                                               // the track itself, on each direction's own line
    const [a, b] = q.path, dx = b[0] - a[0], dz = b[1] - a[1], L = Math.hypot(dx, dz) || 1, nx = -dz / L, nz = dx / L;
    const ya = y + G(...a), yb = y + G(...b);
    const at = (p, o, h) => [p[0] + nx * o, h, p[1] + nz * o];
    const band = (o1, o2, e, cl, k) => M.quad(at(a, o1, ya + e), at(b, o1, yb + e), at(b, o2, yb + e), at(a, o2, ya + e), [0, 1, 0], cl, k);
    if (mono) {
      band(-0.4, 0.4, -0.01, C.conc, K.conc);
      for (const s of [1, -1]) M.quad(at(a, s * 0.4, ya - 1.5), at(b, s * 0.4, yb - 1.5), at(b, s * 0.4, yb), at(a, s * 0.4, ya), [nx * s, 0, nz * s], C.conc, K.conc);
      M.quad(at(a, -0.4, ya - 1.5), at(b, -0.4, yb - 1.5), at(b, 0.4, yb - 1.5), at(a, 0.4, ya - 1.5), [0, -1, 0], C.soffit, K.conc);
    } else {
      band(-1.25, 1.25, -0.22, C.sleeper, K.conc);
      for (const s of [1, -1]) { N.quad(at(a, s * 0.685, ya), at(b, s * 0.685, yb), at(b, s * 0.755, yb), at(a, s * 0.755, ya), [0, 1, 0], C.rail, K.rail); N.quad(at(a, s * 0.685, ya - 0.2), at(b, s * 0.685, yb - 0.2), at(b, s * 0.685, yb), at(a, s * 0.685, ya), [-nx * s, 0, -nz * s], C.rust, K.steel); }
    }
    return;
  }
  const { c, i } = q, a = c[i - 1], b = c[i], L = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1;
  const nrm = (j) => { const p = c[Math.max(0, j - 1)], r = c[Math.min(c.length - 1, j + 1)], l = Math.hypot(r[0] - p[0], r[1] - p[1]) || 1; return [-(r[1] - p[1]) / l, (r[0] - p[0]) / l]; };
  const na = nrm(i - 1), nb = nrm(i), sa = m.s[i - 1] / 10, sb = m.s[i] / 10, ya = y + G(...a), yb = y + G(...b);
  const at = (p, n, o, h) => [p[0] + n[0] * o, h, p[1] + n[1] * o];
  const uv = [[q.s, 0], [q.s + L, 0], [q.s + L, 1], [q.s, 1]];
  if (!mono) {
    const ha = sa / 2 + 2.45, hb = sb / 2 + 2.45;
    const face = (oa0, oa1, ob0, ob1, h0, h1, n, cl, k, T = M) => T.quad(at(a, na, oa0, ya + h0), at(b, nb, ob0, yb + h0), at(b, nb, ob1, yb + h1), at(a, na, oa1, ya + h1), n, cl, k, uv);
    face(-ha, ha, -hb, hb, -0.3, -0.3, [0, 1, 0], C.conc2, K.conc);
    for (const s of [1, -1]) {
      const sn = [na[0] * s, 0, na[1] * s];
      face(s * ha, s * ha, s * hb, s * hb, -0.9, 0.75, sn, C.conc, K.conc);
      face(s * (ha + 0.015), s * (ha + 0.015), s * (hb + 0.015), s * (hb + 0.015), 0.28, 0.55, sn, col, K.plain, N);
      face(s * (ha - 0.22), s * ha, s * (hb - 0.22), s * hb, 0.75, 0.75, [0, 1, 0], C.barrier, K.conc, N);
      face(s * (ha - 0.22), s * (ha - 0.22), s * (hb - 0.22), s * (hb - 0.22), -0.3, 0.75, [-sn[0], 0, -sn[2]], C.conc, K.conc, N);
      face(s * ha * 0.55, s * ha, s * hb * 0.55, s * hb, -1.95, -0.9, [sn[0], -0.8, sn[2]], C.conc2, K.conc);
    }
    face(-ha * 0.55, ha * 0.55, -hb * 0.55, hb * 0.55, -1.95, -1.95, [0, -1, 0], C.soffit, K.conc);
  }
  // a pier every 28 m: round column in the median, hammerhead cap
  if (Math.floor(q.s / 28) !== Math.floor((q.s + L) / 28)) {
    const x = a[0], z = a[1], g = G(x, z);
    const cols = m.posts?.[i] || [0]; if (!cols.length || cols.some((o) => d.onTrack(x + na[0] * o, z + na[1] * o, mono ? 3 : 3.8))) return;
    const soff = ya - (mono ? 1.5 : 1.95), ang = Math.atan2(na[1], na[0]), sep = sa, r = mono ? 0.55 : 0.95, capW = mono ? sep / 2 + 0.6 : sep / 2 + 1.8;
    if (cols.length > 1 || cols[0]) {                       // moved aside: columns under one straight beam
      for (const o of cols) M.column(x + na[0] * o, z + na[1] * o, g - 0.3, soff - 1.2, r, r, 8, C.conc, K.conc);
      const lo = Math.min(-capW, ...cols.map((o) => o - r)), hi = Math.max(capW, ...cols.map((o) => o + r)), mid = (lo + hi) / 2;
      M.box(x + na[0] * mid, z + na[1] * mid, soff - 1.2, soff, ang, (hi - lo) / 2, r * 0.95, C.conc, K.conc, true); return;
    }
    M.column(x, z, g - 0.3, soff - 1.3, r, r, 8, C.conc, K.conc);
    const P = (o, l, h) => [x + na[0] * o - na[1] * l, h, z + na[1] * o + na[0] * l];
    for (const l of [r * 0.95, -r * 0.95]) M.quad(P(-r, l, soff - 1.3), P(r, l, soff - 1.3), P(capW, l, soff - 0.45), P(-capW, l, soff - 0.45), [-na[1] * Math.sign(l), 0, na[0] * Math.sign(l)], C.conc, K.conc);
    for (const s of [1, -1]) M.quad(P(s * r, -r * 0.95, soff - 1.3), P(s * r, r * 0.95, soff - 1.3), P(s * capW, r * 0.95, soff - 0.45), P(s * capW, -r * 0.95, soff - 0.45), [na[0] * s, -0.7, na[1] * s], C.conc2, K.conc);
    M.box(x, z, soff - 0.45, soff, ang, capW, r * 0.95, C.conc, K.conc);
  }
}

function metroStation(M, N_, lamps, boards, s) {
  const c = pts(s.c), mono = s.id === 'MONO', col = lin(s.color), y = s.y + G(...c[6]), half = s.sep / 2;
  const edge = half + (mono ? 1.45 : 1.75), hw = half + (mono ? 5 : 7.5), n = c.length;
  const F = c.map((_, i) => { const a = c[Math.max(0, i - 1)], b = c[Math.min(n - 1, i + 1)], L = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1; return { x: c[i][0], z: c[i][1], ux: (b[0] - a[0]) / L, uz: (b[1] - a[1]) / L }; });
  const at = (f, o, h) => [f.x - f.uz * o, y + h, f.z + f.ux * o];
  let dist = 0;
  for (let i = 0; i < n - 1; i++) {
    const a = F[i], b = F[i + 1], L = Math.hypot(b.x - a.x, b.z - a.z), uv = [[dist, 0], [dist + L, 0], [dist + L, 1], [dist, 1]];
    const out = (sd) => [-a.uz * sd, 0, a.ux * sd];
    const face = (o0, h0, o1, h1, nn, cl, k, T = M) => T.quad(at(a, o0, h0), at(b, o0, h0), at(b, o1, h1), at(a, o1, h1), nn, cl, k, uv);
    for (const sd of [1, -1]) {
      face(sd * edge, 1.05, sd * hw, 1.05, [0, 1, 0], C.pave, K.pave);
      face(sd * edge, 1.065, sd * (edge + 0.4), 1.065, [0, 1, 0], C.yellow, K.tactile, N_);
      face(sd * edge, -0.2, sd * edge, 1.05, out(-sd), C.white, K.conc);
      // concourse floor below the track, outer walls, coloured band, glazing and the parapet above
      face(sd * hw, -6.2, sd * hw, -5.2, out(sd), C.conc, K.conc);
      face(sd * hw, -5.2, sd * hw, -3.0, out(sd), C.glass, K.glass);
      face(sd * hw, -3.0, sd * hw, -1.6, out(sd), col, K.steel);
      face(sd * hw, -1.6, sd * hw, 1.05, out(sd), C.white, K.conc);
      face(sd * hw, 1.05, sd * hw, 2.3, out(sd), C.white, K.conc);
      face(sd * hw, 3.7, sd * hw, 4.3, out(sd), col, K.steel);
      face(sd * (hw - 0.08), 2.3, sd * (hw - 0.08), 3.7, out(-sd), C.glass, K.glass);
      face(sd * (hw - 0.2), 2.3, sd * (hw - 0.2), 2.45, out(sd), C.steel, K.steel, N_);
      N_.box(...((p) => [p[0], p[2]])(at(a, sd * (hw - 0.15), 0)), y + 1.05, y + 4.3, Math.atan2(a.uz, a.ux), 0.14, 0.14, C.steel, K.steel);
      N_.box(...((p) => [p[0], p[2]])(at(a, sd * (edge + 2), 0)), y + 4.6, y + 4.7, Math.atan2(a.uz, a.ux), 0.9, 0.07, C.cool, K.lamp, true);
      if (i % 3 === 1) lamps.push(...at(a, sd * (edge + 2), 4.4), 0.85, 0.93, 1);
    }
    face(-hw, -6.2, hw, -6.2, [0, -1, 0], C.soffit, K.conc);
    face(-edge, -0.55, edge, -0.55, [0, 1, 0], C.dark, K.conc);
    // barrel vault roof, ribbed, open at the sides
    const R = hw + 0.7, N = 8, arc = (k) => [-R * Math.cos(Math.PI * k / N), 4.25 + (mono ? 2.4 : 3.3) * Math.sin(Math.PI * k / N)];
    for (let k = 0; k < N; k++) {
      const [o0, h0] = arc(k), [o1, h1] = arc(k + 1), stripe = k === 1 || k === N - 2;
      const ruv = [[dist, k * R * 0.39], [dist + L, k * R * 0.39], [dist + L, (k + 1) * R * 0.39], [dist, (k + 1) * R * 0.39]];
      M.quad(at(a, o0, h0), at(b, o0, h0), at(b, o1, h1), at(a, o1, h1), null, stripe ? col : ROOFS[0], K.roof, ruv);
      N_.quad(at(a, o0, h0 - 0.12), at(b, o0, h0 - 0.12), at(b, o1, h1 - 0.12), at(a, o1, h1 - 0.12), [0, -1, 0], C.white, K.ceil, ruv);
    }
    dist += L;
  }
  for (const [f, sg] of [[F[0], -1], [F[n - 1], 1]]) {            // end walls of the concourse, gable fans
    const nn = [f.ux * sg, 0, f.uz * sg];
    M.quad(at(f, -hw, -6.2), at(f, hw, -6.2), at(f, hw, -1.6), at(f, -hw, -1.6), nn, C.white, K.conc);
    const R = hw + 0.7, N = 8, arc = (k) => at(f, -R * Math.cos(Math.PI * k / N), 4.25 + (mono ? 2.4 : 3.3) * Math.sin(Math.PI * k / N));
    for (let k = 0; k < N; k += 2) M.quad(at(f, 0, 4.3), arc(k), arc(k + 1), arc(k + 2), nn, col, K.steel);
  }
  // supports and stairs to the pavement at both ends
  for (let i = 1; i < n; i += 2) {
    const f = F[i], g = G(f.x, f.z), cols = s.posts?.[i] || [0];
    for (const o of cols) M.column(f.x - f.uz * o, f.z + f.ux * o, g, y - 6.2, 1.0, 1.0, 10, C.conc, K.conc);
    if (cols.length > 1) { const lo = Math.min(...cols) - 1, hi = Math.max(...cols) + 1, c = (lo + hi) / 2; M.box(f.x - f.uz * c, f.z + f.ux * c, y - 7.4, y - 6.2, Math.atan2(f.ux, -f.uz), (hi - lo) / 2, 0.9, C.conc, K.conc, true); }
  }
  for (const [i, dir] of [[2, -1], [n - 3, 1]]) for (const sd of [1, -1]) {
    const f = F[i], g = G(f.x, f.z), o = sd * (hw - 1.4), run = 16;
    const top = (w, l) => { const p = at(f, o + w, 0); return [p[0] + f.ux * dir * l, y - 5.4 - (y - 5.4 - g) * l / run, p[2] + f.uz * dir * l]; };
    const out2 = (w, l) => { const p = top(w, l); return [p[0] - f.uz * sd * 2.6, p[1], p[2] + f.ux * sd * 2.6]; };
    M.quad(out2(-1.1, 0), out2(1.1, 0), out2(1.1, run), out2(-1.1, run), null, C.conc, K.stair, [[-1.1, 0], [1.1, 0], [1.1, 18], [-1.1, 18]]);
    for (const w of [-1.1, 1.1]) { const u = (p, h) => [p[0], p[1] + h, p[2]]; M.quad(u(out2(w, 0), -0.5), u(out2(w, run), 0), u(out2(w, run), 1.1), u(out2(w, 0), 1.1), [-f.uz * Math.sign(w), 0, f.ux * Math.sign(w)], col, K.steel); }
  }
  for (const sd of [1, -1]) { const f = F[6], p = at(f, sd * (hw + 0.1), -0.3); boards.push([p[0], p[1], p[2], f.ux, f.uz, s.n]); }
}

// Share vertices, but cull whole blocks. The sea crossings stay visible out to the horizon.
function blocks(N, ox, oz, zoom, horizon = Infinity) {
  const by = new Map();
  for (let t = 0; t < N.i.length; t += 3) { const v = N.i[t] * 3; into(by, t >= horizon ? null : cellKey(zoom, N.p[v], N.p[v + 2]), t); }
  const lists = [...by.values()].map((ts) => { const out = new Uint32Array(ts.length * 3); ts.forEach((t, j) => { out[j * 3] = N.i[t]; out[j * 3 + 1] = N.i[t + 1]; out[j * 3 + 2] = N.i[t + 2]; }); return out; });
  return lists.length ? { g: N.pack(ox, oz, false), lists, horizon: by.has(null) ? lists.length - 1 : -1 } : null;
}

/* ---------- a static chunk ---------- */
export async function statics(base, key, ox, oz) {
  const d = await load(base), c = d.chunks.get(key), M = new Mesh(true), N = new Mesh(), F = new Mesh(true), lamps = [], boards = [];
  for (const pl of c.platforms) platform(M, N, lamps, boards, pl);
  for (const f of c.fobs) fob(M, N, lamps, f);
  for (const h of c.halls) hall(M, N, boards, h);
  for (const q of c.mseg) viaduct(M, N, q, d);
  for (const s of c.mstations) metroStation(M, N, lamps, boards, s);
  for (const [br, i] of c.bridges) if (!br.sea && !br.atal) bridge(M, N, lamps, br, i, d);
  const horizon = M.i.length;
  for (const [br, i] of c.bridges) if (br.sea || br.atal) bridge(M, N, lamps, br, i, d);
  special(M, lamps, key, d);
  for (const [a, b] of c.far) {
    if (a[0] === b[0] && a[1] === b[1]) continue;
    const dx = b[0] - a[0], dz = b[1] - a[1], L = Math.hypot(dx, dz) || 1, o = [-dz / L * 1.9, 0, dx / L * 1.9], m = [dz / L * 1.9, 0, -dx / L * 1.9];
    const A = [a[0], a[2] + 0.09, a[1]], B = [b[0], b[2] + 0.09, b[1]], v = F.v;
    F.vert(A, [0, 1, 0], C.far, -1, 0, 0.0007, K.far, o); F.vert(B, [0, 1, 0], C.far, -1, L, 0.0007, K.far, o);
    F.vert(B, [0, 1, 0], C.far, 1, L, 0.0007, K.far, m); F.vert(A, [0, 1, 0], C.far, 1, 0, 0.0007, K.far, m);
    F.tri(v, v + 1, v + 2); F.tri(v, v + 2, v + 3);
  }
  for (let i = 0; i < lamps.length; i += 6) { lamps[i] -= ox; lamps[i + 2] -= oz; }
  return { deck: blocks(M, ox, oz, 14, horizon), fine: blocks(N, ox, oz, CE), far: F.pack(ox, oz), lamps: new Float32Array(lamps), boards };
}

/* ---------- a streamed cell: lod 0 has rails, sleepers and wires; lod 1 only the bed, masts, signals and walls ---------- */
export async function cell(base, key, ox, oz, size, lod) {
  const d = await load(base), c = d.cells.get(key);
  if (!c) return null;
  const bed = new Mesh(), M = new Mesh(), W = new Mesh(true), sleepers = new Map();
  const near = lod === 0;
  for (const [a, b, s, flag, id] of c.seg) {
    const dx = b[0] - a[0], dz = b[1] - a[1], L = Math.hypot(dx, dz) || 1, ux = dx / L, uz = dz / L, nx = -uz, nz = ux;
    const jit = (id % 9) * 0.0035, deck = a[3] > 0.2 || b[3] > 0.2;
    const at = (p, o, h) => [p[0] + nx * o, p[2] + h, p[1] + nz * o];
    const top = 0.14 + jit, prof = [[-2.55, deck ? top : -0.02], [-1.75, top], [1.75, top], [2.55, deck ? top : -0.02]];
    const sn = [[-nx * 0.2, 0.98, -nz * 0.2], [0, 1, 0], [nx * 0.2, 0.98, nz * 0.2]];
    for (let j = 0; j < 3; j++) {
      const [o0, h0] = prof[j], [o1, h1] = prof[j + 1];
      if (deck && j !== 1) continue;
      bed.quad(at(a, o0, h0), at(b, o0, h0), at(b, o1, h1), at(a, o1, h1), sn[j], C.bed, K.bed, [[o0, s], [o0, s + L], [o1, s + L], [o1, s]], near ? 1 : flag ? 0.5 : 0);
    }
    if (!near) continue;
    for (const sd of [1, -1]) {                                  // rail head 75 mm, running face 1.676 m apart
      const o0 = sd * 0.838, o1 = sd * 0.913, y1 = RT + jit, y0 = RT - 0.17;
      bed.quad(at(a, o0, y1), at(b, o0, y1), at(b, o1, y1), at(a, o1, y1), [0, 1, 0], C.rail, K.rail, null, flag ? 0 : 1);
      for (const [o, e] of [[o0, -sd], [o1, sd]]) bed.quad(at(a, o, y0), at(b, o, y0), at(b, o, y1), at(a, o, y1), [nx * e, 0, nz * e], C.rust, K.steel);
    }
    const ang = Math.atan2(dz, dx);
    for (let t = Math.ceil(s / 0.65) * 0.65 - s; t < L; t += 0.65) {
      const x = a[0] + ux * t, z = a[1] + uz * t, y = a[2] + (b[2] - a[2]) * t / L;
      const bk = `${Math.floor((x - ox) / size * 8)}_${Math.floor((z - oz) / size * 8)}`;
      let q = sleepers.get(bk); if (!q) sleepers.set(bk, q = []);
      q.push(x - ox, y + jit, z - oz, -ang);
    }
    // contact wire and the sagging catenary above it
    const n = Math.max(1, Math.round(L / 10));
    let prev = null;
    for (let k = 0; k <= n; k++) {
      const t = k / n, ss = s + L * t, f = (ss % 50) / 50, x = a[0] + dx * t, z = a[1] + dz * t, y = a[2] + (b[2] - a[2]) * t + RT;
      const cur = [[x, y + 5.55, z], [x, y + 5.9 + 1.1 * (2 * f - 1) ** 2, z]];
      if (prev) for (let w = 0; w < 2; w++) W.wire(prev[w], cur[w], 0.02, C.dark, 0.0003);
      if (prev && Math.floor(ss / 10) !== Math.floor((ss - L / n) / 10)) W.wire(cur[0], cur[1], 0.012, C.dark, 0.00022);
      prev = cur;
    }
  }
  for (const [px, pz, ang, offs] of c.portals) {
    const x = px / 10, z = pz / 10, a = ang / 1000, nx = -Math.sin(a), nz = Math.cos(a), o = offs.map((v) => v / 10);
    const l = d.lift(x, z, Math.cos(a), Math.sin(a));
    if (l < 0) continue;
    const y = G(x, z) + l + RT, P = (off, h) => [x + nx * off, y + h, z + nz * off];
    const lo = o[0] - 2.5, hi = o[o.length - 1] + 2.5;
    if ([lo, (lo + hi) / 2, hi].some((q) => underDeck(d, P(q, 0), 8))) continue;   // no room for a mast there: the wires hang from the bridge
    const post = (off) => { const p = P(off, 0); M.box(p[0], p[2], p[1] - RT - (l > 0.2 ? 0 : 0.1), p[1] + 7.6, a, 0.11, 0.14, C.post, K.steel); if (l < 0.2) M.box(p[0], p[2], G(x, z) - 0.1, G(x, z) + 0.45, a, 0.3, 0.3, C.conc, K.conc); };
    if (o.length === 1) {                                        // single track: one mast with a cantilever
      post(lo);
      M.prism(P(lo, 7.2), P(0.3, 5.9), 0.045, 0.045, C.post, K.steel); M.prism(P(lo, 5.7), P(-0.2, 5.75), 0.035, 0.035, C.post, K.steel);
      M.prism(P(lo, 7.2), P(lo + 0.9, 6.75), 0.08, 0.08, C.rust, K.plain);
    } else {
      post(lo); post(hi);
      M.prism(P(lo, 7.55), P(hi, 7.55), 0.09, 0.09, C.post, K.steel); M.prism(P(lo, 7.0), P(hi, 7.0), 0.06, 0.06, C.post, K.steel);
      if (near) for (let q = lo, k = 0; q < hi - 0.4; q += 1.2, k++) M.prism(P(q, k % 2 ? 7.55 : 7.0), P(Math.min(hi, q + 1.2), k % 2 ? 7.0 : 7.55), 0.028, 0.028, C.post, K.steel);
      if (near) for (const off of o) { M.prism(P(off + 0.25, 7.0), P(off + 0.25, 5.65), 0.035, 0.035, C.post, K.steel); M.prism(P(off + 0.25, 6.9), P(off + 0.25, 6.55), 0.075, 0.075, C.rust, K.plain); }
    }
  }
  for (const [px, pz, ang, red] of c.signals) {
    const x = px / 10, z = pz / 10, a = ang / 1000, l = d.lift(x, z, Math.cos(a), Math.sin(a));
    if (l < 0) continue;
    const y = G(x, z) + l;
    M.box(x, z, y, y + 4.2, a, 0.07, 0.07, C.post, K.steel);
    M.box(x, z, y + 3.9, y + 5.0, a, 0.16, 0.19, C.dark, K.steel, true);
    for (const sd of [1, -1]) M.box(x + Math.cos(a) * 0.17 * sd, z + Math.sin(a) * 0.17 * sd, y + (red ? 4.55 : 4.15), y + (red ? 4.8 : 4.4), a, 0.02, 0.11, red ? C.red : C.green, K.lamp);
  }
  for (const [a, b] of c.walls) {
    const x = (a[0] + b[0]) / 2, z = (a[1] + b[1]) / 2, dx = b[0] - a[0], dz = b[1] - a[1], L = Math.hypot(dx, dz), l = d.lift(x, z, dx, dz);
    if (l !== 0) continue;
    const y = G(x, z);
    M.box(x, z, y - 0.2, y + 1.7, Math.atan2(dz, dx), L / 2 + 0.05, 0.11, C.wall, K.conc);
    if (near) for (const e of [-0.5, 0]) M.box(x + dx * e, z + dz * e, y, y + 1.9, Math.atan2(dz, dx), 0.14, 0.17, C.conc2, K.conc);
  }
  if (near) for (const [pl, i] of c.furn) furniture(M, pl, i);
  return { bed: bed.pack(ox, oz), solid: M.pack(ox, oz), wires: W.pack(ox, oz), sleepers: [...sleepers.values()].map((q) => new Float32Array(q)) };
}

export async function keys(base) {
  const d = await load(base), { platforms, mstations, names } = d.rail;
  const labels = [...new Set([...platforms, ...mstations].map((p) => p.n).filter(Boolean))];
  return { zoom: CH, names, labels, chunks: [...d.chunks.keys()], cells: [...d.cells.keys()] };
}
