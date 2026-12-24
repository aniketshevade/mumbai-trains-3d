#!/usr/bin/env node
/* The street game's physical world (city3d/street.world*.js) on the real data, in plain node: floors, walls and roofs
   agree, real flyovers can be driven end to end without a step or a way off the side, routes follow roads.
     node scripts/test_street_world.mjs */
import { readFile } from 'node:fs/promises';
import assert from 'node:assert';

const ROOT = new URL('..', import.meta.url).href;
globalThis.fetch = async (u) => { try { return new Response(await readFile(new URL(u))); } catch { return new Response(null, { status: 404 }); } };
const geo = await import(`${ROOT}city3d/geo.js`), { makeWorld } = await import(`${ROOT}city3d/street.world.js`);
const { resample, onSeaLink, SLAB } = await import(`${ROOT}city3d/layers/rail.deck.js`);
const asset = (p) => new URL(p, ROOT).href;
await geo.loadHeight(asset);
const ctx = { geo, asset, groundHeight: geo.groundHeight, layers: {}, pool: { run: async (url, fn, args) => { const r = await (await import(url.href))[fn](...args); return r && r.transfer ? r.value : r; } } };
const world = await makeWorld(ctx), G = geo.groundHeight, t0 = performance.now();
const load = async (x, z, r = 30) => { for (let i = 0; i < 3 && (await world.ensure(x, z, r)) !== true; i++); assert(world.ensure(x, z, r) === true, `no tile at ${x | 0} ${z | 0}`); };
let seed = 7; const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
const json = async (p) => JSON.parse(await readFile(new URL(p, ROOT)));
const failures = [], check = (ok, what) => { if (!ok) failures.push(what); };

/* 1. anywhere in the region there is a finite floor; under a roof one is inside a wall, above it not */
const tiles = Object.keys((await json('data/city/index.json')).tiles);
let points = 0, roofs = 0, bad = 0, above = 0;
for (let n = 0; n < 50; n++) {
  const [tx, ty] = tiles[rnd() * tiles.length | 0].split('_').map(Number), [ox, oz] = geo.cellOrigin(14, tx, ty);
  await load(ox + geo.TILE / 2, oz + geo.TILE / 2, geo.TILE / 2 - 1);
  for (let k = 0; k < 400; k++) {
    const x = ox + rnd() * geo.TILE, z = oz + rnd() * geo.TILE, y = G(x, z) + rnd() * 30; points++;
    check(Number.isFinite(world.floor(x, z, y)) && world.floor(x, z, y) >= G(x, z) - .01, `floor at ${x | 0} ${z | 0}`);
    const top = world.roof(x, z); if (top === null) continue;
    roofs++;
    if (!(world.wall(x, z, .3, top - 1).d < 0)) bad++;
    if (world.wall(x, z, .3, top + .1).d < 0) above++;
    check(world.floor(x, z, top + .1) >= top - .01, `roof not stood on at ${x | 0} ${z | 0}`);
  }
}
check(roofs > 100 && bad === 0 && above <= roofs * .01, `roof and wall: ${roofs} roofs, ${bad} open below, ${above} solid above`);
console.log(`points ${points}, under roofs ${roofs}, open below ${bad}, solid above ${above}`);

/* 2. forty flyovers and bridges, end to end along the middle, at 60 km/h and 60 frames a second */
// the drawn centre line, as layers/rail.worker.js has it: every 8 m, a road's smoothed once, then walked in small steps
const drawn = (line, peak, cross, joined, heights) => {
  const P = resample(line, peak, cross, SLAB[0], 8, joined, heights).pts.map((p) => ({ at: p.at, h: p.h }));
  const S = P.map((p, i) => (!i || i === P.length - 1 ? p : { h: p.h, at: p.at.map((x, j) => x + (P[i - 1].at[j] + P[i + 1].at[j] - 2 * x) * .25) })).map((p) => ({ at: geo.toLocal(...p.at), h: p.h }));
  const out = [];
  for (let i = 1; i < S.length; i++) { const a = S[i - 1], b = S[i], n = Math.ceil(Math.hypot(b.at[0] - a.at[0], b.at[1] - a.at[1]) / .278) || 1; for (let k = 0; k < n; k++) out.push({ at: [a.at[0] + (b.at[0] - a.at[0]) * k / n, a.at[1] + (b.at[1] - a.at[1]) * k / n], h: a.h + (b.h - a.h) * k / n }); }
  return out;
};
const bridges = (await json('data/3d/bridges.json')).map((b) => {
  const [kind, , peak, enc, cross, , joined, heights] = b, line = geo.decode(enc, 1e5);
  if (kind || peak < 3 || joined || line[0][0] < 72.72 || line[0][0] > 73.25 || line[0][1] < 18.9 || line[0][1] > 19.3) return null;
  const pts = drawn(line, peak, cross || [], 0, heights), L = pts.length * .278;
  return L > 150 ? { pts, L, sea: onSeaLink(line) } : null;
}).filter(Boolean);
const some = [...bridges.filter((b) => b.sea).slice(0, 2), ...bridges.sort((a, b) => b.L - a.L).slice(0, 4)];
while (some.length < 40) { const b = bridges[rnd() * bridges.length | 0]; if (!some.includes(b) && b.L < 2000) some.push(b); }
let worst = 0, steps = 0, fell = 0, blocked = 0, tried = 0, held = 0, off = 0, walked = 0;
const where = [];
for (const b of some) {
  let y = null, was = null, slope = 0;
  for (let i = 0; i < b.pts.length; i++) {
    const [x, z] = b.pts[i].at;
    if (i % 100 === 0) await load(x, z, 60);
    const want = G(x, z) + b.pts[i].h, f = world.floor(x, z, y ?? want);
    walked += .278;
    if (was !== null) { const d = Math.abs(f - was - slope); if (Math.abs(f - was) < .08) slope = f - was; worst = Math.max(worst, d); if (d > .05) {   // a step is what the slope before does not explain; a ramp over falling ground may slope 1 in 4
         steps++; if (where.length < 8) where.push(`step ${d.toFixed(2)} at ${x | 0} ${z | 0} h ${b.pts[i].h.toFixed(1)}`); } }
    if (f < want - 2) { fell++; if (where.length < 16) where.push(`fell ${(want - f).toFixed(1)} at ${x | 0} ${z | 0}`); }
    y = was = f;
    if (i % 25 || b.pts[i].h < 1.5 || i < 20 || i > b.pts.length - 20) continue;
    if (world.hit(x, z, .9, f).d < .9) { blocked++; if (where.length < 24) where.push(`blocked ${world.hit(x, z, .9, f).kind} at ${x | 0} ${z | 0} h ${b.pts[i].h.toFixed(1)}`); continue; }
    // walk sideways until stopped: the floor must not drop away first
    const [nx, nz] = b.pts[i + 1].at, l = Math.hypot(nx - x, nz - z) || 1;
    for (const side of [1, -1]) {
      let px = x, pz = z, py = f; tried++;
      for (let k = 0; k < 150; k++) {
        px += -(nz - z) / l * side * .2; pz += (nx - x) / l * side * .2;
        if (world.hit(px, pz, .32, py).d < .3) { held++; break; }
        const g = world.floor(px, pz, py); if (py - g > .6) { off++; if (where.length < 32) where.push(`off the side at ${px | 0} ${pz | 0} from ${(py - G(px, pz)).toFixed(1)} m`); break; }
        py = g;
      }
    }
  }
}
console.log(`bridges ${some.length} (${(walked / 1000).toFixed(1)} km of ${bridges.length} candidates): worst step ${worst.toFixed(3)} m, steps over 5 cm ${steps}, fell ${fell}, blocked on the middle ${blocked}; sideways ${tried}: held ${held}, off ${off}`);
if (where.length) console.log('  ' + where.join('\n  '));
check(steps <= 4, `${steps} steps over 5 cm`); check(fell === 0, `fell through ${fell} times`); check(off <= tried * .01, `${off} of ${tried} off the side`); check(blocked <= tried * .03, `${blocked} blocked`);

/* 3. a hundred mixed queries at Dadar */
const [dx, dz] = geo.toLocal(72.8415, 19.0195); await load(dx, dz, 300);
const at = Array.from({ length: 2000 }, () => [dx + (rnd() - .5) * 400, dz + (rnd() - .5) * 400]);
const mixed = () => at.forEach(([x, z], i) => { const y = G(x, z) + .2; if (i % 4 === 0) world.floor(x, z, y); else if (i % 4 === 1) world.wall(x, z, .4, y); else if (i % 4 === 2) world.hit(x, z, .4, y); else world.road(x, z, 20); });
for (let i = 0; i < 4; i++) mixed();
let t = performance.now(); mixed(); const per100 = (performance.now() - t) / 20;
console.log(`100 mixed queries at Dadar: ${per100.toFixed(3)} ms`); check(per100 < .4, `queries slow: ${per100.toFixed(2)} ms per 100`);

/* 4. thirty routes on the island city, and two long ones */
const island = () => geo.toLocal(72.815 + rnd() * .045, 18.93 + rnd() * .11);
const onRoad = async () => { for (;;) { const [x, z] = island(); await load(x, z, 300); const r = world.road(x, z, 250); if (r) return [r.x, r.z]; } };
let ran = 0, ratio = 0, stray = 0, slow = 0, far5 = 0;
const drive = async (a, b, strict) => {
  const s = performance.now(), path = await world.route(...a, ...b), ms = performance.now() - s, straight = Math.hypot(b[0] - a[0], b[1] - a[1]);
  if (!path) { failures.push(`no route ${a.map(Math.round)} to ${b.map(Math.round)}`); return { ms }; }
  let len = 0, out = 0;
  for (let i = 1; i < path.length; i++) {
    const [ax, az] = path[i - 1], [bx, bz] = path[i], L = Math.hypot(bx - ax, bz - az); len += L;
    for (let k = 0; strict && k < L; k += 25) { const x = ax + (bx - ax) * k / L, z = az + (bz - az) * k / L; await load(x, z, 20); if (!world.road(x, z, 15, null, G(x, z))) out++; }
  }
  const ends = Math.max(Math.hypot(path[0][0] - a[0], path[0][1] - a[1]), Math.hypot(path.at(-1)[0] - b[0], path.at(-1)[1] - b[1]));
  check(!strict || ends < 60, `route ends ${ends | 0} m out`); check(!out, `route strays from roads ${out} times, ${a.map(Math.round)} to ${b.map(Math.round)}`);
  return { ms, len, straight };
};
for (let n = 0; n < 30;) {
  const a = await onRoad(), b = await onRoad(); if (Math.hypot(b[0] - a[0], b[1] - a[1]) < 1000) continue;
  n++; const r = await drive(a, b, true); if (!r.len) continue;
  ran++; ratio = Math.max(ratio, r.len / r.straight); if (r.len > 2.2 * r.straight) stray++; slow = Math.max(slow, r.ms);
}
check(ran === 30 && stray <= 2, `${ran} routes, ${stray} over 2.2 times the straight line`);
console.log(`routes ${ran}: longest ${ratio.toFixed(2)} x straight, over 2.2: ${stray}, slowest ${slow.toFixed(0)} ms`);
for (const [name, p, q] of [['5 km', [72.8333, 18.9330], [72.8300, 18.9780]], ['25 km', [72.8333, 18.9330], [72.8567, 19.1600]], ['45 km', [72.8333, 18.9330], [72.9990, 19.2400]]]) {
  const r = await drive(geo.toLocal(...p), geo.toLocal(...q), false);
  console.log(`  ${name}: ${r.len ? `${(r.len / 1000).toFixed(1)} km for ${(r.straight / 1000).toFixed(1)} straight` : 'none'}, ${r.ms.toFixed(0)} ms`);
}

console.log(`${((performance.now() - t0) / 1000).toFixed(1)} s`);
if (failures.length) { console.error(`FAILED ${failures.length}:\n  ${failures.slice(0, 15).join('\n  ')}`); process.exit(1); }
console.log('street world: all passed');
