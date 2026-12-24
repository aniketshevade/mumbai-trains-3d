/* The physical world of the street game: what one stands on (ground, road, footpath, bridge deck, footbridge, platform,
   jetty, roof), what stops one (walls, parapets, piers, trunks, poles, furniture, vehicles) and the roads. Tiles are built
   in the worker pool (street.world.worker.js); queries here only look up grids and allocate next to nothing.
   Everything in local metres. */
import { S as TREE } from './layers/trees.species.js';

const CELL = 16, MAX = 24, UP = 1, UP_PLAT = 1.25, DS = 15, OS = 9, FIRST = 1, LAST = 2, LOW = 4, SEA = 8, PLAT = 16, RAIL = 32;
const clamp = (v, a, b) => (v < a ? a : v > b ? b : v), LIFT = (cls) => .14 - cls * .007, KINDS = ['wall', 'pole', 'hedge'];

export async function makeWorld(ctx) {
  const { geo } = ctx, T = geo.TILE, tiles = new Map(), live = [];
  const WORKER = new URL('./street.world.worker.js', import.meta.url), ROUTER = new URL('./street.world.route.js', import.meta.url);
  const root = new URL(ctx.asset(''), globalThis.location?.href).href.split('?')[0];
  const ground = (x, z) => ctx.groundHeight(x, z);
  const col = (x) => Math.floor((x / geo.WORLD + geo.MX0) * 16384), row = (z) => Math.floor((z / geo.WORLD + geo.MY0) * 16384);

  /* ---------- tiles ---------- */
  let px = 0, pz = 0, pt = 0, vx = 0, vz = 0, loading = 0, clock = 0;
  function load(a, b) {
    const k = a * 65536 + b; let t = tiles.get(k); if (t) return t;
    t = { k, a, b, data: null, wait: null, used: ++clock }; tiles.set(k, t); loading++;
    t.wait = ctx.pool.run(WORKER, 'tile', [root, a, b]).then((d) => {
      loading--; if (tiles.get(k) !== t) return;
      for (const p of [d.b, d.s, d.d, d.o]) p.mark = new Uint32Array(p.grid ? p.grid.n : 0);
      t.data = d; live.push(t); trim();
    }, (err) => { loading--; console.error('street tile', a, b, err); tiles.delete(k); });
    return t;
  }
  // the tile nobody has asked for longest goes first
  function trim() {
    while (live.length > MAX) { let old = 0; for (let i = 1; i < live.length; i++) if (live[i].used < live[old].used) old = i; tiles.delete(live[old].k); live.splice(old, 1); }
  }
  // asks for the tiles within r of a point; returns null if they are all in, else the list of waits
  function want(x, z, r, must) {
    let out = null;
    for (let a = col(x - r), a1 = col(x + r); a <= a1; a++) for (let b = row(z - r), b1 = row(z + r); b <= b1; b++) {
      let t = tiles.get(a * 65536 + b);
      if (!t) { if (!must && loading >= 3) continue; t = load(a, b); }
      t.used = ++clock;
      if (must && !t.data) (out || (out = [])).push(t.wait);
    }
    return out;
  }
  /* true once every tile within r of the point is in; else a promise. A call without r is the player's: a mover's also
     gets the tiles up to 9 s ahead */
  function ensure(x, z, r) {
    if (r === undefined) {
      r = 150;
      const now = performance.now(), dt = (now - pt) / 1000, d = Math.hypot(x - px, z - pz);
      if (d > 400 || dt > 2) { vx = vz = 0; px = x; pz = z; pt = now; }
      else if (dt > .2) { const k = Math.min(1, 90 / (d / dt || 1)); vx = (x - px) / dt * k; vz = (z - pz) / dt * k; px = x; pz = z; pt = now; }
    }
    const need = want(x, z, Math.max(r, 200), true);            // a road piece lies in the tile of its middle, up to 190 m off
    if (!need) { want(x, z, 700, false); if (vx || vz) for (const s of [3, 6, 9]) want(x + vx * s, z + vz * s, 300, false); return true; }
    return Promise.all(need).then(() => false);
  }

  /* ---------- looking up ---------- */
  let stamp = 0;
  // every item of one kind whose cells touch the box, once
  function scan(part, x, z, r, fn) {
    const s = ++stamp;
    for (let n = 0; n < live.length; n++) {
      const P = live[n].data[part], g = P.grid;
      if (!g || x + r < g.x0 || z + r < g.z0 || x - r > g.x1 || z - r > g.z1) continue;
      const a0 = clamp(Math.floor((x - r - g.x0) / CELL), 0, g.nx - 1), a1 = clamp(Math.floor((x + r - g.x0) / CELL), 0, g.nx - 1);
      const b0 = clamp(Math.floor((z - r - g.z0) / CELL), 0, g.nz - 1), b1 = clamp(Math.floor((z + r - g.z0) / CELL), 0, g.nz - 1), m = P.mark;
      if ((a1 - a0 + 1) * (b1 - b0 + 1) > g.n) { for (let i = 0; i < g.n; i++) fn(P, i); continue; }
      for (let b = b0; b <= b1; b++) for (let a = a0; a <= a1; a++) for (let c = b * g.nx + a, k = g.off[c], e = g.off[c + 1]; k < e; k++) { const i = g.ids[k]; if (m[i] !== s) { m[i] = s; fn(P, i); } }
    }
  }
  let qx = 0, qz = 0, qr = 0, qy = 0;                             // the point being asked about, shared by the visitors

  /* ---------- decks: flyovers, sea bridges, footbridges, platforms, jetties ---------- */
  const N = 16, cid = new Int32Array(N), cd = new Float64Array(N), cy = new Float64Array(N), cw = new Float64Array(N), cf = new Int32Array(N);
  let nc = 0;
  function onDeck(P, i) {
    const A = P.a, k = i * DS, ax = A[k], az = A[k + 1], dx = A[k + 2] - ax, dz = A[k + 3] - az, L2 = dx * dx + dz * dz, hw = A[k + 6], f = A[k + 8];
    let t = ((qx - ax) * dx + (qz - az) * dz) / L2; const L = Math.sqrt(L2);
    if ((f & FIRST && t * L < -.1) || (f & LAST && (t - 1) * L > .1)) return;      // no floor past the end of a deck
    t = clamp(t, 0, 1);
    const d = Math.hypot(qx - ax - dx * t, qz - az - dz * t); if (d > hw) return;
    const id = A[k + 7]; let j = 0; while (j < nc && cid[j] !== id) j++;
    if (j === nc) { if (nc === N) return; nc++; cid[j] = id; } else if (d >= cd[j]) return;
    // where decks overlap (ramps joining) their heights are mixed, each fading out towards its own edge and end
    let w = clamp((hw - d) / 3, .002, 1); if (f & FIRST) w *= clamp(t * L / 5, .002, 1); if (f & LAST) w *= clamp((1 - t) * L / 5, .002, 1);
    cd[j] = d; cy[j] = A[k + 4] + (A[k + 5] - A[k + 4]) * t; cw[j] = w; cf[j] = f;
  }
  // the deck surface at qx, qz not more than a step above y, or -1e9
  function deckAt(x, z, y) {
    qx = x; qz = z; nc = 0; scan('d', x, z, 0, onDeck);
    let hi = -1e9; for (let j = 0; j < nc; j++) if (cy[j] <= y + (cf[j] & PLAT ? UP_PLAT : UP) && cy[j] > hi) hi = cy[j];
    if (hi === -1e9) return hi;
    let s = 0, w = 0; for (let j = 0; j < nc; j++) if (cy[j] > hi - 1.3 && cy[j] <= hi) { s += cy[j] * cw[j]; w += cw[j]; }
    return s / w;
  }

  /* ---------- the ground: carriageway, footpath or bare ---------- */
  let road_ = -1, walk_ = -1;
  function onRoad(P, i) {
    const A = P.segs, k = i * 9, flags = A[k + 7]; if (flags & 4) return;
    const ax = A[k], az = A[k + 1], dx = A[k + 2] - ax, dz = A[k + 3] - az, t = clamp(((qx - ax) * dx + (qz - az) * dz) / (dx * dx + dz * dz || 1), 0, 1);
    const ox = qx - ax - dx * t, oz = qz - az - dz * t, d = Math.hypot(ox, oz), hw = A[k + 4];
    if (d <= hw) road_ = Math.max(road_, LIFT(A[k + 6]));
    else if (A[k + 8] && d <= hw + Math.abs(A[k + 8]) && (-dz * ox + dx * oz > 0) === !!(flags & 64)) walk_ = Math.max(walk_, LIFT(A[k + 6]) + (A[k + 8] < 0 ? .74 : .24));   // the median, or the top of its hedge
    else if (d <= hw + A[k + 5] && !(flags & 32 && (-dz * ox + dx * oz > 0) === !!(flags & 64))) walk_ = Math.max(walk_, LIFT(A[k + 6]) + .17);   // none on the median side
  }
  function surface(x, z) { qx = x; qz = z; road_ = walk_ = -1; scan('s', x, z, 0, onRoad); return road_ >= 0 ? road_ : walk_ >= 0 ? walk_ : 0; }

  /* ---------- roofs ---------- */
  let roofTop = -1e9, roofMax = 1e9;
  function inRing(P, i) {
    let c = false;
    const q = P.pos, s = P.start[i], e = P.start[i + 1];
    for (let j = s, l = e - 1; j < e; l = j++) { const az = q[2 * j + 1], bz = q[2 * l + 1]; if ((az > qz) !== (bz > qz) && qx < q[2 * l] + (qz - bz) / (az - bz) * (q[2 * j] - q[2 * l])) c = !c; }
    return c;
  }
  function onRoof(P, i) { const t = P.top[i]; if (t > roofTop && t <= roofMax && inRing(P, i)) roofTop = t; }
  const roofAt = (x, z, max) => { qx = x; qz = z; roofTop = -1e9; roofMax = max; scan('b', x, z, 0, onRoof); return roofTop; };

  /* height of what a body at height y stands on: the highest surface not more than about a metre above it */
  function floor(x, z, y) {
    const g = ground(x, z); if (y === undefined || y === null) y = g + .2;
    const d = deckAt(x, z, y); let h = g + surface(x, z);
    if (road_ < 0 && d > -1e9 && d < g + 1.3) h = g;               // at the foot of a ramp its asphalt covers a footpath or median beside
    if (d > h) h = d;
    // a footprint that reaches into a flyover is bad data: its roof does not count for someone on the deck
    const r = roofAt(x, z, y + UP); if (r > h && !(d > g + 1.5 && r < d + 3)) h = r;
    return h;
  }
  const roof = (x, z) => { const r = roofAt(x, z, 1e9); return r > -1e9 ? r : null; };

  /* ---------- what stops one: the nearest face, negative inside ---------- */
  let bd = 0, bnx = 0, bnz = 0, bk = 'wall', bh = false;            // bh: y was given
  const near = (d, nx, nz, kind) => { if (d < bd) { bd = d; bnx = nx; bnz = nz; bk = kind; } };
  function building(P, i) {
    if (bh && (P.top[i] < qy + .3 || P.base[i] > qy + 2)) return;
    const q = P.pos, s = P.start[i], e = P.start[i + 1]; let inside = false, d = 1e9, cx = 0, cz = 0;
    for (let j = s, l = e - 1; j < e; l = j++) {
      const ax = q[2 * l], az = q[2 * l + 1], bx = q[2 * j], bz = q[2 * j + 1];
      if ((az > qz) !== (bz > qz) && qx < ax + (qz - az) / (bz - az) * (bx - ax)) inside = !inside;
      const dx = bx - ax, dz = bz - az, t = clamp(((qx - ax) * dx + (qz - az) * dz) / (dx * dx + dz * dz || 1), 0, 1), X = ax + dx * t, Z = az + dz * t, u = (qx - X) ** 2 + (qz - Z) ** 2;
      if (u < d) { d = u; cx = X; cz = Z; }
    }
    d = Math.sqrt(d); const k = inside ? -1 : 1;
    near(k * d, k * (qx - cx) / (d || 1), k * (qz - cz) / (d || 1), 'wall');
  }
  // is a point well inside another deck at this height: then the parapet there is open (ramps joining, twin decks)
  let ox = 0, oz = 0, oy = 0, own = 0, open = false;
  function covers(P, i) {
    const A = P.a, k = i * DS; if (A[k + 7] === own || open) return;
    const ax = A[k], az = A[k + 1], dx = A[k + 2] - ax, dz = A[k + 3] - az, t = clamp(((ox - ax) * dx + (oz - az) * dz) / (dx * dx + dz * dz || 1), 0, 1);   // round at its ends, so a corner is open too
    if (A[k + 8] & PLAT) return;
    if (Math.abs(A[k + 4] + (A[k + 5] - A[k + 4]) * t - oy) < 1.2 && Math.hypot(ox - ax - dx * t, oz - az - dz * t) < A[k + 6] - .55) open = true;
  }
  function parapet(P, i) {
    const A = P.a, k = i * DS, f = A[k + 8];
    if (f & PLAT || !(f & SEA || f & RAIL)) return;
    const hw = A[k + 6], ya = A[k + 4], yb = A[k + 5];
    if (f & SEA && ya - A[k + 9] < .35 && yb - A[k + 10] < .35) return;       // the foot of a ramp, and quays
    if (hw < .7) return;
    for (let side = -1; side <= 1; side += 2) {
      const o = side * (hw - .15), ax = A[k] + A[k + 11] * o, az = A[k + 1] + A[k + 12] * o, dx = A[k + 2] + A[k + 13] * o - ax, dz = A[k + 3] + A[k + 14] * o - az;
      const t = clamp(((qx - ax) * dx + (qz - az) * dz) / (dx * dx + dz * dz || 1), 0, 1), X = ax + dx * t, Z = az + dz * t, d = Math.hypot(qx - X, qz - Z) - .15;
      if (d >= bd) continue;
      const top = ya + (yb - ya) * t, g = A[k + 9] + (A[k + 10] - A[k + 9]) * t;
      if (top - g < .35 || qy > top + 1.05 || qy < (f & LOW ? g - 1 : top - 1.3)) continue;   // low ramps stand on solid walls
      ox = X; oz = Z; oy = top; own = A[k + 7]; open = false; scan2(X, Z);
      if (open) continue;
      let nx = qx - X, nz = qz - Z; const l = Math.hypot(nx, nz);
      if (l > 1e-4) { nx /= l; nz /= l; } else { const m = Math.hypot(dx, dz) || 1; nx = dz / m * side; nz = -dx / m * side; }
      near(d, nx, nz, 'parapet');
    }
  }
  // covers() from inside another scan: by the grid cell, without stamps
  function scan2(x, z) {
    for (let n = 0; n < live.length && !open; n++) {
      const P = live[n].data.d, g = P.grid; if (!g || x < g.x0 || z < g.z0 || x > g.x1 || z > g.z1) continue;
      const c = Math.floor((z - g.z0) / CELL) * g.nx + Math.floor((x - g.x0) / CELL);
      for (let k = g.off[c], e = g.off[c + 1]; k < e; k++) covers(P, g.ids[k]);
    }
  }
  let pierOnly = false;
  function solid(P, i) {
    const A = P.a, k = i * OS, kind = A[k + 8];
    if (pierOnly && !(kind === 0 && A[k + 4] === 0)) return;
    if (bh && (qy > A[k + 7] - .1 || qy + 1.7 < A[k + 6])) return;
    const dx = qx - A[k], dz = qz - A[k + 1], ux = A[k + 2], uz = A[k + 3], hl = A[k + 4], hw = A[k + 5];
    if (!hl) { const l = Math.hypot(dx, dz), d = l - hw; if (d < bd) near(d, l ? dx / l : 1, l ? dz / l : 0, KINDS[kind]); return; }
    box(dx, dz, ux, uz, hl, hw, KINDS[kind]);
  }
  // a box with its long axis along (ux, uz)
  function box(dx, dz, ux, uz, hl, hw, kind) {
    const u = dx * ux + dz * uz, v = -dx * uz + dz * ux, a = Math.abs(u) - hl, b = Math.abs(v) - hw, su = u < 0 ? -1 : 1, sv = v < 0 ? -1 : 1;
    let d, nu, nv;
    if (a > 0 || b > 0) { const p = Math.max(a, 0), q = Math.max(b, 0); d = Math.hypot(p, q); nu = su * p / d; nv = sv * q / d; }
    else if (a > b) { d = a; nu = su; nv = 0; } else { d = b; nu = 0; nv = sv; }
    if (d < bd) near(d, nu * ux - nv * uz, nu * uz + nv * ux, kind);
  }

  /* ---------- tree trunks: the trees layer's own lists, gridded a chunk at a time as they are first touched ---------- */
  const trunks = new WeakMap();
  function chunkOf(T, c) {
    let all = trunks.get(T.data); if (!all) trunks.set(T.data, all = []);
    let h = all[c]; if (h !== undefined) return h;
    const { p, meta, start } = T.data, s = start[c], e = start[c + 1], size = T.size / 8, x0 = (c % 8) * size, z0 = (c >> 3) * size, n = Math.ceil(size / 8), off = new Int32Array(n * n + 1), ids = new Int32Array(e - s);
    const cell = (i) => clamp(Math.floor((p[4 * i + 2] - z0) / 8), 0, n - 1) * n + clamp(Math.floor((p[4 * i] - x0) / 8), 0, n - 1);
    const stem = (i) => meta[4 * i] !== TREE.shrub && meta[4 * i] !== TREE.mangrove;       // those are walked through
    for (let i = s; i < e; i++) if (stem(i)) off[cell(i) + 1]++; for (let i = 0; i < n * n; i++) off[i + 1] += off[i];
    const at = off.slice(); for (let i = s; i < e; i++) if (stem(i)) ids[at[cell(i)]++] = i;
    return (all[c] = e > s ? { x0, z0, n, off, ids } : null);
  }
  function trees(x, z, r) {
    const layer = ctx.layers.trees; if (!layer || !layer.tiles) return;
    for (const T of layer.tiles.values()) {
      if (!T.data || x + r < T.ox || z + r < T.oz || x - r > T.ox + T.size || z - r > T.oz + T.size) continue;
      const u = x - T.ox, v = z - T.oz, size = T.size / 8, R = r + .8, { p, meta } = T.data;
      for (let j = clamp(Math.floor((v - R) / size), 0, 7); j <= clamp(Math.floor((v + R) / size), 0, 7); j++) for (let i = clamp(Math.floor((u - R) / size), 0, 7); i <= clamp(Math.floor((u + R) / size), 0, 7); i++) {
        const h = chunkOf(T, j * 8 + i); if (!h) continue;
        for (let b = clamp(Math.floor((v - R - h.z0) / 8), 0, h.n - 1); b <= clamp(Math.floor((v + R - h.z0) / 8), 0, h.n - 1); b++) for (let a = clamp(Math.floor((u - R - h.x0) / 8), 0, h.n - 1); a <= clamp(Math.floor((u + R - h.x0) / 8), 0, h.n - 1); a++)
          for (let k = h.off[b * h.n + a], e = h.off[b * h.n + a + 1]; k < e; k++) {
            const t = h.ids[k], dx = u - p[4 * t], dz = v - p[4 * t + 2], tall = p[4 * t + 3], rad = meta[4 * t] === TREE.banyan ? .7 : clamp(tall * .022, .12, .4), l = Math.hypot(dx, dz);
            if (l - rad < bd && qy < p[4 * t + 1] + tall * .6 && qy + 1.7 > p[4 * t + 1]) near(l - rad, l ? dx / l : 1, l ? dz / l : 0, 'trunk');
          }
      }
    }
  }
  function vehicles(x, z, r, y) {
    const game = ctx.layers.life?.game; if (!game || !game.solid) return;
    const list = game.solid(x, z, r, y); if (!list) return;
    for (let i = 0; i < list.length; i++) {
      const v = list[i], b = v.head * Math.PI / 180;
      box(x - v.x, z - v.z, Math.sin(b), -Math.cos(b), v.size.L / 2, v.size.W / 2, v.moving ? 'moving' : 'parked');
    }
  }

  const W = { d: 0, nx: 0, nz: 0 }, H = { d: 0, nx: 0, nz: 0, kind: null };
  // high on a deck: its parapets are all there is (buildings and trees below or beside it are not in the way)
  const aloft = (x, z, y) => { const d = deckAt(x, z, y); return d > y - .8 && d - ground(x, z) > 1; };
  function walls(x, z, r, y) {
    bd = r + 1; bnx = bnz = 0; bk = null; bh = y !== undefined && y !== null;
    const up = bh && aloft(x, z, y);
    qx = x; qz = z; qr = r; qy = bh ? y : ground(x, z);
    if (!up) scan('b', x, z, r + 1, building);
    if (bh) { scan('d', x, z, r + .5, parapet); qx = x; qz = z; }
    return up;
  }
  /* the nearest wall. With y: buildings whose roof is below y do not count, and parapets and piers do */
  function wall(x, z, r, y) {
    const up = walls(x, z, r, y);
    if (bh && !up) { pierOnly = true; scan('o', x, z, r + 1, solid); pierOnly = false; }
    W.d = bd; W.nx = bnx; W.nz = bnz; return W;
  }
  /* the nearest of anything solid; kind: wall trunk pole hedge parked moving parapet, or null when nothing is within r + 1 */
  function hit(x, z, r, y) {
    if (y === undefined || y === null) y = floor(x, z);
    const up = walls(x, z, r, y);
    if (!up) { scan('o', x, z, r + 1, solid); trees(x, z, r); }
    vehicles(x, z, r, y);
    H.d = bd; H.nx = bnx; H.nz = bnz; H.kind = bk; return H;
  }

  /* ---------- roads ---------- */
  let found = null, rmax = 0, ok_ = null, ry = null, wantBridge = false, offered = false;
  function segment(P, i) {
    const A = P.segs, k = i * 9, bridge = !!(A[k + 7] & 4); if (ry === null && bridge !== wantBridge) return;
    const ax = A[k], az = A[k + 1], dx = A[k + 2] - ax, dz = A[k + 3] - az, t = clamp(((qx - ax) * dx + (qz - az) * dz) / (dx * dx + dz * dz || 1), 0, 1);
    const X = ax + dx * t, Z = az + dz * t, d = Math.hypot(qx - X, qz - Z); if (d > rmax) return;
    offered = true;
    if (ry === null && found && d >= found.d) return;
    const x = qx, z = qz; let y = ground(X, Z) + LIFT(A[k + 6]);
    if (bridge) { const h = deckAt(X, Z, ry === null ? 1e9 : ry + 2); if (h > y) y = h; qx = x; qz = z; }
    if (ry === null && bridge && y > ground(X, Z) + 1.2) return;       // who gave no y would be put under it
    const score = ry === null ? d : d + 3 * Math.abs(y - ry);
    if (found && score >= found.score) return;
    const h = { d, x: X, z: Z, hw: A[k + 4], pave: A[k + 5], yaw: Math.atan2(dx, -dz) * 180 / Math.PI, y, bridge, one: !!(A[k + 7] & 1), cls: A[k + 6], score };   // one-way: yaw is the legal way
    if (!ok_ || ok_(h)) found = h;
  }
  /* the nearest road within max metres. Without y, bridges are offered only if there is no road on the ground there
     (and only low decks); with y, the road nearest in all three directions. Do not call floor or hit from ok: it may. */
  function road(x, z, max, ok, y) {
    found = null; offered = false; rmax = max; ok_ = ok; ry = y ?? null;
    const run = (bridge) => { wantBridge = bridge; qx = x; qz = z; const s = ++stamp; for (let n = 0; n < live.length; n++) each(live[n].data.s, x, z, max, s); };
    run(false);
    if (ry === null && !offered) run(true);
    const out = found; found = null; return out;
  }
  // its own loop, as ok() may call hit(), which scans too
  function each(P, x, z, r, s) {
    const g = P.grid; if (!g || x + r < g.x0 || z + r < g.z0 || x - r > g.x1 || z - r > g.z1) return;
    const a0 = clamp(Math.floor((x - r - g.x0) / CELL), 0, g.nx - 1), a1 = clamp(Math.floor((x + r - g.x0) / CELL), 0, g.nx - 1);
    const b0 = clamp(Math.floor((z - r - g.z0) / CELL), 0, g.nz - 1), b1 = clamp(Math.floor((z + r - g.z0) / CELL), 0, g.nz - 1);
    const seen = P.seen || (P.seen = new Uint32Array(g.n));
    const visit = (i) => { if (seen[i] === s) return; seen[i] = s; const keep = [qx, qz]; segment(P, i); qx = keep[0]; qz = keep[1]; };
    if ((a1 - a0 + 1) * (b1 - b0 + 1) > g.n) { for (let i = 0; i < g.n; i++) visit(i); return; }
    for (let b = b0; b <= b1; b++) for (let a = a0; a <= a1; a++) for (let c = b * g.nx + a, k = g.off[c], e = g.off[c + 1]; k < e; k++) visit(g.ids[k]);
  }

  /* open water. y: whoever asks from well below a bridge is on the water under it, not on it */
  function sea(x, z, y) {
    const g = ctx.layers.ground, w = g && g.water ? g.water(x, z) : null; if (w === null || !(w < .3)) return false;
    qx = x; qz = z; nc = 0; scan('d', x, z, 0, onDeck);
    for (let j = 0; j < nc; j++) if (cf[j] & SEA && (y === undefined || y > cy[j] - 1.5)) return false;
    return surface(x, z) === 0;
  }

  /* a road path [[x, z], ...] or null, worked out in a worker */
  const route = (x0, z0, x1, z1) => ctx.pool.run(ROUTER, 'route', [root, x0, z0, x1, z1]).catch((e) => { console.error('street route', e); return null; });

  return { ensure, floor, wall, hit, roof, road, sea, route, ready: () => live.length };
}
