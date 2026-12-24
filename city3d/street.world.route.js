/* Road paths for the map, in a pool worker: A* over the road pieces round both ends, joined for long trips by the baked
   main roads (scripts/build_3d_routes.py). Pieces share their end points exactly, which is what joins the graph. */
import * as geo from './geo.js';
import { roadsOf } from './layers/roads.data.js';

const X0 = 11400, Y0 = 7200, U = geo.TILE / 8192, SPAN = 4194304, WRONG = 6;
const local = (x, z) => [(x / 8192 + X0) / 16384 * geo.WORLD - geo.MX0 * geo.WORLD, (z / 8192 + Y0) / 16384 * geo.WORLD - geo.MY0 * geo.WORLD];
const units = (x, z) => [((x / geo.WORLD + geo.MX0) * 16384 - X0) * 8192, ((z / geo.WORLD + geo.MY0) * 16384 - Y0) * 8192];

let main = null;
const loadMain = (root) => main || (main = geo.gunzip(new URL('data/3d/roads/main.json.gz', root).href).then((buf) => {
  const b = new Uint8Array(buf), out = []; let i = 0, x = 0, z = 0;
  const vint = () => { let v = 0, m = 1, c; do { c = b[i++]; v += (c & 127) * m; m *= 128; } while (c >= 128); return v; };
  const sint = () => { const v = vint(); return v % 2 ? -(v + 1) / 2 : v / 2; };
  while (i < b.length) { const one = b[i++], n = vint(), p = new Array(n * 2); for (let j = 0; j < n; j++) { x += sint(); z += sint(); p[2 * j] = x; p[2 * j + 1] = z; } out.push({ p, one }); }
  return out;
}).catch((e) => { main = null; console.warn('street route:', e.message); return []; }));

const cache = new Map();                                      // tile -> pieces in the same units
async function tileRoads(root, tx, ty) {
  const k = tx * 65536 + ty; let t = cache.get(k);
  if (!t) {
    t = roadsOf(root, tx, ty).then(({ pieces }) => pieces.filter((p) => p.cls <= 9 && !(p.flags & 8) && p.pts.length >= 4).map((p) => ({
      p: Array.from(p.pts, (v, i) => Math.round(v / U) + (i % 2 ? ty - Y0 : tx - X0) * 8192), one: p.flags & 1 })));
    cache.set(k, t); if (cache.size > 60) cache.delete(cache.keys().next().value);
  }
  return t;
}

function graph(lists) {
  const ids = new Map(), nodes = [], out = [], edges = [];
  const node = (x, z) => { const k = x * SPAN + z; let n = ids.get(k); if (n === undefined) { ids.set(k, n = nodes.length / 2); nodes.push(x, z); out.push([]); } return n; };
  for (const list of lists) for (const { p, one } of list) {
    const m = p.length; let len = 0; for (let j = 2; j < m; j += 2) len += Math.hypot(p[j] - p[j - 2], p[j + 1] - p[j - 1]);
    const e = { p, one, len, a: node(p[0], p[1]), b: node(p[m - 2], p[m - 1]) };
    edges.push(e); out[e.a].push(e); out[e.b].push(e);
  }
  return { nodes, out, edges };
}

/* the pieces nearest a point, several of them so that a dead end nearby does not lose the route */
function snaps(edges, x, z) {
  const best = [];
  for (const e of edges) {
    const p = e.p; let d = 1e18, at = 0, sx = 0, sz = 0, seg = 0, s = 0;
    for (let j = 2; j < p.length; j += 2) {
      const ax = p[j - 2], az = p[j - 1], dx = p[j] - ax, dz = p[j + 1] - az, l2 = dx * dx + dz * dz || 1, t = Math.max(0, Math.min(1, ((x - ax) * dx + (z - az) * dz) / l2));
      const u = (x - ax - dx * t) ** 2 + (z - az - dz * t) ** 2;
      if (u < d) { d = u; sx = ax + dx * t; sz = az + dz * t; seg = j; at = s + Math.sqrt(l2) * t; }
      s += Math.sqrt(l2);
    }
    d = Math.sqrt(d);
    if (best.length < 8 || d < best[best.length - 1].d) { best.push({ e, d, at, x: sx, z: sz, seg }); best.sort((a, b) => a.d - b.d); if (best.length > 8) best.pop(); }
  }
  return best.length ? best.filter((c) => c.d <= best[0].d + 40 / U) : best;
}

class Heap {
  constructor() { this.k = []; this.v = []; }
  push(k, v) { const K = this.k, V = this.v; let i = K.length; while (i) { const j = (i - 1) >> 1; if (K[j] <= k) break; K[i] = K[j]; V[i] = V[j]; i = j; } K[i] = k; V[i] = v; }
  pop() {
    const K = this.k, V = this.v, top = V[0], k = K.pop(), v = V.pop(), n = K.length;
    if (n) { let i = 0; for (;;) { let c = 2 * i + 1; if (c >= n) break; if (c + 1 < n && K[c + 1] < K[c]) c++; if (K[c] >= k) break; K[i] = K[c]; V[i] = V[c]; i = c; } K[i] = k; V[i] = v; }
    return top;
  }
  get size() { return this.k.length; }
}

/* wrong: how much dearer a metre against a one-way is (Infinity: not allowed) */
function search(g, from, to, goal, wrong) {
  const n = g.out.length, cost = new Float64Array(n).fill(Infinity), via = new Array(n), heap = new Heap(), ends = new Map();
  const h = (i) => Math.hypot(g.nodes[2 * i] - goal[0], g.nodes[2 * i + 1] - goal[1]);
  const relax = (i, c, how) => { if (c < cost[i]) { cost[i] = c; via[i] = how; heap.push(c + h(i), i); } };
  let best = Infinity, last = null;
  for (const t of to) for (const [i, len, f] of [[t.e.a, t.at, 1], [t.e.b, t.e.len - t.at, t.e.one ? wrong : 1]]) { const c = t.d * 8 + len * f; if (!ends.has(i) || c < ends.get(i).c) ends.set(i, { c, t, end: i === t.e.a ? 0 : 1 }); }
  for (const s of from) {
    relax(s.e.b, s.d * 8 + (s.e.len - s.at), { s, end: 1 }); relax(s.e.a, s.d * 8 + s.at * (s.e.one ? wrong : 1), { s, end: 0 });
    for (const t of to) if (t.e === s.e && (!s.e.one || t.at >= s.at || wrong < Infinity)) { const c = (s.d + t.d) * 8 + Math.abs(t.at - s.at) * (s.e.one && t.at < s.at ? wrong : 1); if (c < best) { best = c; last = { s, t }; } }
  }
  const done = new Uint8Array(n);
  while (heap.size) {
    const i = heap.pop(); if (done[i]) continue; done[i] = 1;
    if (cost[i] + h(i) >= best) break;
    const end = ends.get(i); if (end && cost[i] + end.c < best) { best = cost[i] + end.c; last = { node: i, t: end.t, end: end.end }; }
    for (const e of g.out[i]) {
      const fwd = e.a === i, j = fwd ? e.b : e.a; if (done[j] || j === i) continue;
      const c = cost[i] + e.len * (fwd || !e.one ? 1 : wrong); if (c < cost[j]) relax(j, c, { e, fwd, from: i });
    }
  }
  return last && { last, via };
}

/* the found way as points in units: start point, whole pieces, finish point */
function trace({ last, via }) {
  const out = [], push = (x, z) => { const n = out.length; if (!n || Math.hypot(x - out[n - 2], z - out[n - 1]) > 1) out.push(x, z); };
  // part of a piece from a snapped point to its end (0: first point, 1: last)
  const toEnd = (c, end, rev) => {
    const p = c.e.p, list = [c.x, c.z];
    if (end) for (let j = c.seg; j < p.length; j += 2) list.push(p[j], p[j + 1]); else for (let j = c.seg - 2; j >= 0; j -= 2) list.push(p[j], p[j + 1]);
    for (let k = 0; k < list.length; k += 2) { const j = rev ? list.length - 2 - k : k; push(list[j], list[j + 1]); }
  };
  if (last.node === undefined) {                              // both ends on one piece
    const { s, t } = last, p = s.e.p; push(s.x, s.z);
    if (t.at >= s.at) for (let j = s.seg; j < t.seg; j += 2) push(p[j], p[j + 1]); else for (let j = s.seg - 2; j >= t.seg; j -= 2) push(p[j], p[j + 1]);
    push(t.x, t.z); return out;
  }
  const chain = []; let i = last.node; while (via[i].e) { chain.push(via[i]); i = via[i].from; }
  toEnd(via[i].s, via[i].end, false);
  for (let k = chain.length - 1; k >= 0; k--) { const { e, fwd } = chain[k], p = e.p; for (let j = 0; j < p.length; j += 2) { const q = fwd ? j : p.length - 2 - j; push(p[q], p[q + 1]); } }
  toEnd(last.t, last.end, true);
  return out;
}
const lengthOf = (p) => { let s = 0; for (let j = 2; j < p.length; j += 2) s += Math.hypot(p[j] - p[j - 2], p[j + 1] - p[j - 1]); return s; };

export async function route(root, x0, z0, x1, z1) {
  const a = units(x0, z0), b = units(x1, z1), straight = Math.hypot(b[0] - a[0], b[1] - a[1]), long = straight > 6000 / U;
  // tiles: all of them between near ends, else only round each end
  const boxes = long ? [[x0 - 1500, z0 - 1500, x0 + 1500, z0 + 1500], [x1 - 1500, z1 - 1500, x1 + 1500, z1 + 1500]]
    : [[Math.min(x0, x1) - 1200, Math.min(z0, z1) - 1200, Math.max(x0, x1) + 1200, Math.max(z0, z1) + 1200]];
  const want = new Map();
  for (const [ax, az, bx, bz] of boxes) {
    const [u0, v0] = units(ax, az), [u1, v1] = units(bx, bz);
    for (let x = Math.floor(u0 / 8192); x <= Math.floor(u1 / 8192); x++) for (let y = Math.floor(v0 / 8192); y <= Math.floor(v1 / 8192); y++) want.set(x * 65536 + y, [x + X0, y + Y0]);
  }
  const lists = await Promise.all([...want.values()].map(([x, y]) => tileRoads(root, x, y)));
  const run = async (withMain) => {
    const g = graph(withMain ? [...lists, await loadMain(root)] : lists), near = g.edges.slice(0, lists.reduce((n, l) => n + l.length, 0)), from = snaps(near, ...a), to = snaps(near, ...b);
    if (!from.length || !to.length) return null;
    // who stands on a carriageway starts on it: the one beside it is behind a hedge or a railing
    if (from[0].d < 6 / U) for (const c of from) if (c.d > from[0].d + 4 / U) c.d += 125 / U;   // search() counts 8 m for one
    const legal = search(g, from, to, b, Infinity), p = legal && trace(legal);
    if (p && lengthOf(p) < straight * 1.7 + 400 / U) return p;
    // one-ways are only inferred: where obeying them means a long way round, or none, ignore them
    const any = search(g, from, to, b, WRONG), q = any && trace(any);
    return q && (!p || lengthOf(q) < lengthOf(p) * .7) ? q : p;
  };
  const p = await run(long) || await run(true);
  if (!p) return null;
  const out = []; for (let j = 0; j < p.length; j += 2) out.push(local(p[j], p[j + 1]));
  return out;
}
