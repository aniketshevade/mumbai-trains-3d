#!/usr/bin/env node
/* Heights of the road bridges for the 3D city: data/bridges.json (shared with the live map, left as it is) -> data/3d/bridges.json.
   There a deck may start in the air: where it must clear a railway close to its end, or where two decks that join stand at
   different heights. Here an end that would hang gets a raised approach along the road it continues in, up to the next cross
   street, and all decks together get one profile: free ends on the ground, joined ends equal, nowhere steeper than GRADE
   (STEEP where a train would not fit under otherwise).
   Each road bridge gains a field: heights in cm, evenly spaced along it (read by resample() in city3d/layers/rail.deck.js).
     raw/city/venv/bin/python scripts/build_3d_roads.py data/bridges.json raw/roads_plain/data/3d/roads      (only when the road data changes)
     node scripts/build_3d_bridges.mjs      then build_3d_roads.py (which roads are bridges) and build_3d_routes.py
     node scripts/build_3d_bridges.mjs piers      last: pillars that would stand in a lane move aside, field 8 { number of the pillar: offsets } */
import { readFile, writeFile } from 'node:fs/promises';
import { gunzipSync } from 'node:zlib';
const ROOT = new URL('..', import.meta.url).href;
globalThis.fetch = async (u) => { try { return new Response(await readFile(new URL(u))); } catch { return new Response(null, { status: 404 }); } };
const geo = await import(`${ROOT}city3d/geo.js`), { resample, SLAB, onSeaLink, SEALINK } = await import(`${ROOT}city3d/layers/rail.deck.js`), { roadsOf, carriageways } = await import(`${ROOT}city3d/layers/roads.data.js`);
const GRADE = .08, STEEP = .13, FREE = 5, TRAIN = 5.7, STEP = 8, dist = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1]);
if (process.argv[2] === 'piers') { await piers(); process.exit(); }
const all = JSON.parse(await readFile(new URL('data/bridges.json', ROOT))).filter((b) => b[0] || new Set(geo.decode(b[3], 1e5).map(String)).size > 1);   // a few have no length
const inside = ([x, y]) => x > 72.72 && x < 73.25 && y > 18.8 && y < 19.5;
const decks = all.map((b, i) => ({ i, b, line: geo.decode(b[3], 1e5), cross: b[4] || [], joined: b[6] || 0 })).filter((d) => !d.b[0] && inside(d.line[0]));
const PLAIN = new URL('raw/roads_plain/', ROOT).href;       // the roads with the bridges alone, so that a second run gives the same
const xz = (p) => geo.toLocal(...p);
function encode(line) {                                       // as build_bus.py encode()
  let out = '', px = 0, py = 0; const put = (v) => { v = v < 0 ? ~(v << 1) : v << 1; while (v >= 32) { out += String.fromCharCode((32 | (v & 31)) + 63); v >>= 5; } out += String.fromCharCode(v + 63); };
  for (const [lon, lat] of line) { const y = Math.round(lat * 1e5), x = Math.round(lon * 1e5); put(y - py); put(x - px); py = y; px = x; } return out;
}
if (encode(decks[0].line) !== decks[0].b[3]) throw new Error('encode() does not give back what decode() read');

/* ---------- the ground roads near a point ---------- */
const real = decks.map((d) => d.line.map(xz));                // the flag also falls on some roads beside a bridge: ask the bridges
const onReal = ([x, z]) => real.some((q) => q.some((b, k) => { if (!k) return false; const a = q[k - 1]; if (Math.min(a[0], b[0]) > x + 3 || Math.max(a[0], b[0]) < x - 3 || Math.min(a[1], b[1]) > z + 3 || Math.max(a[1], b[1]) < z - 3) return false; const v = unit(a, b), t = Math.max(0, Math.min(dist(a, b), (x - a[0]) * v[0] + (z - a[1]) * v[1])); return Math.hypot(x - a[0] - v[0] * t, z - a[1] - v[1] * t) < 3; }));
const mid = (q) => { const k = (q.length - 1) >> 1; return [(q[k][0] + q[k + 1][0]) / 2, (q[k][1] + q[k + 1][1]) / 2]; };
const tile = (v, m) => Math.floor((v / geo.WORLD + m) * 16384);
async function around(x, z, r) {
  const out = []; for (let a = tile(x - r, geo.MX0); a <= tile(x + r, geo.MX0); a++) for (let b = tile(z - r, geo.MY0); b <= tile(z + r, geo.MY0); b++) {
    const [ox, oz] = geo.cellOrigin(14, a, b);
    for (const p of (await roadsOf(PLAIN, a, b)).pieces) { if (p.flags & 8 || p.cls > 9 || p.pts.length < 4) continue; const q = []; for (let k = 0; k < p.pts.length; k += 2) q.push([ox + p.pts[k], oz + p.pts[k + 1]]); out.push({ q, flag: !!(p.flags & 4), br: !!(p.flags & 4) && onReal(mid(q)), cls: p.cls, w: 2 * p.hw }); }
  } return out;
}
const unit = (a, b) => { const l = dist(a, b) || 1; return [(b[0] - a[0]) / l, (b[1] - a[1]) / l]; };
/* the road going on from `at` in direction `u`, for up to `need` metres; ends before a street that crosses it */
async function approach(at, u, need, reach = 5, major = 6) {   // reach: metres to look for the road; major: streets of this class and bigger stop it
  const roads = await around(at[0], at[1], need + 60); let best = null;
  for (const e of roads) for (let k = 0; !e.br && k + 1 < e.q.length; k++) {
    const a = e.q[k], b = e.q[k + 1], v = unit(a, b), L = dist(a, b), t = Math.max(0, Math.min(L, (at[0] - a[0]) * v[0] + (at[1] - a[1]) * v[1])), d = Math.hypot(at[0] - a[0] - v[0] * t, at[1] - a[1] - v[1] * t), c = v[0] * u[0] + v[1] * u[1];
    if (d > reach || Math.abs(c) < .85) continue; const ahead = c > 0 ? dist(e.q[e.q.length - 1], at) : dist(e.q[0], at); if (ahead < 1) continue;
    const s = d + (Math.abs(c) < .95 ? 2 : 0); if (!best || s < best.s) best = { s, e, k, fwd: c > 0 };
  }
  if (!best) return { pts: [], stop: 'no road' };
  const pts = []; let s = 0, last = at, { e, fwd } = best, from = fwd ? best.k + 1 : best.k; const seen = new Set();
  for (;;) {
    seen.add(e); const q = fwd ? e.q.slice(from) : e.q.slice(0, from + 1).reverse();
    for (const p of q) { const l = dist(last, p); if (l < .5) continue; if (s + l >= need) { const f = (need - s) / l; pts.push([last[0] + (p[0] - last[0]) * f, last[1] + (p[1] - last[1]) * f]); return { pts, stop: '' }; } pts.push(p); s += l; last = p; }
    const w = pts.length > 1 ? unit(pts[pts.length - 2], last) : u; let next = null, nc = .8, cross = false, bridge = false;
    for (const f of roads) { if (seen.has(f)) continue; for (const k of [0, 1]) { const n = f.q.length, a = k ? f.q[n - 1] : f.q[0]; if (dist(a, last) > .6) continue; const v = unit(a, k ? f.q[n - 2] : f.q[1]), c = v[0] * w[0] + v[1] * w[1]; if (Math.abs(c) < .7 && f.cls <= major) cross = true; if (c > nc) { nc = c; next = { e: f, fwd: !k }; } } }
    if (next && next.e.br) bridge = true;
    if (cross || bridge || !next) return { pts, stop: cross ? 'cross street' : bridge ? 'bridge' : 'road ends' };
    e = next.e; fwd = next.fwd; from = fwd ? 0 : e.q.length - 1;
  }
}

/* ---------- streets that pass under a deck ---------- */
/* The source marks a bridge from its abutment on, where the road is up already; the ramp to it is plain road there. */
const UNDER = 5;
async function streets(d) {
  const P = resample(d.line, 1).pts.map((p) => [...xz(p.at), p.s]), X = P.map((p) => p[0]), Z = P.map((p) => p[1]), x0 = Math.min(...X), x1 = Math.max(...X), z0 = Math.min(...Z), z1 = Math.max(...Z), on = new Set(), ground = [], out = [];
  for (const e of await around((x0 + x1) / 2, (z0 + z1) / 2, Math.max(x1 - x0, z1 - z0) / 2 + 10)) if (e.flag) for (const p of [e.q[0], e.q[e.q.length - 1]]) on.add(p.map((v) => Math.round(v * 2)).join()); else if (e.cls <= 7) ground.push(e.q);
  for (const q of ground) for (let k = 1; k < q.length; k++) {
    const a = q[k - 1], c = q[k], dx = c[0] - a[0], dz = c[1] - a[1]; if (Math.max(a[0], c[0]) < x0 || Math.min(a[0], c[0]) > x1 || Math.max(a[1], c[1]) < z0 || Math.min(a[1], c[1]) > z1) continue;
    for (let j = 1; j < P.length; j++) {
      const e = P[j - 1], f = P[j], ex = f[0] - e[0], ez = f[1] - e[1], D = dx * ez - dz * ex; if (Math.abs(D) < .4 * Math.hypot(dx, dz) * Math.hypot(ex, ez)) continue;
      const t = ((e[0] - a[0]) * ez - (e[1] - a[1]) * ex) / D, u = ((e[0] - a[0]) * dz - (e[1] - a[1]) * dx) / D; if (t < 0 || t > 1 || u < 0 || u >= 1) continue;
      const x = a[0] + dx * t, z = a[1] + dz * t, end = [q[0], q[q.length - 1]].find((w) => dist(w, [x, z]) < 4);
      if (!end || on.has(end.map((v) => Math.round(v * 2)).join()) === false && ground.some((o) => o !== q && [o[0], o[o.length - 1]].some((w) => dist(w, end) < .6))) out.push(e[2] + (f[2] - e[2]) * u);   // goes on beyond the deck, and is not a junction with it
    }
  }
  return out;
}
const raised = (d, p) => d.under.reduce((h, s) => Math.max(h, UNDER - GRADE * Math.max(0, Math.abs(p.s - s) - 5)), p.h);

/* ---------- raised approaches ---------- */
const count = { hanging: 0, full: 0, short: {} }, tight = []; let added = 0;
for (const d of decks) d.under = await streets(d);
for (const d of decks) for (const end of [1, 0]) {
  if (d.joined & (end ? 2 : 1)) continue;
  const r = resample(d.line, d.b[2], d.cross, SLAB[0], STEP, d.joined), tip = r.pts[end ? r.pts.length - 1 : 0], h = raised(d, tip); if (h < .3) continue; if (tip.h < .3) count.street = (count.street || 0) + 1;
  count.hanging++; const n = d.line.length, at = xz(d.line[end ? n - 1 : 0]), u = unit(xz(d.line[end ? n - 2 : 1]), at), near = Math.min(...d.cross.map((c) => end ? r.L - c : c));
  let a = await approach(at, u, h / GRADE + 4); const long = (a) => a.pts.reduce((s, p, k) => s + dist(k ? a.pts[k - 1] : at, p), 0);
  if (a.stop && (long(a) + near) * GRADE < FREE + .5) for (const [reach, major] of [[12, 6], [12, 4], [12, 2]]) { const b = await approach(at, u, h / GRADE + 4, reach, major); if (long(b) > long(a) + 1) a = b; if (!a.stop || (long(a) + near) * GRADE >= FREE + .5) break; }   // a train must fit under: pass smaller streets
  if (a.stop) count.short[a.stop] = (count.short[a.stop] || 0) + 1; else count.full++;
  if (a.stop === 'bridge' && long(a) * GRADE < h - .5 && a.pts.length) d.joined |= end ? 2 : 1;   // it goes on as another bridge
  else if (a.stop && near < 1e9 && (long(a) + near) * STEEP < TRAIN) tight.push({ d, end, up: TRAIN - (long(a) + near) * STEEP });
  if (!a.pts.length) d.lone = (d.lone || 0) + (d.b[1] < 4 ? 1 : 0);
  if (!a.pts.length) continue; const more = a.pts.map((p) => geo.toLonLat(...p)), len = resample([d.line[end ? n - 1 : 0], ...more], 1).L; added += len;
  if (end) d.line = [...d.line, ...more]; else { d.line = [...more.reverse(), ...d.line]; d.cross = d.cross.map((c) => Math.round(c + len)); d.under = d.under.map((c) => c + len); }
}

/* A big street right beside a railway leaves no room for the ramp: there the junction itself is raised, and each street that
   meets there gets a short ramp of its own, a new bridge joined to the first. */
const corners = new Map(); let legs = 0;
for (const { d, end, up } of tight) { const at = xz(d.line[end ? d.line.length - 1 : 0]), k = at.map((v) => Math.round(v / 2)).join(), c = corners.get(k) || corners.set(k, { at, up: 0, from: [] }).get(k); c.up = Math.max(c.up, up); c.from.push({ d, end, u: unit(at, xz(d.line[end ? d.line.length - 2 : 1])) }); }
const onLine = (d, q) => d.line.map(xz).some((b, k, l) => { if (!k) return false; const a = l[k - 1], v = unit(a, b), t = Math.max(0, Math.min(dist(a, b), (q[0] - a[0]) * v[0] + (q[1] - a[1]) * v[1])); return Math.hypot(q[0] - a[0] - v[0] * t, q[1] - a[1] - v[1] * t) < 4; });
const own = decks.length, spots = [...corners.values()]; for (const c of spots) c.mates = spots.filter((o) => o !== c && dist(o.at, c.at) < 20);   // the two carriageways of one road meet the street a few metres apart
for (const c of spots) c.top = Math.max(c.up, ...c.mates.map((o) => o.up));
for (const c of spots) {
  const { at, from, top: up, mates } = c;
  if (decks.slice(0, own).some((d) => !mates.some((m) => m.from.some((f) => f.d === d)) && !from.some((f) => f.d === d) && Math.abs(xz(d.line[0])[0] - at[0]) < 9000 && onLine(d, at))) { for (const f of from) f.d.joined |= f.end ? 2 : 1; continue; }   // on the ramp of the bridge beside it: joined to that
  const arms = (await around(at[0], at[1], 60)).filter((e) => !e.br && e.cls <= 7).flatMap((e) => [[e.q[0], e.q[1]], [e.q[e.q.length - 1], e.q[e.q.length - 2]]].filter(([a]) => dist(a, at) < 1.5).map(([a, b]) => ({ e, u: unit(a, b) }))).filter((a) => !from.some((f) => f.u[0] * a.u[0] + f.u[1] * a.u[1] > .9)), made = [];
  for (const { e, u } of arms) { const m = mates.find((o) => { const v = unit(at, o.at); return v[0] * u[0] + v[1] * u[1] > .9; }); if (m) { made.push([e, m.done ? null : [m.at]]); continue; } const a = await approach(at, u, up / GRADE + 3, 2, 0); if (a.pts.length) made.push([e, a.pts]); }
  if (process.env.V) console.log('raised junction', geo.toLonLat(...at).reverse().map((v) => v.toFixed(5)).join(), 'by', up.toFixed(1), 'm for', from.map((f) => f.d.i).join(), '; arms', made.map(([e, p]) => `cls${e.cls} w${e.w.toFixed(1)} ${(p || []).reduce((s, q, k) => s + dist(k ? p[k - 1] : at, q), 0) | 0} m`).join(', '));
  if (made.length !== arms.length || !made.length) continue;
  for (const f of from) { f.d.joined |= f.end ? 2 : 1; f.d.foot = { [f.end ? 2 : 1]: up }; }
  c.done = true;
  for (const [e, pts] of made) { if (!pts) continue; const flat = pts.length === 1 && mates.some((m) => m.at === pts[0]), j = flat ? 3 : 1, line = [at, ...pts].map((p) => geo.toLonLat(...p)), b = [0, +Math.max(3.5, e.w).toFixed(1), +up.toFixed(1), '', [], from[0].d.b[5], j]; decks.push({ i: all.length, b, line, cross: [], joined: j, under: [], up, flat }); all.push(b); legs++; }
}

/* ---------- one profile for everything ---------- */
const key = [], edges = [], node = (h) => { edges.push([]); return key.push(h) - 1; }, link = (a, b, l) => { edges[a].push([b, l]); edges[b].push([a, l]); };
for (const d of decks) {
  d.line = geo.decode(encode(d.line), 1e5); const r = resample(d.line, d.b[2], d.cross, SLAB[0], STEP, d.joined); d.L = r.L;
  d.at = r.pts.map((p) => xz(p.at)); d.first = key.length; r.pts.forEach((p, k) => { const e = k === 0 ? 1 : k === r.pts.length - 1 ? 2 : 0; node(e && !(d.joined & e) ? 0 : d.up ? Math.max(0, d.up - (d.flat ? 0 : GRADE * p.s)) : raised(d, p)); if (k) link(d.first + k - 1, d.first + k, r.L / (r.pts.length - 1)); });
}
let ties = 0, loose = 0;
for (const d of decks) for (const e of [1, 2]) if (d.joined & e) {
  const k = e === 1 ? 0 : d.at.length - 1, p = d.at[k]; let hit = false;
  for (const o of decks) { if (o === d) continue; for (let j = 1; j < o.at.length; j++) { const a = o.at[j - 1], b = o.at[j]; if (Math.abs(a[0] - p[0]) > 20 || Math.abs(a[1] - p[1]) > 20) continue; const v = unit(a, b), L = dist(a, b), t = Math.max(0, Math.min(L, (p[0] - a[0]) * v[0] + (p[1] - a[1]) * v[1])); if (Math.hypot(p[0] - a[0] - v[0] * t, p[1] - a[1] - v[1] * t) > 4) continue; hit = true; key[d.first + k] = Math.max(key[d.first + k], key[o.first + j - 1] + (key[o.first + j] - key[o.first + j - 1]) * t / (L || 1)); link(d.first + k, o.first + j - 1, t); link(d.first + k, o.first + j, L - t); } }
  if (hit) { const n = d.at.length, s = e === 1 ? 1 : -1; for (let m = 1; m < n - (d.joined === 3 ? 0 : 1); m++) key[d.first + k + s * m] = Math.max(key[d.first + k + s * m], key[d.first + k] - GRADE * d.L / (n - 1) * m); }   // it leaves from the height of the other and goes down from there
  if (hit) ties++; else { loose++; key[d.first + k] = 0; }
}
/* where two decks part or meet they lie on one another for a while: one height until a car in the lane of one is clear of the other, or the wall of one stands in the lane of the other */
let forks = 0;
for (const d of decks) for (const e of [1, 2]) if (d.joined & e) {
  const n = d.at.length, seq = d.at.map((_, k) => e === 1 ? k : n - 1 - k), hw = d.b[1] / 2 + .5;
  for (const o of decks) { if (o === d) continue; let on = 0;
    for (const k of seq) {
      const p = d.at[k], u = unit(d.at[Math.max(0, k - 1)], d.at[Math.min(n - 1, k + 1)]); let hit = false;
      for (let j = 1; j < o.at.length && !hit; j++) { const a = o.at[j - 1], b = o.at[j]; if (Math.abs(a[0] - p[0]) > 25 || Math.abs(a[1] - p[1]) > 25) continue; const v = unit(a, b), L = dist(a, b), t = Math.max(0, Math.min(L, (p[0] - a[0]) * v[0] + (p[1] - a[1]) * v[1])), off = Math.hypot(p[0] - a[0] - v[0] * t, p[1] - a[1] - v[1] * t); if (off > Math.max(hw, o.b[1] / 2 + .5) + 1.4 || Math.abs(u[0] * v[0] + u[1] * v[1]) < .7 || !on && off > 6) continue; hit = true; const h = key[o.first + j - 1] + (key[o.first + j] - key[o.first + j - 1]) * t / (L || 1); if (h > key[d.first + k]) key[d.first + k] = h; link(d.first + k, o.first + j - 1, t); link(d.first + k, o.first + j, L - t); }
      if (!hit) break; on++;
    }
    if (on > 1) forks++;
    for (let m = on; on && m < n; m++) key[d.first + seq[m]] = Math.max(key[d.first + seq[m]], key[d.first + seq[m - 1]] - GRADE * d.L / (n - 1));   // and from there it goes down, not at once
    for (const x of [1, 2]) if (!(d.joined & x)) key[d.first + (x === 1 ? 0 : n - 1)] = 0;
  }
}
/* as steep as a train needs; a narrow bridge that meets no road at either end is for people on foot */
for (const d of decks) d.k = d.lone === 2 ? .3 : Math.max(GRADE, Math.min(STEEP, ...[Math.max(0, ...d.cross.flatMap((c) => [[c, 1], [d.L - c, 2]].filter(([, e]) => !(d.joined & e) || d.foot?.[e]).map(([s, e]) => (6.6 - (d.foot?.[e] || 0)) / Math.max(1, s))))]));
for (const d of decks) if (d.joined === 1 || d.joined === 2) d.k = Math.max(d.k, Math.min(STEEP, key[d.first + (d.joined === 1 ? 0 : d.at.length - 1)] / d.L));   // a short link must not pull the bridge down that it leaves
const of = (i) => { let lo = 0, hi = decks.length - 1; while (lo < hi) { const m = (lo + hi + 1) >> 1; if (decks[m].first <= i) lo = m; else hi = m - 1; } return decks[lo].k; };
const want = key.slice(), heap = want.map((h, i) => [h, i]).sort((a, b) => a[0] - b[0]);   // lowest first: what one point can be, its neighbours follow
const push = (it) => { let lo = 0, hi = heap.length; while (lo < hi) { const m = (lo + hi) >> 1; if (heap[m][0] < it[0]) lo = m + 1; else hi = m; } heap.splice(lo, 0, it); };
while (heap.length) { const [h, i] = heap.shift(); if (h > key[i] + 1e-9) continue; const g = of(i); for (const [j, l] of edges[i]) if (key[j] > h + g * l + 1e-6) { key[j] = h + g * l; push([key[j], j]); } }

/* ---------- out ---------- */
let shut = 0, met = 0, low = 0, over = 0, worst = 9; const lows = [];
for (const d of decks) {
  const H = d.at.map((_, k) => key[d.first + k]); for (const c of d.under) { met++; if (H[Math.round(Math.max(0, Math.min(1, c / d.L)) * (H.length - 1))] < 3.8) shut++; } for (const c of d.cross) { const f = Math.max(0, Math.min(H.length - 1, c / d.L * (H.length - 1))), k = Math.min(H.length - 2, Math.floor(f)), h = H[k] + (H[k + 1] - H[k]) * (f - k); over++; worst = Math.min(worst, h); if (h < 6.2) { low++; lows.push(d.i); } }
  const b = all[d.i]; all[d.i] = [b[0], b[1], Math.max(b[2], +Math.max(...H).toFixed(1)), encode(d.line), d.cross, b[5], d.joined, H.map((h) => Math.round(h * 100))];
}
await writeFile(new URL('data/3d/bridges.json', ROOT), JSON.stringify(all));
console.log(`road bridges ${decks.length}; ends in the air ${count.hanging}: raised approach in full ${count.full}, shorter ${JSON.stringify(count.short)}, ${(added / 1000).toFixed(1)} km added; joined ends ${ties}, joined to nothing ${loose}, sharing their deck for a while ${forks}; streets under a deck ${met}, of them still with less than 3.8 m ${shut}; ends raised for one ${count.street}`);
console.log(`tight ends beside a railway ${corners.size}, ramps for the streets there ${legs}; places over a railway ${over}, deck lower than 6.2 m at ${low} on ${new Set(lows).size} bridges, lowest ${worst.toFixed(1)}`);

/* ---------- pillars, as bridge() in city3d/layers/rail.worker.js stands them ---------- */
async function piers() {
  const file = new URL('data/3d/bridges.json', ROOT), all = JSON.parse(await readFile(file)); let n = 0, moved = 0, gone = 0;
  const cells = new Map();                                    // the other road decks, by 50 m
  all.forEach((b, i) => { if (b[0] || !b[7]) return; const P = resample(geo.decode(b[3], 1e5), b[2], b[4], SLAB[0], 8, b[6], b[7]).pts.map((p) => [...geo.toLocal(...p.at), p.h]); P.forEach((q, k) => { if (!k) return; const c = `${Math.floor(q[0] / 50)}_${Math.floor(q[1] / 50)}`; if (!cells.has(c)) cells.set(c, []); cells.get(c).push([P[k - 1], q, b[1] / 2 + .5, i]); }); });
  const deckAt = (x, z, r, h, me) => { for (const i of [-1, 0, 1]) for (const j of [-1, 0, 1]) for (const [a, c, hw, id] of cells.get(`${Math.floor(x / 50) + i}_${Math.floor(z / 50) + j}`) || []) { if (id === me) continue; const l = dist(a, c) || 1, t = Math.max(0, Math.min(1, ((x - a[0]) * (c[0] - a[0]) + (z - a[1]) * (c[1] - a[1])) / l / l)), y = a[2] + (c[2] - a[2]) * t; if (y > .05 && y < h - 1.5 && Math.hypot(x - a[0] - (c[0] - a[0]) * t, z - a[1] - (c[1] - a[1]) * t) < hw + r) return true; } return false; };
  const t14 = (v, m) => Math.floor((v / geo.WORLD + m) * 16384);
  for (const [me, b] of all.entries()) {
    const line = geo.decode(b[3], 1e5), [kind, w, peak] = b; b.length = 8; b[7] ||= null;
    if (peak <= .3 || line[0][0] < 72.72 || line[0][0] > 73.25 || line[0][1] < 18.8 || line[0][1] > 19.5) continue;
    const r = resample(line, peak, b[4] || [], SLAB[kind], 8, b[6], b[7]), P = r.pts, sea = !kind && onSeaLink(line), m = P[P.length >> 1].at; if (sea || r.L > 7000 && m[0] > 72.85 && m[0] < 73.03 && m[1] > 18.94 && m[1] < 19.01) continue;
    const hw = kind ? w / 2 : w / 2 + .5, R = Math.min(.95, hw * .28), posts = {};
    for (let i = 1; i < P.length - 1; i++) {
      const k = Math.floor(P[i + 1].s / 32); if (P[i].h <= 3 || Math.floor(P[i].s / 32) === k) continue; n++;
      const [x, z] = geo.toLocal(...P[i].at), a = geo.toLocal(...P[i - 1].at), c = geo.toLocal(...P[i + 1].at), l = Math.hypot(c[0] - a[0], c[1] - a[1]) || 1, nx = -(c[1] - a[1]) / l, nz = (c[0] - a[0]) / l;
      const tx = t14(x, geo.MX0), ty = t14(z, geo.MY0), [ox, oz] = geo.cellOrigin(14, tx, ty), tiles = await Promise.all([-1, 0, 1].flatMap((i) => [-1, 0, 1].map(async (j) => ({ t: await roadsOf(ROOT, tx + i, ty + j), dx: i * geo.TILE, dz: j * geo.TILE }))));
      const on = carriageways(tiles), free = (cols) => !cols.some((o) => on(x + nx * o - ox, z + nz * o - oz, R + .4, null, 30) || deckAt(x + nx * o, z + nz * o, R, P[i].h, me)), usual = hw > 6 ? [hw * .45, -hw * .45] : [0]; if (free(usual)) continue;
      // under the deck, off the middle if need be; or else two on the kerbs under one beam
      const near = (d, most) => { for (let o = hw > 6 ? 1.5 : .5; o <= most; o += .5) if (free([o * d])) return o * d; };
      const l1 = near(1, hw + 12), r1 = near(-1, hw + 12), inner = [l1, r1].filter((o) => o && Math.abs(o) < hw * .6), pick = inner.length ? inner : l1 && r1 ? [l1, r1] : []; posts[k] = pick.map((o) => +o.toFixed(2)); pick.length ? moved++ : gone++;
    }
    if (Object.keys(posts).length) b[8] = posts;
  }
  await writeFile(file, JSON.stringify(all)); console.log(`pillars ${n}, moved out of a lane ${moved}, left out ${gone}`);
  /* metro lines, their stations and footbridges, the same way: data/3d/posts.json { metro: { line: { point: offsets } }, stations: ..., fobs: { number: [piers left out] },
     walls: { number: { piece: [[from, to], ...] } } }: the parts (0..1) of a wall beside the tracks that stay, where a street goes through it */
  const rail = JSON.parse(gunzipSync(await readFile(new URL('data/3d/rail/rail.json.gz', ROOT)))), pts = (a) => a.reduce((o, v, i) => (i % 2 ? o : [...o, [v / 10, a[i + 1] / 10]]), []), posts = { metro: {}, stations: {}, fobs: {}, walls: {} }; n = moved = gone = 0;
  const lanes = async (x, z, foot = 30) => { const tx = t14(x, geo.MX0), ty = t14(z, geo.MY0), [ox, oz] = geo.cellOrigin(14, tx, ty), on = carriageways(await Promise.all([-1, 0, 1].flatMap((i) => [-1, 0, 1].map(async (j) => ({ t: await roadsOf(ROOT, tx + i, ty + j), dx: i * geo.TILE, dz: j * geo.TILE }))))); return (X, Z, r) => on(X - ox, Z - oz, r, null, foot); };
  const aside = async (c, i, R, h, under) => {                 // offsets for the pillar at point i of a line, or nothing if it is well where it is
    n++; const [x, z] = c[i], a = c[Math.max(0, i - 1)], b = c[Math.min(c.length - 1, i + 1)], l = dist(a, b) || 1, nx = -(b[1] - a[1]) / l, nz = (b[0] - a[0]) / l, on = await lanes(x, z);
    const free = (o) => !on(x + nx * o, z + nz * o, R + .4) && !deckAt(x + nx * o, z + nz * o, R, h, -1); if (free(0)) return null;
    const near = (d) => { for (let o = .5; o <= under + 10; o += .5) if (free(o * d)) return o * d; }, p = near(1), q = near(-1), one = [p, q].filter((o) => o && Math.abs(o) <= under).sort((u, v) => Math.abs(u) - Math.abs(v)).slice(0, 1), pick = one.length ? one : p && q ? [p, q] : []; pick.length ? moved++ : gone++; return pick;
  };
  for (const [k, m] of rail.metro.entries()) { const c = pts(m.c), mono = m.id === 'MONO'; let s = 0; for (let i = 1; i < c.length; i++) { const L = dist(c[i], c[i - 1]); if (Math.floor(s / 28) !== Math.floor((s + L) / 28)) { const o = await aside(c, i - 1, mono ? .55 : .95, m.y, m.s[i - 1] / 20 + (mono ? .3 : 1)); if (o) (posts.metro[k] ||= {})[i] = o; } s += L; } }
  for (const [k, m] of rail.mstations.entries()) { const c = pts(m.c); for (let i = 1; i < c.length; i += 2) { const o = await aside(c, i, 1, m.y - 6.2, m.sep / 2 + (m.id === 'MONO' ? 4 : 6.5)); if (o) (posts.stations[k] ||= {})[i] = o; } }
  for (const [k, f] of rail.fobs.entries()) if (!f.steps) for (const [i, [x, z]] of pts(f.piers).entries()) { n++; if ((await lanes(x, z))(x, z, .6)) { (posts.fobs[k] ||= []).push(i); gone++; } }
  let cut = 0; for (const [k, w] of rail.walls.entries()) { const c = pts(w); for (let i = 1; i < c.length; i++) {
    const L = dist(c[i - 1], c[i]), N = Math.max(1, Math.ceil(L / .5)), keep = []; let from = -1, on = null, was = null;
    for (let j = 0; j < N; j++) { const t = (j + .5) / N, x = c[i - 1][0] + (c[i][0] - c[i - 1][0]) * t, z = c[i - 1][1] + (c[i][1] - c[i - 1][1]) * t, key = `${t14(x, geo.MX0)}_${t14(z, geo.MY0)}`; if (key !== was) { on = await lanes(x, z, .01); was = key; }
      if (on(x, z, -.5)) { if (from >= 0) keep.push([+(from / N).toFixed(4), +(j / N).toFixed(4)]); from = -1; } else if (from < 0) from = j; }
    if (from !== 0) { if (from > 0) keep.push([+(from / N).toFixed(4), 1]); } else if (!keep.length) continue; else keep.push([0, 1]);
    (posts.walls[k] ||= {})[i] = keep; cut += L * (1 - keep.reduce((s, q) => s + q[1] - q[0], 0)); } }
  await writeFile(new URL('data/3d/posts.json', ROOT), JSON.stringify(posts)); console.log(`metro, station and footbridge pillars ${n}, moved out of a lane ${moved}, left out ${gone}; walls beside the tracks opened for streets: ${cut | 0} m`);
}
