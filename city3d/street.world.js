/* What the person in the street bumps into and drives on: building footprints from data/city (same tiles the buildings
   layer draws, read here for their outlines only) and the road centre lines. Everything in local metres. */
import { roadsOf } from './layers/roads.data.js';

const G = 32, MAX = 12, key = (i, j) => i * 100003 + j;

export async function makeWorld(ctx) {
  const { geo } = ctx, T = geo.TILE, tiles = new Map(), ready = new Map();
  const index = (await (await fetch(ctx.asset('data/city/index.json'))).json()).tiles;
  const bin = (grid, i, x0, z0, x1, z1) => {
    for (let a = Math.floor(x0 / G); a <= Math.floor(x1 / G); a++) for (let b = Math.floor(z0 / G); b <= Math.floor(z1 / G); b++) { const k = key(a, b); let l = grid.get(k); if (!l) grid.set(k, l = []); l.push(i); }
  };

  /* tile layout: scripts/build_city.py */
  async function footprints(tx, ty) {
    const out = { rings: [], grid: new Map() }; if (!index[`${tx}_${ty}`]) return out;
    const buf = await geo.gunzip(ctx.asset(`data/city/${tx}_${ty}.bin`)), dv = new DataView(buf), n = dv.getUint32(0, true), t = dv.getUint32(4, true);
    const nv = new Uint8Array(buf, 8, n); let o = 8 + 2 * n + 2 * t; o += o % 2; o += 6 * n + 6 * t;
    const b = new Uint8Array(buf, o), M = T / 8192, [ox, oz] = geo.cellOrigin(14, tx, ty); let p = 0, x = 0, y = 0;
    const read = () => { let v = 0, s = 0, c; do { c = b[p++]; v |= (c & 127) << s; s += 7; } while (c > 127); return v & 1 ? -(v + 1) / 2 : v / 2; };
    for (let i = 0; i < n; i++) {
      const r = new Float32Array(nv[i] * 2); let x0 = 1e9, z0 = 1e9, x1 = -1e9, z1 = -1e9;
      for (let j = 0; j < nv[i]; j++) { x += read(); y += read(); const X = ox + x * M, Z = oz + y * M; r[2 * j] = X; r[2 * j + 1] = Z; x0 = Math.min(x0, X); z0 = Math.min(z0, Z); x1 = Math.max(x1, X); z1 = Math.max(z1, Z); }
      out.rings.push(r); bin(out.grid, i, x0, z0, x1, z1);
    }
    return out;
  }
  async function streets(tx, ty) {
    const out = { segs: [], grid: new Map() }, { pieces } = await roadsOf(ctx.asset, tx, ty), [ox, oz] = geo.cellOrigin(14, tx, ty);
    for (const p of pieces) {
      if (p.flags & 12 || p.cls > 10) continue;                 // bridges and tunnels are not at ground level; paths are not roads
      for (let j = 0; j + 3 < p.pts.length; j += 2) {
        const s = { ax: ox + p.pts[j], az: oz + p.pts[j + 1], bx: ox + p.pts[j + 2], bz: oz + p.pts[j + 3], hw: p.hw, pave: p.pave };
        bin(out.grid, out.segs.length, Math.min(s.ax, s.bx), Math.min(s.az, s.bz), Math.max(s.ax, s.bx), Math.max(s.az, s.bz)); out.segs.push(s);
      }
    }
    return out;
  }

  const span = (x, z, r) => {
    const out = [], tx = (v) => Math.floor((v / geo.WORLD + geo.MX0) * 16384), ty = (v) => Math.floor((v / geo.WORLD + geo.MY0) * 16384);
    for (let a = tx(x - r); a <= tx(x + r); a++) for (let b = ty(z - r); b <= ty(z + r); b++) out.push([a, b]);
    return out;
  };
  // true once every tile within r of the point is in; asks for the missing ones
  function ensure(x, z, r = 150) {
    const want = [];
    for (const [a, b] of span(x, z, r)) {
      const k = `${a}_${b}`; if (ready.has(k)) continue;
      if (!tiles.has(k)) tiles.set(k, Promise.all([footprints(a, b), streets(a, b)]).then(([f, s]) => { ready.set(k, { f, s }); while (ready.size > MAX) { const old = ready.keys().next().value; ready.delete(old); tiles.delete(old); } }, (err) => { console.error('street tile', k, err); tiles.delete(k); }));
      want.push(tiles.get(k));
    }
    return want.length ? Promise.all(want).then(() => false) : true;
  }

  // each (tile, item) whose grid cell lies within r of the point
  function near(x, z, r, part, fn) {
    for (const t of ready.values()) {
      const P = t[part], seen = new Set();
      for (let a = Math.floor((x - r) / G); a <= Math.floor((x + r) / G); a++) for (let b = Math.floor((z - r) / G); b <= Math.floor((z + r) / G); b++) {
        const l = P.grid.get(key(a, b)); if (l) for (const i of l) if (!seen.has(i)) { seen.add(i); fn(P, i); }
      }
    }
  }
  const closest = (x, z, ax, az, bx, bz) => { const dx = bx - ax, dz = bz - az, t = Math.max(0, Math.min(1, ((x - ax) * dx + (z - az) * dz) / (dx * dx + dz * dz || 1))); return [ax + dx * t, az + dz * t]; };

  // the nearest wall: distance (negative inside a building) and the way out
  function wall(x, z, r) {
    let best = { d: r + 1, nx: 0, nz: 0 }, deep = null;
    near(x, z, r + 1, 'f', (P, i) => {
      const q = P.rings[i], m = q.length / 2; let inside = false, d = 1e9, px = 0, pz = 0;
      for (let j = 0, l = m - 1; j < m; l = j++) {
        const ax = q[2 * l], az = q[2 * l + 1], bx = q[2 * j], bz = q[2 * j + 1];
        if ((az > z) !== (bz > z) && x < ax + (z - az) / (bz - az) * (bx - ax)) inside = !inside;
        const [cx, cz] = closest(x, z, ax, az, bx, bz), e = Math.hypot(x - cx, z - cz); if (e < d) { d = e; px = cx; pz = cz; }
      }
      const s = inside ? -1 : 1, hit = { d: s * d, nx: s * (x - px) / (d || 1), nz: s * (z - pz) / (d || 1) };
      if (inside) { if (!deep || hit.d < deep.d) deep = hit; } else if (hit.d < best.d) best = hit;
    });
    return deep || best;
  }

  // the nearest road segment within max metres: the point on it, its direction and widths
  function road(x, z, max, ok) {
    let best = null;
    near(x, z, max, 's', (P, i) => {
      const s = P.segs[i], [px, pz] = closest(x, z, s.ax, s.az, s.bx, s.bz), d = Math.hypot(x - px, z - pz);
      if (d > max || best && d >= best.d) return;
      const hit = { d, x: px, z: pz, hw: s.hw, pave: s.pave, yaw: Math.atan2(s.bx - s.ax, -(s.bz - s.az)) * 180 / Math.PI };
      if (!ok || ok(hit)) best = hit;
    });
    return best;
  }

  const sea = (x, z) => { const g = ctx.layers.ground, w = g && g.water ? g.water(x, z) : null; return w !== null && w < 0.3 && !road(x, z, 12, (h) => h.d <= h.hw + h.pave); };
  return { ensure, wall, road, sea, ready: () => ready.size };
}
