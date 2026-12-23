/* Where things are. Local frame, metres: x east, y up, z south, origin at LON0/LAT0. It is Web Mercator scaled at LAT0, so
   every map tile is an exact square and tile data needs only a scale and a shift (scale error under 0.3% in the region). */
export const LON0 = 72.87, LAT0 = 19.08, Z = 14, EXTENT = 8192;
const RAD = Math.PI / 180;
export const WORLD = 40075016.686 * Math.cos(LAT0 * RAD);          // the whole map's width in local metres
export const TILE = WORLD / 2 ** Z;                                // a zoom 14 tile: 2311.6 m
export const mx = (lon) => (lon + 180) / 360, my = (lat) => (1 - Math.asinh(Math.tan(lat * RAD)) / Math.PI) / 2;
export const MX0 = mx(LON0), MY0 = my(LAT0);
export const toLocal = (lon, lat) => [(mx(lon) - MX0) * WORLD, (my(lat) - MY0) * WORLD];   // [x, z]
export const toLonLat = (x, z) => [(x / WORLD + MX0) * 360 - 180, Math.atan(Math.sinh(Math.PI * (1 - 2 * (z / WORLD + MY0)))) / RAD];
export const cellOrigin = (z, x, y) => [(x / 2 ** z - MX0) * WORLD, (y / 2 ** z - MY0) * WORLD];
export const cellSize = (z) => WORLD / 2 ** z;

// Google polyline text (all of data/*.json) -> [[lon, lat], ...]; f is 1e6 for tracks and bridges, 1e5 for sea.json
export function decode(s, f = 1e6) {
  const out = []; let i = 0, la = 0, lo = 0;
  while (i < s.length) {
    for (let k = 0; k < 2; k++) {
      let r = 0, sh = 0, b;
      do { b = s.charCodeAt(i++) - 63; r |= (b & 31) << sh; sh += 5; } while (b >= 32);
      const d = r & 1 ? ~(r >> 1) : r >> 1; if (k) lo += d; else la += d;
    }
    out.push([lo / f, la / f]);
  }
  return out;
}

export async function gunzip(url) {
  const r = await fetch(url); if (!r.ok) throw new Error(`${url}: ${r.status}`);
  const buf = await r.arrayBuffer(), b = new Uint8Array(buf);
  if (b[0] !== 0x1f || b[1] !== 0x8b) return buf;                   // a server may have unpacked it already
  return new Response(new Blob([buf]).stream().pipeThrough(new DecompressionStream('gzip'))).arrayBuffer();
}

/* ---------- ground height ---------- */
let H = null, G = null;
export async function loadHeight(asset) {
  G = await (await fetch(asset('data/3d/height.json'))).json();
  const b = new Uint8Array(await gunzip(asset('data/3d/height.bin'))), n = G.nx * G.ny; H = new Float32Array(n);
  for (let j = 0, i = 0; j < G.ny; j++) for (let k = 0, v = 0; k < G.nx; k++, i++) { v = (k ? v : 0) + (b[i] | b[n + i] << 8) & 65535; H[i] = v / 10; }
}
const at = (i, j) => H[Math.max(0, Math.min(G.ny - 1, j)) * G.nx + Math.max(0, Math.min(G.nx - 1, i))];
// metres above the sea at a local point: the ground mesh runs through the same lattice (72 m), split along the same diagonal
export function groundHeight(x, z) {
  const u = ((x / WORLD + MX0) * 2 ** Z - G.x0) * G.step, v = ((z / WORLD + MY0) * 2 ** Z - G.y0) * G.step;
  const i = Math.floor(u), j = Math.floor(v), f = u - i, g = v - j, a = at(i, j), d = at(i + 1, j + 1);
  return f > g ? a + (at(i + 1, j) - a) * f + (d - at(i + 1, j)) * g : a + (at(i, j + 1) - a) * g + (d - at(i, j + 1)) * f;
}
// heights over a cell for a worker: (n+1)^2 samples, row by row from the north-west corner
export function heightGrid(cell, n = 32) {
  const out = new Float32Array((n + 1) ** 2);
  for (let j = 0, k = 0; j <= n; j++) for (let i = 0; i <= n; i++, k++) out[k] = groundHeight(cell.ox + cell.size * i / n, cell.oz + cell.size * j / n);
  return out;
}
export const gridAt = (g, n, u, v) => {                             // u, v: 0..1 across the cell; same split as groundHeight
  const x = Math.max(0, Math.min(n - 1e-6, u * n)), y = Math.max(0, Math.min(n - 1e-6, v * n)), i = x | 0, j = y | 0, f = x - i, q = y - j, w = n + 1;
  const a = g[j * w + i], b = g[j * w + i + 1], c = g[(j + 1) * w + i], d = g[(j + 1) * w + i + 1];
  return f > q ? a + (b - a) * f + (d - b) * q : a + (c - a) * q + (d - c) * f;
};

/* ---------- the sun over Mumbai (same formula as sun.js) ---------- */
export function sunAt(ms) {
  const d = ms / 864e5 - 10957.5, g = (357.529 + 0.98560028 * d) * RAD, q = 280.459 + 0.98564736 * d;
  const L = (q + 1.915 * Math.sin(g) + 0.020 * Math.sin(2 * g)) * RAD, e = (23.439 - 0.00000036 * d) * RAD;
  const ra = Math.atan2(Math.cos(e) * Math.sin(L), Math.cos(L)), dec = Math.asin(Math.sin(e) * Math.sin(L));
  const h = ((280.46061837 + 360.98564736629 * d + LON0) % 360) * RAD - ra, p = LAT0 * RAD;
  const el = Math.asin(Math.sin(p) * Math.sin(dec) + Math.cos(p) * Math.cos(dec) * Math.cos(h));
  const az = Math.atan2(-Math.sin(h), Math.tan(dec) * Math.cos(p) - Math.sin(p) * Math.cos(h));
  return { az, el, dir: [Math.sin(az) * Math.cos(el), Math.sin(el), -Math.cos(az) * Math.cos(el)] };
}
