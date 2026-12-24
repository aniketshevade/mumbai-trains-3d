#!/usr/bin/env node
/* Lists the buildings that stand on a carriageway (footprints and roads come from different surveys): small ones, elevated metro
   stations (the rail layer draws those) and low ones with the middle line of a main road through them (toll roofs): data/3d/onroad.json,
   { "x_y": [building numbers in data/city/x_y.bin] }, left out by buildings.worker.js and street.world.worker.js.
   Needs the local server (port 8820) for the roads.   node scripts/find_3d_onroad.mjs */
import { readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { gunzipSync } from 'node:zlib';
import { roadsOf } from '../city3d/layers/roads.data.js';
import { TILE, cellOrigin, decode, toLocal } from '../city3d/geo.js';

const DIR = new URL('../data/city/', import.meta.url), asset = (p) => `http://localhost:8820/${p}`, C = 32, N = Math.ceil(TILE / C), out = {}, big = []; let total = 0, left = 0;
const rail = JSON.parse(gunzipSync(readFileSync(new URL('../data/3d/rail/rail.json.gz', import.meta.url)))), metro = rail.mstations.flatMap((s) => s.c.reduce((o, v, i) => (i % 2 ? o : [...o, [v / 10, s.c[i + 1] / 10]]), [])), count = { middle: 0, metro: 0, main: 0, small: 0 };
/* a lane is narrower than the two surveys agree: half a metre more counts only on main roads and within about 150 m of a road bridge */
const cell = (x, z) => `${Math.floor(x / 100)}_${Math.floor(z / 100)}`, ramps = new Set();
for (const b of JSON.parse(readFileSync(new URL('../data/3d/bridges.json', import.meta.url)))) if (!b[0]) for (const p of decode(b[3], 1e5)) { const [x, z] = toLocal(...p); for (let i = -1; i <= 1; i++) for (let j = -1; j <= 1; j++) ramps.add(cell(x + i * 100, z + j * 100)); }
const inside = (r, x, z) => { let c = false; for (let j = 0, l = r.length - 2; j < r.length; l = j, j += 2) if ((r[j + 1] > z) !== (r[l + 1] > z) && x < (r[l] - r[j]) * (z - r[j + 1]) / (r[l + 1] - r[j + 1]) + r[j]) c = !c; return c; };
for (const f of readdirSync(DIR).filter((q) => /^\d+_\d+\.bin$/.test(q))) {
  const [tx, ty] = f.match(/\d+/g).map(Number), grid = new Map();
  for (let i = -1; i <= 1; i++) for (let j = -1; j <= 1; j++) for (const p of (await roadsOf(asset, tx + i, ty + j)).pieces) {
    if (p.flags & 12 || p.cls > 7) continue;                       // not bridges, tunnels, service lanes and paths
    for (let k = 2; k < p.pts.length; k += 2) {
      const s = [p.pts[k - 2] + i * TILE, p.pts[k - 1] + j * TILE, p.pts[k] + i * TILE, p.pts[k + 1] + j * TILE, p.hw, p.cls];
      if (Math.max(s[0], s[2]) < -20 || Math.max(s[1], s[3]) < -20 || Math.min(s[0], s[2]) > TILE + 20 || Math.min(s[1], s[3]) > TILE + 20) continue;
      for (let a = Math.floor((Math.min(s[0], s[2]) - 15) / C); a <= Math.floor((Math.max(s[0], s[2]) + 15) / C); a++) for (let b = Math.floor((Math.min(s[1], s[3]) - 15) / C); b <= Math.floor((Math.max(s[1], s[3]) + 15) / C); b++) { const q = b * 1000 + a; (grid.get(q) || grid.set(q, []).get(q)).push(s); }
    }
  }
  const deep = (x, z) => { let best = -1e9; for (const [ax, az, bx, bz, hw] of grid.get(Math.floor(z / C) * 1000 + Math.floor(x / C)) || []) { const dx = bx - ax, dz = bz - az, t = Math.max(0, Math.min(1, ((x - ax) * dx + (z - az) * dz) / (dx * dx + dz * dz || 1))); best = Math.max(best, hw - Math.hypot(x - ax - dx * t, z - az - dz * t)); } return best; };
  const [ox, oz] = cellOrigin(14, tx, ty);
  const through = (r, most, side) => {                             // metres of the middle of a road (or a line `side` m beside it) inside an outline
    const X = r.filter((_, k) => !(k % 2)), Z = r.filter((_, k) => k % 2), x0 = Math.min(...X), x1 = Math.max(...X), z0 = Math.min(...Z), z1 = Math.max(...Z), seen = new Set(); let best = 0;
    for (let a = Math.floor(x0 / C); a <= Math.floor(x1 / C); a++) for (let c = Math.floor(z0 / C); c <= Math.floor(z1 / C); c++) for (const s of grid.get(c * 1000 + a) || []) {
      if (seen.has(s) || s[5] > most) continue; seen.add(s); const [ax, az, bx, bz] = s, L = Math.hypot(bx - ax, bz - az) || 1, n = Math.ceil(L / .5);
      for (const o of side ? [-side, 0, side] : [0]) { let len = 0; for (let k = 0; k < n; k++) { const t = (k + .5) / n; if (inside(r, ax + (bx - ax) * t - (bz - az) / L * o, az + (bz - az) * t + (bx - ax) / L * o)) len += L / n; } best = Math.max(best, len); }
    } return best;
  };
  const raw = readFileSync(new URL(f, DIR)), b = raw[0] === 0x1f && raw[1] === 0x8b ? gunzipSync(raw) : raw, n = b.readUInt32LE(0), t = b.readUInt32LE(4), nv = b.subarray(8, 8 + n), kind = b.subarray(8 + n, 8 + 2 * n);
  let o = 8 + 2 * n + 2 * t; o += o % 2; const H = o; let p = o + 6 * n + 6 * t, x = 0, y = 0; total += n;
  const read = () => { let v = 0, sh = 0, c; do { c = b[p++]; v |= (c & 127) << sh; sh += 7; } while (c > 127); return v & 1 ? -(v + 1) / 2 : v / 2; };
  for (let i = 0; i < n; i++) {
    const r = []; for (let j = 0; j < nv[i]; j++) { x += read(); y += read(); r.push(x / 8192 * TILE, y / 8192 * TILE); }
    let area = 0, cx = 0, cz = 0; for (let j = 0, l = r.length - 2; j < r.length; l = j, j += 2) { const ax = r[l] - r[0], az = r[l + 1] - r[1], bx = r[j] - r[0], bz = r[j + 1] - r[1], c = ax * bz - bx * az; area += c; cx += (ax + bx) * c; cz += (az + bz) * c; }
    cx = area ? r[0] + cx / (3 * area) : r[0]; cz = area ? r[1] + cz / (3 * area) : r[1]; area = Math.abs(area / 2);
    const h = b.readUInt16LE(H + 2 * i) / 10, small = area < 200 && h <= 13 && kind[i] !== 4;
    if (h <= 13 && area > 150 && metro.some(([X, Z]) => inside(r, X - ox, Z - oz))) { count.metro++; (out[`${tx}_${ty}`] ||= []).push(i); continue; }
    if (small || h <= 13 && kind[i] !== 4) { const way = small ? Math.max(through(r, 4, .6), through(r, 7, ramps.has(cell(cx + ox, cz + oz)) ? .6 : 0)) : through(r, 4, 0); if (way > 1.5) { count[small ? 'small' : 'main']++; (out[`${tx}_${ty}`] ||= []).push(i); continue; } }
    if (deep(cx, cz) < .3) continue;
    if (kind[i] === 4 || area > 150 || h > 13) { left++; if (h > 13) big.push([f, i, area | 0, h, kind[i]]); continue; }
    count.middle++; (out[`${tx}_${ty}`] ||= []).push(i);
  }
}
writeFileSync(new URL('../data/3d/onroad.json', import.meta.url), JSON.stringify(out));
console.log({ total, listed: Object.values(out).flat().length, tiles: Object.keys(out).length, ...count, left, tall: big.length }, big.slice(0, 8));
