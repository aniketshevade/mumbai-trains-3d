/* Turns a city tile (data/city, format in scripts/build_city.py) into the buffers buildings.js draws: walls are
   instances (one per footprint edge), roofs are triangles, everything standing on a roof or a wall is an instanced box,
   cylinder, gable or panel. Positions are Uint16 in cell units with a margin, heights in decimetres above the sea. */
import { TILE, toLocal, cellOrigin, gunzip } from '../geo.js';

const T = 8192;
export const MARGIN = 200;                                    // metres a building may reach past its cell
export const STYLE = { SOCIETY: 0, COLONIAL: 1, CHAWL: 2, SRA: 3, TOWER: 4, GLASS: 5, SHED: 6, INFORMAL: 7, HOLY: 8, BAZAAR: 9, DECO: 10 };
const S = STYLE;
export const MAT = { PLASTER: 0, TANK: 1, CONCRETE: 2, SHEET: 3, TILE: 4, TARP: 5, SOLAR: 6, RAIL: 7, GLASS: 8, BEACON: 9, AWNING: 10, AC: 11, BRICK: 12, PAINTED: 13, TUBE: 14, PIPE: 15, LADDER: 16, DISH: 17 };

const hex = (s) => s.split(' ').map((h) => [0, 2, 4].map((i) => parseInt(h.slice(i, i + 2), 16)));
const WALL = [
  hex('d9cbaa d9cbaa d2cfc4 d2cfc4 d3aa9b b6c4a7 d8b96c d6ad87 adbfcb c2ad8f e2ddcf b9b4a8 c99c7c'),   // society
  hex('bfa47c b4976f d5c29c d9d2c0 8f877b a0624d c9ab7e b7a58a'),                                       // colonial
  hex('c7b28b b6a28a c49955 90a8b4 9bb09a c4968d d3cbb6 a89a86'),                                       // chawl
  hex('d9ceb5 d4c6b0 cfc9bc d8c49c'),                                                                   // slum-rehab slab
  hex('dedcd5 dedcd5 cfccc4 b2b1ad cebc9d d8c8b0 c4a993 b7c0c4'),                                       // new tower
  hex('6a8ea8 678f8a 7c8a96 8a8578 5f84a4 93a6ae 6a8ea8 7c8a96'),                                                     // glass
  hex('9c9e99 b0a590 8e8a80 b9b6ab a06a54 9aa3a8'),                                                     // shed
  hex('5a8db4 58a298 80a86c c8838a d4b25a 9b5c47 9b968b 9b968b cfc9bb cfc9bb 7f9fc0 b0765a'),          // informal
  hex('e4deCD d9c79a c9d5cd e8e2d6 d8b9a0'),                                                            // holy
  hex('cbb58d d6c9a8 b98f68 93abb5 9fb29b c99389 d9d1bd b4866a c4a260'),                                // old bazaar
  hex('dbd2bc dbd2bc d9c795 d6ad9f aac7b4 b3c4cc d8cfc0 d9b88f c3cfae'),                                // art deco: cream, pastel, mint
];
const PAR = [1.05, 1.0, .55, 1.1, 1.3, .9, .25, .45, 1.1, .8, 1.15];                                          // parapet, m

/* ---------- which part of town ---------- */
const zone = (lon, lat, km) => { const [x, z] = toLocal(lon, lat); return [x, z, km * 1000]; };
const Z = {
  colonial: [zone(72.8345, 18.9350, 1.15), zone(72.8315, 18.9205, 1.0), zone(72.8420, 18.9345, .7), zone(72.8330, 18.9460, .6)],
  deco: [zone(72.8235, 18.9425, .6), zone(72.8255, 18.9315, .55), zone(72.8228, 18.9485, .35), zone(72.8395, 19.0265, .45)],   // Marine Drive, Oval, Shivaji Park
  slum: [zone(72.8535, 19.0410, .9), zone(72.9185, 19.0545, .9), zone(72.8435, 19.0590, .25)],   // Dharavi, Govandi, Behrampada
  bazaar: [zone(72.8300, 18.9520, 1.2), zone(72.8190, 18.9560, .9), zone(72.8370, 18.9610, 1.0), zone(72.8360, 18.9480, .5)],
  chawl: [zone(72.8330, 18.9770, 1.5), zone(72.8390, 18.9940, 1.6), zone(72.8420, 19.0190, 1.6), zone(72.8280, 18.9700, 1.0)],
  glass: [zone(72.8660, 19.0650, 1.1), zone(72.8275, 18.9990, 1.0), zone(72.8220, 18.9265, .7), zone(72.9100, 19.1180, .7), zone(72.9975, 19.1560, .9), zone(72.8780, 19.1140, .7)],
};
const inZone = (k, x, z) => Z[k].some((c) => (x - c[0]) ** 2 + (z - c[1]) ** 2 < c[2] * c[2]);

/* ---------- tile decoding, kept for the next level or cell of the same tile ---------- */
const tiles = new Map();
function getTile(url) {
  let p = tiles.get(url);
  if (p) { tiles.delete(url); tiles.set(url, p); return p; }
  p = decode(url); tiles.set(url, p); p.catch(() => tiles.delete(url));
  if (tiles.size > 6) tiles.delete(tiles.keys().next().value);
  return p;
}
async function decode(url) {
  const buf = await gunzip(url), dv = new DataView(buf), n = dv.getUint32(0, true), t = dv.getUint32(4, true);
  let o = 8; const u8 = (k) => { const v = new Uint8Array(buf, o, k); o += k; return v; }, u16 = (k) => { const v = new Uint16Array(buf, o, k); o += 2 * k; return v; };
  const nv = u8(n), kind = u8(n); o += 2 * t; o += o % 2;
  const h = u16(n), e = u16(n), col = u16(n); o += 6 * t;
  const bytes = new Uint8Array(buf, o), M = TILE / T;
  let p = 0, x = 0, y = 0;
  const read = () => { let v = 0, s = 0, b; do { b = bytes[p++]; v |= (b & 127) << s; s += 7; } while (b > 127); return v & 1 ? -(v + 1) / 2 : v / 2; };
  let total = 0; for (let i = 0; i < n; i++) total += nv[i];
  const pts = new Float32Array(total * 2), start = new Uint32Array(n + 1), cx = new Float32Array(n), cz = new Float32Array(n), area = new Float32Array(n);
  for (let i = 0, k = 0; i < n; i++) {
    const m = nv[i]; start[i] = k; let sx = 0, sy = 0;
    for (let j = 0; j < m; j++) { x += read(); y += read(); pts[2 * (k + j)] = x * M; pts[2 * (k + j) + 1] = y * M; sx += x; sy += y; }
    cx[i] = sx / m * M; cz[i] = sy / m * M;
    let a = 0; for (let j = 0; j < m; j++) { const l = k + (j + 1) % m; a += (pts[2 * (k + j)] - cx[i]) * (pts[2 * l + 1] - cz[i]) - (pts[2 * l] - cx[i]) * (pts[2 * (k + j) + 1] - cz[i]); }
    if (a < 0) { for (let lo = k, hi = k + m - 1; lo < hi; lo++, hi--) for (let c = 0; c < 2; c++) { const v = pts[2 * lo + c]; pts[2 * lo + c] = pts[2 * hi + c]; pts[2 * hi + c] = v; } a = -a; }
    area[i] = a / 2; k += m; start[i + 1] = k;
  }
  return { n, nv, kind, h, e, col, pts, start, cx, cz, area };
}

/* ---------- small tools ---------- */
function rnd(seed) { let a = seed >>> 0; return () => { a = a + 0x6D2B79F5 >>> 0; let t = Math.imul(a ^ a >>> 15, 1 | a); t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t; return ((t ^ t >>> 14) >>> 0) / 4294967296; }; }
const hashPos = (x, z) => (Math.imul(Math.round(x * 2) | 0, 73856093) ^ Math.imul(Math.round(z * 2) | 0, 19349663)) >>> 0;
const rgb565 = (c) => [(c >> 11) * 255 / 31 | 0, (c >> 5 & 63) * 255 / 63 | 0, (c & 31) * 255 / 31 | 0];
const shade = (c, k) => c.map((v) => Math.max(0, Math.min(255, v * k | 0)));
// the same hash as hu() in the shader, so shades and balconies line up with the painted windows
const hu = (s, k) => { let h = (Math.imul(s, 2654435761) + Math.imul(k, 40503)) >>> 0; h ^= h >>> 15; h = Math.imul(h, 2246822519) >>> 0; h ^= h >>> 13; return (h & 65535) / 65535; };
const q16 = (v) => v <= 0 ? 0 : v >= 65535 ? 65535 : v + .5 | 0;

/* Art Deco turns its corners in a curve: square corners between long walls become three short walls */
function roundCorners(x, z) {
  const m = x.length, X = [], Z = [];
  for (let i = 0; i < m; i++) {
    const p = (i + m - 1) % m, q = (i + 1) % m, ax = x[i] - x[p], az = z[i] - z[p], bx = x[q] - x[i], bz = z[q] - z[i], la = Math.hypot(ax, az), lb = Math.hypot(bx, bz);
    const turn = Math.atan2(ax * bz - az * bx, ax * bx + az * bz);
    if (la < 6 || lb < 6 || turn < 1.05 || turn > 2.1) { X.push(x[i]); Z.push(z[i]); continue; }
    const t = Math.min(3.2, .3 * Math.min(la, lb));
    for (const k of [0, 1, 2, 3]) {
      const u = k / 3, a = (1 - u) ** 2, b = 2 * u * (1 - u), c = u * u;
      X.push(x[i] - ax / la * t * a + bx / lb * t * c); Z.push(z[i] - az / la * t * a + (bz / lb * t) * c);
    }
  }
  return [X, Z];
}

// ear clipping, footprints are simple rings; triangles come out facing up (x east, z south)
function triangulate(x, z, m, out, base) {
  if (m === 3) { out.push(base, base + 2, base + 1); return; }
  const v = []; for (let i = 0; i < m; i++) v.push(i);
  const cross = (a, b, c) => (x[b] - x[a]) * (z[c] - z[a]) - (z[b] - z[a]) * (x[c] - x[a]);
  let guard = m * m;
  for (let i = 0; v.length > 3 && guard-- > 0;) {
    const n = v.length, a = v[(i + n - 1) % n], b = v[i % n], c = v[(i + 1) % n], k = cross(a, b, c);
    let ear = k >= 0;
    if (k > 0) for (const q of v) { if (q !== a && q !== b && q !== c && cross(a, b, q) >= 0 && cross(b, c, q) >= 0 && cross(c, a, q) >= 0) { ear = false; break; } }
    if (ear) { if (k > 0) out.push(base + a, base + c, base + b); v.splice(i % n, 1); i = i % n; } else i++;
  }
  if (v.length === 3) out.push(base + v[0], base + v[2], base + v[1]);
}

/* ---------- output buffers ---------- */
export const SUB = 8;                                        // close-up things are kept by block, SUB x SUB to a cell
class Grow {
  constructor(Type, n = 1024) { this.a = new Type(n); this.n = 0; }
  room(k) { if (this.n + k > this.a.length) { const b = new this.a.constructor(Math.max(this.a.length * 2, this.n + k)); b.set(this.a); this.a = b; } }
  done() { return this.a.slice(0, this.n); }
}
class Inst {                                                   // p: x, y(dm), z, yaw; d: size in 5 cm; c: rgb, material
  constructor(U, size) { this.p = new Grow(Uint16Array, size); this.d = new Grow(Uint16Array, size); this.c = new Grow(Uint8Array, size); this.U = U; this.n = 0; }
  add(x, y, z, yaw, sx, sy, sz, col, mat) {
    this.p.room(4); this.d.room(4); this.c.room(4);
    const p = this.p.a, d = this.d.a, c = this.c.a; let i = this.p.n;
    p[i] = q16((x + MARGIN) * this.U); p[i + 1] = q16(y * 10); p[i + 2] = q16((z + MARGIN) * this.U); p[i + 3] = ((yaw / (2 * Math.PI) % 1 + 1) % 1) * 65535;
    d[i] = q16(sx * 20); d[i + 1] = q16(sy * 20); d[i + 2] = q16(sz * 20); d[i + 3] = 0;
    c[i] = col[0]; c[i + 1] = col[1]; c[i + 2] = col[2]; c[i + 3] = mat; this.p.n += 4; this.d.n += 4; this.c.n += 4; this.n++;
  }
  out() { return this.n ? { n: this.n, p: this.p.done(), d: this.d.done(), c: this.c.done() } : null; }
}
class Shell {
  constructor(U) {
    this.U = U; this.a = new Grow(Uint16Array, 4096); this.y = new Grow(Uint16Array, 4096); this.m = new Grow(Int8Array, 4096); this.c = new Grow(Uint8Array, 4096); this.s = new Grow(Uint8Array, 4096);
    this.rp = new Grow(Uint16Array, 4096); this.rc = new Grow(Uint8Array, 4096); this.idx = []; this.nr = 0; this.top = 0;
  }
  // a ring of walls with its roof. parapet 0: the roof sits on top of the wall
  ring(x, z, m, base, ground, roof, par, col, style, seed, roofCol, roofType, dir, flags = 0) {
    const U = this.U, top = roof + par; if (top > this.top) this.top = top;
    this.a.room(4 * m); this.y.room(4 * m); this.m.room(4 * m); this.c.room(4 * m); this.s.room(4 * m); this.rp.room(4 * m); this.rc.room(4 * m);
    const mit = [];
    if (par > 0) for (let i = 0; i < m; i++) {                 // inward mitre at each corner, for the coping
      const p = (i + m - 1) % m, q = (i + 1) % m;
      let ax = x[i] - x[p], az = z[i] - z[p], bx = x[q] - x[i], bz = z[q] - z[i]; const la = Math.hypot(ax, az) || 1, lb = Math.hypot(bx, bz) || 1;
      ax /= la; az /= la; bx /= lb; bz /= lb;
      const k = Math.max(.35, 1 + az * bz + ax * bx); let mx = (-az - bz) / k * .24, mz = (ax + bx) / k * .24;
      mit.push(Math.max(-127, Math.min(127, mx / .6 * 127 | 0)), Math.max(-127, Math.min(127, mz / .6 * 127 | 0)));
    }
    for (let i = 0; i < m; i++) {
      const j = (i + 1) % m; let o = this.a.n;
      const A = this.a.a; A[o] = q16((x[i] + MARGIN) * U); A[o + 1] = q16((z[i] + MARGIN) * U); A[o + 2] = q16((x[j] + MARGIN) * U); A[o + 3] = q16((z[j] + MARGIN) * U);
      const Y = this.y.a; Y[o] = q16(base * 10); Y[o + 1] = q16(ground * 10); Y[o + 2] = q16(roof * 10); Y[o + 3] = q16(top * 10);
      const M = this.m.a; M[o] = par > 0 ? mit[2 * i] : 0; M[o + 1] = par > 0 ? mit[2 * i + 1] : 0; M[o + 2] = par > 0 ? mit[2 * j] : 0; M[o + 3] = par > 0 ? mit[2 * j + 1] : 0;
      const C = this.c.a; C[o] = col[0]; C[o + 1] = col[1]; C[o + 2] = col[2]; C[o + 3] = style;
      const s = this.s.a; s[o] = seed & 255; s[o + 1] = seed >> 8 & 255; s[o + 2] = (seed >> 16 & 255) ^ (i * 37 & 255); s[o + 3] = flags;
      this.a.n += 4; this.y.n += 4; this.m.n += 4; this.c.n += 4; this.s.n += 4;
      o = this.rp.n; const P = this.rp.a; P[o] = q16((x[i] + MARGIN) * U); P[o + 1] = q16(roof * 10); P[o + 2] = q16((z[i] + MARGIN) * U); P[o + 3] = ((dir / (2 * Math.PI) % 1 + 1) % 1) * 65535;
      const R = this.rc.a; R[o] = roofCol[0]; R[o + 1] = roofCol[1]; R[o + 2] = roofCol[2]; R[o + 3] = roofType;
      this.rp.n += 4; this.rc.n += 4;
    }
    triangulate(x, z, m, this.idx, this.nr); this.nr += m;
  }
  out() {
    if (!this.nr) return null;
    return { walls: { n: this.a.n / 4, a: this.a.done(), y: this.y.done(), m: this.m.done(), c: this.c.done(), s: this.s.done() }, roof: { p: this.rp.done(), c: this.rc.done(), idx: new Uint32Array(this.idx) }, top: this.top };
  }
}

/* far cells: walls in sixteen runs by the way they face, so those turned away from the camera can be left out */
export const TURNS = 16;
function byFacing(w) {
  const n = w.n, turn = new Uint8Array(n), ends = new Array(TURNS + 1).fill(0);
  for (let i = 0; i < n; i++) { const dx = w.a[4 * i + 2] - w.a[4 * i], dz = w.a[4 * i + 3] - w.a[4 * i + 1]; turn[i] = (Math.atan2(-dx, dz) + Math.PI) / (2 * Math.PI) * TURNS % TURNS; ends[turn[i] + 1]++; }
  for (let k = 0; k < TURNS; k++) ends[k + 1] += ends[k];
  const at = ends.slice(), out = { n, ends };
  for (const k of ['a', 'y', 'm', 'c', 's']) out[k] = new w[k].constructor(w[k].length);
  for (let i = 0; i < n; i++) { const j = at[turn[i]]++; for (const k of ['a', 'y', 'm', 'c', 's']) out[k].set(w[k].subarray(4 * i, 4 * i + 4), 4 * j); }
  return out;
}

/* ---------- what a building is ---------- */
function styleOf(kind, h, area, x, z, r) {
  const col = inZone('colonial', x, z), baz = inZone('bazaar', x, z), chawl = inZone('chawl', x, z), glass = inZone('glass', x, z);
  if (kind === 4) return S.HOLY;
  if (kind !== 1 && h > 7 && h < 35 && area > 110 && inZone('deco', x, z)) return S.DECO;
  if (h < 12.5 && area < 320 && kind !== 2 && inZone('slum', x, z)) return S.INFORMAL;
  if (kind === 3) return baz ? S.BAZAAR : col ? S.COLONIAL : S.INFORMAL;
  if (kind === 1) return glass || r() < .6 ? S.GLASS : S.TOWER;
  if (kind === 5) return glass && r() < .55 ? S.GLASS : h < 75 && r() < .25 ? S.SRA : S.TOWER;
  if (col && h < 40) return S.COLONIAL;
  if (baz && h < 30) { const v = r(); return v < .5 ? S.BAZAAR : v < .75 ? S.CHAWL : v < .9 ? S.COLONIAL : S.SOCIETY; }
  if (glass && h > 28) return r() < .5 ? S.GLASS : S.TOWER;
  if (kind === 2) return h > 14 ? S.SOCIETY : S.SHED;
  if (h > 34) return r() < .3 ? S.SRA : S.TOWER;
  if (chawl && h < 18 && area > 90) return r() < .55 ? S.CHAWL : S.SOCIETY;
  if (h > 19 && r() < .14) return S.SRA;
  if (h < 8.5 && area < 130) return r() < .65 ? S.INFORMAL : S.SOCIETY;
  return S.SOCIETY;
}

const TANK = [[30, 32, 36], [30, 32, 36], [34, 36, 40], [214, 216, 212], [52, 92, 140]];
const TARPS = [[36, 92, 176], [30, 110, 190], [58, 104, 150], [190, 192, 188], [70, 118, 92], [196, 140, 60]];
const TIN = [[148, 152, 152], [172, 174, 170], [128, 122, 112], [150, 104, 76], [112, 128, 142], [182, 176, 164], [130, 70, 56]];
const TILES = [[168, 84, 52], [150, 72, 46], [178, 98, 62], [132, 74, 56]];

/* ---------- the street: what stands out from a ground floor, in 64 m blocks the main thread gathers from around the camera ---------- */
const BLOCK = 64;
const PAINT = [[150, 52, 40], [44, 88, 130], [56, 112, 82], [190, 150, 72], [168, 160, 146], [120, 112, 100], [196, 184, 160]];
const CRATE = [[176, 136, 80], [150, 108, 62], [40, 96, 170], [188, 52, 40], [222, 206, 160], [60, 128, 90]];
class Block {
  constructor() { this.box = [[], [], []]; this.fine = [[], [], []]; this.sign = [[], [], []]; this.face = [[], [], []]; }
  out() {
    const o = {};
    for (const k of ['box', 'fine', 'sign', 'face']) { const [p, d, c] = this[k]; o[k] = { n: p.length / 4, p: Float32Array.from(p), d: Float32Array.from(d), c: Uint8Array.from(c) }; }
    return o;
  }
}
const put = (list, x, y, z, yaw, sx, sy, sz, col, a) => {
  list[0].push(x, y * 10, z, ((yaw / (2 * Math.PI) % 1 + 1) % 1) * 65535); list[1].push(sx * 20, sy * 20, sz * 20, 0); list[2].push(col[0], col[1], col[2], a);
};
// one wall of a building, i its number in the ring. Hashed like the shader, never from r(): the upper floors keep their draw
function street(blocks, x0, z0, x1, z1, gy, ws, style, shops, h, wall) {
  const len = Math.hypot(x1 - x0, z1 - z0); if (len < 2.5) return;
  const tx = (x1 - x0) / len, tz = (z1 - z0) / len, nx = tz, nz = -tx, yaw = Math.atan2(tz, tx);
  const key = `${Math.floor((x0 + x1) / 2 / BLOCK)}_${Math.floor((z0 + z1) / 2 / BLOCK)}`;
  let B = blocks.get(key); if (!B) blocks.set(key, B = new Block());
  const on = (u, out) => [x0 + tx * u + nx * out, z0 + tz * u + nz * out];
  const add = (list, u, out, y, sx, sy, sz, col, mat, turn = 0) => { const [px, pz] = on(u, out); put(list, px, gy + y, pz, yaw + turn, sx, sy, sz, col, mat); };
  const H = (k) => hu(ws, k);
  // pipes, meters and cables run along any wall
  if (H(41) < .55) add(B.box, H(42) < .5 ? .14 : len - .14, .07, 0, .11, Math.min(h, 12), .11, H(43) < .5 ? [74, 72, 68] : [160, 158, 150], MAT.CONCRETE);
  if (h > 3.4) for (let k = 0; k < (shops ? 2 : 1); k++) if (H(44 + k) < .8) add(B.fine, len / 2, .06 + k * .05, (shops ? 3.47 : 2.75) + k * .11 + H(46) * .08, len - .2, .018, .018, [48, 46, 44], MAT.CONCRETE);
  if (!shops) {
    if (h > 17 && len > 6 && (style === S.TOWER || ((style === S.SRA || style === S.SOCIETY) && hu(ws & 65535, 2) < .45))) {
      const n = Math.max(1, Math.floor(len / 3.8 + .5)), sw = len / n, { fhh } = floorGrid(len, h, style, false);
      for (let k = 0; k <= n; k++) {
        const u = Math.max(.22, Math.min(len - .22, k * sw));
        add(B.box, u, .14, 0, .4, fhh - .35, .3, shade(wall, .92), MAT.PLASTER);
        add(B.box, u, .15, 0, .44, .9, .32, k % 2 ? [190, 150, 40] : [64, 62, 58], MAT.PAINTED);
      }
      add(B.box, len / 2, .17, fhh - .4, len, .3, .36, shade(wall, .86), MAT.CONCRETE);
      for (let k = 0; k < n; k++) if (H(k + 910) > .45) add(B.box, (k + .5) * sw, .1, .08, sw - .46, 1.35, .05, [44, 46, 50], MAT.RAIL);
    }
    if (h < 17 && H(47) < .45) { const u = .5 + H(48) * (len - 1.2); for (let k = 0; k < 1 + (H(49) * 4 | 0); k++) add(B.fine, u + k * .27, .07, 1.35, .22, .32, .11, [168, 170, 166], MAT.PAINTED); add(B.fine, u + .3, .05, 1.67, .03, 1.2, .03, [30, 30, 30], MAT.CONCRETE); }
    return;
  }
  const n = Math.max(1, Math.floor(len / 3.6 + .5)), sw = len / n;
  for (let k = 0; k <= n; k++) {                                // piers between the units, proud of the wall
    const u = Math.max(.1, Math.min(len - .1, k * sw)), c = PAINT[(H(60 + k) * PAINT.length | 0) % PAINT.length];
    if (style === S.COLONIAL) add(B.box, u, .04, 0, .5, 2.14, .1, shade(wall, .95), MAT.PLASTER);
    else add(B.box, u, .07, 0, .2, 2.74, .14, c, MAT.PAINTED);
    if (H(70 + k) < .28) { add(B.fine, u, .19, 1.55, .26, .36, .12, [150, 156, 150], MAT.PAINTED); add(B.fine, u, .17, 1.9, .03, .85, .03, [24, 24, 24], MAT.CONCRETE); }
  }
  for (let k = 0; k < n; k++) {
    const u = (k + .5) * sw, q = H(k + 200), q3 = H(k + 500), seed = H(k + 800);
    const cat = style === S.INFORMAL ? (q3 < .6 ? 3 : 2) : Math.floor(q3 * 5.999);
    // the step, in one or two pieces
    const inArch = style === S.COLONIAL;
    add(B.box, u, inArch ? .1 : .2, -.25, inArch ? sw - .5 : sw - (H(k + 1000) < .4 ? .7 : .06), (inArch ? .4 : .49) + H(k + 1001) * .08, inArch ? .2 : .4, inArch ? shade(wall, .7) : [122, 112, 98], MAT.PAINTED);
    if (style !== S.COLONIAL) {
      const w = Math.min(sw - .12, 4.4), bh = w / 6.4, sidx = cat * 4 + Math.floor(H(k + 900) * 3.999);
      put(B.sign, ...((p) => [p[0], gy + 2.76, p[1]])(on(u, .09)), yaw, w, bh, .1, [sidx, H(k + 400) * 255, H(k + 600) * 255], 0);
      if (H(k + 600) >= .45 && H(k + 600) < .75) { add(B.box, u, .26, 2.76 + bh + .02, w * .7, .045, .06, [240, 240, 240], MAT.TUBE); add(B.fine, u - w * .3, .17, 2.76 + bh + .03, .025, .025, .2, [40, 40, 40], MAT.CONCRETE); add(B.fine, u + w * .3, .17, 2.76 + bh + .03, .025, .025, .2, [40, 40, 40], MAT.CONCRETE); }
    } else add(B.box, u, .06, 3.34, sw, .14, .12, [186, 172, 140], MAT.PLASTER);
    if (H(k + 1100) < .3) {                                      // a small sign hung out over the footpath
      const side = style === S.COLONIAL ? k * sw + .18 : k * sw + .32;
      const [px, pz] = on(side, .5);
      put(B.sign, px, gy + (style === S.COLONIAL ? 2.45 : 2.72), pz, yaw + Math.PI / 2, .56, .56, .07, [64 + cat * 2 + (seed < .5 ? 0 : 1), H(k + 400) * 255, H(k + 1101) * 200], 0);
      add(B.fine, side, .4, (style === S.COLONIAL ? 2.45 : 2.72) + .57, .03, .03, .75, [50, 50, 52], MAT.CONCRETE);
    }
    if (H(k + 1200) < .34 && style !== S.COLONIAL) add(B.box, u + (H(k + 1201) - .5) * sw * .4, .2, 3.5, .84, .54, .3, [204, 206, 202], MAT.AC);
    // stock set out on the step, a bench by the tea shops
    if (H(k + 1300) < (cat === 0 || cat === 3 ? .6 : .22)) {
      const at = (H(k + 1301) < .5 ? .28 : .72) * sw + k * sw, m = 2 + (H(k + 1302) * 3 | 0);
      for (let j = 0; j < m; j++) { const s = .24 + H(k + 1310 + j) * .18; add(B.box, at + (j % 2 - .5) * .42, .27, .3 + (j > 1 ? .3 : 0), s + .08, s, .28, CRATE[(H(k + 1320 + j) * CRATE.length | 0) % CRATE.length], MAT.PAINTED, (H(k + 1330 + j) - .5) * .35); }
    }
    if (cat === 4 && H(k + 1400) < .6) { add(B.box, u, .55, .32, Math.min(1.4, sw - .8), .06, .3, [120, 84, 50], MAT.PAINTED); for (const e of [-.55, .55]) add(B.fine, u + e * Math.min(1, (sw - .8) / 1.4), .55, 0, .06, .32, .26, [80, 60, 40], MAT.PAINTED); }
  }
}


/* the same grid of floors and bays as the wall shader, so what stands out lines up with what is painted */
const FH = (style) => style === S.COLONIAL ? 3.9 : style === S.TOWER ? 3.15 : style === S.INFORMAL ? 2.6 : style === S.SHED ? 4.5 : 3;
const BAY = (style) => style === S.TOWER ? 3.6 : style === S.COLONIAL || style === S.CHAWL ? 2.6 : style === S.SRA ? 2.8 : style === S.SHED ? 5 : 3.1;
function floorGrid(len, H, style, shops) {
  const gf = shops ? 3.5 : 0, nf = Math.max(1, Math.floor((H - gf) / FH(style) + .5)), fhh = Math.max((H - gf) / nf, 2.4);
  const nb = Math.max(1, Math.floor((len - .7) / BAY(style) + .5)), bw = Math.max((len - .7) / nb, .5);
  return { gf, nf, fhh, nb, bw };
}
function windowOf(style, t, s2) {                              // ax, bx, ay, by, balcony door
  if (style === S.SOCIETY || style === S.BAZAAR) return t < .28 ? [.08, .92, .03, .82, 1] : t >= .9 ? [.36, .64, .5, .78, 0] : s2 < .3 ? [.1, .9, .34, .8, 0] : [.2, .8, .34, .8, 0];
  if (style === S.COLONIAL) return [.27, .73, .2, .82, 0];
  if (style === S.SRA) return [.18, .82, .34, .76, 0];
  if (style === S.DECO) return [.08, .92, .36, .78, 0];
  return [.2, .8, .34, .8, 0];
}
const pick = (list, v) => list[(v * list.length | 0) % list.length];                // hu() can give exactly 1
const CLOTH = [[196, 62, 80], [46, 104, 170], [218, 208, 180], [236, 176, 44], [60, 138, 96], [130, 70, 140], [224, 110, 50], [226, 226, 220]];
function face(blocks, x0, z0, x1, z1, gy, ws, bs, style, shops, H, wall, major) {
  const len = Math.hypot(x1 - x0, z1 - z0); if (len < 2.2 || H < 4.2) return;
  const tx = (x1 - x0) / len, tz = (z1 - z0) / len, nx = tz, nz = -tx, yaw = Math.atan2(tz, tx);
  const key = `${Math.floor((x0 + x1) / 2 / BLOCK)}_${Math.floor((z0 + z1) / 2 / BLOCK)}`;
  let B = blocks.get(key); if (!B) blocks.set(key, B = new Block());
  const add = (u, out, y, sx, sy, sz, col, mat) => put(B.face, x0 + tx * u + nx * out, gy + y, z0 + tz * u + nz * out, yaw, sx, sy, sz, col, mat);
  const { gf, nf, fhh, nb, bw } = floorGrid(len, H, style, shops), s2 = hu(bs, 2), top = Math.min(nf, 9);
  const trim = shade(wall, 1.1), dark = shade(wall, .8);
  if (style === S.CHAWL) {                                    // washing on the gallery rail, pots, a wooden beam under each floor
    for (let f = gf ? 0 : 1; f < top; f++) {
      const y = gf + f * fhh;
      for (let k = 0; k < nb; k++) {
        const h = hu(ws, f * 37 + k + 1500), u = .35 + (k + .5) * bw;
        if (h < .42) for (let j = 0, m = 1 + (h * 7 | 0) % 3; j < m; j++) {
          const c = pick(CLOTH, hu(ws, f * 41 + k * 5 + j + 1600)), tall = .45 + .5 * hu(ws, f * 43 + k * 7 + j);
          add(u + (j - 1) * .52 * Math.min(1, bw / 2), 1.06, y + 1.04 - tall, .4, tall, .02, c, MAT.PAINTED);
        } else if (h < .55) add(u, .8, y + 1.0, .28, .24, .2, [164, 84, 50], MAT.PAINTED);
        if (hu(ws, f * 47 + k + 1700) < .22) add(u - bw * .25, 1.0, y + 1.95, bw * .7, .02, .02, [60, 60, 60], MAT.CONCRETE);
      }
    }
    return;
  }
  if (style === S.INFORMAL) {                                 // each floor added later: its slab edge, a sill, a tin shade, cables
    const nfl = Math.max(1, Math.floor(H / FH(style) + .5)), step = Math.max(H / nfl, 2.4);
    for (let f = 1; f <= nfl; f++) {
      const y = f * step - .08, h = hu(ws, f + 1800);
      if (f < nfl && h < .7) add(len / 2, .09, y, len + .1, .13, .2, h < .35 ? dark : [122, 116, 104], MAT.CONCRETE);
      const hf = hu(ws, f + 1810);
      if (hf < .5) add(len * (.25 + hf), .3, y - .42, Math.min(len - .2, 1 + 2.4 * hu(ws, f + 1820)), .04, .62, pick(TIN, hu(ws, f + 1830)), MAT.SHEET);
      else if (hf < .72) add(len * (hf - .3), .14, y - .9, Math.min(len - .3, 1.2 + hf), .8, .02, pick(CLOTH, hu(ws, f + 1840)), MAT.PAINTED);
    }
    if (hu(ws, 1850) < .7) { add(len * hu(ws, 1851), .07, 0, .07, H, .07, [40, 40, 42], MAT.CONCRETE); add(len / 2, .12, H - .35 - hu(ws, 1852) * .5, len, .02, .02, [28, 28, 28], MAT.CONCRETE); }
    return;
  }
  if (style === S.TOWER) return;                              // balconies and slab edges come with the cell
  for (let f = shops ? 0 : 1; f < top; f++) {
    for (let k = 0; k < nb; k++) {
      const [ax, bx, ay, by, door] = windowOf(style, hu(ws, k), s2);
      const u = .35 + (k + (ax + bx) / 2) * bw, w = (bx - ax) * bw, y0 = gf + f * fhh + ay * fhh, y1 = gf + f * fhh + by * fhh;
      if (y1 > H) continue;
      if (style === S.COLONIAL) {                             // stone sill, jambs and a hood over each tall window
        add(u, .09, y0 - .14, w + .34, .14, .2, trim, MAT.PLASTER);
        for (const e of [-1, 1]) add(u + e * (w / 2 + .07), .05, y0, .14, (y1 - y0) * .84, .12, trim, MAT.PLASTER);
        add(u, .08, y1 + .02, w + .4, .13, .18, trim, MAT.PLASTER);
        add(u, .1, y1 - .06, .2, .3, .1, shade(wall, 1.18), MAT.PLASTER);
        continue;
      }
      if (door) continue;
      add(u, .08, y0 - .08, w + .14, .08, .17, trim, MAT.CONCRETE);
      if (style === S.DECO) continue;
      for (const e of [-1, 1]) add(u + e * (w / 2 + .03), .06, y0, .07, y1 - y0, .13, dark, MAT.CONCRETE);
      const g = hu(ws, f * 31 + k + 2000), flat = hu(bs, k + 3 * f + 29);
      if (!major) add(u, .24, y1 + .03, w + .3, .07, .48, shade(wall, 1.02), MAT.CONCRETE);
      if (g < .2 && flat >= .35) {                            // a grille built out as a box, with a sheet over it
        add(u, .24, y0 - .04, w + .08, (y1 - y0) * .96, .42, [78, 80, 84], MAT.RAIL);
        add(u, .25, y1 - .05, w + .2, .045, .5, g < .1 ? [112, 128, 142] : [130, 70, 56], MAT.SHEET);
        if (g < .07) add(u, .26, y0, w * .5, .3, .2, CLOTH[g * 110 | 0], MAT.PAINTED);
      } else if (g < .32) add(u + w * .2, .19, y0 - .55, .72, .46, .26, [200, 202, 198], MAT.AC);
      else if (g < .36 && f > 1) add(u - w * .2, .12, y0 - .8, w * .7, .66, .02, CLOTH[g * 997 % 8 | 0], MAT.PAINTED);
    }
  }
}

/* ---------- the railway: huts on platforms or between the lines of a yard are not houses ---------- */
const RAIL = 64;
let railway = null;
function polyline(s) {                                         // Google's encoding, 6 decimals, into local [x, z]
  const out = []; let i = 0, la = 0, lo = 0;
  while (i < s.length) for (let k = 0; k < 2; k++) {
    let r = 0, sh = 0, b; do { b = s.charCodeAt(i++) - 63; r |= (b & 31) << sh; sh += 5; } while (b >= 32);
    const v = r & 1 ? ~(r >> 1) : r >> 1; if (k) { lo += v; out.push(toLocal(lo / 1e6, la / 1e6)); } else la += v;
  }
  return out;
}
function loadRailway(urls) {
  return railway ||= (async () => {
    const [rails, plats] = await Promise.all(urls.map((u) => fetch(u).then((r) => r.json())));
    const grid = new Map();
    for (const [, e] of rails) {
      const p = polyline(e);
      for (let i = 1; i < p.length; i++) {
        const [ax, az] = p[i - 1], [bx, bz] = p[i], seg = [ax, az, bx, bz];
        for (let gx = Math.floor(Math.min(ax, bx) / RAIL); gx <= Math.floor(Math.max(ax, bx) / RAIL); gx++)
          for (let gz = Math.floor(Math.min(az, bz) / RAIL); gz <= Math.floor(Math.max(az, bz) / RAIL); gz++) { const k = `${gx}_${gz}`; (grid.get(k) || grid.set(k, []).get(k)).push(seg); }
      }
    }
    const platforms = plats.map(([e]) => { const p = polyline(e), xs = p.map((v) => v[0]), zs = p.map((v) => v[1]); return { p, box: [Math.min(...xs), Math.min(...zs), Math.max(...xs), Math.max(...zs)] }; });
    return { grid, platforms };
  })().catch((e) => { railway = null; throw e; });
}
function onRailway(R, x, z, cx, cz, h, area) {                 // x, z, cx, cz in the whole map's metres
  if (h >= 10 || area > 1500) return false;                    // station buildings and anything tall stay
  const on = (px, pz) => R.platforms.some(({ p, box }) => {
    if (px < box[0] || pz < box[1] || px > box[2] || pz > box[3]) return false;
    let c = false; for (let i = 0, j = p.length - 1; i < p.length; j = i++) if ((p[i][1] > pz) !== (p[j][1] > pz) && px < (p[j][0] - p[i][0]) * (pz - p[i][1]) / (p[j][1] - p[i][1]) + p[i][0]) c = !c;
    return c;
  });
  if (on(cx, cz) || x.filter((v, i) => on(v, z[i])).length * 2 > x.length) return true;
  const near = new Set(), gx = Math.floor(cx / RAIL), gz = Math.floor(cz / RAIL);
  for (let i = -1; i <= 1; i++) for (let j = -1; j <= 1; j++) for (const s of R.grid.get(`${gx + i}_${gz + j}`) || []) near.add(s);
  let best = 45, dx = 0, dz = 0;
  for (const [ax, az, bx, bz] of near) {
    const ex = bx - ax, ez = bz - az, l = ex * ex + ez * ez || 1, t = Math.max(0, Math.min(1, ((cx - ax) * ex + (cz - az) * ez) / l)), d = Math.hypot(cx - ax - ex * t, cz - az - ez * t);
    if (d < best) { best = d; dx = ex / Math.sqrt(l); dz = ez / Math.sqrt(l); }
  }
  if (best >= 45) return false;
  if (best < 4) return true;
  // lines on both sides, straight across from here
  const side = [99, 99];
  for (const [ax, az, bx, bz] of near) {
    const ex = bx - ax, ez = bz - az, nx = -dz, nz = dx, den = nx * ez - nz * ex; if (Math.abs(den) < 1e-6) continue;
    const t = ((ax - cx) * ez - (az - cz) * ex) / den, u = ((ax - cx) * nz - (az - cz) * nx) / den;
    if (u < 0 || u > 1) continue;
    const k = t > 0 ? 0 : 1; side[k] = Math.min(side[k], Math.abs(t));
  }
  return side[0] + side[1] < 80;
}

/* ---------- the airfields: nothing stands where aircraft move but terminals and hangars (the shapes and widths of scripts/airfield.py) ---------- */
const CLEAR = { runway: 75, stopway: 75, taxiway: 26, stand: 28, service_road: 6, apron: 4, grass: 0, terminal: 0, hangar: 0 };
let airfield = null;
const loadAirfield = (url) => airfield ||= fetch(url).then((r) => r.json()).then((j) => j.features.flatMap((f) => {
  const k = f.properties.k, r = CLEAR[k], g = f.geometry; if (r === undefined || g.type === 'Point') return [];
  const ring = g.type === 'Polygon', p = (ring ? g.coordinates[0] : g.coordinates).map(([lon, lat]) => toLocal(lon, lat)), xs = p.map((v) => v[0]), zs = p.map((v) => v[1]);
  return [{ p, r, ring, keep: k === 'terminal' || k === 'hangar', box: [Math.min(...xs) - r, Math.min(...zs) - r, Math.max(...xs) + r, Math.max(...zs) + r] }];
})).catch((e) => { airfield = null; throw e; });
function inShape({ p, r, ring, box }, x, z) {
  if (x < box[0] || z < box[1] || x > box[2] || z > box[3]) return false;
  let inside = false, near = false;
  for (let i = 1; i < p.length; i++) {
    const [ax, az] = p[i - 1], [bx, bz] = p[i];
    if (ring && (az > z) !== (bz > z) && x < (bx - ax) * (z - az) / (bz - az) + ax) inside = !inside;
    const ex = bx - ax, ez = bz - az, t = Math.max(0, Math.min(1, ((x - ax) * ex + (z - az) * ez) / (ex * ex + ez * ez || 1)));
    if (Math.hypot(x - ax - ex * t, z - az - ez * t) < r) near = true;
  }
  return inside || near;
}
const onAirfield = (A, x, z) => !A.some((f) => f.keep && inShape(f, x, z)) && A.some((f) => !f.keep && inShape(f, x, z));

/* ---------- one cell at one level ---------- */
let onroad = null;                                               // small buildings on a carriageway (scripts/find_3d_onroad.mjs)
export async function build(job) {
  const { urls, level, ox, oz, size, grid, clear, unit } = job;
  onroad ||= fetch(job.onroad).then((r) => (r.ok ? r.json() : {})).catch(() => ({}));
  const rail = await loadRailway(job.rail), skip = await onroad;
  const air = (await loadAirfield(job.air)).filter(({ box }) => box[0] < ox + size && box[2] > ox && box[1] < oz + size && box[3] > oz);
  const U = unit, gw = Math.sqrt(grid.length) - 1, gs = (size + 2 * MARGIN) / gw;
  const ground = (x, z) => {                                   // x, z relative to the cell
    const u = Math.max(0, Math.min(gw - 1e-6, (x + MARGIN) / gs)), v = Math.max(0, Math.min(gw - 1e-6, (z + MARGIN) / gs)), i = u | 0, j = v | 0, f = u - i, g = v - j, w = gw + 1;
    const a = grid[j * w + i], b = grid[j * w + i + 1], c = grid[(j + 1) * w + i], d = grid[(j + 1) * w + i + 1];
    return f > g ? a + (b - a) * f + (d - b) * g : a + (c - a) * g + (d - c) * f;
  };
  const shell = new Shell(U), box = new Inst(U), cyl = new Inst(U), gable = new Inst(U);
  // close-up things, per block of the cell, in passes: what matters most first, so a far block draws only its start
  const detail = level === 0 ? [] : null, three = () => [new Inst(U, 64), new Inst(U, 64), new Inst(U, 64)];
  let count = 0;
  const blocks = new Map();
  const near = clear.filter((c) => c[0] > ox - c[2] && c[0] < ox + size + c[2] && c[1] > oz - c[2] && c[1] < oz + size + c[2]);

  for (const url of urls) {
    const D = await getTile(url.url);
    const [tox, toz] = cellOrigin(14, url.x, url.y), dx = tox - ox, dz = toz - oz, off = new Set(skip[`${url.x}_${url.y}`]);
    for (let b = 0; b < D.n; b++) {
      if (off.has(b)) continue;
      const ccx = D.cx[b] + dx, ccz = D.cz[b] + dz;
      if (ccx < 0 || ccz < 0 || ccx >= size || ccz >= size) continue;
      const wx = ccx + ox, wz = ccz + oz;
      if (air.length && onAirfield(air, wx, wz)) continue;
      if (near.length && near.some((c) => (wx - c[0]) ** 2 + (wz - c[1]) ** 2 < c[2] * c[2])) continue;
      const kind = D.kind[b], area = D.area[b]; let h = D.h[b] / 10;
      const seed = hashPos(wx, wz), r = rnd(seed);
      let grow = 1;
      if (level === 2) {                                        // huts: keep one in three, a bit larger; drop specks
        if (area < 70 && h < 9) { if (seed % 3) continue; grow = 1.55; }
      }
      const s0 = D.start[b];
      let m = D.start[b + 1] - s0, x = new Array(m), z = new Array(m);
      for (let i = 0; i < m; i++) { x[i] = ccx + (D.pts[2 * (s0 + i)] - D.cx[b]) * grow; z[i] = ccz + (D.pts[2 * (s0 + i) + 1] - D.cz[b]) * grow; }
      if (onRailway(rail, x.map((v) => v + ox), z.map((v) => v + oz), wx, wz, h, area)) continue;
      count++;
      // ground: the stored height against the ground mesh, so nothing floats or drowns on a slope
      const e = D.e[b] / 10; let g0 = e, g1 = ground(ccx, ccz);
      for (let i = 0; i < m; i++) { const g = ground(x[i], z[i]); if (g < g0) g0 = g; }
      const gy = Math.max(e, g1), base = Math.max(0, Math.min(g0, gy) - .6);
      if (level < 2 && kind !== 1 && kind !== 4 && h > 7 && h < 35 && area > 110 && inZone('deco', wx, wz)) { [x, z] = roundCorners(x, z); m = x.length; }
      // the longest wall gives the building its direction
      let best = 0, L = 0, L2 = 0, second = 0;
      for (let i = 0; i < m; i++) { const j = (i + 1) % m, l = Math.hypot(x[j] - x[i], z[j] - z[i]); if (l > L) { second = best; L2 = L; best = i; L = l; } else if (l > L2) { L2 = l; second = i; } }
      const dir = Math.atan2(z[(best + 1) % m] - z[best], x[(best + 1) % m] - x[best]), ux = Math.cos(dir), uz = Math.sin(dir);
      let a0 = 1e9, a1 = -1e9, c0 = 1e9, c1 = -1e9;
      for (let i = 0; i < m; i++) { const u = (x[i] - ccx) * ux + (z[i] - ccz) * uz, v = -(x[i] - ccx) * uz + (z[i] - ccz) * ux; if (u < a0) a0 = u; if (u > a1) a1 = u; if (v < c0) c0 = v; if (v > c1) c1 = v; }
      const W = a1 - a0, Dp = c1 - c0, fill = area * grow * grow / Math.max(1, W * Dp), mu = (a0 + a1) / 2, mv = (c0 + c1) / 2;
      const at = (u, v) => [ccx + ux * u - uz * v, ccz + uz * u + ux * v];     // building axes -> cell metres

      const style = styleOf(kind, h, area, wx, wz, r);
      const pal = WALL[style]; let col = pal[r() * (style === S.SHED && area > 700 ? 4 : pal.length) | 0]; col = shade(col, .9 + r() * .18);
      const sat = rgb565(D.col[b]);

      // roof: flat slab, or pitched over the footprint's box
      let pitched = 0;                                           // 1 tiles, 2 metal sheet, 3 tarpaulin over sheet
      const rectish = fill > .72 && m <= 10, v0 = r();
      if (rectish) {
        if (style === S.INFORMAL && h < 10) pitched = v0 < .4 ? 2 : v0 < .5 ? 3 : v0 < .62 ? 1 : 0;
        else if (style === S.SHED) pitched = v0 < .82 ? 2 : 0;
        else if (style === S.CHAWL && h < 19) pitched = v0 < .62 ? 1 : v0 < .72 ? 2 : 0;
        else if (style === S.BAZAAR && h < 17) pitched = v0 < .4 ? 1 : v0 < .5 ? 2 : 0;
        else if (style === S.COLONIAL && h < 20 && W < 60) pitched = v0 < .38 ? 1 : 0;
        else if (style === S.SOCIETY && h < 9 && area < 240) pitched = v0 < .22 ? 1 : v0 < .34 ? 2 : 0;
        else if (style === S.HOLY && h < 14) pitched = v0 < .4 ? 1 : 0;
      }
      const par = pitched || h < 3 ? 0 : PAR[style] * (style === S.SHED ? 1 : .85 + r() * .3);
      const roofType = ((style === S.SHED || style === S.INFORMAL) && area < 500) || pitched ? 2 : style === S.GLASS || (style === S.TOWER && r() < .5) ? 1 : 0;
      let roofCol = sat;
      if (style === S.INFORMAL) { const t = r(); roofCol = t < .55 ? TIN[r() * TIN.length | 0] : sat; }

      // towers step back near the top
      const crown = (style === S.TOWER || style === S.GLASS) && h > 45 && rectish && area > 220 && r() < .62;
      const hm = crown ? h - 3.1 * (2 + (r() * 3 | 0)) : h;
      const roofY = gy + hm, flags = (style === S.INFORMAL || pitched ? 0 : 1) | (r() < (style === S.BAZAAR || style === S.CHAWL ? .85 : .42) && h > 5 && style !== S.GLASS && style !== S.SHED && style !== S.HOLY ? 2 : 0);
      if (level === 2) shell.ring(x, z, m, base, gy, roofY + par, 0, col, style, seed, roofCol, roofType, dir, flags);
      else shell.ring(x, z, m, base, gy, roofY, par, col, style, seed, roofCol, roofType, dir, flags);
      if (level === 0 && style !== S.GLASS && style !== S.SHED && style !== S.HOLY && h > 2.6) for (let i = 0; i < m; i++) {
        const j = (i + 1) % m, ws = ((seed & 65535) | (((seed >> 16 & 255) ^ (i * 37 & 255)) << 16)) >>> 0;
        street(blocks, x[i], z[i], x[j], z[j], gy, ws, style, !!(flags & 2), hm, col);
        face(blocks, x[i], z[i], x[j], z[j], gy, ws, seed & 65535, style, !!(flags & 2), hm, col, i === best || i === second);
      }
      // a room added on top, set back from the walls below, with its own tin roof
      if (level === 0 && style === S.INFORMAL && !pitched && h < 6.5 && area > 22 && rectish && r() < .5) {
        const k = .55 + r() * .3, sx = (r() - .5) * (1 - k);
        const xs = x.map((v) => ccx + (v - ccx) * k + W * sx * .5 * ux), zs = z.map((v) => ccz + (v - ccz) * k + W * sx * .5 * uz);
        const up = pal[r() * pal.length | 0];
        shell.ring(xs, zs, m, roofY - .05, roofY, roofY + 2.45 + r() * .3, .1, up, style, seed >>> 3, TIN[r() * TIN.length | 0], 2, dir, 1);
      }
      let top = roofY;
      if (crown) {
        const k = .62 + r() * .2, xs = x.map((v) => ccx + (v - ccx) * k), zs = z.map((v) => ccz + (v - ccz) * k);
        shell.ring(xs, zs, m, roofY - .1, gy, gy + h, level === 2 ? 0 : 1.2, shade(col, 1.04), style, seed, roofCol, 1, dir, 1);
        top = gy + h;
      }
      if (h > 120) { const [px, pz] = at(mu, mv); box.add(px, top + 7, pz, 0, 1.1, 1.1, 1.1, [255, 40, 30], MAT.BEACON); box.add(px, top, pz, 0, .3, 7, .3, [150, 150, 150], MAT.CONCRETE); }

      if (pitched) {
        const along = W >= Dp, len = along ? W : Dp, wid = along ? Dp : W, yaw = along ? dir : dir + Math.PI / 2;
        const bays = style === S.SHED && wid > 17 ? Math.round(wid / 12) : 1, bw = wid / bays;
        const pc = pitched === 1 ? TILES[r() * TILES.length | 0] : TIN[r() * TIN.length | 0];
        for (let k = 0; k < bays; k++) {
          const off = (k + .5) * bw - wid / 2, [px, pz] = along ? at(mu, mv + off) : at(mu + off, mv);
          const rise = Math.min(pitched === 1 ? bw * .27 : bw * .14, 3.6);
          gable.add(px, roofY - .05, pz, yaw, len + .5, rise, bw + (bays > 1 ? 0 : .7), shade(pc, .9 + r() * .2), pitched === 1 ? MAT.TILE : MAT.SHEET);
          if (level < 2 && style === S.SHED && len > 16 && r() < .6) box.add(px, roofY + rise - .25, pz, yaw, len * .55, .55, 1.3, [150, 152, 150], MAT.SHEET);
        }
        if (pitched === 3) { const [px, pz] = at(mu + (r() - .5) * W * .25, mv); gable.add(px, roofY + .12, pz, yaw, len * (.5 + r() * .45), Math.min(bw * .15, 3) + .02, bw * (.55 + r() * .4), TARPS[r() * 3 | 0], MAT.TARP); }
      }
      if (level === 2) {
        if (!pitched && area > 300 && h > 14) { const [px, pz] = at(mu + (r() - .5) * W * .4, mv + (r() - .5) * Dp * .3); box.add(px, roofY + par, pz, dir, 4.5, 2.6, 3.5, shade(col, 1.02), MAT.PLASTER); }
        continue;
      }

      /* roof furniture */
      const inside = (u, v) => {                                 // a spot on the roof, or null
        const [px, pz] = at(u, v); let c = false;
        for (let i = 0, j = m - 1; i < m; j = i++) if ((z[i] > pz) !== (z[j] > pz) && px < (x[j] - x[i]) * (pz - z[i]) / (z[j] - z[i]) + x[i]) c = !c;
        return c ? [px, pz] : null;
      };
      const spot = (hw, hd) => {
        for (let t = 0; t < 4; t++) {
          const u = mu + (r() - .5) * Math.max(0, W - 2 * hw - .6), v = mv + (r() - .5) * Math.max(0, Dp - 2 * hd - .6), p = inside(u, v);
          if (p) return [p[0], p[1], u, v];
        }
        return null;
      };
      const flat = !pitched && h >= 3, big = area > 70 && h > 6.5;
      const bx = ccx * SUB / size | 0, bz = ccz * SUB / size | 0, dt = detail && (detail[bz * SUB + bx] ||= { x: (bx + .5) * size / SUB, z: (bz + .5) * size / SUB, top: 0, box: three(), cyl: three(), panel: three() });
      if (dt) dt.top = Math.max(dt.top, top + 8);
      if (flat && big && style !== S.INFORMAL && style !== S.SHED) {
        const tower = h > 30, sw = tower ? 4.6 + r() * 2 : 2.6 + r() * 1.2, sd = tower ? 3.6 + r() * 1.5 : 2.4 + r(), sh = tower ? 3.8 : 2.5;
        const p = spot(sw / 2, sd / 2);
        if (p && area > 90) {
          box.add(p[0], roofY, p[1], dir, sw, sh, sd, shade(col, .97), MAT.PLASTER);
          if (tower) box.add(p[0], roofY + sh, p[1], dir, sw * .5, 1.6, sd * .6, [168, 164, 154], MAT.CONCRETE);
          else if (r() < .6) cyl.add(p[0], roofY + sh, p[1], 0, 1.5, 1.4, 1.5, TANK[r() * TANK.length | 0], MAT.TANK);
        }
        const oht = (style === S.SOCIETY || style === S.SRA || style === S.CHAWL || tower) && area > 130 && r() < .55;
        if (oht) {                                               // concrete overhead tank on legs
          const tw = 2.4 + r() * 2.2, td = 2 + r() * 1.4, p2 = spot(tw / 2, td / 2);
          if (p2) {
            const y = roofY + (tower ? 3.4 : 1.7);
            box.add(p2[0], y, p2[1], dir, tw, 1.7, td, [172, 166, 152], MAT.CONCRETE);
            if (dt) for (const [a, c] of [[-1, -1], [1, -1], [1, 1], [-1, 1]]) { const [lx, lz] = at(p2[2] + a * (tw / 2 - .2), p2[3] + c * (td / 2 - .2)); dt.box[1].add(lx, roofY, lz, dir, .28, y - roofY, .28, [150, 144, 132], MAT.CONCRETE); }
          }
        }
      }
      if (flat && style === S.GLASS && area > 300) {          // plant: chillers, cooling towers, a screened plant room
        for (let k = Math.min(14, 2 + area / 250 | 0); k > 0; k--) { const p = spot(2, 1.4); if (p) box.add(p[0], roofY, p[1], dir, 2.5 + r() * 3, 1 + r(), 1.8 + r() * 1.4, r() < .5 ? [172, 176, 178] : [128, 132, 134], MAT.AC); }
        const p = area > 900 && spot(7, 5); if (p) { box.add(p[0], roofY, p[1], dir, 14, 3.4, 9, [150, 154, 156], MAT.SHEET); for (const a of [-3.5, 0, 3.5]) { const [cx2, cz2] = at(p[2] + a, p[3]); cyl.add(cx2, roofY + 3.4, cz2, 0, 2.8, 1.2, 2.8, [180, 182, 180], MAT.CONCRETE); } }
      }
      if (!dt) { if (flat && !big && style === S.INFORMAL && r() < .3) { const p = spot(.6, .6); if (p) cyl.add(p[0], roofY + par, p[1], 0, 1.1, 1.2, 1.1, TANK[r() * 3 | 0], MAT.TANK); } continue; }

      /* ----- close up only ----- */
      if (flat) {
        const nt = style === S.GLASS ? 0 : style === S.INFORMAL ? (r() < .55 ? 1 : 0) : area > 60 ? Math.min(6, 1 + (area / 120 * r() * 2 | 0)) : r() < .4 ? 1 : 0;
        for (let k = 0; k < nt; k++) {
          const d = style === S.INFORMAL ? .75 + r() * .3 : 1 + r() * .65, p = spot(d / 2, d / 2);
          if (!p) continue;
          const tc = TANK[r() * TANK.length | 0];
          dt.box[0].add(p[0], roofY, p[1], dir, d * .9, .35, d * .9, [140, 136, 126], MAT.CONCRETE);
          dt.cyl[0].add(p[0], roofY + .35, p[1], 0, d, d * (.95 + r() * .35), d, tc, MAT.TANK);
        }
        if (style === S.INFORMAL) {                               // junk, tarps and tin lean-tos
          if (r() < .5) { const p = spot(1, 1); if (p) dt.panel[0].add(p[0], roofY + .25 + r() * .2, p[1], dir + r() * .3, Math.min(W * .9, 2 + r() * 3), .25, Math.min(Dp * .9, 1.6 + r() * 2), r() < .45 ? TARPS[r() * TARPS.length | 0] : TIN[r() * TIN.length | 0], r() < .45 ? MAT.TARP : MAT.SHEET); }
          for (let k = r() * 4 | 0; k > 0; k--) { const p = spot(.3, .3); if (p) dt.box[2].add(p[0], roofY, p[1], r() * 3, .25 + r() * .6, .12 + r() * .35, .25 + r() * .6, TIN[r() * TIN.length | 0], MAT.BRICK); }
        }
        if (big && area > 110 && style !== S.GLASS) {
          if (r() < .26) {                                        // shed or tarp on poles
            const sw = Math.min(W * .7, 4 + r() * 7), sd = Math.min(Dp * .7, 3 + r() * 4), p = spot(sw / 2, sd / 2);
            if (p) {
              const tarp = r() < .3, hh = 2.1 + r() * .5;
              dt.panel[0].add(p[0], roofY + hh, p[1], dir, sw, tarp ? .35 : .55, sd, tarp ? TARPS[r() * TARPS.length | 0] : TIN[r() * TIN.length | 0], tarp ? MAT.TARP : MAT.SHEET);
              for (const [a, c] of [[-1, -1], [1, -1], [1, 1], [-1, 1]]) { const [lx, lz] = at(p[2] + a * (sw / 2 - .1), p[3] + c * (sd / 2 - .1)); dt.box[1].add(lx, roofY, lz, dir, .09, hh + .1, .09, [80, 80, 82], MAT.CONCRETE); }
            }
          }
          if (r() < .2) {                                         // solar water heaters
            const n = 1 + (r() * 4 | 0), p = spot(n * .65, 1.2);
            if (p) for (let k = 0; k < n; k++) {
              const [px, pz] = at(p[2] + (k - (n - 1) / 2) * 1.35, p[3]);
              dt.panel[1].add(px, roofY + .75, pz, dir, 1.15, 1.05, 1.7, [24, 36, 62], MAT.SOLAR);
              const [cx2, cz2] = at(p[2] + (k - (n - 1) / 2) * 1.35, p[3] + .95); dt.box[1].add(cx2, roofY + 1.15, cz2, dir, 1.2, .42, .42, [196, 198, 200], MAT.AC);
            }
          }
          for (let k = r() * 2.4 | 0; k > 0; k--) { const p = spot(.5, .5); if (p) { const a = r() * 6.28; dt.panel[2].add(p[0], roofY + 1, p[1], a, .85, .8, .85, [198, 200, 200], MAT.AC); dt.box[2].add(p[0], roofY, p[1], 0, .07, 1, .07, [90, 90, 92], MAT.CONCRETE); } }
          for (let k = r() * 3 | 0; k > 0; k--) { const p = spot(1, .1); if (p) dt.box[2].add(p[0], roofY + .12, p[1], dir + (k & 1) * 1.57, 1.5 + r() * 3, .1, .1, [120, 122, 124], MAT.SHEET); }
        }
      }
      if (style === S.INFORMAL && h > 2.6) {                      // ladders, water drums, tarpaulin shades and dishes
        const i = best, j = (i + 1) % m, len = L;
        if (len > 2.6) {
          const tx = (x[j] - x[i]) / len, tz = (z[j] - z[i]) / len, nx = tz, nz = -tx, yaw = Math.atan2(tz, tx), on = (u, out) => [x[i] + tx * u + nx * out, z[i] + tz * u + nz * out];
          const storeys = Math.max(1, Math.floor(hm / 2.6 + .5)), step = hm / storeys;
          if (h > 4 && r() < .6) {                                // a steep steel ladder to the floor above
            const run = step * .42, flip = r() < .5 ? 1 : -1, u = run / 2 + .2 + r() * Math.max(0, len - run - .4), [px, pz] = on(u, .34);
            dt.panel[2].add(px, gy, pz, yaw - flip * Math.PI / 2, .55, step, run, r() < .5 ? [52, 98, 150] : [128, 84, 60], MAT.LADDER);
            const [qx, qz] = on(u + flip * .1, .3); dt.box[2].add(qx, gy + step - .08, qz, yaw, run + .5, .07, .6, [112, 108, 100], MAT.CONCRETE);
          }
          for (let k = r() * 3.4 | 0; k > 0; k--) { const [px, pz] = on(.4 + r() * (len - .8), .34); dt.cyl[2].add(px, gy, pz, 0, .52, .7 + r() * .25, .52, r() < .75 ? [34, 88, 176] : [30, 32, 36], MAT.TANK); }
          if (r() < .45) { const u = .9 + r() * Math.max(0, len - 1.8), [px, pz] = on(u, .42); dt.panel[1].add(px, gy + 2.2, pz, yaw, 1.2 + r() * 1.3, .34, .84, TARPS[r() * TARPS.length | 0], MAT.TARP); }
          if (r() < .4) { const [px, pz] = on(.5 + r() * (len - 1), -.1); dt.panel[2].add(px, roofY + .35, pz, yaw + (r() - .5), .7, .55, .7, [206, 208, 206], MAT.DISH); dt.box[2].add(px, roofY, pz, yaw, .06, .65, .06, [70, 70, 72], MAT.CONCRETE); }
          if (r() < .3) { const [px, pz] = on(len * r(), -.15); dt.box[1].add(px, roofY, pz, 0, .05, 1.6 + r(), .05, [60, 58, 54], MAT.CONCRETE); }   // a pole for the cables
        }
      }
      if (style === S.DECO) {
        const nfl = floorGrid(10, hm, style, !!(flags & 2)), white = [220, 214, 198];
        for (let i = 0; i < m; i++) {                             // eyebrow ledges run round every corner, ship rails along the roof
          const j = (i + 1) % m, len = Math.hypot(x[j] - x[i], z[j] - z[i]); if (len < .8) continue;
          const tx = (x[j] - x[i]) / len, tz = (z[j] - z[i]) / len, nx = tz, nz = -tx, yaw = Math.atan2(tz, tx), on = (u, out) => [x[i] + tx * u + nx * out, z[i] + tz * u + nz * out];
          for (let f = nfl.gf ? 0 : 1; f < Math.min(nfl.nf, 9); f++) { const [px, pz] = on(len / 2, .2); dt.box[1].add(px, gy + nfl.gf + f * nfl.fhh + nfl.fhh * .8, pz, yaw, len + .28, .11, .42, white, MAT.PLASTER); }
          if (flat) { const [px, pz] = on(len / 2, -.05); dt.box[1].add(px, roofY + par, pz, yaw, len, .55, .05, [196, 198, 196], MAT.PIPE); }
        }
        if (L > 7) {
          const i = best, j = (i + 1) % m, len = L, tx = (x[j] - x[i]) / len, tz = (z[j] - z[i]) / len, nx = tz, nz = -tx, yaw = Math.atan2(tz, tx), on = (u, out) => [x[i] + tx * u + nx * out, z[i] + tz * u + nz * out];
          const mid = len * (seed & 2 ? .5 : .3 + .4 * (seed >> 3 & 1)), top = hm + par;
          {                                                       // the stair tower, stepped above the roof, three fins up its face
            const [px, pz] = on(mid, .1); dt.box[0].add(px, gy + (nfl.gf || 2.6), pz, yaw, 3.0, top - (nfl.gf || 2.6) + 1.4, .7, shade(col, 1.03), MAT.PLASTER);
            dt.box[0].add(px, gy + top + 1.4, pz, yaw, 2.1, .9, .64, white, MAT.PLASTER);
            dt.box[0].add(px, gy + top + 2.3, pz, yaw, 1.2, .8, .58, shade(col, 1.03), MAT.PLASTER);
            const [gx, gz] = on(mid, .465); dt.box[0].add(gx, gy + (nfl.gf || 2.6) + .5, gz, yaw, 1.5, top - (nfl.gf || 2.6) - .3, .03, [96, 122, 130], MAT.GLASS);
            for (const e of [-.75, 0, .75]) { const [fx, fz] = on(mid + e, .56); dt.box[0].add(fx, gy + (nfl.gf || 2.6) + .2, fz, yaw, .13, top - (nfl.gf || 2.6) + (e ? 1.5 : 2.6), .24, white, MAT.PLASTER); }
          }
          const nb = Math.max(1, Math.floor((len - .7) / 3.1 + .5)), bw = (len - .7) / nb;
          for (let k = 0; k < nb; k++) {                          // streamlined balconies with round ends and pipe rails
            const u = .35 + (k + .5) * bw, d = .82, w = bw * .9 - d;
            if (Math.abs(u - mid) < 2.6 || w < .3 || hu(seed & 65535, 40 + Math.min(k, nb - 1 - k)) > .62) continue;
            for (let f = nfl.gf ? 0 : 1; f < Math.min(nfl.nf, 9); f++) {
              const y = gy + nfl.gf + f * nfl.fhh, [px, pz] = on(u, d / 2);
              dt.box[0].add(px, y - .1, pz, yaw, w, .2, d, white, MAT.PLASTER);
              for (const e of [-1, 1]) { const [ex, ez] = on(u + e * w / 2, 0); dt.cyl[1].add(ex, y - .1, ez, 0, d * 2, .2, d * 2, white, MAT.PLASTER); }
              const [sx, sz] = on(u, d - .06); dt.box[1].add(sx, y + .1, sz, yaw, w, .42, .08, shade(col, 1.04), MAT.PLASTER);
              dt.box[1].add(sx, y + .55, sz, yaw, w, .5, .05, [88, 92, 96], MAT.PIPE);
            }
          }
        }
        continue;
      }
      if (style === S.CHAWL) {                                    // open galleries on every long wall, floor after floor, under a roof
        const gf = flags & 2 ? 3.5 : 0, { nf, fhh } = floorGrid(10, hm, style, !!gf);
        const wood = [[96, 66, 44], [52, 100, 92], [60, 92, 132], [118, 66, 48], [86, 82, 76]][seed % 5];
        for (let i = 0; i < m; i++) {
          const j = (i + 1) % m, len = Math.hypot(x[j] - x[i], z[j] - z[i]); if (i !== best && i !== second && len < 7) continue; if (len < 4) continue;
          const tx = (x[j] - x[i]) / len, tz = (z[j] - z[i]) / len, nx = tz, nz = -tx, yaw = Math.atan2(tz, tx), on = (u, out) => [x[i] + tx * u + nx * out, z[i] + tz * u + nz * out];
          const nb = Math.max(1, Math.round((len - .7) / 2.6)), bw = (len - .7) / nb;
          for (let f = gf ? 0 : 1; f < Math.min(nf, 8); f++) {
            const y = gy + gf + f * fhh, [px, pz] = on(len / 2, .54);
            dt.box[0].add(px, y - .1, pz, yaw, len - .15, .18, 1.08, shade(col, .72), MAT.CONCRETE);
            const [rx, rz] = on(len / 2, 1.04); dt.box[1].add(rx, y + .08, rz, yaw, len - .15, .95, .05, wood, MAT.RAIL);
            for (let k = 0; k <= nb; k++) { const [a, c] = on(.3 + k * bw * (len - .6) / (len - .7), 1.02); dt.box[2].add(a, y + .08, c, yaw, .1, fhh - .18, .1, wood, MAT.PAINTED); }
          }
          const [px, pz] = on(len / 2, .62);                      // the roof over the top gallery
          dt.panel[0].add(px, gy + hm - .28, pz, yaw, len + .2, .42, 1.35, flags & 1 && seed & 4 ? TIN[seed % TIN.length] : TILES[seed % TILES.length], seed & 4 ? MAT.SHEET : MAT.TILE);
        }
        continue;
      }

      /* wall furniture on the two longest walls */
      if (h < 4.5 || style === S.GLASS || style === S.SHED || style === S.HOLY) continue;
      const gf = flags & 2 ? 3.5 : 0, fh = style === S.COLONIAL ? 3.9 : style === S.TOWER ? 3.15 : 3.0;
      const nf = Math.max(1, Math.round((hm - gf) / fh)), fhh = (hm - gf) / nf, maxF = style === S.TOWER || style === S.SRA ? 16 : 9;
      for (let side = 0; side < 2; side++) {
        const i = side ? second : best, len = side ? L2 : L; if (len < 4) continue;
        const j = (i + 1) % m, tx = (x[j] - x[i]) / len, tz = (z[j] - z[i]) / len, nx = tz, nz = -tx, yaw = Math.atan2(tz, tx);
        const on = (u, out) => [x[i] + tx * u + nx * out, z[i] + tz * u + nz * out];   // along the wall, out from it
        if (flags & 2) {                                          // awning over the shops
          const n = Math.max(1, Math.round(len / 3.6)), bw = len / n;
          for (let k = 0; k < n; k++) {
            if (r() < .3) continue;
            const [px, pz] = on((k + .5) * bw, .42), tin = r() < .45, c = tin ? TIN[r() * TIN.length | 0] : TARPS[r() * TARPS.length | 0];
            if (style === S.COLONIAL) continue;                     // the arcade is the shade there
            dt.panel[0].add(px, gy + 2.4, pz, yaw, bw * .94, .32, .84, c, tin ? MAT.SHEET : MAT.AWNING);
            const [vx, vz] = on((k + .5) * bw, .83);                // its front edge: a lip of tin, or a flap of cloth
            const key = `${Math.floor(vx / BLOCK)}_${Math.floor(vz / BLOCK)}`, B = blocks.get(key);
            if (B) put(B.box, vx, gy + (tin ? 2.36 : 2.24), vz, yaw, bw * .94, tin ? .06 : .17, .025, shade(c, tin ? .7 : .9), tin ? MAT.SHEET : MAT.AWNING);
          }
        }
        const bayW = style === S.TOWER ? 3.6 : style === S.COLONIAL ? 2.6 : style === S.SRA ? 2.8 : style === S.CHAWL ? 2.6 : 3.1;
        const nb = Math.max(1, Math.round((len - .7) / bayW)), bw = (len - .7) / nb;
        if (style === S.COLONIAL || style === S.BAZAAR) {         // cornices and string courses
          for (let f = style === S.BAZAAR ? 1 : (nf > 2 ? 0 : 1); f <= Math.min(nf, maxF); f++) {
            const last = f === nf, [px, pz] = on(len / 2, last ? .18 : .09);
            dt.box[0].add(px, gy + gf + f * fhh - (last ? .25 : .08), pz, yaw, len + .15, last ? .32 : .14, last ? .42 : .2, shade(col, 1.08), MAT.PLASTER);
          }
        }
        if (style === S.SOCIETY && r() < .2) {                    // continuous chajja bands
          for (let f = 0; f < Math.min(nf, maxF); f++) { const [px, pz] = on(len / 2, .28); dt.box[0].add(px, gy + gf + f * fhh + fhh * .81, pz, yaw, len - .5, .1, .56, shade(col, .95), MAT.CONCRETE); }
          continue;
        }
        if (side && r() < .45) continue;
        const ws = ((seed & 65535) | (((seed >> 16 & 255) ^ (i * 37 & 255)) << 16)) >>> 0, variant = hu(seed & 65535, 4);
        if (style === S.TOWER && variant < .28) {                 // slab edges round the ribbon windows
          for (let f = 0; f <= Math.min(nf, maxF); f++) { const [px, pz] = on(len / 2, .2); dt.box[0].add(px, gy + gf + f * fhh - .1, pz, yaw, len + .3, .24, .45, [214, 212, 204], MAT.CONCRETE); }
          continue;
        }
        if (style === S.BAZAAR && hu(seed & 65535, 7) < .45 && len > 5) {   // a wooden gallery run along the upper floors
          for (let f = gf ? 0 : 1; f < Math.min(nf, 6); f++) {
            const y = gy + gf + f * fhh, [px, pz] = on(len / 2, .4), wood = shade(col, .55);
            dt.box[0].add(px, y - .08, pz, yaw, len - .2, .14, .8, wood, MAT.PAINTED);
            const [rx, rz] = on(len / 2, .77); dt.box[1].add(rx, y + .06, rz, yaw, len - .2, .88, .05, wood, MAT.RAIL);
          }
          continue;
        }
        const column = []; for (let k = 0; k < nb; k++) column.push(style === S.TOWER && variant < .5 && k % 3 === 0 ? .95 : hu(ws, k));
        const balc = style === S.TOWER ? .6 : style === S.SOCIETY || style === S.BAZAAR ? .28 : 0;
        for (let f = 0; f < Math.min(nf, maxF); f++) {
          const y = gy + gf + f * fhh;
          for (let k = 0; k < nb; k++) {
            const u = .35 + (k + .5) * bw, t = column[k];
            if (t < balc && f + (gf ? 1 : 0) > 0) {               // balcony: slab and rail or glass
              const d = style === S.TOWER ? 1.1 : .75, [px, pz] = on(u, d / 2);
              dt.box[0].add(px, y - .06, pz, yaw, bw * .92, .13, d, shade(col, style === S.TOWER ? 1.02 : .9), MAT.CONCRETE);
              const [rx, rz] = on(u, d - .04); dt.box[1].add(rx, y + .07, rz, yaw, bw * .92, style === S.TOWER ? 1.0 : .9, .045, style === S.TOWER ? [150, 180, 186] : [60, 62, 66], style === S.TOWER ? MAT.GLASS : MAT.RAIL);
              if (style !== S.TOWER && r() < .22) dt.box[1].add(rx, y + 1.95, rz, yaw, bw * .9, .7, .05, shade(col, .75), MAT.RAIL);   // boxed-in grille
            } else if (t < .9) {                                   // sun shade over the window, AC under it
              if (style === S.SOCIETY || style === S.SRA || style === S.BAZAAR) { const [px, pz] = on(u, .26); dt.box[1].add(px, y + fhh * .81, pz, yaw, bw * .7, .08, .52, shade(col, 1.02), MAT.CONCRETE); }
              if (r() < (style === S.TOWER ? .12 : .16)) { const [px, pz] = on(u + bw * .2, .17); dt.box[2].add(px, y + fhh * .14, pz, yaw, .82, .52, .3, [206, 208, 204], MAT.AC); }
            }
          }
        }
        if (style === S.TOWER && nb > 1) for (let k = 0; k <= nb; k += 1 + (seed & 1)) { const [px, pz] = on(.35 + k * bw, .16); dt.box[0].add(px, gy, pz, yaw, .3, hm + par, .32, shade(col, 1.06), MAT.PLASTER); }
        else if (r() < .7) { const [px, pz] = on(.35 + bw * (1 + (r() * nb | 0)) - .12, .09); dt.box[1].add(px, gy, pz, yaw, .12, hm, .12, [86, 84, 80], MAT.CONCRETE); }   // drain pipe
      }
    }
  }

  const value = { shell: shell.out(), box: box.out(), cyl: cyl.out(), gable: gable.out(), detail: null, count, street: [...blocks].map(([k, b]) => { const [i, j] = k.split('_').map(Number); return { x: i * BLOCK, z: j * BLOCK, size: BLOCK, ...b.out() }; }) };
  if (level > 0 && value.shell) value.shell.walls = byFacing(value.shell.walls);
  if (detail) {                                                // one buffer a kind, block after block, with where each pass ends
    const blocks = Object.values(detail), kinds = {};
    for (const k of ['box', 'cyl', 'panel']) kinds[k] = join(blocks.map((b) => b[k]), U);
    value.detail = { ...kinds, blocks: blocks.map(({ x, z, top }) => ({ x, z, top })) };
  }
  return { value, transfer: buffers(value) };
}
function join(blocks, U) {
  const out = new Inst(U), ends = [];
  for (const passes of blocks) {
    const e = [out.n];
    for (const l of passes) { if (l.n) { for (const k of ['p', 'd', 'c']) { out[k].room(l[k].n); out[k].a.set(l[k].a.subarray(0, l[k].n), out[k].n); out[k].n += l[k].n; } out.n += l.n; } e.push(out.n); }
    ends.push(e);
  }
  const v = out.out(); if (v) v.ends = ends; return v;
}
const buffers = (o, out = []) => { if (o && o.buffer instanceof ArrayBuffer) out.push(o.buffer); else if (o && typeof o === 'object') for (const v of Object.values(o)) buffers(v, out); return out; };

/* the taller buildings of the whole region as plain blocks, grouped in squares of 4 x 4 tiles */
export async function skyline({ url, air: airUrl, clear, group, unit }) {
  const air = await loadAirfield(airUrl);
  const side = group * 2, size = TILE / 2;                        // the close-up cells a group spans, side by side
  const buf = await gunzip(url), dv = new DataView(buf), M = TILE / T, by = new Map();
  for (let o = 0; o < buf.byteLength; o += 22) {
    const g = (k) => dv.getUint16(o + k, true), tx = g(0), ty = g(2), an = dv.getInt16(o + 16, true) / 1e4, W = g(8) / 10, D = g(10) / 10, h = g(12) / 10, e = g(14) / 10, kind = dv.getUint8(o + 20);
    const gx = Math.floor(tx / group), gy = Math.floor(ty / group), key = `${gx}_${gy}`;
    let G = by.get(key); if (!G) { const [ox, oz] = cellOrigin(14, gx * group, gy * group); G = { ox, oz, shell: new Shell(unit), runs: Array.from({ length: side * side + 1 }, () => []) }; by.set(key, G); }
    const [tox, toz] = cellOrigin(14, tx, ty), cx = tox + g(4) * M - G.ox, cz = toz + g(6) * M - G.oz, wx = cx + G.ox, wz = cz + G.oz;
    if (onAirfield(air, wx, wz) || clear.some((c) => (wx - c[0]) ** 2 + (wz - c[1]) ** 2 < c[2] * c[2])) continue;
    const c = Math.cos(an), s = Math.sin(an), ring = [[-W, -D], [W, -D], [W, D], [-W, D]];   // angle is measured north up; rows run south
    const x = ring.map(([a, b]) => cx + a / 2 * c - b / 2 * s), z = ring.map(([a, b]) => cz - a / 2 * s - b / 2 * c);
    let area = 0; for (let k = 0; k < 4; k++) { const j = (k + 1) % 4; area += (x[k] - cx) * (z[j] - cz) - (x[j] - cx) * (z[k] - cz); }
    if (area < 0) { x.reverse(); z.reverse(); }
    const seed = hashPos(wx, wz), r = rnd(seed), style = styleOf(kind, h, W * D, wx, wz, r), pal = WALL[style];
    const i = Math.floor(Math.min(...x) / size), j = Math.floor(Math.min(...z) / size);
    const whole = i >= 0 && j >= 0 && i < side && j < side && i === Math.floor(Math.max(...x) / size) && j === Math.floor(Math.max(...z) / size);
    G.runs[whole ? j * side + i : side * side].push([x, z, 4, e, e, e + h, 0, shade(pal[r() * pal.length | 0], .9 + r() * .18), style, seed, rgb565(g(18)), 0, -an, 1]);
  }
  const value = [...by.values()].map((G) => {
    const ends = [0];                                             // buildings before each run
    for (const run of G.runs) { for (const a of run) G.shell.ring(...a); ends.push(ends[ends.length - 1] + run.length); }
    const out = G.shell.out(), turns = [];
    if (out) {
      const w = out.walls;
      for (let r = 0; r + 1 < ends.length; r++) {                 // and within a run by the way they face
        const a = ends[r] * 4, b = ends[r + 1] * 4, part = { n: b - a };
        for (const k of ['a', 'y', 'm', 'c', 's']) part[k] = w[k].subarray(4 * a, 4 * b);
        const sorted = byFacing(part);
        for (const k of ['a', 'y', 'm', 'c', 's']) w[k].set(sorted[k], 4 * a);
        turns.push(sorted.ends.map((e) => e + a));
      }
    }
    return { ox: G.ox, oz: G.oz, ends, turns, side, ...out };
  }).filter((v) => v.walls);
  return { value, transfer: buffers(value) };
}
