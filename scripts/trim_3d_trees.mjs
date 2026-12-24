#!/usr/bin/env node
/* Takes the trees off the carriageways: data/3d/trees/*.bin, after build_3d_trees.py and the road bake. A trunk in the road moves to just behind
   its kerb when that is clear of other roads, else it goes. Running it again changes nothing. Needs the local server (port 8820) for the roads.
     node scripts/trim_3d_trees.mjs [--dry] */
import { readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { gunzipSync, gzipSync } from 'node:zlib';
import { roadsOf } from '../city3d/layers/roads.data.js';
import { TILE } from '../city3d/geo.js';

const DIR = new URL('../data/3d/trees/', import.meta.url), dry = process.argv.includes('--dry'), asset = (p) => `http://localhost:8820/${p}`, M = 256, C = 32, N = Math.ceil(TILE / C);
const hash = (a, b, c) => { let h = Math.imul(a, 374761393) ^ Math.imul(b, 668265263) ^ Math.imul(c, 1274126177); h = Math.imul(h ^ h >>> 13, 1103515245); return (h ^ h >>> 16) >>> 0; };   // as in trees.worker.js
let moved = 0, gone = 0, cells = 0, files = 0, trees = 0;

async function segments(tx, ty) {                                  // the carriageways in and round one tile, in a grid of 32 m cells
  const grid = Array.from({ length: N * N }, () => []);
  for (let i = -1; i <= 1; i++) for (let j = -1; j <= 1; j++) for (const p of (await roadsOf(asset, tx + i, ty + j)).pieces) {
    if (p.flags & 12 || p.cls > 9 || p.hw < 1.6) continue;         // bridges and tunnels are not on the ground; paths may have trees in them
    for (let k = 2; k < p.pts.length; k += 2) {
      const s = [p.pts[k - 2] + i * TILE, p.pts[k - 1] + j * TILE, p.pts[k] + i * TILE, p.pts[k + 1] + j * TILE, p.hw], at = (v) => Math.max(0, Math.min(N - 1, Math.floor(v / C)));
      if (Math.max(s[0], s[2]) < -9 || Math.max(s[1], s[3]) < -9 || Math.min(s[0], s[2]) > TILE + 9 || Math.min(s[1], s[3]) > TILE + 9) continue;
      for (let a = at(Math.min(s[0], s[2]) - 9); a <= at(Math.max(s[0], s[2]) + 9); a++) for (let b = at(Math.min(s[1], s[3]) - 9); b <= at(Math.max(s[1], s[3]) + 9); b++) grid[b * N + a].push(s);
    }
  }
  return (x, z) => {                                               // how deep in a carriageway, and the way out
    let best = null; for (const [ax, az, bx, bz, hw] of grid[Math.max(0, Math.min(N - 1, Math.floor(z / C))) * N + Math.max(0, Math.min(N - 1, Math.floor(x / C)))]) {
      const ex = bx - ax, ez = bz - az, t = Math.max(0, Math.min(1, ((x - ax) * ex + (z - az) * ez) / (ex * ex + ez * ez || 1))), dx = x - ax - ex * t, dz = z - az - ez * t, d = Math.hypot(dx, dz), deep = hw + .35 - d;
      if (deep > 0 && (!best || deep > best.deep)) { const l = Math.hypot(ex, ez) || 1, nx = d > .05 ? dx / d : -ez / l, nz = d > .05 ? dz / d : ex / l; best = { deep, nx, nz }; }
    }
    return best;
  };
}

for (const f of readdirSync(DIR).filter((q) => /^\d+_\d+\.bin$/.test(q))) {
  const [tx, ty] = f.match(/\d+/g).map(Number), raw = readFileSync(new URL(f, DIR)), b = raw[0] === 0x1f && raw[1] === 0x8b ? gunzipSync(raw) : raw, n = b.readUInt32LE(0), at = await segments(tx, ty); let o = 4 + M * M, dirty = false; trees += n;
  for (let j = 0; j < M; j++) for (let i = 0; i < M; i++) {
    const q = 4 + j * M + i; if (!b[q]) continue; const k = hash(i + tx * M, j + ty * M, 1), u = (i + .08 + (k & 1023) / 1024 * .84) / M, v = (j + .08 + (k >>> 10 & 1023) / 1024 * .84) / M;
    if (at(u * TILE, v * TILE)) { b[q] = 0; cells++; dirty = true; }
  }
  const keep = []; for (let q = 0; q < n; q++) {
    let x = b.readUInt16LE(o + 2 * q), y = b.readUInt16LE(o + 2 * n + 2 * q); const kd = b[o + 4 * n + q], X = x / 65536 * TILE, Z = y / 65536 * TILE, r = at(X, Z);
    if (r) { dirty = true; const nx = X + r.nx * (r.deep + .6), nz = Z + r.nz * (r.deep + .6); if (nx < 0 || nz < 0 || nx >= TILE || nz >= TILE || at(nx, nz)) { gone++; continue; } x = Math.min(65535, Math.round(nx / TILE * 65536)); y = Math.min(65535, Math.round(nz / TILE * 65536)); moved++; }
    keep.push([x, y, kd]);
  }
  if (!dirty) continue; files++; if (dry) continue;
  const m = keep.length, out = Buffer.alloc(4 + M * M + 5 * m); out.writeUInt32LE(m, 0); b.copy(out, 4, 4, 4 + M * M); o = 4 + M * M;
  keep.forEach(([x, y, k], q) => { out.writeUInt16LE(x, o + 2 * q); out.writeUInt16LE(y, o + 2 * m + 2 * q); out[o + 4 * m + q] = k; }); writeFileSync(new URL(f, DIR), gzipSync(out, { level: 9 }));
}
console.log({ files, trees, moved, gone, cells });
