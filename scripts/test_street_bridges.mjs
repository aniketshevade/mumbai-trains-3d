#!/usr/bin/env node
/* Road bridges of the 3D city (data/3d/bridges.json, scripts/build_3d_bridges.mjs): one must be able to drive onto, over and
   off each of them, so every end stands on the ground or on another deck, no slope is too steep and no deck has a step; a car
   then really drives over a sample of them, from the road before to the road after.
     node scripts/test_street_bridges.mjs [v] */
import { readFile } from 'node:fs/promises';
const ROOT = new URL('..', import.meta.url).href;
globalThis.fetch = async (u) => { try { return new Response(await readFile(new URL(u))); } catch { return new Response(null, { status: 404 }); } };
const geo = await import(`${ROOT}city3d/geo.js`), { resample, SLAB } = await import(`${ROOT}city3d/layers/rail.deck.js`), { makeWorld } = await import(`${ROOT}city3d/street.world.js`), { roadsOf } = await import(`${ROOT}city3d/layers/roads.data.js`), { makeDrive } = await import(`${ROOT}city3d/game/road.drive.js`);
const asset = (p) => new URL(p, ROOT).href, t0 = performance.now(), failures = [], check = (ok, what) => { if (!ok) failures.push(what); }; await geo.loadHeight(asset); const G = geo.groundHeight;

/* 1. the heights */
const decks = JSON.parse(await readFile(new URL('data/3d/bridges.json', ROOT))).map(([kind, w, peak, enc, cross, , joined, heights], i) => {
  if (kind || !heights) return null; const r = resample(geo.decode(enc, 1e5), peak, cross, SLAB[0], 8, joined, heights); return { i, w, cross, p: r.pts.map((q) => [...geo.toLocal(...q.at), q.h]), step: r.L / (r.pts.length - 1) };
}).filter(Boolean);
const beside = (x, z, me) => decks.flatMap((d) => (d === me ? [] : d.p.slice(1).flatMap((c, j) => { const a = d.p[j]; if (Math.abs(a[0] - x) > 20 || Math.abs(a[1] - z) > 20) return []; const dx = c[0] - a[0], dz = c[1] - a[1], t = Math.max(0, Math.min(1, ((x - a[0]) * dx + (z - a[1]) * dz) / (dx * dx + dz * dz || 1))); return Math.hypot(x - a[0] - dx * t, z - a[1] - dz * t) < 5 ? [a[2] + (c[2] - a[2]) * t] : []; })));
let air = 0, steep = 0;                                      // narrower than 4 m: for people on foot, may be steeper
for (const d of decks) {
  for (const q of [d.p[0], d.p[d.p.length - 1]]) if (q[2] > .3 && !beside(q[0], q[1], d).some((h) => Math.abs(h - q[2]) < .5)) { air++; check(false, `bridge ${d.i} ends ${q[2].toFixed(1)} m up at ${geo.toLonLat(q[0], q[1]).reverse().map((v) => v.toFixed(5))}`); }
  for (let k = 1; k < d.p.length; k++) if (Math.abs(d.p[k][2] - d.p[k - 1][2]) > (d.w < 4 ? .31 : .135) * d.step) { steep++; check(false, `bridge ${d.i} climbs ${(Math.abs(d.p[k][2] - d.p[k - 1][2]) / d.step * 100).toFixed(0)}%`); }
}
// a train needs 6.2 m under a deck; two short bridges have no room for that and keep 5 m
let low = 0, least = 99; for (const d of decks) { const m = Math.min(...(d.cross || []).map((c) => { const f = Math.max(0, Math.min(d.p.length - 1.001, c / d.step)), k = Math.floor(f); return d.p[k][2] + (d.p[k + 1][2] - d.p[k][2]) * (f - k); })); if (m < 6.2) low++; least = Math.min(least, m); if (m < 4.9) check(false, `bridge ${d.i} is only ${m.toFixed(1)} m over a railway`); }
check(low <= 2, `${low} bridges lower than 6.2 m over a railway`); console.log(`over railways: ${low} bridges lower than 6.2 m, lowest ${least.toFixed(1)}`);
console.log(`heights: ${decks.length} road bridges, ${air} ends in the air, ${steep} places steeper than 13.5%`);

/* 2. a car on the bridges that rise over 4 m, along their middle, both ways */
const ctx = { geo, asset, groundHeight: G, layers: {}, pool: { run: async (u, fn, a) => { const r = await (await import(u.href))[fn](...a); return r && r.transfer ? r.value : r; } } }, W = await makeWorld(ctx);
const load = async (x, z) => { for (let i = 0; i < 4 && (await W.ensure(x, z, 60)) !== true; i++); };
const some = decks.filter((d) => d.p[0][2] < .3 && d.p[d.p.length - 1][2] < .3 && Math.max(...d.p.map((q) => q[2])) > 4 && d.p.length * d.step < 900 && d.p[0][0] > -9000 && d.p[0][0] < 15000), every = Math.max(1, some.length / 60); let ok = 0, tried = 0;
for (let n = 0; n < some.length; n += every) {
  const d = some[n | 0], q = tried & 1 ? d.p.slice().reverse() : d.p; tried++; await load(...q[0]);
  const S = makeDrive('sedan', { x0: -2.2, x1: 2.2, W: 1.75, xf: 1.3, xr: -1.3 }, { x: q[0][0], z: q[0][1], y: W.floor(q[0][0], q[0][1], G(q[0][0], q[0][1]) + .3), head: Math.atan2(q[1][0] - q[0][0], q[0][1] - q[1][1]) * 180 / Math.PI }, { floor: W.floor, hit: W.hit, wet: () => false });
  let i = 0, off = 0, end = false; for (let T = 0; T < 150 && !end; T += 1 / 30) {
    if (((T * 30) | 0) % 15 === 0) await load(S.x, S.z);
    while (i < q.length - 1 && Math.hypot(q[i][0] - S.x, q[i][1] - S.z) < 9) i++; end = Math.hypot(q[q.length - 1][0] - S.x, q[q.length - 1][1] - S.z) < 9;
    const e = ((Math.atan2(q[i][0] - S.x, S.z - q[i][1]) * 180 / Math.PI - S.head + 540) % 360) - 180; S.update(1 / 30, { f: S.v < (Math.abs(e) > 12 ? 5 : 11) ? 1 : 0, r: Math.max(-1, Math.min(1, e / 20)) });
    off = Math.max(off, d.p.reduce((m, p) => { const l = Math.hypot(p[0] - S.x, p[1] - S.z); return l < m[0] ? [l, Math.abs(S.y - G(S.x, S.z) - p[2])] : m; }, [99, 0])[1]);
  }
  if (end && off < 1.6) ok++; else if (process.argv[2]) console.log(`  bridge ${d.i} ${tried & 1 ? '' : 'back '}${end ? `left the deck by ${off.toFixed(1)} m` : `stopped by ${W.hit(S.x + Math.sin(S.head * Math.PI / 180) * 1.6, S.z - Math.cos(S.head * Math.PI / 180) * 1.6, .9, S.y).kind} at ${geo.toLonLat(S.x, S.z).reverse().map((v) => v.toFixed(5))}, ${(S.y - G(S.x, S.z)).toFixed(1)} m up`}`);
}
console.log(`drives: ${ok} of ${tried} bridges driven from end to end`); check(ok >= tried * .95, `only ${ok} of ${tried} bridges can be driven`);

/* 3. the way along Marine Drive: the Coastal Road's tunnel crosses under it and once took a piece of it along, which cut the road */
for (const [a, b] of [[[72.8209, 18.9472], [72.8165, 18.9525]], [[72.8165, 18.9525], [72.8209, 18.9472]]]) {
  const p = geo.toLocal(...a), q = geo.toLocal(...b), r = await W.route(...p, ...q) || []; let L = 0; for (let j = 1; j < r.length; j++) L += Math.hypot(r[j][0] - r[j - 1][0], r[j][1] - r[j - 1][1]); const d = Math.hypot(p[0] - q[0], p[1] - q[1]);
  console.log(`Marine Drive: ${L | 0} m by road for ${d | 0} m`); check(L > d * .9 && L < d * 1.7, `Marine Drive takes ${L | 0} m by road for ${d | 0} m`);
}

/* 4. a way round the block comes back 13 m from where it began, across the median: the line must keep the outbound leg until it is driven */
{
  const { follow } = await import('../city3d/game/path.js'), way = [[0, 0], [170, 0], [170, 13], [130, 13], [90, 13], [40, 13], [-100, 13]]; let far = 0, off = 0;
  for (let x = 0; x <= 165; x += 1) { off = Math.max(off, follow(way, x, 3)); if (way[1][1] === 0) far = x; }
  check(far === 165 && off < 4, `the way out was dropped at ${far} m of 165, ${off.toFixed(1)} m off`);
  for (let x = 170; x >= 0; x -= 1) follow(way, x, 13); check(way.length === 2, `the way back keeps ${way.length} points where 2 are left`);
  check(follow([[0, 0], [100, 0]], 20, 80) > 50, 'a player 80 m off the way counts as on it');
}
console.log(`${((performance.now() - t0) / 1000).toFixed(1)} s`);
if (failures.length) { console.error(`FAILED ${failures.length}:\n  ${failures.slice(0, 15).join('\n  ')}`); process.exit(1); }
console.log('street bridges: all passed');
