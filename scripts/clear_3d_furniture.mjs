#!/usr/bin/env node
/* Takes street furniture off the carriageways: run after build_3d_furniture.py or build_3d_roads.py; a second run finds nothing.
     node scripts/clear_3d_furniture.mjs [count]      count: only say how many */
import { readFile, writeFile, readdir } from 'node:fs/promises';
import { gzipSync, gunzipSync } from 'node:zlib';
const ROOT = new URL('..', import.meta.url).href; globalThis.fetch = async (u) => { try { return new Response(await readFile(new URL(u))); } catch { return new Response(null, { status: 404 }); } };
const { TILE } = await import(`${ROOT}city3d/geo.js`), { roadsOf, carriageways } = await import(`${ROOT}city3d/layers/roads.data.js`);
/* half length and how far it may reach over the edge; covers lie in the road and wires hang over it */
const HALF = { stop: 1.9, milk: 1, paper: 1, feeder: .4, cage: 1.1, pole: 0, sign: 1, ad: 3.6, rail: 2.6, posts: 1.2, letter: 0, bin: 0, pot: 0 };
/* road decks up to 6 m up, by 50 m: what stands inside a ramp comes up through its asphalt */
const { resample, SLAB } = await import(`${ROOT}city3d/layers/rail.deck.js`), geo = await import(`${ROOT}city3d/geo.js`), ramps = new Map();
for (const b of JSON.parse(await readFile(new URL('data/3d/bridges.json', ROOT)))) if (!b[0] && b[7]) resample(geo.decode(b[3], 1e5), b[2], b[4] || [], SLAB[0], 8, b[6], b[7]).pts.map((p) => [...geo.toLocal(...p.at), p.h]).forEach((q, k, P) => { if (!k) return; const a = P[k - 1]; if (Math.max(a[2], q[2]) < .1 || Math.min(a[2], q[2]) > 6) return; const c = `${Math.floor(q[0] / 50)}_${Math.floor(q[1] / 50)}`; (ramps.get(c) || ramps.set(c, []).get(c)).push([a, q, b[1] / 2 + .5]); });
const inRamp = (x, z) => { for (const i of [-1, 0, 1]) for (const j of [-1, 0, 1]) for (const [a, c, hw] of ramps.get(`${Math.floor(x / 50) + i}_${Math.floor(z / 50) + j}`) || []) { const dx = c[0] - a[0], dz = c[1] - a[1], t = Math.max(0, Math.min(1, ((x - a[0]) * dx + (z - a[1]) * dz) / (dx * dx + dz * dz || 1))); if (Math.hypot(x - a[0] - dx * t, z - a[1] - dz * t) < hw) return true; } return false; };
const dir = new URL('data/3d/furniture/', ROOT), all = {}, off = {}; let files = 0;
for (const f of (await readdir(dir)).filter((f) => /^\d+_\d+\.bin$/.test(f))) {
  const [x, y] = f.split(/[_.]/).map(Number), [ox, oz] = geo.cellOrigin(14, x, y), rows = JSON.parse(gunzipSync(await readFile(new URL(f, dir)))), on = carriageways(await Promise.all([-1, 0, 1].flatMap((i) => [-1, 0, 1].map(async (j) => ({ t: await roadsOf(ROOT, x + i, y + j), dx: i * TILE, dz: j * TILE })))));
  const keep = rows.filter(([kind, px, pz, a]) => { all[kind] = (all[kind] || 0) + 1; const h = HALF[kind]; if (h === undefined) return true; const c = Math.cos(a / 1e4), s = Math.sin(a / 1e4), n = Math.ceil(h / 1.2); for (let k = -n; k <= n; k++) { const u = n ? h * k / n : 0; if (on(px + c * u, pz + s * u, 0, null, 30) || inRamp(ox + px + c * u, oz + pz + s * u)) { off[kind] = (off[kind] || 0) + 1; return false; } } return true; });
  if (keep.length < rows.length) { files++; if (process.argv[2] !== 'count') await writeFile(new URL(f, dir), gzipSync(Buffer.from(JSON.stringify(keep)), { level: 9 })); }
}
console.log('on a carriageway', JSON.stringify(off), 'of', JSON.stringify(all), 'in', files, 'files');
