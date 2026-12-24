#!/usr/bin/env node
/* Hedges on the medians of the street game (hedges() in city3d/layers/roads.worker.js): a car driven at one is stopped, and
   none of them shuts a lane, though some are drawn across another carriageway.
     node scripts/test_street_hedges.mjs [v] */
import { readFile } from 'node:fs/promises';
import assert from 'node:assert';

const ROOT = new URL('..', import.meta.url).href;
globalThis.fetch = async (u) => { try { return new Response(await readFile(new URL(u))); } catch { return new Response(null, { status: 404 }); } };
const geo = await import(`${ROOT}city3d/geo.js`), { makeWorld } = await import(`${ROOT}city3d/street.world.js`);
const asset = (p) => new URL(p, ROOT).href;
await geo.loadHeight(asset);
const ctx = { geo, asset, groundHeight: geo.groundHeight, layers: {}, pool: { run: async (url, fn, args) => { const r = await (await import(url.href))[fn](...args); return r && r.transfer ? r.value : r; } } };
const world = await makeWorld(ctx), G = geo.groundHeight, t0 = performance.now();
const load = async (x, z, r = 30) => { for (let i = 0; i < 3 && (await world.ensure(x, z, r)) !== true; i++); assert(world.ensure(x, z, r) === true, `no tile at ${x | 0} ${z | 0}`); };
const failures = [], check = (ok, what) => { if (!ok) failures.push(what); };

const { hedges } = await import(`${ROOT}city3d/layers/roads.worker.js`), { roadsOf, carriageways } = await import(`${ROOT}city3d/layers/roads.data.js`), { makeDrive } = await import(`${ROOT}city3d/game/road.drive.js`);
let tried = 0, through = 0, lanes = 0, shut = 0;
for (const p of [[72.8240, 18.9400], [72.8415, 19.0195], [72.998, 19.075]]) {
  const [cx, cz] = geo.toLocal(...p), tx = Math.floor((cx / geo.WORLD + geo.MX0) * 16384), ty = Math.floor((cz / geo.WORLD + geo.MY0) * 16384), [ox, oz] = geo.cellOrigin(14, tx, ty), H = geo.TILE / 2;
  await load(ox + H, oz + H, H - 1); const { pieces } = await roadsOf(ROOT, tx, ty);
  const on = carriageways(await Promise.all([-1, 0, 1].flatMap((i) => [-1, 0, 1].map((j) => roadsOf(ROOT, tx + i, ty + j).then((t) => ({ t, dx: i * geo.TILE, dz: j * geo.TILE }))))));
  for (const q of pieces) if (!(q.flags & 12) && q.cls <= 7) for (let j = 0; j + 3 < q.pts.length; j += 2) {
    const [ax, az, bx, bz] = q.pts.slice(j, j + 4), l = Math.hypot(bx - ax, bz - az);
    for (let u = 1; u < l; u += 8) for (const o of [-.5, 0, .5]) { const x = ox + ax + ((bx - ax) * u - (bz - az) * o * q.hw) / l, z = oz + az + ((bz - az) * u + (bx - ax) * o * q.hw) / l, h = world.hit(x, z, .85, G(x, z) + .1); lanes++; if (h.kind === 'hedge' && h.d < .85) { shut++; if (process.argv[2]) console.log('  shut', x | 0, z | 0, h.d.toFixed(2), 'hw', q.hw, 'cls', q.cls); } }
  }
  for (const [x, z, ux, uz, hl, hw] of pieces.flatMap((q) => hedges(q, tx, ty, on))) for (const s of [1, -1]) {
    const nx = -uz * s, nz = ux * s, X = x + nx * (hw + 5), Z = z + nz * (hw + 5), y = world.floor(X, Z, G(X, Z) + .1);
    if (hl < 4 || y - G(X, Z) > .16 || world.hit(X, Z, 2.4, y).d < 2.4 || world.floor(x, z, y) - G(x, z) < .5) continue;   // from a clear carriageway, at a hedge that stands on no other
    const S = makeDrive('sedan', { x0: -2.2, x1: 2.2, W: 1.75, xf: 1.3, xr: -1.3 }, { x: X, z: Z, y, head: Math.atan2(-nx, nz) * 180 / Math.PI }, { floor: world.floor, hit: world.hit, wet: () => false }); S.v = 12; tried++;
    for (let k = 0; k < 60; k++) { S.update(1 / 60, { f: 1, r: 0 }); if ((S.x - x) * nx + (S.z - z) * nz < hw - .3) { through++; break; } }
  }
}
console.log(`hedges: ${tried} cars driven at them, ${through} through; ${lanes} places in lanes, ${shut} shut`);
check(tried > 100 && through <= tried * .01, `${through} of ${tried} cars went through a hedge`); check(shut === 0, `${shut} places in lanes shut by a hedge`);

console.log(`${((performance.now() - t0) / 1000).toFixed(1)} s`);
if (failures.length) { console.error(`FAILED ${failures.length}:\n  ${failures.slice(0, 15).join('\n  ')}`); process.exit(1); }
console.log('hedges: all passed');
