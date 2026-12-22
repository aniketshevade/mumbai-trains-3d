/* Decodes one tile of the 3D city (scripts/build_city.py) and turns it into GPU buffers for city.js: a wall is one
   instance of a quad, a roof is triangles. Each tile is cut into four quarters so the parts out of view are skipped, and
   buildings run from large to small inside a quarter, so a far one can draw only the first of them. */
'use strict';
const T = 8192;
async function gunzip(url) {
  const r = await fetch(url); if (!r.ok) throw new Error(`${url}: ${r.status}`);
  const buf = await r.arrayBuffer(), b = new Uint8Array(buf);
  if (b[0] !== 0x1f || b[1] !== 0x8b) return buf;              // a server may have unpacked it already
  return new Response(new Blob([buf]).stream().pipeThrough(new DecompressionStream('gzip'))).arrayBuffer();
}
// ear clipping: footprints are simple rings of a few corners
function triangulate(p, n, out, base) {
  const v = []; for (let i = 0; i < n; i++) v.push(i);
  const cross = (a, b, c) => (p[2 * b] - p[2 * a]) * (p[2 * c + 1] - p[2 * a + 1]) - (p[2 * b + 1] - p[2 * a + 1]) * (p[2 * c] - p[2 * a]);
  let guard = n * n;
  for (let i = 0; v.length > 3 && guard-- > 0;) {
    const m = v.length, a = v[(i + m - 1) % m], b = v[i % m], c = v[(i + 1) % m], k = cross(a, b, c);
    let ear = k >= 0;
    if (k > 0) for (const q of v) {
      if (q === a || q === b || q === c) continue;
      if (cross(a, b, q) >= 0 && cross(b, c, q) >= 0 && cross(c, a, q) >= 0) { ear = false; break; }
    }
    if (ear) { if (k > 0) out.push(base + a, base + b, base + c); v.splice(i % m, 1); i = i % m; } else i++;
  }
  if (v.length === 3) out.push(base + v[0], base + v[1], base + v[2]);
}
const rgb = (c) => [(c >> 11) * 255 / 31 | 0, (c >> 5 & 63) * 255 / 63 | 0, (c & 31) * 255 / 31 | 0];

// parts: [{ ring: [x, y, …] with positive area, h, e (dm), c: [r, g, b], kind, seed, size }]
function pack(parts) {
  let nw = 0, nr = 0; for (const b of parts) { nw += b.ring.length / 2; nr += b.ring.length / 2; }
  const a = new Uint16Array(nw * 4), b = new Uint16Array(nw * 4), wc = new Uint8Array(nw * 4);
  const rp = new Uint16Array(nr * 4), rc = new Uint8Array(nr * 4), idx = [], cuts = [];
  let w = 0, r = 0, top = 0; const LOD = [[12, 250], [6, 60]];  // drawn far, drawn in the middle distance
  let lod = 0;
  for (const q of parts) {
    while (lod < 2 && !(q.h >= LOD[lod][0] * 10 || q.area >= LOD[lod][1])) { cuts.push([w, idx.length]); lod++; }
    const R = q.ring, n = R.length / 2; top = Math.max(top, (q.h + q.e) / 10);
    for (let i = 0; i < n; i++) {
      const j = (i + 1) % n;
      a.set([R[2 * i], R[2 * i + 1], R[2 * j], R[2 * j + 1]], w * 4); b.set([q.h, q.e, q.seed, q.y0 || 0], w * 4); wc.set([...q.c, q.kind], w * 4); w++;
      rp.set([R[2 * i], R[2 * i + 1], q.h, q.e], (r + i) * 4); rc.set([...q.c, q.kind], (r + i) * 4);
    }
    triangulate(R, n, idx, r); r += n;
  }
  while (cuts.length < 2) cuts.push([w, idx.length]);
  cuts.push([w, idx.length]);
  return { a, b, wc, rp, rc, idx: nr > 65535 ? new Uint32Array(idx) : new Uint16Array(idx), cuts, top };
}
const cap = (v) => Math.max(0, Math.min(65535, Math.round(v)));

async function tile(url) {
  const buf = await gunzip(url), dv = new DataView(buf), n = dv.getUint32(0, true), t = dv.getUint32(4, true);
  let o = 8; const u8 = (k) => { const v = new Uint8Array(buf, o, k); o += k; return v; }, u16 = (k) => { const v = new Uint16Array(buf, o, k); o += 2 * k; return v; };
  const nv = u8(n), kind = u8(n), tk = u8(t), ts = u8(t); o += o % 2;
  const h = u16(n), e = u16(n), col = u16(n), te = u16(t), tx = u16(t), ty = u16(t), bytes = new Uint8Array(buf, o);
  const M = 2311 / T; let p = 0, x = 0, y = 0;                  // metres per unit at 19 N
  const read = () => { let v = 0, s = 0, b; do { b = bytes[p++]; v |= (b & 127) << s; s += 7; } while (b > 127); return v & 1 ? -(v + 1) / 2 : v / 2; };
  const quarters = [[], [], [], []], kits = [[], [], [], []];
  for (let i = 0; i < n; i++) {
    const ring = []; let area = 0, cx = 0, cy = 0;
    for (let k = 0; k < nv[i]; k++) { x += read(); y += read(); ring.push(Math.max(0, x), Math.max(0, y)); cx += x; cy += y; }
    const m = nv[i]; cx /= m; cy /= m;
    for (let k = 0; k < m; k++) { const j = (k + 1) % m; area += ring[2 * k] * ring[2 * j + 1] - ring[2 * j] * ring[2 * k + 1]; }
    if (area < 0) { const r2 = []; for (let k = m - 1; k >= 0; k--) r2.push(ring[2 * k], ring[2 * k + 1]); ring.splice(0, ring.length, ...r2); area = -area; }
    area = area / 2 * M * M;
    const seed = (i * 40503 + nv[i] * 977 + h[i] * 31) & 65535, q = (cx > T / 2 ? 1 : 0) + (cy > T / 2 ? 2 : 0), c = rgb(col[i]);
    quarters[q].push({ ring, h: h[i], e: e[i], c, kind: kind[i], seed, area });
    // on the roofs of flats: the stair head and a water tank, as every housing society has
    if ((kind[i] === 0 || kind[i] === 5) && area > 90 && h[i] > 75) {
      const j = 1, dx = ring[2 * j] - ring[0], dy = ring[2 * j + 1] - ring[1], L = Math.hypot(dx, dy) || 1, ux = dx / L, uy = dy / L;
      const box = (ox, oy, w, d, hh, cc, kd) => {
        const X = cx + (ux * ox - uy * oy) / M, Y = cy + (uy * ox + ux * oy) / M, W = w / 2 / M, D = d / 2 / M;
        const r = [[-W, -D], [W, -D], [W, D], [-W, D]].flatMap(([a, b]) => [cap(X + ux * a - uy * b), cap(Y + uy * a + ux * b)]);
        kits[q].push({ ring: r, h: h[i] + hh * 10, e: e[i], y0: h[i], c: cc, kind: kd, seed, area: w * d });
      };
      box(0, 0, 4.2, 3, 2.6, c.map((v) => Math.min(255, v + 12)), 6);
      if (area > 160) box(seed % 2 ? 4.4 : -4.4, 0, 2.1, 2.1, 1.7, seed % 3 ? [38, 40, 46] : [222, 224, 226], 6);
    }
  }
  const rank = (b) => (b.h >= 120 || b.area >= 250 ? 0 : b.h >= 60 || b.area >= 60 ? 1 : 2);
  const out = quarters.map((q, k) => { q.sort((a, b) => rank(a) - rank(b) || b.area * b.h - a.area * a.h); return { n: q.length, ...pack(q), kit: pack(kits[k]) }; });
  const trees = [0, 1, 2].map((k) => { const v = []; for (let i = 0; i < t; i++) if (tk[i] === k) v.push(tx[i], ty[i], ts[i], te[i]); return new Uint16Array(v); });
  return { quarters: out, trees, n };
}

// the taller buildings of the whole region as plain blocks, one set per tile
async function skyline(url) {
  const buf = await gunzip(url), dv = new DataView(buf), S = 22, M = 2311 / T, by = {};
  for (let o = 0; o < buf.byteLength; o += S) {
    const g = (k) => dv.getUint16(o + k, true), an = dv.getInt16(o + 16, true) / 1e4, W = g(8) / 20 / M, D = g(10) / 20 / M, c = Math.cos(an), s = Math.sin(an);
    // the builder measures the angle with north up; tile rows run south
    let ring = [[-W, -D], [W, -D], [W, D], [-W, D]].flatMap(([a, b]) => [cap(g(4) + a * c - b * s), cap(g(6) - a * s - b * c)]);
    let area = 0; for (let k = 0; k < 4; k++) { const j = (k + 1) % 4; area += ring[2 * k] * ring[2 * j + 1] - ring[2 * j] * ring[2 * k + 1]; }
    if (area < 0) ring = [6, 7, 4, 5, 2, 3, 0, 1].map((k) => ring[k]);
    (by[`${g(0)}_${g(2)}`] ||= []).push({ ring, h: g(12), e: g(14), c: rgb(g(18)), kind: dv.getUint8(o + 20), seed: (o * 7919) & 65535, area: 1e4 });
  }
  return Object.fromEntries(Object.entries(by).map(([k, v]) => [k, pack(v)]));
}
const buffers = (o, out = []) => { if (o && o.buffer instanceof ArrayBuffer) out.push(o.buffer); else if (o && typeof o === 'object') for (const v of Object.values(o)) buffers(v, out); return out; };
onmessage = async ({ data: { id, kind, url } }) => {
  try { const r = kind === 'sky' ? await skyline(url) : await tile(url); postMessage({ id, r }, buffers(r)); } catch (err) { postMessage({ id, err: String(err) }); }
};
