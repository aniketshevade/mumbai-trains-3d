/* A small modelling kit for the landmarks: flat arrays of triangles with a colour and a surface id per vertex. Plain
   maths, no three.js, so it runs in a worker. Local frame: x right, y up, z towards the viewer of the front.
   k.at(x, z, turn, fn) places a sub-frame; k.edge(p, q, fn) stands fn on a footprint edge facing outwards. */

// surface ids, read by the shader in landmarks.js
export const S = { ashlar: 0, basalt: 1, plaster: 2, tile: 3, metal: 4, smooth: 5, glass: 6, glow: 7, punched: 8, curtain: 9, gilt: 10, leaf: 11, grass: 12, jali: 13 };

const hex = (h) => [parseInt(h.slice(1, 3), 16), parseInt(h.slice(3, 5), 16), parseInt(h.slice(5, 7), 16)];
export const TAU = Math.PI * 2;
export const hash = (n) => { const s = Math.sin(n * 91.3458) * 47453.5453; return s - Math.floor(s); };

/* ---------- footprints ---------- */
export const area2 = (p) => p.reduce((s, a, i) => { const b = p[(i + 1) % p.length]; return s + a[0] * b[1] - b[0] * a[1]; }, 0);
export const outward = (p) => (area2(p) > 0 ? p.slice().reverse() : p);     // so that (-dz, dx) points out of the shape
export const centre = (p) => p.reduce((s, a) => [s[0] + a[0] / p.length, s[1] + a[1] / p.length], [0, 0]);
// the tightest box round a footprint: centre, the turn of its long axis, long and short sides
export function box2(p) {
  let best = null;
  for (let i = 0; i < p.length; i++) {
    const a = p[i], b = p[(i + 1) % p.length], l = Math.hypot(b[0] - a[0], b[1] - a[1]); if (l < 1) continue;
    const c = (b[0] - a[0]) / l, s = (b[1] - a[1]) / l; let u0 = 1e9, u1 = -1e9, v0 = 1e9, v1 = -1e9;
    for (const [x, z] of p) { const u = x * c + z * s, v = -x * s + z * c; u0 = Math.min(u0, u); u1 = Math.max(u1, u); v0 = Math.min(v0, v); v1 = Math.max(v1, v); }
    const A = (u1 - u0) * (v1 - v0);
    if (!best || A < best.A) { const u = (u0 + u1) / 2, v = (v0 + v1) / 2; best = { A, x: u * c - v * s, z: u * s + v * c, w: u1 - u0, d: v1 - v0, dir: Math.atan2(s, c) }; }
  }
  if (best.d > best.w) { [best.w, best.d] = [best.d, best.w]; best.dir += Math.PI / 2; }
  return best;                                                                // dir: angle of the long axis from +x towards +z
}
export function offset(p, d) {                                               // grow (d > 0) or shrink a polygon by mitres
  const n = p.length, out = [];
  for (let i = 0; i < n; i++) {
    const a = p[(i + n - 1) % n], b = p[i], c = p[(i + 1) % n], unit = (u, v) => { const l = Math.hypot(v[0] - u[0], v[1] - u[1]) || 1; return [-(v[1] - u[1]) / l, (v[0] - u[0]) / l]; };
    const n1 = unit(a, b), n2 = unit(b, c), k = 1 + n1[0] * n2[0] + n1[1] * n2[1], m = Math.min(1 / Math.max(0.25, k), 2);
    out.push([b[0] + (n1[0] + n2[0]) * m * d, b[1] + (n1[1] + n2[1]) * m * d]);
  }
  return out;
}
export function earcut(p) {                                                  // simple polygon -> triangles (indices)
  const idx = p.map((_, i) => i); if (area2(p) < 0) idx.reverse(); const out = [];
  const cross = (a, b, c) => (b[0] - a[0]) * (c[1] - a[1]) - (b[1] - a[1]) * (c[0] - a[0]);
  let guard = 0;
  while (idx.length > 3 && guard++ < 4000) {
    let cut = -1;
    for (let i = 0; i < idx.length; i++) {
      const a = p[idx[(i + idx.length - 1) % idx.length]], b = p[idx[i]], c = p[idx[(i + 1) % idx.length]]; if (cross(a, b, c) <= 1e-9) continue;
      let ok = true;
      for (const j of idx) { const q = p[j]; if (q === a || q === b || q === c) continue; if (cross(a, b, q) >= 0 && cross(b, c, q) >= 0 && cross(c, a, q) >= 0) { ok = false; break; } }
      if (ok) { cut = i; break; }
    }
    if (cut < 0) cut = 0;
    out.push([idx[(cut + idx.length - 1) % idx.length], idx[cut], idx[(cut + 1) % idx.length]]); idx.splice(cut, 1);
  }
  if (idx.length === 3) out.push([idx[0], idx[1], idx[2]]);
  return out;
}

export function makeKit(lod = 0) {
  const P = [], N = [], C = [];
  let col = [200, 190, 170], surf = 0, M = [0, 0, 0, 1, 0];                  // frame: x, y, z, cos, sin
  const W = (p) => [M[0] + p[0] * M[3] + p[2] * M[4], M[1] + p[1], M[2] - p[0] * M[4] + p[2] * M[3]];
  const R = (n) => [n[0] * M[3] + n[2] * M[4], n[1], -n[0] * M[4] + n[2] * M[3]];
  const vert = (p, n) => { P.push(p[0], p[1], p[2]); N.push(n[0], n[1], n[2]); C.push(col[0], col[1], col[2], surf); };
  const k = {
    P, N, C, lod,
    use(s, c) { surf = s; if (c) col = hex(c); return k; },
    tri(a, b, c) {
      a = W(a); b = W(b); c = W(c);
      const ux = b[0] - a[0], uy = b[1] - a[1], uz = b[2] - a[2], vx = c[0] - a[0], vy = c[1] - a[1], vz = c[2] - a[2];
      const n = [uy * vz - uz * vy, uz * vx - ux * vz, ux * vy - uy * vx], l = Math.hypot(...n); if (l < 1e-6) return;
      n[0] /= l; n[1] /= l; n[2] /= l; vert(a, n); vert(b, n); vert(c, n);
    },
    quad(a, b, c, d) { k.tri(a, b, c); k.tri(a, c, d); },
    smooth(a, na, b, nb, c, nc) { vert(W(a), R(na)); vert(W(b), R(nb)); vert(W(c), R(nc)); },
    push(x, y, z, turn) {
      const was = M, p = W([x, y, z]), c = Math.cos(turn), s = Math.sin(turn);
      M = [p[0], p[1], p[2], was[3] * c - was[4] * s, was[4] * c + was[3] * s]; return was;
    },
    at(x, z, turn, fn, y = 0) { const was = k.push(x, y, z, turn); fn(); M = was; },
    // stand on the footprint edge p -> q (outward ring): +x runs along it from 0, +z points out
    edge(p, q, fn) {
      const L = Math.hypot(q[0] - p[0], q[1] - p[1]); if (L < 0.3) return;
      const nx = -(q[1] - p[1]) / L, nz = (q[0] - p[0]) / L, turn = Math.atan2(nx, nz), rx = Math.cos(turn), rz = -Math.sin(turn);
      const start = rx * (q[0] - p[0]) + rz * (q[1] - p[1]) > 0 ? p : q;
      k.at(start[0], start[1], turn, () => fn(L));
    },
    edges(poly, fn) { const r = outward(poly); r.forEach((p, i) => k.edge(p, r[(i + 1) % r.length], (L) => fn(L, i))); },

    /* ---------- solids ---------- */
    box(x0, y0, z0, x1, y1, z1, bottom = y0 > 2.5) {
      k.quad([x0, y0, z1], [x1, y0, z1], [x1, y1, z1], [x0, y1, z1]); k.quad([x1, y0, z0], [x0, y0, z0], [x0, y1, z0], [x1, y1, z0]);
      k.quad([x1, y0, z1], [x1, y0, z0], [x1, y1, z0], [x1, y1, z1]); k.quad([x0, y0, z0], [x0, y0, z1], [x0, y1, z1], [x0, y1, z0]);
      k.quad([x0, y1, z1], [x1, y1, z1], [x1, y1, z0], [x0, y1, z0]); if (bottom) k.quad([x0, y0, z0], [x1, y0, z0], [x1, y0, z1], [x0, y0, z1]);
    },
    cube(cx, y, cz, w, h, d) { k.box(cx - w / 2, y, cz - d / 2, cx + w / 2, y + h, cz + d / 2); },
    walls(poly, y0, y1) { const r = outward(poly); r.forEach((a, i) => { const b = r[(i + 1) % r.length]; k.quad([b[0], y0, b[1]], [a[0], y0, a[1]], [a[0], y1, a[1]], [b[0], y1, b[1]]); }); },
    cap(poly, y) { for (const [a, b, c] of earcut(poly)) k.tri([poly[a][0], y, poly[a][1]], [poly[c][0], y, poly[c][1]], [poly[b][0], y, poly[b][1]]); },
    prism(poly, y0, y1) { k.walls(poly, y0, y1); k.cap(poly, y1); },
    // a sloping band from a footprint up to the same shape moved in (a hipped or mansard roof), flat on top
    hip(poly, y, inset, rise, over = 0.5, top = true) {
      const r = outward(poly), a = offset(r, over), b = offset(r, -inset);
      a.forEach((p, i) => { const j = (i + 1) % a.length; k.quad([a[j][0], y, a[j][1]], [p[0], y, p[1]], [b[i][0], y + rise, b[i][1]], [b[j][0], y + rise, b[j][1]]); });
      if (top) k.cap(b, y + rise); return b;
    },
    /* round things about a vertical axis: profile [[radius, y], ...]; a gap in smoothness is a repeated point */
    lathe(cx, cz, prof, seg = 16, phase = 0, flat = seg <= 8) {
      const pt = (i, t) => { const a = t / seg * TAU + phase; return [cx + Math.cos(a) * prof[i][0], prof[i][1], cz + Math.sin(a) * prof[i][0]]; };
      for (let i = 0; i + 1 < prof.length; i++) {
        const dr = prof[i + 1][0] - prof[i][0], dy = prof[i + 1][1] - prof[i][1], l = Math.hypot(dr, dy); if (l < 1e-4) continue;
        const nm = (t) => { const a = t / seg * TAU + phase; return [Math.cos(a) * dy / l, -dr / l, Math.sin(a) * dy / l]; };
        for (let t = 0; t < seg; t++) {
          const a = pt(i, t), b = pt(i, t + 1), c = pt(i + 1, t + 1), d = pt(i + 1, t);
          if (flat) { k.tri(a, c, b); k.tri(a, d, c); continue; }
          const n0 = nm(t), n1 = nm(t + 1);
          if (prof[i][0] > 0.01) k.smooth(a, n0, c, n1, b, n1); if (prof[i + 1][0] > 0.01) k.smooth(a, n0, d, n0, c, n1);
        }
      }
    },
    cyl(cx, cz, y0, y1, r, seg = 12, r1 = r) { k.lathe(cx, cz, [[r, y0], [r1, y1], [0, y1]], seg, Math.PI / seg); },
    cone(cx, cz, y, r, h, seg = 8) { k.lathe(cx, cz, [[r, y], [0, y + h]], seg, Math.PI / seg); },
    dome(cx, cz, y, r, h, seg = 24, point = 0.0, flat = false) {              // point > 0: drawn up to a tip
      const n = k.lod ? 4 : 8, pr = [];
      for (let i = 0; i <= n; i++) { const a = i / n * Math.PI / 2; pr.push([Math.cos(a) * r * (1 - point * Math.sin(a) * i / n * 0.3), y + Math.sin(a) * h * (1 - point) + h * point * (i / n) ** 3]); }
      k.lathe(cx, cz, pr, seg, Math.PI / seg, flat);
    },
    onion(cx, cz, y, r, h, seg = 20) { k.lathe(cx, cz, [[.84, 0], [.99, .12], [1.04, .24], [1, .38], [.86, .52], [.6, .66], [.32, .77], [.14, .87], [.07, .93], [0, 1]].map(([a, b]) => [a * r, y + b * h]), seg, Math.PI / seg, false); },
    // stone ribs running up a dome
    ribs(cx, cz, y, r, h, n, w, point = 0.0, onion = false) {
      const prof = onion ? [[.84, 0], [1.04, .24], [.86, .52], [.6, .66], [.32, .77], [.08, .93]].map(([a, b]) => [a * r, b * h]) : Array.from({ length: 7 }, (_, i) => { const a = i / 6 * 1.45; return [Math.cos(a) * r * (1 - point * Math.sin(a) * i / 6 * 0.3), Math.sin(a) * h * (1 - point) + h * point * (i / 6) ** 3]; });
      for (let j = 0; j < n; j++) {
        const t = j / n * TAU, ct = Math.cos(t), st = Math.sin(t), P2 = (i, side, out) => [cx + ct * (prof[i][0] + out) - st * side, y + prof[i][1] + out * 0.3, cz + st * (prof[i][0] + out) + ct * side];
        for (let i = 0; i + 1 < prof.length; i++) {
          k.quad(P2(i, -w / 2, w), P2(i, w / 2, w), P2(i + 1, w / 2, w), P2(i + 1, -w / 2, w));
          k.quad(P2(i, -w / 2, 0), P2(i, -w / 2, w), P2(i + 1, -w / 2, w), P2(i + 1, -w / 2, 0)); k.quad(P2(i, w / 2, w), P2(i, w / 2, 0), P2(i + 1, w / 2, 0), P2(i + 1, w / 2, w));
        }
      }
    },
    finial(cx, cz, y, h, r = h * 0.12) { k.lathe(cx, cz, [[r * .4, y], [r * .4, y + h * .25], [r, y + h * .36], [r * .35, y + h * .48], [r * .7, y + h * .58], [r * .2, y + h * .68], [r * .12, y + h], [0, y + h]], 6); },
    // a little open dome on posts (chhatri)
    chhatri(cx, cz, y, r, h, stone, dome, onion = true) {
      const s = surf, c = col; k.use(S.ashlar, stone);
      k.cyl(cx, cz, y, y + 0.35, r * 1.15, 8);
      for (let i = 0; i < 8; i += k.lod ? 2 : 1) { const a = i / 8 * TAU + 0.39; k.cube(cx + Math.cos(a) * r * 0.85, y + 0.35, cz + Math.sin(a) * r * 0.85, r * 0.18, h, r * 0.18); }
      k.cyl(cx, cz, y + h + 0.35, y + h + 0.75, r * 1.2, 8);
      k.use(S.smooth, dome); if (onion) k.onion(cx, cz, y + h + 0.75, r, r * 1.5, 12); else k.dome(cx, cz, y + h + 0.75, r, r, 12);
      k.use(S.gilt, '#c9a24a'); k.finial(cx, cz, y + h + 0.6 + r * (onion ? 1.5 : 1), r * 0.9); surf = s; col = c;
    },
    // a slender corner pinnacle
    pinnacle(cx, cz, y, w, h) { k.cube(cx, y, cz, w, h * 0.55, w); k.cube(cx, y + h * 0.55, cz, w * 1.35, w * 0.25, w * 1.35); k.lathe(cx, cz, [[w * 0.62, y + h * 0.55 + w * 0.25], [0, y + h]], 4, Math.PI / 4); },

    /* ---------- walls with openings: in the frame of an edge, centred on x = cx, front face at z ---------- */
    // the curve of an arch from the left spring to the right one; point 0 is round, 0.3 a Gothic point
    curve(cx, aw, spring, point = 0, n = k.lod ? 4 : aw > 4 ? 12 : 6) {
      const a = aw / 2, out = [], Rr = a * (1 + point), off = Rr - a, apex = Math.sqrt(Rr * Rr - off * off), end = Math.atan2(apex, -off), m = Math.ceil(n / 2);
      for (let i = 0; i <= m; i++) { const t = Math.PI - (Math.PI - end) * i / m; out.push([cx + off + Math.cos(t) * Rr, spring + Math.sin(t) * Rr]); }
      for (let i = m - 1; i >= 0; i--) out.push([2 * cx - out[i][0], out[i][1]]);
      return out;
    },
    // a slab w wide from y0 to y1 with an arched opening cut from its foot, `t` thick, back towards -z
    archWall(cx, y0, y1, w, aw, spring, point, z, t, back = false) {
      const c = k.curve(cx, aw, spring, point), l = cx - w / 2, r = cx + w / 2, a = cx - aw / 2, b = cx + aw / 2;
      const face = (zz) => {
        if (a - l > 0.01) k.quad([l, y0, zz], [a, y0, zz], [a, y1, zz], [l, y1, zz]);
        if (r - b > 0.01) k.quad([b, y0, zz], [r, y0, zz], [r, y1, zz], [b, y1, zz]);
        for (let i = 0; i + 1 < c.length; i++) k.quad([c[i][0], c[i][1], zz], [c[i + 1][0], c[i + 1][1], zz], [c[i + 1][0], y1, zz], [c[i][0], y1, zz]);
      };
      face(z); if (back) face(z - t);
      const inner = [[a, y0], ...c, [b, y0]];                              // the reveal, which is what gives depth
      for (let i = 0; i + 1 < inner.length; i++) k.quad([inner[i][0], inner[i][1], z - t], [inner[i + 1][0], inner[i + 1][1], z - t], [inner[i + 1][0], inner[i + 1][1], z], [inner[i][0], inner[i][1], z]);
    },
    archFill(cx, y0, aw, spring, point, z) {                               // a flat arched panel (glass, door)
      const c = k.curve(cx, aw, spring, point), a = cx - aw / 2, b = cx + aw / 2;
      k.quad([a, y0, z], [b, y0, z], [b, spring, z], [a, spring, z]);
      for (let i = 0; i + 1 < c.length; i++) k.tri([cx, spring, z], [c[i + 1][0], c[i + 1][1], z], [c[i][0], c[i][1], z]);
    },
    // moulding rings round an arch, for doorways and great arches
    archivolt(cx, aw, spring, point, z, wide, proud) {
      const a = k.curve(cx, aw, spring, point), b = k.curve(cx, aw + wide * 2, spring, point);
      for (let i = 0; i + 1 < a.length; i++) {
        k.quad([a[i][0], a[i][1], z + proud], [a[i + 1][0], a[i + 1][1], z + proud], [b[i + 1][0], b[i + 1][1], z + proud], [b[i][0], b[i][1], z + proud]);
        k.quad([b[i][0], b[i][1], z], [b[i][0], b[i][1], z + proud], [b[i + 1][0], b[i + 1][1], z + proud], [b[i + 1][0], b[i + 1][1], z]);
        k.quad([a[i][0], a[i][1], z + proud], [a[i][0], a[i][1], z], [a[i + 1][0], a[i + 1][1], z], [a[i + 1][0], a[i + 1][1], z + proud]);
      }
    },
    // a framed window standing on a wall face at z: stone surround proud of the glass, so it reads as recessed
    window(cx, y, aw, h, point, frame, glass = '#3b4650', z = 0, deep = 0.3) {
      const s = surf, c = col, sp = y + h - aw / 2 * (1 + point * 0.6);
      k.use(S.glass, glass); if (point < 0) k.quad([cx - aw / 2, y, z + 0.04], [cx + aw / 2, y, z + 0.04], [cx + aw / 2, y + h, z + 0.04], [cx - aw / 2, y + h, z + 0.04]); else k.archFill(cx, y, aw, sp, point, z + 0.04);
      k.use(S.ashlar, frame); const f = Math.min(0.34, aw * 0.18);
      if (point < 0) { k.box(cx - aw / 2 - f, y, z, cx - aw / 2, y + h, z + deep, true); k.box(cx + aw / 2, y, z, cx + aw / 2 + f, y + h, z + deep, true); k.box(cx - aw / 2 - f, y + h, z, cx + aw / 2 + f, y + h + f, z + deep, true); }
      else if (!k.lod) k.archWall(cx, y, sp + aw / 2 * (1 + point * 0.6) + f, aw + f * 2, aw, sp, point, z + deep, deep);
      if (!k.lod) k.box(cx - aw / 2 - f * 1.3, y - 0.22, z, cx + aw / 2 + f * 1.3, y, z + deep + 0.12, true);
      surf = s; col = c;
    },
    // a moulding along a face from x0 to x1: two stepped courses, small brackets under it near by
    cornice(x0, x1, y, h, proj, corbels = false, z = 0) {
      k.box(x0, y, z - 0.1, x1, y + h * 0.5, z + proj * 0.55, true); k.box(x0 - 0.05, y + h * 0.5, z - 0.1, x1 + 0.05, y + h, z + proj, true);
      if (corbels && !k.lod) for (let x = x0 + 0.4; x < x1 - 0.3; x += 1.4) k.box(x, y - h * 0.6, z, x + 0.28, y, z + proj * 0.45, true);
    },
    balustrade(x0, x1, y, h = 1.1, z = 0) {
      k.box(x0, y + h - 0.18, z - 0.25, x1, y + h, z + 0.05, true); k.box(x0, y, z - 0.25, x1, y + 0.16, z + 0.05, false);
      if (k.lod) return;
      for (let x = x0 + 0.3; x < x1 - 0.1; x += 0.8) { k.quad([x, y + 0.16, z - 0.05], [x + 0.22, y + 0.16, z - 0.05], [x + 0.22, y + h - 0.18, z - 0.05], [x, y + h - 0.18, z - 0.05]); }
    },
    merlons(x0, x1, y, w = 0.9, h = 0.9, z = 0) { if (k.lod) return; for (let x = x0 + w * 0.5; x < x1 - w * 0.5; x += w * 2) { k.box(x - w / 2, y, z - 0.35, x + w / 2, y + h * 0.65, z, false); k.tri([x - w / 2, y + h * 0.65, z], [x + w / 2, y + h * 0.65, z], [x, y + h, z - 0.17]); k.tri([x + w / 2, y + h * 0.65, z - 0.35], [x - w / 2, y + h * 0.65, z - 0.35], [x, y + h, z - 0.17]); k.tri([x - w / 2, y + h * 0.65, z - 0.35], [x - w / 2, y + h * 0.65, z], [x, y + h, z - 0.17]); k.tri([x + w / 2, y + h * 0.65, z], [x + w / 2, y + h * 0.65, z - 0.35], [x, y + h, z - 0.17]); } },
    // a triangular gable standing on a face, with a coping along its slopes
    gable(cx, y, w, rise, z = 0, t = 0.6, coping = null) {
      const a = [cx - w / 2, y, z], b = [cx + w / 2, y, z], c = [cx, y + rise, z], a2 = [a[0], y, z - t], b2 = [b[0], y, z - t], c2 = [cx, y + rise, z - t];
      k.tri(a, b, c); k.tri(b2, a2, c2); k.quad(a2, a, c, c2); k.quad(b, b2, c2, c);
      if (coping) { const s = surf, o = col; k.use(S.ashlar, coping); const e = 0.45; for (const [p, q] of [[a, c], [c, b]]) { k.quad([p[0], p[1], z + 0.2], [q[0], q[1], z + 0.2], [q[0], q[1] + e, z + 0.2], [p[0], p[1] + e, z + 0.2]); k.quad([p[0], p[1] + e, z + 0.2], [q[0], q[1] + e, z + 0.2], [q[0], q[1] + e, z - t - 0.1], [p[0], p[1] + e, z - t - 0.1]); } surf = s; col = o; }
    },
    // a pitched roof over a box in the current frame, ridge along x; gable ends are drawn in the wall colour
    roof(cx, y, cz, len, wid, rise, over, roofCol, wallCol = null, s = S.tile, hipped = 0) {
      const was = [surf, col], x0 = cx - len / 2, x1 = cx + len / 2, z0 = cz - wid / 2, z1 = cz + wid / 2, hx = hipped * wid / 2;
      k.use(s, roofCol); const e = over;
      k.quad([x0 - e, y, z1 + e], [x1 + e, y, z1 + e], [x1 + e - hx, y + rise, cz], [x0 - e + hx, y + rise, cz]);
      k.quad([x1 + e, y, z0 - e], [x0 - e, y, z0 - e], [x0 - e + hx, y + rise, cz], [x1 + e - hx, y + rise, cz]);
      if (hipped) { k.tri([x1 + e, y, z1 + e], [x1 + e, y, z0 - e], [x1 + e - hx, y + rise, cz]); k.tri([x0 - e, y, z0 - e], [x0 - e, y, z1 + e], [x0 - e + hx, y + rise, cz]); }
      else if (wallCol) { k.use(S.ashlar, wallCol); k.tri([x1, y, z1], [x1, y, z0], [x1, y + rise * wid / (wid + 2 * e), cz]); k.tri([x0, y, z0], [x0, y, z1], [x0, y + rise * wid / (wid + 2 * e), cz]); }
      if (!k.lod) { k.use(S.smooth, '#7c6253'); k.box(x0 - e + hx, y + rise - 0.1, cz - 0.18, x1 + e - hx, y + rise + 0.22, cz + 0.18, false); }
      [surf, col] = was;
    },
  };
  return k;
}
