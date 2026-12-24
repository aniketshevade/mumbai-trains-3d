// One roads tile turned into what moves and stands on it: traffic lanes, pavement walks, parked vehicles, stalls.
import { roadsOf } from './roads.data.js';
import { gridAt, TILE, toLonLat } from '../geo.js';
import { deckIndex } from './rail.deck.js';

// bridge decks, the same heights the rail layer builds them at; read once per worker
let decks;
const loadDecks = (root) => (decks ||= Promise.all(['3d/bridges', 'tunnels'].map((n) => fetch(`${root}data/${n}.json`).then((r) => r.json()))).then(([b, t]) => deckIndex(b, t)).catch(() => null));

// by road class 0..9: vehicles per km of lane at rush hour, metres a second
export const CELL = 1.5;                                        // of the carriageway mask
const GRADE = .125;                                             // the steepest a deck lane climbs
const DENSITY = [38, 40, 36, 30, 24, 8, 8, 5, 3, 4], SPEED = [17, 13, 10, 9, 8, 5, 5.5, 3.5, 3.5, 5];
const hash = (a, b) => { let h = Math.imul(a, 374761393) ^ Math.imul(b, 668265263); h = Math.imul(h ^ h >>> 13, 1274126177); return (h ^ h >>> 16) >>> 0; };
const rnd = (a, b) => hash(a, b) / 4294967296;

export async function tile(root, tx, ty, grid, ox, oz, spots) {
  const [{ pieces }, deck] = await Promise.all([roadsOf(root, tx, ty), loadDecks(root)]);
  const H = (x, z) => gridAt(grid, 32, x / TILE, z / TILE) + .16;
  const open = pieces.map((p, i) => ({ p, i })).filter(({ p }) => !(p.flags & 12) && p.pts.length >= 4);
  const cars = open.filter(({ p }) => p.cls < 10);
  // traffic also runs over bridges and flyovers (flag 4); people and parked things stay on the ground
  const driven = pieces.map((p, i) => ({ p, i })).filter(({ p }) => !(p.flags & 8) && p.pts.length >= 4 && p.cls < 10);
  // ---- chain pieces into routes: through each end take the straightest way on of the same kind
  const routesOf = (list) => {
    const key = (x, z) => `${Math.round(x)}_${Math.round(z)}`, ends = new Map();
    for (const c of list) { const P = c.p.pts, n = P.length; for (const [e, x, z] of [[0, P[0], P[1]], [1, P[n - 2], P[n - 1]]]) { const k = key(x, z); if (!ends.has(k)) ends.set(k, []); ends.get(k).push([c, e]); } }
    const heading = (p, e) => { const P = p.pts, n = P.length, i = e ? n - 2 : 0, j = e ? n - 4 : 2; const dx = P[i] - P[j], dz = P[i + 1] - P[j + 1], l = Math.hypot(dx, dz) || 1; return [dx / l, dz / l]; };   // pointing out of the piece
    const used = new Set();
    const next = (c, e) => {
      const P = c.p.pts, n = P.length, at = ends.get(key(P[e ? n - 2 : 0], P[e ? n - 1 : 1])) || [], out = heading(c.p, e), one = c.p.flags & 1;
      let best = null, score = .75;
      for (const [d, f] of at) {
        if (used.has(d.i) || (d.p.flags & 1) !== one || (one && f === e)) continue;   // one-ways only run head to tail
        const h = heading(d.p, f), s = -(out[0] * h[0] + out[1] * h[1]); if (s > score) { score = s; best = [d, f]; }
      }
      return best;
    };
    const routes = [];
    for (const c of list.slice().sort((a, b) => a.p.cls - b.p.cls)) {
      if (used.has(c.i)) continue; used.add(c.i);
      const chain = [[c, 0]];                                     // [piece, reversed]
      for (let e = 1, d = c, len = 0; len < 200; len++) { const q = next(d, e); if (!q) break; [d] = q; e = 1 - q[1]; used.add(d.i); chain.push([d, q[1]]); }
      for (let e = 0, d = c, len = 0; len < 200; len++) { const q = next(d, e); if (!q) break; [d] = q; e = 1 - q[1]; used.add(d.i); chain.unshift([d, 1 - q[1]]); }
      routes.push(chain);
    }
    return routes;
  };
  const pts = [], lanes = [], walks = [], parked = [], stalls = [], folk = [];
  // a route as one centre line with half width and pavement at every point, and where its junctions are
  const line = (chain) => {
    const v = []; let junction = -1, s = 0;
    const put = (x, z, p, on) => {
      const last = v[v.length - 1];
      if (last) { const d = Math.hypot(x - last.x, z - last.z); if (d < .5) return; s += d; }
      v.push({ x, z, s, p, on, up: 0 });
    };
    for (const [c, rev] of chain) {
      const P = c.p.pts, n = P.length / 2;
      for (let k = 0; k < n; k++) {
        const i = rev ? n - 1 - k : k, x = P[2 * i], z = P[2 * i + 1], on = c.p.flags & 4;
        if (on && k) { const j = rev ? i + 1 : i - 1, x0 = P[2 * j], z0 = P[2 * j + 1], m = Math.ceil(Math.hypot(x - x0, z - z0) / 20); for (let q = 1; q < m; q++) put(x0 + (x - x0) * q / m, z0 + (z - z0) * q / m, c.p, on); }
        put(x, z, c.p, on);
      }
      if (junction < 0 && (c.p.end[rev ? 0 : 1])) junction = s;
    }
    if (deck) v.forEach((q, i) => {                              // height of the deck under the centre line
      if (!q.on) return;
      const a = v[Math.max(0, i - 1)], b = v[Math.min(v.length - 1, i + 1)], [lon, lat] = toLonLat(ox + q.x, oz + q.z);
      q.up = deck.lookup(lon, lat, Math.atan2(a.z - b.z, b.x - a.x), 0);
    });
    // a road has no steps: bridge short misses in the deck lookup, then hold the climb to a road grade
    for (let i = 1, last = v[0]?.up > 1 ? 0 : -1; i < v.length; i++) {
      if (v[i].up <= 1) continue;
      if (last >= 0 && i > last + 1 && v[i].s - v[last].s < 60) for (let j = last + 1; j < i; j++) v[j].up = v[last].up + (v[i].up - v[last].up) * (v[j].s - v[last].s) / (v[i].s - v[last].s);
      last = i;
    }
    for (let i = 1; i < v.length; i++) v[i].up = Math.min(v[i].up, v[i - 1].up + GRADE * (v[i].s - v[i - 1].s));
    for (let i = v.length - 2; i >= 0; i--) v[i].up = Math.min(v[i].up, v[i + 1].up + GRADE * (v[i + 1].s - v[i].s));
    return { v, len: s, junction: Math.max(0, junction) };
  };
  // the line moved sideways (positive: to the left of travel), in world metres
  const shift = (v, offset, lift = 0) => {
    const start = pts.length / 3; let len = 0, px = 0, pz = 0;
    for (let i = 0; i < v.length; i++) {
      const a = v[Math.max(0, i - 1)], b = v[Math.min(v.length - 1, i + 1)], dx = b.x - a.x, dz = b.z - a.z, l = Math.hypot(dx, dz) || 1, o = offset(v[i].p);
      let x = v[i].x + dz / l * o, z = v[i].z - dx / l * o;
      // on a deck narrower than the road, the lane comes in until the whole vehicle is over it
      if (v[i].up > 3) for (const f of [.75, .5, .25, 0]) { const m = 2.4 * Math.sign(o) / l, [lon, lat] = toLonLat(ox + x + dz * m, oz + z - dx * m); if (deck.lookup(lon, lat, Math.atan2(-dz, dx), 0)) break; x = v[i].x + dz / l * o * f; z = v[i].z - dx / l * o * f; }
      if (i) len += Math.hypot(x - px, z - pz); px = x; pz = z;
      pts.push(ox + x, H(x, z) + lift + (v[i].up > 0 ? v[i].up - .1 : 0), oz + z);
    }
    return { start, n: v.length, len };
  };
  const markets = spots.markets.filter(([x, z, r]) => x + r > ox && x - r < ox + TILE && z + r > oz && z - r < oz + TILE);
  const at = (P, s) => { for (let i = 0, t = 0; i + 3 < P.length; i += 2) { const dx = P[i + 2] - P[i], dz = P[i + 3] - P[i + 1], l = Math.hypot(dx, dz); if (s <= t + l && l > 0) return [P[i] + dx * (s - t) / l, P[i + 1] + dz * (s - t) / l, dx / l, dz / l]; t += l; } return null; };
  const length = (P) => { let s = 0; for (let i = 0; i + 3 < P.length; i += 2) s += Math.hypot(P[i + 2] - P[i], P[i + 3] - P[i + 1]); return s; };
  // a market street has its stalls on the footpath, so people walk inside them, along the road's edge
  const marketed = new Set();
  for (const { p } of open) { const m = p.cls >= 4 && markets.length && at(p.pts, length(p.pts) / 2); if (m && markets.some(([mx, mz, r]) => Math.hypot(ox + m[0] - mx, oz + m[1] - mz) < r)) marketed.add(p); }
  const stalled = (p) => marketed.has(p);
  const autos = (z) => z < spots.noAuto;                        // north of Sion and Bandra only
  const taken = new Set();
  const stands = spots.stands.filter(([x, z]) => x >= ox && x < ox + TILE && z >= oz && z < oz + TILE);
  for (const [sx, sz] of stands) {
    let best = null, bd = 160;
    for (const c of cars) { const L = length(c.p.pts); if (L < 45) continue; const m = at(c.p.pts, L / 2); const d = Math.hypot(ox + m[0] - sx, oz + m[1] - sz); if (d < bd && c.p.cls >= 2) { bd = d; best = c; } }
    if (!best) continue; taken.add(best.i);
    const L = length(best.p.pts), isAuto = autos(sz), gap = isAuto ? 3.2 : 4.4;
    for (let s = 8, k = 0; s < L - 8 && k < 12; s += gap, k++) { const q = at(best.p.pts, s); if (!q) break; const o = best.p.hw - 1, x = q[0] + q[3] * o, z = q[1] - q[2] * o; parked.push(ox + x, H(x, z), oz + z, q[2], q[3], isAuto ? 5 : 0, hash(k, best.i) % 65536); }
  }
  // metres at the kerb that parked things and sellers take: traffic keeps clear of them. Narrow roads have only two-wheelers there
  const ranked = new Set([...taken].map((i) => pieces[i]));
  const kerb = (p) => (ranked.has(p) ? 1.9 : p.cls < 4 || p.cls > 9 || p.hw < 2.6 ? 0 : p.hw >= 3.9 ? 1.9 : marketed.has(p) ? 1.1 : .9);
  for (const [chain, drive] of [...routesOf(driven).map((c) => [c, true]), ...routesOf(cars).map((c) => [c, false])]) {
    const L = line(chain); if (L.len < 25 || L.v.length < 2) continue;
    const p = chain[0][0].p, cls = Math.min(9, p.cls), oneway = p.flags & 1, seed = hash(chain[0][0].i + tx * 977, ty);
    const width = (oneway ? 2 * p.hw : p.hw) - kerb(p), n = Math.max(1, Math.min(4, Math.floor(width / 2.9)));
    for (const dir of oneway ? [1] : [1, -1]) {
      const v = dir > 0 ? L.v : L.v.slice().reverse();
      for (let k = 0; drive && k < n; k++) {
        const off = (q) => { const e = kerb(q); return q.hw - e - (k + .5) * ((oneway ? 2 * q.hw : q.hw) - e) / n; };
        const l = shift(v, off);
        const junction = dir > 0 ? L.junction : L.len - L.junction;
        lanes.push([l.start, l.n, l.len, SPEED[cls] * (1.15 - k * .08), 1000 / DENSITY[cls], cls, junction, (seed + k * 7919 + (dir > 0 ? 0 : 104729)) % 1000003]);
      }
      // the pavement beside this direction, walked both ways. Each piece says where: on its footpath if it has one (outside the
      // sellers in a market), else along the road's edge. Nobody walks in the carriageway with a footpath beside them.
      const paved = (q) => q.pave >= .5;
      if (cls >= 2 && chain.some(([c]) => paved(c.p))) for (const way of [1, -1]) {
        const w = way > 0 ? v : v.slice().reverse(), l = shift(w, (q) => way * (paved(q)
          ? q.hw + Math.max(stalled(q) ? (way > 0 ? 1.35 : .95) : (way > 0 ? .7 : .35), q.pave * (way > 0 ? .6 : .28))
          : q.hw - .25), .15);
        walks.push([l.start, l.n, l.len, (seed + way * 31 + dir * 77 >>> 0) % 1000003, cls]);
      } else if (cls >= 5 && cls <= 7) {                        // no footpath: people walk along the edge of the road
        const l = shift(v, (q) => Math.max(q.hw - (stalled(q) ? 1.3 : .25), q.hw * .7)); walks.push([l.start, l.n, l.len, (seed + dir * 77 >>> 0) % 1000003, cls]);
      }
    }
  }
  // ---- what stands at the kerb, by piece
  // groups who have stopped to talk, against the far edge of a footpath wide enough to pass them on
  for (const { p, i } of open) {
    if (p.pave < 1.8 || p.cls < 2 || p.cls > 9 || stalled(p)) continue;
    const L = length(p.pts);
    for (const side of p.flags & 1 ? [1] : [1, -1]) for (let s = 9, k = 0; s < L - 9; s += 17, k++) {
      const r = hash(i * 53 + k, ty * 7 + side); if (r % 100 >= 38) continue;
      const q = at(p.pts, s), o = side * (p.hw + p.pave - .5), cx = q[0] + q[3] * o, cz = q[1] - q[2] * o, n = 2 + (r >>> 8) % 2;
      for (let j = 0; j < n; j++) {                             // round a small circle, facing in
        const a = (r >>> 12 & 63) / 10 + j * 6.283 / n, x = cx + q[2] * Math.cos(a) * .48 - q[3] * Math.sin(a) * .28, z = cz + q[3] * Math.cos(a) * .48 + q[2] * Math.sin(a) * .28;
        const l = Math.hypot(cx - x, cz - z) || 1;
        folk.push(ox + x, H(x, z) + .15, oz + z, (cx - x) / l, (cz - z) / l, hash(r & 65535, j) % 1000003);
      }
    }
  }
  for (const { p, i } of open) {
    if (taken.has(i) || p.cls < 3 || p.cls > 9 && p.cls !== 10) continue;
    const L = length(p.pts), mid = at(p.pts, L / 2); if (!mid) continue;
    const market = marketed.has(p), slim = p.hw < 3.9;
    const sides = p.flags & 1 ? [1] : [1, -1];
    for (const side of sides) {
      if (market && p.cls >= 4) for (let s = 4 + rnd(i, side + 5) * 3, k = 0; s < L - 4; s += 2.6, k++) {
        const r = rnd(i * 31 + k, ty + side); if (r > .62) continue;
        const q = at(p.pts, s), o = side * (p.hw - (p.pave >= .5 ? .55 : .2)), x = q[0] + q[3] * o, z = q[1] - q[2] * o;
        stalls.push(ox + x, H(x, z), oz + z, -q[3] * side, q[2] * side, hash(i, k + side * 99) % 65536);   // faces the road: long side along the kerb
      }
      if (p.cls < 4 || p.hw < 2.6 || market) continue;
      const share = p.cls >= 5 ? .34 : .2;
      for (let s = 7, k = 0; s < L - 7; s += 5.2, k++) {
        const r = rnd(i * 131 + k, tx + side * 7); if (r > share) continue;
        const q = at(p.pts, s), kind = rnd(k + 3, i + side) * (slim ? .36 : 1), scoot = kind < .36, o = side * (p.hw - (slim ? .1 : scoot ? .55 : .95)), x = q[0] + q[3] * o, z = q[1] - q[2] * o;
        const type = scoot ? (kind < .18 ? 6 : 7) : kind < .66 ? 2 : kind < .78 ? 3 : kind < .88 ? 4 : kind < .91 ? 8 : kind < .97 ? (autos(oz + z) ? 5 : 0) : 13;
        const flip = side * (scoot ? .35 : 1), fx = q[2] * flip - (scoot ? q[3] * side : 0), fz = q[3] * flip + (scoot ? q[2] * side : 0), fl = Math.hypot(fx, fz) || 1;
        parked.push(ox + x, H(x, z), oz + z, fx / fl, fz / fl, type, hash(i + k * 17, side) % 65536);
      }
    }
  }
  // the carriageway in cells of CELL metres, one bit each: nobody stands on it
  const N = Math.ceil(TILE / CELL), road = new Uint8Array(Math.ceil(N * N / 8));
  for (const { p } of open) if (p.cls < 8) for (let i = 0; i + 3 < p.pts.length; i += 2) {
    const x0 = p.pts[i], z0 = p.pts[i + 1], dx = p.pts[i + 2] - x0, dz = p.pts[i + 3] - z0, m = Math.max(1, Math.ceil(Math.hypot(dx, dz) / CELL)), R = (p.pave >= .5 ? p.hw : p.hw - .6) / CELL;
    for (let q = 0; q <= m; q++) {
      const cx = (x0 + dx * q / m) / CELL, cz = (z0 + dz * q / m) / CELL;
      for (let b = Math.max(0, Math.ceil(cz - R - .5)); b <= Math.min(N - 1, cz + R - .5); b++) for (let a = Math.max(0, Math.ceil(cx - R - .5)); a <= Math.min(N - 1, cx + R - .5); a++)
        if ((a + .5 - cx) ** 2 + (b + .5 - cz) ** 2 < R * R) road[b * N + a >> 3] |= 1 << (b * N + a & 7);
    }
  }
  const onRoad = (x, z) => { const i = Math.floor((z - oz) / CELL) * N + Math.floor((x - ox) / CELL); return x >= ox && z >= oz && x < ox + TILE && z < oz + TILE && road[i >> 3] >> (i & 7) & 1; };
  // a walk may cross a road, but where it runs along one for more than CROSSING metres (a wider road beside this one) it is cut
  const CROSSING = 16, ways = [];
  for (const [a, n, len, seed, cls] of walks) {
    const Q = [];                                                 // [x, y, z, on a road] every two metres or so
    for (let i = a; i < a + n; i++) {
      const x = pts[i * 3], y = pts[i * 3 + 1], z = pts[i * 3 + 2], l = Q[Q.length - 1], m = l ? Math.max(1, Math.ceil(Math.hypot(x - l[0], z - l[2]) / 2)) : 1;
      for (let q = 1; q <= m; q++) { const f = q / m, u = l ? l[0] + (x - l[0]) * f : x, w = l ? l[2] + (z - l[2]) * f : z; Q.push([u, l ? l[1] + (y - l[1]) * f : y, w, onRoad(u, w), q === m]); }
    }
    let bad = false; const keep = Q.map(() => true);
    for (let i = 0; i < Q.length; i++) if (Q[i][3]) {
      let j = i, s = 0; while (j + 1 < Q.length && Q[j + 1][3]) { s += Math.hypot(Q[j + 1][0] - Q[j][0], Q[j + 1][2] - Q[j][2]); j++; }
      if (s > CROSSING || i === 0 || j === Q.length - 1) { bad = true; for (let k = i; k <= j; k++) keep[k] = false; } i = j;
    }
    if (!bad) { ways.push([a, n, len, seed, cls]); continue; }
    for (let i = 0, part = 0; i < Q.length; i++) if (keep[i]) {
      let j = i; while (j + 1 < Q.length && keep[j + 1]) j++;
      const start = pts.length / 3; let s = 0;
      for (let k = i; k <= j; k++) { if (k > i) s += Math.hypot(Q[k][0] - Q[k - 1][0], Q[k][2] - Q[k - 1][2]); if (k === i || k === j || Q[k][4]) pts.push(Q[k][0], Q[k][1], Q[k][2]); }
      if (s > 12) ways.push([start, pts.length / 3 - start, s, (seed + part++ * 7919) % 1000003, cls]); else pts.length = start * 3;
      i = j;
    }
  }
  const still = []; for (let i = 0; i < folk.length; i += 6) if (!onRoad(folk[i], folk[i + 2])) still.push(...folk.slice(i, i + 6));
  // a stall stands on the kerb with its back to the footpath: where its back is on a carriageway too it is out in some road
  const kerbed = []; for (let i = 0; i < stalls.length; i += 6) if (!onRoad(stalls[i] - stalls[i + 3] * 1.8, stalls[i + 2] - stalls[i + 4] * 1.8)) kerbed.push(...stalls.slice(i, i + 6));
  const value = { road, pts: new Float32Array(pts), lanes: new Float64Array(lanes.flat()), walks: new Float64Array(ways.flat()), parked: new Float32Array(parked), stalls: new Float32Array(kerbed), folk: new Float32Array(still) };
  return { value, transfer: Object.values(value).map((a) => a.buffer) };
}
