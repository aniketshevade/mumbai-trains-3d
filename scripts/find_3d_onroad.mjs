#!/usr/bin/env node
/* Lists the small buildings that stand on a carriageway (footprints and roads come from different surveys): data/3d/onroad.json,
   { "x_y": [building numbers in data/city/x_y.bin] }, left out by buildings.worker.js and street.world.worker.js.
   Needs the local server (port 8820) for the roads.   node scripts/find_3d_onroad.mjs */
import { readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { gunzipSync } from 'node:zlib';
import { roadsOf } from '../city3d/layers/roads.data.js';
import { TILE } from '../city3d/geo.js';

const DIR = new URL('../data/city/', import.meta.url), asset = (p) => `http://localhost:8820/${p}`, C = 32, N = Math.ceil(TILE / C), out = {}, big = []; let total = 0, left = 0;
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
  const raw = readFileSync(new URL(f, DIR)), b = raw[0] === 0x1f && raw[1] === 0x8b ? gunzipSync(raw) : raw, n = b.readUInt32LE(0), t = b.readUInt32LE(4), nv = b.subarray(8, 8 + n), kind = b.subarray(8 + n, 8 + 2 * n);
  let o = 8 + 2 * n + 2 * t; o += o % 2; const H = o; let p = o + 6 * n + 6 * t, x = 0, y = 0; total += n;
  const read = () => { let v = 0, sh = 0, c; do { c = b[p++]; v |= (c & 127) << sh; sh += 7; } while (c > 127); return v & 1 ? -(v + 1) / 2 : v / 2; };
  for (let i = 0; i < n; i++) {
    const r = []; for (let j = 0; j < nv[i]; j++) { x += read(); y += read(); r.push(x / 8192 * TILE, y / 8192 * TILE); }
    let area = 0, cx = 0, cz = 0; for (let j = 0, l = r.length - 2; j < r.length; l = j, j += 2) { const ax = r[l] - r[0], az = r[l + 1] - r[1], bx = r[j] - r[0], bz = r[j + 1] - r[1], c = ax * bz - bx * az; area += c; cx += (ax + bx) * c; cz += (az + bz) * c; }
    cx = area ? r[0] + cx / (3 * area) : r[0]; cz = area ? r[1] + cz / (3 * area) : r[1]; area = Math.abs(area / 2);
    if (deep(cx, cz) < .3) continue;
    const h = b.readUInt16LE(H + 2 * i) / 10; if (kind[i] === 4 || area > 150 || h > 13) { left++; if (h > 13) big.push([f, i, area | 0, h, kind[i]]); continue; }
    (out[`${tx}_${ty}`] ||= []).push(i);
  }
}
writeFileSync(new URL('../data/3d/onroad.json', import.meta.url), JSON.stringify(out));
console.log({ total, listed: Object.values(out).flat().length, tiles: Object.keys(out).length, left, tall: big.length }, big.slice(0, 8));
