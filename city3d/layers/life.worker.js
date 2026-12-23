// One roads tile turned into what moves and stands on it: traffic lanes, pavement walks, parked vehicles, stalls.
import { roadsOf } from './roads.data.js';
import { gridAt, TILE } from '../geo.js';

// by road class 0..9: vehicles per km of lane at rush hour, metres a second
const DENSITY = [38, 40, 36, 30, 24, 8, 8, 5, 3, 4], SPEED = [17, 13, 10, 9, 8, 5, 5.5, 3.5, 3.5, 5];
const hash = (a, b) => { let h = Math.imul(a, 374761393) ^ Math.imul(b, 668265263); h = Math.imul(h ^ h >>> 13, 1274126177); return (h ^ h >>> 16) >>> 0; };
const rnd = (a, b) => hash(a, b) / 4294967296;

export async function tile(root, tx, ty, grid, ox, oz, spots) {
  const { pieces } = await roadsOf(root, tx, ty);
  const H = (x, z) => gridAt(grid, 32, x / TILE, z / TILE) + .16;
  const open = pieces.map((p, i) => ({ p, i })).filter(({ p }) => !(p.flags & 12) && p.pts.length >= 4);
  const cars = open.filter(({ p }) => p.cls < 10);
  // ---- chain pieces into routes: through each end take the straightest way on of the same kind
  const key = (x, z) => `${Math.round(x)}_${Math.round(z)}`, ends = new Map();
  for (const c of cars) { const P = c.p.pts, n = P.length; for (const [e, x, z] of [[0, P[0], P[1]], [1, P[n - 2], P[n - 1]]]) { const k = key(x, z); if (!ends.has(k)) ends.set(k, []); ends.get(k).push([c, e]); } }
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
  for (const c of cars.slice().sort((a, b) => a.p.cls - b.p.cls)) {
    if (used.has(c.i)) continue; used.add(c.i);
    const chain = [[c, 0]];                                     // [piece, reversed]
    for (let e = 1, d = c, len = 0; len < 200; len++) { const q = next(d, e); if (!q) break; [d] = q; e = 1 - q[1]; used.add(d.i); chain.push([d, q[1]]); }
    for (let e = 0, d = c, len = 0; len < 200; len++) { const q = next(d, e); if (!q) break; [d] = q; e = 1 - q[1]; used.add(d.i); chain.unshift([d, 1 - q[1]]); }
    routes.push(chain);
  }
  const pts = [], lanes = [], walks = [], parked = [], stalls = [], folk = [];
  // a route as one centre line with half width and pavement at every point, and where its junctions are
  const line = (chain) => {
    const v = []; let junction = -1, s = 0;
    for (const [c, rev] of chain) {
      const P = c.p.pts, n = P.length / 2;
      for (let k = 0; k < n; k++) {
        const i = rev ? n - 1 - k : k, x = P[2 * i], z = P[2 * i + 1], last = v[v.length - 1];
        if (last) { const d = Math.hypot(x - last.x, z - last.z); if (d < .5) continue; s += d; }
        v.push({ x, z, s, p: c.p });
      }
      if (junction < 0 && (c.p.end[rev ? 0 : 1])) junction = s;
    }
    return { v, len: s, junction: Math.max(0, junction) };
  };
  // the line moved sideways (positive: to the left of travel), in world metres
  const shift = (v, offset, lift = 0) => {
    const start = pts.length / 3; let len = 0, px = 0, pz = 0;
    for (let i = 0; i < v.length; i++) {
      const a = v[Math.max(0, i - 1)], b = v[Math.min(v.length - 1, i + 1)], dx = b.x - a.x, dz = b.z - a.z, l = Math.hypot(dx, dz) || 1, o = offset(v[i].p);
      const x = v[i].x + dz / l * o, z = v[i].z - dx / l * o;
      if (i) len += Math.hypot(x - px, z - pz); px = x; pz = z;
      pts.push(ox + x, H(x, z) + lift, oz + z);
    }
    return { start, n: v.length, len };
  };
  const markets = spots.markets.filter(([x, z, r]) => x + r > ox && x - r < ox + TILE && z + r > oz && z - r < oz + TILE);
  // a market street has its stalls on the footpath, so people walk inside them, along the road's edge
  const marketed = new Set();
  for (const { p } of open) { const x = p.pts[0], z = p.pts[1]; if (p.cls >= 4 && markets.some(([mx, mz, r]) => Math.hypot(ox + x - mx, oz + z - mz) < r)) marketed.add(p); }
  const stalled = (p) => marketed.has(p);
  for (const chain of routes) {
    const L = line(chain); if (L.len < 25 || L.v.length < 2) continue;
    const p = chain[0][0].p, cls = Math.min(9, p.cls), oneway = p.flags & 1, seed = hash(chain[0][0].i + tx * 977, ty);
    const width = oneway ? 2 * p.hw : p.hw, n = Math.max(1, Math.min(4, Math.floor(width / 2.9)));
    for (const dir of oneway ? [1] : [1, -1]) {
      const v = dir > 0 ? L.v : L.v.slice().reverse();
      for (let k = 0; k < n; k++) {
        const off = (q) => { const w = oneway ? 2 * q.hw : q.hw; return (oneway ? q.hw : w) - (k + .5) * w / n; };
        const l = shift(v, off);
        const junction = dir > 0 ? L.junction : L.len - L.junction;
        lanes.push([l.start, l.n, l.len, SPEED[cls] * (1.15 - k * .08), 1000 / DENSITY[cls], cls, junction, (seed + k * 7919 + (dir > 0 ? 0 : 104729)) % 1000003]);
      }
      // the pavement beside this direction, walked both ways
      if (cls >= 2 && p.pave > 1) for (const way of [1, -1]) {
        const w = way > 0 ? v : v.slice().reverse(), l = shift(w, (q) => way * (stalled(q) ? q.hw - .7 - (way > 0 ? 0 : .6) : q.hw + q.pave * (way > 0 ? .56 : .26)), .15);
        walks.push([l.start, l.n, l.len, (seed + way * 31 + dir * 77 >>> 0) % 1000003, cls]);
      } else if (cls >= 5 && cls <= 7) {                        // no footpath: people walk along the edge of the road
        const l = shift(v, (q) => Math.max(q.hw - (stalled(q) ? 1.3 : .25), q.hw * .7)); walks.push([l.start, l.n, l.len, (seed + dir * 77 >>> 0) % 1000003, cls]);
      }
    }
  }
  // ---- what stands at the kerb, by piece
  const autos = (z) => z < spots.noAuto;                        // north of Sion and Bandra only
  const at = (P, s) => { for (let i = 0, t = 0; i + 3 < P.length; i += 2) { const dx = P[i + 2] - P[i], dz = P[i + 3] - P[i + 1], l = Math.hypot(dx, dz); if (s <= t + l && l > 0) return [P[i] + dx * (s - t) / l, P[i + 1] + dz * (s - t) / l, dx / l, dz / l]; t += l; } return null; };
  const length = (P) => { let s = 0; for (let i = 0; i + 3 < P.length; i += 2) s += Math.hypot(P[i + 2] - P[i], P[i + 3] - P[i + 1]); return s; };
  const taken = new Set();
  const stands = spots.stands.filter(([x, z]) => x >= ox && x < ox + TILE && z >= oz && z < oz + TILE);
  for (const [sx, sz] of stands) {
    let best = null, bd = 160;
    for (const c of cars) { const L = length(c.p.pts); if (L < 45) continue; const m = at(c.p.pts, L / 2); const d = Math.hypot(ox + m[0] - sx, oz + m[1] - sz); if (d < bd && c.p.cls >= 2) { bd = d; best = c; } }
    if (!best) continue; taken.add(best.i);
    const L = length(best.p.pts), isAuto = autos(sz), gap = isAuto ? 3.2 : 4.4;
    for (let s = 8, k = 0; s < L - 8 && k < 12; s += gap, k++) { const q = at(best.p.pts, s); if (!q) break; const o = best.p.hw - 1, x = q[0] + q[3] * o, z = q[1] - q[2] * o; parked.push(ox + x, H(x, z), oz + z, q[2], q[3], isAuto ? 5 : 0, hash(k, best.i) % 65536); }
  }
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
    const market = markets.some(([x, z, r]) => Math.hypot(ox + mid[0] - x, oz + mid[1] - z) < r);
    const sides = p.flags & 1 ? [1] : [1, -1];
    for (const side of sides) {
      if (market && p.cls >= 4) for (let s = 4 + rnd(i, side + 5) * 3, k = 0; s < L - 4; s += 2.6, k++) {
        const r = rnd(i * 31 + k, ty + side); if (r > .62) continue;
        const q = at(p.pts, s), o = side * (p.hw + (p.pave > 1.4 ? .7 : -.2)), x = q[0] + q[3] * o, z = q[1] - q[2] * o;
        stalls.push(ox + x, H(x, z), oz + z, -q[2] * side, -q[3] * side, hash(i, k + side * 99) % 65536);
      }
      if (p.cls < 4 || p.hw < 2.6 || market) continue;
      const share = p.cls >= 5 ? .34 : .2;
      for (let s = 7, k = 0; s < L - 7; s += 5.2, k++) {
        const r = rnd(i * 131 + k, tx + side * 7); if (r > share) continue;
        const q = at(p.pts, s), kind = rnd(k + 3, i + side), scoot = kind < .36, o = side * (p.hw - (scoot ? .55 : .95)), x = q[0] + q[3] * o, z = q[1] - q[2] * o;
        const type = scoot ? (kind < .18 ? 6 : 7) : kind < .66 ? 2 : kind < .78 ? 3 : kind < .88 ? 4 : kind < .91 ? 8 : kind < .97 ? (autos(oz + z) ? 5 : 0) : 13;
        const flip = side * (scoot ? .35 : 1), fx = q[2] * flip - (scoot ? q[3] * side : 0), fz = q[3] * flip + (scoot ? q[2] * side : 0), fl = Math.hypot(fx, fz) || 1;
        parked.push(ox + x, H(x, z), oz + z, fx / fl, fz / fl, type, hash(i + k * 17, side) % 65536);
      }
    }
  }
  const value = { pts: new Float32Array(pts), lanes: new Float64Array(lanes.flat()), walks: new Float64Array(walks.flat()), parked: new Float32Array(parked), stalls: new Float32Array(stalls), folk: new Float32Array(folk) };
  return { value, transfer: Object.values(value).map((a) => a.buffer) };
}
