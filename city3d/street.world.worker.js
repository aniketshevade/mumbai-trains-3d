/* One z14 tile of the street game's physical world, built off the main thread: building footprints with roof heights, road
   centre lines, things one stands on (bridge decks, footbridges, platforms, jetties) and small solid things. Each set comes
   with its own grid so the main thread only looks up. Deck shapes repeat rail.worker.js bridge(), lamps roads.worker.js. */
import * as geo from './geo.js';
import { roadsOf, carriageways } from './layers/roads.data.js';
import { hedges } from './layers/roads.worker.js';
import { deckIndex, resample, onSeaLink, KX, KY, SLAB, SEALINK, WALLED } from './layers/rail.deck.js';

const T = geo.TILE, CELL = 16;
/* deck stride and flags (read in street.world.js) */
export const DS = 15, FIRST = 1, LAST = 2, LOW = 4, SEA = 8, PLAT = 16, RAIL = 32;
export const OS = 9;                                          // solids: x, z, axis x, axis z, half length (0 = round), half width, base, top, kind
const tileKey = (x, z) => `${Math.floor((x / geo.WORLD + geo.MX0) * 16384)}_${Math.floor((z / geo.WORLD + geo.MY0) * 16384)}`;
const G = (x, z) => geo.groundHeight(x, z);

/* items by grid cell, packed: ids[off[c] .. off[c+1]] */
function grid(n, box) {
  if (!n) return null;
  let x0 = 1e9, z0 = 1e9, x1 = -1e9, z1 = -1e9; const B = new Float32Array(n * 4);
  for (let i = 0; i < n; i++) { box(i, B, i * 4); x0 = Math.min(x0, B[i * 4]); z0 = Math.min(z0, B[i * 4 + 1]); x1 = Math.max(x1, B[i * 4 + 2]); z1 = Math.max(z1, B[i * 4 + 3]); }
  const nx = Math.floor((x1 - x0) / CELL) + 1, nz = Math.floor((z1 - z0) / CELL) + 1, off = new Int32Array(nx * nz + 1);
  const each = (fn) => { for (let i = 0; i < n; i++) for (let b = Math.floor((B[i * 4 + 1] - z0) / CELL), e = Math.floor((B[i * 4 + 3] - z0) / CELL); b <= e; b++) for (let a = Math.floor((B[i * 4] - x0) / CELL), f = Math.floor((B[i * 4 + 2] - x0) / CELL); a <= f; a++) fn(b * nx + a, i); };
  each((c) => off[c + 1]++); for (let c = 0; c < nx * nz; c++) off[c + 1] += off[c];
  const ids = new Int32Array(off[nx * nz]), at = off.slice(); each((c, i) => { ids[at[c]++] = i; });
  return { x0, z0, x1, z1, nx, nz, off, ids, n };
}
const segBox = (A, s, pad) => (i, B, o) => { const k = i * s; B[o] = Math.min(A[k], A[k + 2]) - pad(i); B[o + 1] = Math.min(A[k + 1], A[k + 3]) - pad(i); B[o + 2] = Math.max(A[k], A[k + 2]) + pad(i); B[o + 3] = Math.max(A[k + 1], A[k + 3]) + pad(i); };

/* ---------- what is the same for every tile: read once per worker, sorted by the tile holding its middle ---------- */
let S = null;
const pts = (a, q = 10) => { const out = []; for (let i = 0; i < a.length; i += 2) out.push([a[i] / q, a[i + 1] / q]); return out; };
function mitres(F) {                                          // as rail.worker.js joins(): the offset direction at each point
  const dir = [];
  for (let i = 1; i < F.length; i++) { const dx = F[i].x - F[i - 1].x, dz = F[i].z - F[i - 1].z, l = Math.hypot(dx, dz) || 1; dir.push([dx / l, dz / l]); }
  for (let i = 0; i < F.length; i++) { const a = dir[i - 1] || dir[i], b = dir[i] || a, k = 1 / Math.max(.4, 1 + a[0] * b[0] + a[1] * b[1]); F[i].nx = -(a[1] + b[1]) * k; F[i].nz = (a[0] + b[0]) * k; }
}
function statics(root) {
  return S || (S = (async () => {
    const asset = (p) => new URL(p, root).href, json = (p) => fetch(asset(p)).then((r) => r.json());
    const maybe = (p) => p.catch((e) => { console.warn('street world:', e.message); return null; });
    const [, rail, bridges, tunnels, harbour, city, onroad, posts] = await Promise.all([geo.loadHeight(asset),
      maybe(geo.gunzip(asset('data/3d/rail/rail.json.gz')).then((b) => JSON.parse(new TextDecoder().decode(b)))),
      json('data/3d/bridges.json'), json('data/tunnels.json'), maybe(json('data/3d/harbour/harbour.json')), json('data/city/index.json'), maybe(json('data/3d/onroad.json')), maybe(json('data/3d/posts.json'))]);
    const by = new Map(), at = (x, z) => { const k = tileKey(x, z); let t = by.get(k); if (!t) by.set(k, t = { d: [], o: [] }); return t; };
    let id = 0;
    const deck = (ax, az, bx, bz, ya, yb, hw, n, flags, ga, gb, na, nb) => { if (Math.hypot(bx - ax, bz - az) > .05) at((ax + bx) / 2, (az + bz) / 2).d.push(ax, az, bx, bz, ya, yb, hw, n, flags, ga, gb, na[0], na[1], nb[0], nb[1]); };
    const solid = (x, z, ux, uz, hl, hw, base, top, kind) => at(x, z).o.push(x, z, ux, uz, hl, hw, base, top, kind);

    /* surface tracks, so that no pier is put where rail.worker.js leaves one out */
    const idx = deckIndex(bridges, tunnels), track = new Map();
    for (const [, a] of rail ? rail.tracks : []) for (let i = 2; i < a.length; i += 2) {
      const seg = [a[i - 2] / 10, a[i - 1] / 10, a[i] / 10, a[i + 1] / 10];
      for (let x = Math.floor(Math.min(seg[0], seg[2]) / 40), x1 = Math.floor(Math.max(seg[0], seg[2]) / 40); x <= x1; x++) for (let z = Math.floor(Math.min(seg[1], seg[3]) / 40), z1 = Math.floor(Math.max(seg[1], seg[3]) / 40); z <= z1; z++) { const key = x * 100000 + z; let l = track.get(key); if (!l) track.set(key, l = []); l.push(seg); }
    }
    const onTrack = (x, z, r) => {
      for (let i = Math.floor((x - r) / 40); i <= Math.floor((x + r) / 40); i++) for (let j = Math.floor((z - r) / 40); j <= Math.floor((z + r) / 40); j++) for (const [ax, az, bx, bz] of track.get(i * 100000 + j) || []) {
        const dx = bx - ax, dz = bz - az, t = Math.max(0, Math.min(1, ((x - ax) * dx + (z - az) * dz) / (dx * dx + dz * dz || 1)));
        if (Math.hypot(x - ax - dx * t, z - az - dz * t) >= r) continue;
        const [lon, lat] = geo.toLonLat(ax + dx * t, az + dz * t), yaw = Math.atan2(-dz, dx);
        if (!(idx.lookup(lon, lat, yaw, 3) > 0) && idx.lookup(lon, lat, yaw, 1) < 1) return true;
      }
      return false;
    };

    /* bridges: road decks to stand on, piers of road and rail ones */
    const piers = [], decks = new Map();                      // decks by 64 m cell, to drop piers that would stand on a lower deck
    for (const [kind, w, peak, enc, cross, , joined, heights, posts] of bridges) {
      const line = geo.decode(enc, 1e5);
      if (peak <= .3 || line[0][0] < 72.72 || line[0][0] > 73.25 || line[0][1] < 18.8 || line[0][1] > 19.5) continue;
      const all = resample(line, peak, cross || [], SLAB[kind], 8, joined, heights), sea = !kind && onSeaLink(line);
      const P = all.pts.map((p, i, a) => (kind || !i || i === a.length - 1 ? p : { ...p, at: p.at.map((x, j) => x + (a[i - 1].at[j] + a[i + 1].at[j] - 2 * x) * .25) })), fine = [P[0]];
      for (let i = 1; i < P.length - 1; i++) {
        const a = fine[fine.length - 1], p = P[i], q = P[i + 1];
        const ax = (p.at[0] - a.at[0]) * KX, ay = (p.at[1] - a.at[1]) * KY, bx = (q.at[0] - p.at[0]) * KX, by2 = (q.at[1] - p.at[1]) * KY;
        const turn = Math.abs(ax * by2 - ay * bx) / ((Math.hypot(ax, ay) * Math.hypot(bx, by2)) || 1), bend = Math.abs((p.h - a.h) / ((p.s - a.s) || 1) - (q.h - p.h) / ((q.s - p.s) || 1));
        if (turn > .012 || bend > .007 || p.s - a.s > 32 || Math.floor(p.s / (sea ? 50 : 32)) !== Math.floor(q.s / (sea ? 50 : 32))) fine.push(p);
      }
      fine.push(P[P.length - 1]);
      const mid = P[P.length >> 1].at, atal = all.L > 7000 && mid[0] > 72.85 && mid[0] < 73.03 && mid[1] > 18.94 && mid[1] < 19.01;
      const hw = sea ? SEALINK.deckHW : kind ? w / 2 : w / 2 + .5;
      const F = fine.map((p) => { const [x, z] = geo.toLocal(...p.at); return { x, z, h: p.h, s: p.s, g: G(x, z) }; }).filter((p, i, a) => !i || Math.hypot(p.x - a[i - 1].x, p.z - a[i - 1].z) > .05);
      if (F.length < 2) continue;
      mitres(F); id++;
      for (let i = 0; i < F.length - 1; i++) {
        const a = F[i], b = F[i + 1];
        if (!kind && (a.h >= .02 || b.h >= .02)) {
          // the asphalt is 3 cm over the deck line; at the very foot it meets the road's own 11 cm
          const top = (p) => p.g + Math.max(p.h + .03, .11);
          deck(a.x, a.z, b.x, b.z, top(a), top(b), hw, id, (i ? 0 : FIRST) | (i === F.length - 2 ? LAST : 0) | (Math.max(a.h, b.h) < WALLED ? LOW : 0) | SEA, a.g, b.g, [a.nx, a.nz], [b.nx, b.nz]);
          const key = `${Math.floor(a.x / 64)}_${Math.floor(a.z / 64)}`; (decks.get(key) || decks.set(key, []).get(key)).push([a.x, a.z, b.x, b.z, a.g + a.h, hw]);
        }
        const every = sea ? 50 : 32;
        if (a.h > 3 && Math.floor(a.s / every) !== Math.floor(b.s / every) || atal && a.h > 2 && Math.floor(a.s / 32) !== Math.floor(b.s / 32)) {
          const soff = a.g + a.h - SLAB[kind] - .4, capH = Math.min(1.4, (soff - a.g) * .3), r = sea ? 1.7 : atal ? 1.5 : Math.min(.95, hw * .28);
          const cols = posts?.[Math.floor(b.s / every)] || (hw > 6 && !atal ? [hw * .45, -hw * .45] : [0]);
          if (soff - capH > a.g && !cols.some((o) => onTrack(a.x + a.nx * o, a.z + a.nz * o, r + 2.2))) for (const o of cols) piers.push([a.x + a.nx * o, a.z + a.nz * o, r, a.g - .5, soff - capH]);
        }
      }
    }
    for (const [x, z, r, base, top] of piers) {
      let onDeck = false;
      for (let i = -1; i < 2; i++) for (let j = -1; j < 2; j++) for (const [ax, az, bx, bz, y, hw] of decks.get(`${Math.floor(x / 64) + i}_${Math.floor(z / 64) + j}`) || []) {
        if (y > top - .5 || y < base + 2) continue;
        const dx = bx - ax, dz = bz - az, t = Math.max(0, Math.min(1, ((x - ax) * dx + (z - az) * dz) / (dx * dx + dz * dz || 1)));
        if (Math.hypot(x - ax - dx * t, z - az - dz * t) < hw) onDeck = true;
      }
      if (!onDeck) solid(x, z, 1, 0, 0, r, base, top, 0);
    }

    const plats = [];
    if (rail) {
      /* station platforms: 1.15 m over the ground, no walls */
      for (const pl of rail.platforms) {
        const ax = []; for (let i = 0; i < pl.x.length; i += 3) ax.push([pl.x[i] / 100, pl.x[i + 1] / 100, pl.x[i + 2] / 100]);
        id++;
        for (let i = 1; i < ax.length; i++) {
          const [x, z, w] = ax[i - 1], [X, Z, W] = ax[i], a = G(x, z), b = G(X, Z), L = Math.hypot(X - x, Z - z) || 1, n = [-(Z - z) / L, (X - x) / L];
          deck(x, z, X, Z, a + 1.15, b + 1.15, (w + W) / 2, id, (i === 1 ? FIRST : 0) | (i === ax.length - 1 ? LAST : 0) | PLAT, a, b, n, n);
          plats.push([x, z, X, Z, (w + W) / 2]);
        }
      }
      /* footbridges and skywalks at 8.1 m, with their stairs */
      for (const [k, f] of rail.fobs.entries()) {
        const F = pts(f.p).map(([x, z]) => ({ x, z, g: G(x, z) })), W = f.w; if (F.length < 2) continue;
        mitres(F); const main = ++id;
        const length = f.steps ? F.reduce((l, a, i) => (i ? l + Math.hypot(a.x - F[i - 1].x, a.z - F[i - 1].z) : 0), 0) : 0;
        const stair = (a, ay, b, by2, hw, n) => { const L = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1, m = [-(b[1] - a[1]) / L, (b[0] - a[0]) / L]; deck(a[0], a[1], b[0], b[1], ay, by2, hw, n, RAIL, G(...a), G(...b), m, m); };
        let s = 0;
        for (let i = 1; i < F.length; i++) {
          const a = F[i - 1], b = F[i], L = Math.hypot(b.x - a.x, b.z - a.z); if (L < .1) continue;
          if (f.steps) { stair([a.x, a.z], a.g + 8.1 - 7.95 * s / length, [b.x, b.z], b.g + 8.1 - 7.95 * (s + L) / length, W, main); s += L; continue; }
          deck(a.x, a.z, b.x, b.z, a.g + 8.1, b.g + 8.1, W, main, (i === 1 ? FIRST : 0) | (i === F.length - 1 ? LAST : 0) | RAIL, a.g, b.g, [a.nx, a.nz], [b.nx, b.nz]);
          for (const [t, w, side, px, pz] of f.s) {
            if (t < s || t >= s + L) continue;
            const u = Math.max(0, Math.min(1, (t - s) / L)), x = a.x + (b.x - a.x) * u, z = a.z + (b.z - a.z) * u, y = a.g + (b.g - a.g) * u + 8.1;
            const ex = x + (a.nx + (b.nx - a.nx) * u) * W * side, ez = z + (a.nz + (b.nz - a.nz) * u) * W * side, end = [px / 10, pz / 10], n = ++id;
            stair([x, z], y, [ex, ez], y, w, n); stair([ex, ez], y, end, G(...end) + 1.15, w, n);
          }
          s += L;
        }
        if (!f.steps) for (const [i, [x, z]] of pts(f.piers).entries()) { if (posts?.fobs[k]?.includes(i)) continue; const g = G(x, z); solid(x, z, 1, 0, 0, .39, g - .3, g + 7.6, 0); }
      }
      /* walls beside the lines, metro piers and station columns */
      for (const [n, w] of rail.walls.entries()) { const p = pts(w); for (let i = 1; i < p.length; i++) for (const [t, u] of posts?.walls[n]?.[i] || [[0, 1]]) { const [a, b] = [t, u].map((v) => [0, 1].map((j) => p[i - 1][j] + (p[i][j] - p[i - 1][j]) * v)), [ax, az] = a, [bx, bz] = b, L = Math.hypot(bx - ax, bz - az); if (L < .1) continue; const x = (ax + bx) / 2, z = (az + bz) / 2, g = G(x, z); solid(x, z, (bx - ax) / L, (bz - az) / L, L / 2 + .05, .11, g - .2, g + 1.7, 0); } }
      const aside = (c, i) => { const a = c[Math.max(0, i - 1)], b = c[Math.min(c.length - 1, i + 1)], l = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1; return (o) => [c[i][0] - (b[1] - a[1]) / l * o, c[i][1] + (b[0] - a[0]) / l * o]; };
      for (const [k, m] of rail.metro.entries()) {
        const c = pts(m.c), mono = m.id === 'MONO'; let s = 0;
        for (let i = 1; i < c.length; i++) {
          const L = Math.hypot(c[i][0] - c[i - 1][0], c[i][1] - c[i - 1][1]);
          if (Math.floor(s / 28) !== Math.floor((s + L) / 28)) { const at = (posts?.metro[k]?.[i] || [0]).map(aside(c, i - 1)), g = G(...c[i - 1]); if (!at.some(([x, z]) => onTrack(x, z, mono ? 3 : 3.8))) for (const [x, z] of at) solid(x, z, 1, 0, 0, mono ? .55 : .95, g - .3, g + m.y - 3.2, 0); }
          s += L;
        }
      }
      for (const [k, m] of rail.mstations.entries()) { const c = pts(m.c); for (let i = 1; i < c.length; i += 2) { const g = G(...c[i]); for (const [x, z] of (posts?.stations[k]?.[i] || [0]).map(aside(c, i))) solid(x, z, 1, 0, 0, 1, g, g + m.y - 6.2, 0); } }
    }
    /* quays and jetties: harbour.js scales a unit box by (length, 1, depth) */
    for (const [kind, hw, top] of [['jetty', 3, .96], ['plain', 1.75, .56], ['wall', 1.75, .56], ['rail', 1.75, .56]]) for (const [x, z, a, len, deep] of harbour?.items[kind] || []) {
      const ux = Math.cos(a) * len / 2, uz = Math.sin(a) * len / 2, g = G(x, z), n = [-Math.sin(a), Math.cos(a)];
      deck(x - ux, z - uz, x + ux, z + uz, g + top, g + top, hw * deep, ++id, SEA, g, g, n, n);
    }
    return { by, plats, city: city.tiles, onroad, root };
  })().catch((e) => { S = null; throw e; }));
}

/* ---------- buildings: layout in scripts/build_city.py ---------- */
async function buildings(s, tx, ty) {
  const pos = [], start = [0], top = [], base = [];
  if (s.city[`${tx}_${ty}`]) {
    const buf = await geo.gunzip(new URL(`data/city/${tx}_${ty}.bin`, s.root).href), dv = new DataView(buf), n = dv.getUint32(0, true), t = dv.getUint32(4, true);
    const nv = new Uint8Array(buf, 8, n); let o = 8 + 2 * n + 2 * t; o += o % 2;
    const H = new Uint16Array(buf, o, n), E = new Uint16Array(buf, o + 2 * n, n); o += 6 * n + 6 * t;
    const b = new Uint8Array(buf, o), M = T / 8192, [ox, oz] = geo.cellOrigin(14, tx, ty); let p = 0, x = 0, y = 0;
    const read = () => { let v = 0, sh = 0, c; do { c = b[p++]; v |= (c & 127) << sh; sh += 7; } while (c > 127); return v & 1 ? -(v + 1) / 2 : v / 2; };
    const near = s.plats.filter(([ax, az]) => ax > ox - 300 && az > oz - 300 && ax < ox + T + 300 && az < oz + T + 300);
    const off = new Set(s.onroad?.[`${tx}_${ty}`]);
    for (let i = 0; i < n; i++) {
      const r = [];
      for (let j = 0; j < nv[i]; j++) { x += read(); y += read(); r.push(ox + x * M, oz + y * M); }
      let area = 0, cx = 0, cz = 0;
      for (let j = 0, l = r.length - 2; j < r.length; l = j, j += 2) { const ax = r[l] - r[0], az = r[l + 1] - r[1], bx = r[j] - r[0], bz = r[j + 1] - r[1], c = ax * bz - bx * az; area += c; cx += (ax + bx) * c; cz += (az + bz) * c; }
      cx = area ? r[0] + cx / (3 * area) : r[0]; cz = area ? r[1] + cz / (3 * area) : r[1];
      const h = H[i] / 10, e = E[i] / 10;
      if (off.has(i)) continue;                                    // stands on a carriageway: not drawn either
      // low sheds standing on a platform are not drawn (buildings.worker.js onRailway)
      if (h < 10 && near.some(([ax, az, bx, bz, hw]) => { const dx = bx - ax, dz = bz - az, u = Math.max(0, Math.min(1, ((cx - ax) * dx + (cz - az) * dz) / (dx * dx + dz * dz || 1))); return Math.hypot(cx - ax - dx * u, cz - az - dz * u) < hw; })) continue;
      let low = e; for (let j = 0; j < r.length; j += 2) low = Math.min(low, G(r[j], r[j + 1]));
      for (const v of r) pos.push(v);
      start.push(pos.length / 2); top.push(Math.max(e, G(cx, cz)) + h); base.push(low - .6);
    }
  }
  const P = new Float32Array(pos), St = new Uint32Array(start);
  return { pos: P, start: St, top: new Float32Array(top), base: new Float32Array(base), grid: grid(top.length, (i, B, o) => {
    let x0 = 1e9, z0 = 1e9, x1 = -1e9, z1 = -1e9; for (let j = St[i] * 2; j < St[i + 1] * 2; j += 2) { x0 = Math.min(x0, P[j]); x1 = Math.max(x1, P[j]); z0 = Math.min(z0, P[j + 1]); z1 = Math.max(z1, P[j + 1]); }
    B[o] = x0; B[o + 1] = z0; B[o + 2] = x1; B[o + 3] = z1;
  }) };
}

/* ---------- roads: centre lines, and the lamps and signals the roads layer stands along them ---------- */
const h1 = (n) => { const s = Math.sin(n * 12.9898 + 4.1) * 43758.5453; return s - Math.floor(s); };
const hashAt = (x, z) => h1(Math.round(x * 3.1) * .137 + Math.round(z * 2.7) * .731);
async function streets(s, tx, ty, solids) {
  const { pieces } = await roadsOf(s.root, tx, ty), [ox, oz] = geo.cellOrigin(14, tx, ty), out = [];
  const around = await Promise.all([-1, 0, 1].flatMap((i) => [-1, 0, 1].map((j) => roadsOf(s.root, tx + i, ty + j).then((t) => ({ t, dx: i * geo.TILE, dz: j * geo.TILE }))))), on = carriageways(around);
  const post = (x, z, r, h, p) => { if (on(x - ox, z - oz, r, p)) return; const g = G(x, z); solids.push(x, z, 1, 0, 0, r, g - .3, g + h, 1); };
  for (const p of pieces) {
    if (p.flags & 8) continue;
    const q = p.pts;
    // half the median beside a divided road, as roads.worker.js draws it: negative when it is a hedge
    const half = p.flags & 32 && p.sep && p.sep - 2 * p.hw > .2 && !(p.flags & 4) ? Math.max(.3, Math.min(4, p.sep / 2 - p.hw)) : 0;
    const med_ = half > .9 && hashAt(Math.floor((ox + q[0]) / 400), Math.floor((oz + q[1]) / 400)) < .6 ? -half : half;
    if (p.cls <= 10) for (let j = 0; j + 3 < q.length; j += 2) out.push(ox + q[j], oz + q[j + 1], ox + q[j + 2], oz + q[j + 3], p.hw, p.pave, p.cls, p.flags, med_);
    if (p.flags & 4 || p.cls >= 10 || q.length < 4) continue;
    const c = p.cls, line = [[ox + q[0], oz + q[1], p.s0]];
    for (let j = 2; j < q.length; j += 2) { const x = ox + q[j], z = oz + q[j + 1], a = line[line.length - 1], l = Math.hypot(x - a[0], z - a[1]); if (l > .05) line.push([x, z, a[2] + l]); }
    const s0 = p.s0 + p.trim[0], s1 = line[line.length - 1][2] - p.trim[1]; if (s1 - s0 < .3) continue;
    const hash = hashAt(line[0][0], line[0][1]), div = p.flags & 32, med = p.flags & 64 ? 1 : -1;
    const at = (v, fn) => { for (let i = 0; i + 1 < line.length; i++) { const a = line[i], b = line[i + 1], l = b[2] - a[2]; if (v < a[2] || v >= b[2] || l <= 0) continue; const f = (v - a[2]) / l, ux = (b[0] - a[0]) / l, uz = (b[1] - a[1]) / l; return fn(a[0] + (b[0] - a[0]) * f, a[1] + (b[1] - a[1]) * f, ux, uz); } };
    if (c <= 7 && !(p.flags & 2) && (c <= 4 || hash < .8)) {
      const tall = c <= 4, gap = tall ? 32 : 36, onMedian = div && p.sep, o = onMedian ? p.sep / 2 : p.hw + (p.pave ? .5 : .25);
      for (let k = Math.ceil((s0 - gap / 2) / gap), v = k * gap + gap / 2; v < s1; v = ++k * gap + gap / 2) {
        let d = div ? med : (k & 1 ? 1 : -1); if (!div && c >= 5) d = hash < .4 ? 1 : -1;
        at(v, (x, z, ux, uz) => { if (!(onMedian && (Math.abs(ux) > .5 ? ux : uz) < 0)) post(x - uz * o * d, z + ux * o * d, .14, tall ? 9 : 6.2, p); });
      }
    }
    if (c <= 3) for (const e of [0, 1]) {
      const end = line[e ? line.length - 1 : 0];
      if (p.end[e] !== 2 || (e === 0 && p.flags & 1) || hashAt(end[0], end[1]) > .75) continue;
      const v = e ? s1 - 1e-3 : s0;
      at(v, (x, z, ux, uz) => { const k = e ? 1 : -1, dx = ux * k, dz = uz * k; post(x - dx * .6 + dz * (p.hw + .4), z - dz * .6 - dx * (p.hw + .4), .12, 3.9, p); });
    }
  }
  for (const p of pieces) for (const [x, z, ux, uz, hl, hw, top] of hedges(p, tx, ty, on)) { const g = G(x, z); solids.push(x, z, ux, uz, hl, hw, g - .3, g + top, 2); }
  const A = new Float32Array(out);
  return { segs: A, grid: grid(A.length / 9, segBox(A, 9, (i) => A[i * 9 + 4] + Math.max(A[i * 9 + 5], Math.abs(A[i * 9 + 8])))) };
}

/* street furniture that stops a person: rows of data/3d/furniture, parts as in furniture.worker.js [half length, half width, height] */
const BOXES = { stop: [2, .12, 3, 0, -.52], milk: [1.15, .65, 2.4], paper: [1.15, .65, 2.4], feeder: [.5, .35, 1.5], cage: [1.2, .9, 2.2] };
async function furniture(s, tx, ty, solids) {
  let rows = [];
  try { rows = JSON.parse(new TextDecoder().decode(await geo.gunzip(new URL(`data/3d/furniture/${tx}_${ty}.bin`, s.root).href))); } catch { return; }   // most tiles have none
  const [ox, oz] = geo.cellOrigin(14, tx, ty);
  for (const [kind, px, pz, a, lift] of rows) {
    const c = Math.cos(a / 1e4), n = Math.sin(a / 1e4), x = ox + px, z = oz + pz, g = G(x, z) + lift / 1000;
    const put = (u, v, hl, hw, h) => solids.push(x + c * u - n * v, z + n * u + c * v, c, n, hl, hw, g - .3, g + h, 1);
    if (BOXES[kind]) { const [hl, hw, h, u = 0, v = 0] = BOXES[kind]; put(u, v, hl, hw, h); }
    else if (kind === 'pole') put(0, 0, 0, .15, 7);
    else if (kind === 'sign') { put(-.99, 0, 0, .05, 2.8); put(.99, 0, 0, .05, 2.8); }
    else if (kind === 'ad') { put(-3.55, -.52, 0, .2, 10); put(3.55, -.52, 0, .2, 10); }
  }
}

export async function tile(root, tx, ty) {
  const s = await statics(root), mine = s.by.get(`${tx}_${ty}`), solids = mine ? mine.o.slice() : [];
  const [b, r] = await Promise.all([buildings(s, tx, ty), streets(s, tx, ty, solids), furniture(s, tx, ty, solids)]);
  const D = new Float32Array(mine ? mine.d : []), O = new Float32Array(solids);
  const value = { b, s: r,
    d: { a: D, grid: grid(D.length / DS, segBox(D, DS, (i) => D[i * DS + 6] + .6)) },
    o: { a: O, grid: grid(O.length / OS, (i, B, o) => { const k = i * OS, e = O[k + 4] + O[k + 5]; B[o] = O[k] - e; B[o + 1] = O[k + 1] - e; B[o + 2] = O[k] + e; B[o + 3] = O[k + 1] + e; }) } };
  const transfer = [b.pos, b.start, b.top, b.base, r.segs, D, O].map((a) => a.buffer);
  for (const p of [b, r, value.d, value.o]) if (p.grid) transfer.push(p.grid.off.buffer, p.grid.ids.buffer);
  return { value, transfer };
}
