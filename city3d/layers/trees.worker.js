// One tile of data/3d/trees: a tree for every canopy cell plus the single trees, with species, size and colour.
import { gunzip, gridAt } from '../geo.js';
import { S, SPECIES } from './trees.species.js';

const CH = 8, M = 256;
const hash = (a, b, c) => { let h = Math.imul(a, 374761393) ^ Math.imul(b, 668265263) ^ Math.imul(c, 1274126177); h = Math.imul(h ^ h >>> 13, 1103515245); return (h ^ h >>> 16) >>> 0; };
const pick = (r, table) => { for (let i = 0; i < table.length; i += 2) { r -= table[i + 1]; if (r < 0) return table[i]; } return table[0]; };
const CITY = [S.rain, .16, S.banyan, .05, S.peepal, .11, S.gulmohar, .12, S.copper, .13, S.mango, .1, S.ashoka, .13, S.mixed, .2];
const STREET = [S.rain, .2, S.copper, .24, S.gulmohar, .18, S.peepal, .1, S.ashoka, .06, S.banyan, .04, S.mixed, .18];
const GREEN = [S.rain, .12, S.banyan, .08, S.peepal, .1, S.mango, .2, S.copper, .08, S.mixed, .36, S.coconut, .06];
const HILL = [S.teak, .48, S.mixed, .38, S.mango, .07, S.banyan, .03, S.peepal, .04];

export async function tile(url, grid, size, tx, ty, open) {
  const buf = await gunzip(url), n = new DataView(buf).getUint32(0, true), mask = new Uint8Array(buf, 4, M * M);
  let o = 4 + M * M; const u16 = () => { const v = new Uint16Array(buf.slice(o, o + 2 * n)); o += 2 * n; return v; };
  const sx = u16(), sy = u16(), sk = new Uint8Array(buf, o, n);
  const full = [], sparse = [];
  const add = (u, v, sp, h, k, list, grow, canopy) => {
    if (open.some(([x, z, r]) => Math.hypot(u * size - x, v * size - z) < r)) return;
    const s = SPECIES[sp], r = hash(k, 17, 3), a = (r & 255) / 255, b = (r >>> 8 & 255) / 255, c = (r >>> 16 & 255) / 255;
    let [R, G, B] = s.tint; const val = canopy ? .9 + a * .2 : .84 + a * .32; R *= val; G *= val; B *= val;
    if (b < (canopy ? .03 : .07)) { R *= 1.22; G *= 1.08; B *= .82; }               // some going yellow
    else if (b > .72) { R *= 1.06; B *= 1.12; }                 // some grey with dust
    let bloom = 0; if (sp === S.gulmohar && c < .22) bloom = 180 + a * 70 | 0; else if (sp === S.copper && c < .3) bloom = 70 + a * 60 | 0;
    list.push({ u, v, sp, h: h * grow, R, G, B, bloom, rot: r >>> 24, jit: hash(k, 5, 9) & 255, canopy: canopy ? 1 : 0 });
  };
  const H = (u, v) => gridAt(grid, 32, u, v);
  // stands: the same species comes in patches, as planting and seeding do
  const stand = (i, j, step) => (hash((i / step) | 0, (j / step) | 0, tx * 31 + ty) % 1000) / 1000;
  for (let j = 0; j < M; j++) for (let i = 0; i < M; i++) {
    const m = mask[j * M + i]; if (!m) continue;
    const k = hash(i + tx * M, j + ty * M, 1), a = (k & 1023) / 1024, b = (k >>> 10 & 1023) / 1024, c = (k >>> 20 & 1023) / 1024;
    const u = (i + .08 + a * .84) / M, v = (j + .08 + b * .84) / M;
    let sp, h;
    if (m === 2) { sp = S.mangrove; h = 3 + c * 3; }
    else if (m === 3) { sp = S.shrub; h = 1.6 + c * 1.8; }
    else {
      const table = H(u, v) > 22 ? HILL : GREEN, r = c < .55 ? stand(i, j, 5) : hash(k, 2, 2) % 1000 / 1000;
      sp = pick(r, table); h = 6.5 + (hash(k, 4, 4) % 1000) / 1000 * 6.5;
    }
    add(u, v, sp, h, k, full, 1, m !== 3);
    if (!(i & 1) && !(j & 1)) add(u, v, sp, h, k, sparse, m === 3 ? 1.6 : 1.3, true);
  }
  for (let q = 0; q < n; q++) {
    const u = sx[q] / 65536, v = sy[q] / 65536, k = hash(sx[q] + tx * 65536, sy[q] + ty * 65536, 7), c = (k & 1023) / 1024, d = (k >>> 10 & 1023) / 1024, kd = sk[q];
    let sp, h;
    if (kd === 1) { sp = S.coconut; h = 8 + d * 6; }
    else if (kd === 2) { sp = S.mangrove; h = 2.8 + d * 2.6; }
    else if (kd === 3) { sp = pick(c < .7 ? hash((sx[q] / 900) | 0, (sy[q] / 900) | 0, tx + ty) % 1000 / 1000 : d, STREET); h = 7 + d * 4; }
    else if (kd === 5) { sp = S.royal; h = 10 + d * 3; }
    else { sp = pick(c, CITY); h = sp === S.ashoka ? 7 + d * 5 : 6 + d * 5.5; }
    add(u, v, sp, h, k, full, 1);
    if (q % 3 === 0) add(u, v, sp, h, k, sparse, 1.45);
  }
  const pack = (list) => {
    const N = list.length, start = new Uint32Array(CH * CH + 1), at = (t) => Math.min(CH - 1, t.v * CH | 0) * CH + Math.min(CH - 1, t.u * CH | 0);
    for (const t of list) start[at(t) + 1]++;
    for (let i = 0; i < CH * CH; i++) start[i + 1] += start[i];
    const next = start.slice(), p = new Float32Array(N * 4), tint = new Uint8Array(N * 4), meta = new Uint8Array(N * 4); let top = 0, low = 1e9;
    for (const t of list) {
      const i = next[at(t)]++, y = H(t.u, t.v) - .15; top = Math.max(top, y + t.h * 1.3); low = Math.min(low, y);
      p.set([t.u * size, y, t.v * size, t.h], i * 4); tint.set([Math.min(255, t.R), Math.min(255, t.G), Math.min(255, t.B), t.bloom], i * 4); meta.set([t.sp, t.rot, t.jit, t.canopy], i * 4);
    }
    return { n: N, start, p, tint, meta, top, low: N ? low : 0 };
  };
  const value = { full: pack(full), sparse: pack(sparse) };
  return { value, transfer: [value.full, value.sparse].flatMap((l) => [l.start.buffer, l.p.buffer, l.tint.buffer, l.meta.buffer]) };
}
