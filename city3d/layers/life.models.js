// Vehicles, people, stalls, boats and cranes, built in code. Front is +x, ground is y = 0, metres.
// Attributes: position, normal, aCol, aPaint (1 takes the instance's first colour, 2 its second), aLamp (1 headlight,
// 2 tail light, 3 glass, 4 lit window, 5 deck or mast lamp), aLimb (1,2 legs, 3,4 arms) with aPivot (its height).

const lin = (hex) => [1, 3, 5].map((i) => Math.pow(parseInt(hex.slice(i, i + 2), 16) / 255, 2.2));
const BLACK = lin('#17181a'), TYRE = lin('#1b1b1d'), HUB = lin('#9a9da2'), GLASS = lin('#1c2730'), WHITE = lin('#dcdad2'), GREY = lin('#6c6f73'), SKIN = lin('#a26f50');

export function builder() {
  const P = [], N = [], C = [], Pt = [], L = [], Li = [], Pv = [];
  const B = {
    limb: 0, pivot: 0,
    tri(a, b, c, col, paint = 0, lamp = 0) {
      const u = [b[0] - a[0], b[1] - a[1], b[2] - a[2]], v = [c[0] - a[0], c[1] - a[1], c[2] - a[2]];
      const n = [u[1] * v[2] - u[2] * v[1], u[2] * v[0] - u[0] * v[2], u[0] * v[1] - u[1] * v[0]], l = Math.hypot(...n) || 1;
      for (const p of [a, b, c]) { P.push(...p); N.push(n[0] / l, n[1] / l, n[2] / l); C.push(...col); Pt.push(paint); L.push(lamp); Li.push(B.limb); Pv.push(B.pivot); }
    },
    quad(a, b, c, d, col, paint, lamp) { B.tri(a, b, c, col, paint, lamp); B.tri(a, c, d, col, paint, lamp); },
    // a solid between two flat rectangles: bottom [x0, x1, z half width, y] and top; faces: front, back, sides, top
    loft(b, t, col, paint = 0, lamp = 0, top = null) {
      const [ax, bx, aw, ay] = b, [cx, dx, cw, cy] = t;
      const p = [[ax, ay, -aw], [bx, ay, -aw], [bx, ay, aw], [ax, ay, aw], [cx, cy, -cw], [dx, cy, -cw], [dx, cy, cw], [cx, cy, cw]];
      B.quad(p[1], p[5], p[6], p[2], col, paint, lamp); B.quad(p[3], p[7], p[4], p[0], col, paint, lamp);
      B.quad(p[2], p[6], p[7], p[3], col, paint, lamp); B.quad(p[0], p[4], p[5], p[1], col, paint, lamp);
      const T = top || { col, paint, lamp }; B.quad(p[4], p[7], p[6], p[5], T.col, T.paint, T.lamp);
    },
    box(x0, x1, y0, y1, z0, z1, col, paint = 0, lamp = 0) {
      const zc = (z0 + z1) / 2, s = P.length; B.loft([x0, x1, (z1 - z0) / 2, y0], [x0, x1, (z1 - z0) / 2, y1], col, paint, lamp);
      for (let i = s + 2; i < P.length; i += 3) P[i] += zc;
    },
    // a greenhouse: glass all round with a painted (or other) roof, and pillars
    cabin(b, t, roof, roofPaint, frame = BLACK, framePaint = 0) {
      B.loft(b, t, GLASS, 0, 3, { col: roof, paint: roofPaint, lamp: 0 });
      const [ax, bx, aw, ay] = b, [cx, dx, cw, cy] = t;
      for (const s of [-1, 1]) for (const [f, g] of [[0, 0], [.52, .52], [1, 1]]) {
        const x = ax + (bx - ax) * f, X = cx + (dx - cx) * g, q = [[x - .045, ay, s * aw * 1.012], [x + .045, ay, s * aw * 1.012], [X + .045, cy, s * cw * 1.012], [X - .045, cy, s * cw * 1.012]];
        if (s > 0) q.reverse(); B.quad(...q, frame, framePaint);
      }
      B.loft([cx - .03, dx + .03, cw * 1.02, cy - .03], [cx + .03, dx - .03, cw * .96, cy + .05], roof, roofPaint);
    },
    wheel(x, z, r, w, sides = 9) {
      const ring = (zz, rr) => Array.from({ length: sides }, (_, i) => { const a = i / sides * 6.2832; return [x + Math.cos(a) * rr, r + Math.sin(a) * rr, zz]; });
      const a = ring(z - w / 2, r), b = ring(z + w / 2, r), out = z > 0 ? 1 : -1, hz = z + out * (w / 2 + .006), h = ring(hz, r * .55);
      for (let i = 0; i < sides; i++) { const j = (i + 1) % sides; B.quad(a[i], a[j], b[j], b[i], TYRE);
        if (out > 0) { B.tri([x, r, z + w / 2], b[i], b[j], TYRE); B.tri([x, r, hz + .004], h[i], h[j], HUB); } else { B.tri([x, r, z - w / 2], a[j], a[i], TYRE); B.tri([x, r, hz - .004], h[j], h[i], HUB); } }
    },
    lamps(x, y, w, lamp, size = .22) { for (const s of [-1, 1]) B.box(x - .025, x + .025, y, y + .13, s * w - size / 2, s * w + size / 2, lamp === 1 ? [.8, .78, .7] : [.45, .015, .01], 0, lamp); },
    geometry(THREE) {
      const g = new THREE.BufferGeometry(), f = (a, k) => new THREE.Float32BufferAttribute(a, k);
      g.setAttribute('position', f(P, 3)); g.setAttribute('normal', f(N, 3)); g.setAttribute('aCol', f(C, 3)); g.setAttribute('aPaint', f(Pt, 1)); g.setAttribute('aLamp', f(L, 1)); g.setAttribute('aLimb', f(Li, 1)); g.setAttribute('aPivot', f(Pv, 1));
      g.userData.shared = true; g.userData.tris = P.length / 9; return g;
    },
  };
  return B;
}

/* ---------- road vehicles ---------- */
// Smooth lofted bodies, three detail levels each. Own vertex format: position, normal, aCol, aPaint, aLamp (what the
// surface is, below) and aW = (wheel radius, wheel centre x, nearer and farther edge in metres of this level).
// aLamp: 1 head lamp, 2 tail lamp, 3 glass, 4 bus window, 5 lit sign, 6 paint, 7 chrome, 8 rubber, 9 canvas,
// 11 helmet, 20 rider, 21 rider's helmet, 22 pillion, 23 pillion's helmet (20+ are left out on parked ones).
// On glass aCol is (driver's x, sill height, 0): the shader draws the seats and driver behind it.
export const LEVELS = [[0, 30], [30, 120], [120, 0]];
const PAINTM = 6, CHROME = 7, RUBBER = 8, CANVAS = 9;
const GAP = lin('#4a4d52'), ALLOY = lin('#b4b8bc'), DARK = lin('#0d0e10'), YELLOW = lin('#eeb300'), RED = lin('#b01c17'), CREAM = lin('#e3d7b0'), PLY = lin('#f2f0e8'), PLY2 = lin('#e8b800');

const sub = (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]], add = (a, b) => [a[0] + b[0], a[1] + b[1], a[2] + b[2]], mul = (a, k) => [a[0] * k, a[1] * k, a[2] * k];
const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]], dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const unit = (a) => { const l = Math.hypot(a[0], a[1], a[2]); return l > 1e-9 ? [a[0] / l, a[1] / l, a[2] / l] : null; };
const mix = (a, b, t) => a + (b - a) * t;
const interp = (pts, x) => { if (x <= pts[0][0]) return pts[0][1]; for (let i = 1; i < pts.length; i++) if (x <= pts[i][0]) { const [a, b] = [pts[i - 1], pts[i]]; return mix(a[1], b[1], (x - a[0]) / (b[0] - a[0] || 1)); } return pts[pts.length - 1][1]; };

function vbuilder(lv) {
  const P = [], N = [], C = [], Pt = [], L = [], W = [];
  const B = {
    lv, spin: null,
    tri(a, b, c, col, paint = 0, lamp = 0, na, nb, nc) {
      let f = unit(cross(sub(b, a), sub(c, a))); if (!f) return;
      if (!na) na = nb = nc = f;
      else if (dot(f, add(add(na, nb), nc)) < 0) { [b, c] = [c, b]; [nb, nc] = [nc, nb]; }   // the winding follows the normals
      for (const [p, n] of [[a, na], [b, nb], [c, nc]]) { P.push(...p); N.push(...n); C.push(...col); Pt.push(paint); L.push(lamp); W.push(B.spin ? B.spin[0] : 0, B.spin ? B.spin[1] : 0, 0, 0); }
    },
    quad(a, b, c, d, col, paint = 0, lamp = 0) { B.tri(a, b, c, col, paint, lamp); B.tri(a, c, d, col, paint, lamp); },
    geometry(THREE) {
      const g = new THREE.BufferGeometry(), f = (a, k) => new THREE.Float32BufferAttribute(a, k), [lo, hi] = LEVELS[lv];
      for (let i = 0; i < W.length; i += 4) { W[i + 2] = lo; W[i + 3] = hi; }
      g.setAttribute('position', f(P, 3)); g.setAttribute('normal', f(N, 3)); g.setAttribute('aCol', f(C, 3)); g.setAttribute('aPaint', f(Pt, 1)); g.setAttribute('aLamp', f(L, 1)); g.setAttribute('aW', f(W, 4));
      g.userData.shared = true; g.userData.tris = P.length / 9; return g;
    },
  };
  return B;
}

// a skin over half sections (z >= 0, listed from the bottom up to the middle of the top), rows running rear to front;
// smooth inside each band of the section, creased between bands; mirrored to the other side
function skin(B, rows, bands, style, sides = [1, -1]) {
  const R = rows.length;
  for (const [a, b] of bands) {
    const nrm = rows.map((row, i) => row.map((p, j) => {
      if (j < a || j > b) return null;
      const tu = sub(rows[Math.min(R - 1, i + 1)][j], rows[Math.max(0, i - 1)][j]), tv = sub(row[Math.min(b, j + 1)], row[Math.max(a, j - 1)]);
      let n = unit(cross(tu, tv));
      if (!n) for (let k = 1; k < R && !n; k++) for (const m of [i - k, i + k]) if (!n && m >= 0 && m < R) n = unit(cross(tu, sub(rows[m][Math.min(b, j + 1)], rows[m][Math.max(a, j - 1)])));
      n ||= [0, 1, 0];
      if (Math.abs(p[2]) < .002) n = unit([n[0], n[1], 0]) || [0, 1, 0];
      return n;
    }));
    for (let i = 0; i + 1 < R; i++) for (let j = a; j < b; j++) {
      const s = style(i, j); if (!s) continue;
      for (const m of sides) {
        const p = (q) => [q[0], q[1], q[2] * m], v = [p(rows[i][j]), p(rows[i + 1][j]), p(rows[i + 1][j + 1]), p(rows[i][j + 1])], n = [p(nrm[i][j]), p(nrm[i + 1][j]), p(nrm[i + 1][j + 1]), p(nrm[i][j + 1])];
        B.tri(v[0], v[1], v[2], s[0], s[1], s[2], n[0], n[1], n[2]); B.tri(v[0], v[2], v[3], s[0], s[1], s[2], n[0], n[2], n[3]);
      }
    }
  }
}
const lite = (B, rows, bands) => {
  if (B.lv < 2) return [rows, bands];
  const L = rows.length - 1, J = rows[0].length - 1, I = [...new Set([0, Math.round(L * .3), Math.round(L * .7), L])];
  return [I.map((i) => [rows[i][0], rows[i][J >> 1], rows[i][J]]), [[0, 1], [1, 2]]];
};
// the end of a skin: a fan from the middle, slightly domed
function cap(B, row, dir, col, paint, lamp, bulge = .03) {
  const ys = row.map((p) => p[1]), c = [row[0][0] + dir * bulge, (Math.min(...ys) + Math.max(...ys)) / 2, 0];
  const n = (p) => unit([dir, (p[1] - c[1]) * .7, p[2] * .45]);
  for (const m of [1, -1]) {
    const q = row.map((p) => [p[0], p[1], p[2] * m]);
    for (let j = 0; j + 1 < q.length; j++) B.tri(c, q[j], q[j + 1], col, paint, lamp, [dir, 0, 0], n(q[j]), n(q[j + 1]));
    B.tri(c, [q[0][0], q[0][1], 0], q[0], col, paint, lamp, [dir, 0, 0], n([0, q[0][1], 0]), n(q[0]));
  }
}
// a box with rounded edges; plain at the far levels
function rbox(B, cx, cy, cz, sx, sy, sz, r, col, paint = 0, lamp = 0) {
  const h = [sx / 2, sy / 2, sz / 2], c = [cx, cy, cz];
  r = B.lv === 0 && Math.min(sx, sy, sz) > .055 && r > .012 ? Math.min(r, ...h.map((v) => v * .98)) : 0;
  const axis = (k) => (r ? [-h[k], -h[k] + r, h[k] - r, h[k]] : [-h[k], h[k]]);
  const at = (p) => {
    if (!r) return [add(c, p), null];
    const i = p.map((v, k) => Math.max(-h[k] + r, Math.min(h[k] - r, v))), n = unit(sub(p, i)) || [0, 1, 0];
    return [add(c, add(i, mul(n, r))), n];
  };
  for (let k = 0; k < 3; k++) for (const s of [-1, 1]) {
    const u = (k + 1) % 3, v = (k + 2) % 3, U = axis(u), V = axis(v);
    for (let i = 0; i + 1 < U.length; i++) for (let j = 0; j + 1 < V.length; j++) {
      const q = [[i, j], [i + 1, j], [i + 1, j + 1], [i, j + 1]].map(([a, b]) => { const p = [0, 0, 0]; p[k] = s * h[k]; p[u] = U[a]; p[v] = V[b]; return at(p); });
      if (s < 0) q.reverse();
      B.tri(q[0][0], q[1][0], q[2][0], col, paint, lamp, q[0][1], q[1][1], q[2][1]); B.tri(q[0][0], q[2][0], q[3][0], col, paint, lamp, q[0][1], q[2][1], q[3][1]);
    }
  }
}
// a round tapered bar between two points
function tube(B, p0, p1, r0, r1, col, paint = 0, lamp = 0, sides = 0, ends = true) {
  sides = B.lv === 0 ? sides || 6 : B.lv === 1 ? 4 : 3;
  const d = unit(sub(p1, p0)); if (!d) return;
  const u = unit(cross(d, Math.abs(d[1]) > .9 ? [1, 0, 0] : [0, 1, 0])), v = cross(d, u);
  const nn = Array.from({ length: sides + 1 }, (_, i) => { const a = i / sides * 6.2832; return add(mul(u, Math.cos(a)), mul(v, Math.sin(a))); });
  for (let i = 0; i < sides; i++) {
    const a = add(p0, mul(nn[i], r0)), b = add(p0, mul(nn[i + 1], r0)), c = add(p1, mul(nn[i + 1], r1)), e = add(p1, mul(nn[i], r1));
    B.tri(a, b, c, col, paint, lamp, nn[i], nn[i + 1], nn[i + 1]); B.tri(a, c, e, col, paint, lamp, nn[i], nn[i + 1], nn[i]);
    if (ends && B.lv === 0) { B.tri(p0, b, a, col, paint, lamp); B.tri(p1, e, c, col, paint, lamp); }
  }
}
function ball(B, c, rx, ry, rz, col, paint = 0, lamp = 0) {
  const n = B.lv === 0 ? 8 : B.lv === 1 ? 5 : 4, m = B.lv === 0 ? 6 : B.lv === 1 ? 3 : 2;
  const at = (i, j) => { const a = i / n * 6.2832, b = (j / m - .5) * 3.1416, d = [Math.cos(b) * Math.cos(a), Math.sin(b), Math.cos(b) * Math.sin(a)]; return [[c[0] + d[0] * rx, c[1] + d[1] * ry, c[2] + d[2] * rz], unit([d[0] / rx, d[1] / ry, d[2] / rz])]; };
  for (let j = 0; j < m; j++) for (let i = 0; i < n; i++) {
    const a = at(i, j), b = at(i + 1, j), e = at(i + 1, j + 1), f = at(i, j + 1);
    B.tri(a[0], b[0], e[0], col, paint, lamp, a[1], b[1], e[1]); B.tri(a[0], e[0], f[0], col, paint, lamp, a[1], e[1], f[1]);
  }
}
// an oval lamp (or badge-free panel) facing +x or -x, with a thin surround
function oval(B, x, y, z, dir, rz, ry, col, lamp, ring = ALLOY) {
  const n = B.lv === 0 ? 10 : B.lv === 1 ? 6 : 4, tilt = B.lv === 2 ? .7854 : 0;
  const at = (k, i, dx) => { const a = i / n * 6.2832 + tilt, c = Math.cos(a), s = Math.sin(a), e = .75; return [x + dx * dir, y + Math.sign(s) * Math.abs(s) ** e * ry * k, z + Math.sign(c) * Math.abs(c) ** e * rz * k]; };
  for (let i = 0; i < n; i++) {
    B.tri([x + .012 * dir, y, z], at(1, i, 0), at(1, i + 1, 0), col, 0, lamp, [dir, 0, 0], unit([dir, 0, (at(1, i, 0)[2] - z) * 2]), unit([dir, 0, (at(1, i + 1, 0)[2] - z) * 2]));
    if (B.lv === 0 && ring) { const a = at(1, i, -.002), b = at(1.22, i, -.012), c = at(1.22, i + 1, -.012), d = at(1, i + 1, -.002); B.tri(a, b, c, ring, 0, CHROME, [dir, 0, 0], [dir, 0, 0], [dir, 0, 0]); B.tri(a, c, d, ring, 0, CHROME, [dir, 0, 0], [dir, 0, 0], [dir, 0, 0]); }
  }
}
// a number plate with made-up marks: no real number
function plate(B, x, y, z, dir, w, col) {
  const h = .12, q = (z0, z1, y0, y1, d, c) => B.quad([x + d * dir, y0, z + z0 * dir], [x + d * dir, y0, z + z1 * dir], [x + d * dir, y1, z + z1 * dir], [x + d * dir, y1, z + z0 * dir], c);
  q(-w / 2, w / 2, y - h / 2, y + h / 2, 0, col);
  if (B.lv) return;
  for (let k = 0; k < 9; k++) {
    const a = -w * .43 + k * w * .098 + (k > 1 ? .012 : 0) + (k > 5 ? .012 : 0), e = a + w * .066;
    q(a, e, y + .022, y + .036, .003, DARK); q(a, e, y - .036, y - .022, .003, DARK); q(k % 3 ? a : e - w * .018, k % 3 ? a + w * .018 : e, y - .022, y + .022, .003, DARK);
    if (k % 4 !== 1) q(a, e, y - .006, y + .006, .003, DARK);
  }
}
function wheel(B, x, z, r, w) {
  const out = z >= 0 ? 1 : -1, lv = B.lv, n = lv === 0 ? (r > .4 ? 12 : 14) : lv === 1 ? (r > .4 ? 7 : 8) : 6;
  B.spin = [r, x];
  const ring = (zz, rr) => Array.from({ length: n + 1 }, (_, i) => { const a = i / n * 6.2832; return [x + Math.cos(a) * rr, r + Math.sin(a) * rr, z + zz * out]; });
  const band = (z0, r0, z1, r1, col, lamp, smooth) => {
    const a = ring(z0, r0), b = ring(z1, r1), dz = z1 - z0, dr = r1 - r0, l = Math.hypot(dz, dr) || 1;
    const nr = (i, q) => { const t = i / n * 6.2832, s = smooth ? q : .5; const k = smooth ? [dz / l, -dr / l] : [dz / l, -dr / l]; return [Math.cos(t) * k[0], Math.sin(t) * k[0], k[1] * out]; };
    for (let i = 0; i < n; i++) { B.tri(a[i], a[i + 1], b[i + 1], col, 0, lamp, nr(i), nr(i + 1), nr(i + 1)); B.tri(a[i], b[i + 1], b[i], col, 0, lamp, nr(i), nr(i + 1), nr(i)); }
  };
  const hw = w / 2;
  if (lv === 2) { band(-hw, r, hw, r, TYRE, RUBBER); const a = ring(hw, r), h = ring(hw + .005, r * .55); for (let i = 0; i < n; i++) { B.tri([x, r, z + hw * out], a[i], a[i + 1], TYRE, 0, RUBBER); B.tri([x, r, z + (hw + .01) * out], h[i], h[i + 1], HUB, 0, CHROME); } B.spin = null; return; }
  if (lv === 0) { band(-hw, r * .7, -hw * .95, r * .93, TYRE, RUBBER); band(-hw * .95, r * .93, -hw * .6, r, TYRE, RUBBER); band(-hw * .6, r, hw * .6, r, TYRE, RUBBER); band(hw * .6, r, hw * .95, r * .93, TYRE, RUBBER); band(hw * .95, r * .93, hw * .9, r * .68, TYRE, RUBBER); }
  else { band(-hw * .8, r, hw * .8, r, TYRE, RUBBER); band(hw * .8, r, hw, r * .68, TYRE, RUBBER); }
  const rr = r * .68;
  if (lv === 0) {
    band(hw * .9, rr, hw * 1.02, rr * .9, ALLOY, CHROME); band(hw * 1.02, rr * .9, hw * .55, rr * .82, ALLOY, CHROME);
    const a = ring(hw * .55, rr * .82), b = ring(hw * .72, rr * .3), h = ring(hw * .95, rr * .16);
    for (let i = 0; i < n; i++) {
      const spoke = i % 3 < 2; B.quad(a[i], a[i + 1], b[i + 1], b[i], spoke ? ALLOY : GAP, 0, spoke ? CHROME : 0);
      B.quad(b[i], b[i + 1], h[i + 1], h[i], ALLOY, 0, CHROME); B.tri([x, r, z + hw * 1.0 * out], h[i], h[i + 1], HUB, 0, CHROME);
    }
  } else {
    const a = ring(hw, rr), b = ring(hw * 1.05, rr * .35);
    for (let i = 0; i < n; i++) { const spoke = i % 3 === 0; B.quad(a[i], a[i + 1], b[i + 1], b[i], spoke ? GAP : ALLOY, 0, spoke ? 0 : CHROME); B.tri([x, r, z + hw * 1.06 * out], b[i], b[i + 1], HUB, 0, CHROME); }
  }
  B.spin = null;
}

/* ----- cars ----- */
// lower body: deck (side view of its top), arches over the wheels, ends drawn in; returns what the trim needs
function carBody(B, o) {
  const { W, deck, r, wx, sill = .2 } = o, x0 = deck[0][0], x1 = deck[deck.length - 1][0], lv = B.lv, R = r * 1.19;
  const xs = [];
  if (lv === 2) xs.push(x0, x0 + .14, ...deck.slice(1, -1).map((p) => p[0]).filter((x, i) => i % 2 === 0), x1 - .14, x1);
  else {
    xs.push(...deck.map((p) => p[0]), x0 + .05, x0 + .18, x0 + .34, x1 - .05, x1 - .18, x1 - .34);
    for (const c of wx) { const k = lv === 0 ? 6 : 4; for (let i = 0; i <= k; i++) xs.push(c - Math.cos(i / k * 3.1416) * R); xs.push(c - R - .012, c + R + .012); }
    if (lv === 0) for (let x = x0 + .5; x < x1 - .4; x += .55) xs.push(x);
  }
  const X = xs.sort((a, b) => a - b).filter((x, i, a) => x >= x0 - 1e-6 && x <= x1 + 1e-6 && (!i || x - a[i - 1] > .006));
  const wid = (x) => { const e = Math.min(x - x0, x1 - x) / .42; return W / 2 * (e >= 1 ? 1 : .8 + .2 * Math.sqrt(Math.max(0, e * (2 - e)))); };
  const arch = (x) => { let y = 0; for (const c of wx) if (lv < 2 && Math.abs(x - c) <= R) y = Math.max(y, r + Math.sqrt(R * R - (x - c) ** 2)); return y; };
  const bottom = (x) => { const e = Math.max(0, 1 - Math.min(x - x0, x1 - x) / .3); return Math.max(sill + e * e * .14, arch(x)); };
  const sec = (x) => {
    const w = wid(x), d = interp(deck, x), b = bottom(x), y1 = Math.min(b + .08, d - .08), mid = Math.max(y1 + .01, Math.min(.6 * d + .05, d - .09)), sh = Math.max(mid + .01, d - .075);
    const s = [[x, b, w * .9], [x, y1, w * .985], [x, mid, w * 1.0], [x, sh, w * .965], [x, d, w * .875], [x, d + .028, w * .52], [x, d + .04, 0]];
    return lv === 0 ? s : lv === 1 ? [s[0], s[2], s[4], s[6]] : [s[0], s[3], s[6]];
  };
  return { x0, x1, X, rows: X.map(sec), bands: lv === 0 ? [[0, 4], [4, 6]] : lv === 1 ? [[0, 2], [2, 3]] : [[0, 1], [1, 2]], wid, bottom, sec, deckAt: (x) => interp(deck, x), R };
}
// the greenhouse: cab = [[x, roof height there, what the stretch to the next is: 'f' windscreen, 'r' rear glass, 'w' window, 'p' pillar]]
function cabin(B, o, H, roofCol, roofPaint, sillCol) {
  const lv = B.lv, cab = o.cab, top = Math.max(...cab.map((c) => c[1])), info = [o.driver, H.deckAt(o.driver), 0];
  const rows = cab.map(([x, t]) => {
    const b = H.deckAt(x), wb = H.wid(x) * .875, f = Math.max(0, Math.min(1, (t - b) / (top - b))), wt = wb * (1 - .19 * f), g = t - b;
    const s = [[x, b, wb], [x, b + Math.max(0, g - .09), mix(wb, wt, .9)], [x, b + g, wt * .975], [x, b + g + .035 * f, wt * .66], [x, b + g + .048 * f, 0]];
    return lv === 2 ? [s[0], s[2], s[4]] : lv === 1 ? [s[0], s[1], s[2], s[4]] : s;
  });
  const glass = [info, 0, 3], paint = [roofCol, roofPaint, PAINTM];
  const bands = lv === 0 ? [[0, 1], [1, 2], [2, 4]] : lv === 1 ? [[0, 1], [1, 2], [2, 3]] : [[0, 1], [1, 2]];
  skin(B, rows, bands, (i, j) => {
    const k = cab[i][2];
    if (j === 0) return k === 'w' || k === 'f' ? glass : k === 'p' ? [DARK, 0, RUBBER] : paint;
    if (lv < 2 && j === 1) return paint;
    return k === 'f' || k === 'r' ? glass : paint;
  });
  return { rows, info };
}
function car(lv, o) {
  const B = vbuilder(lv), { W, r, deck, cab } = o, w = W / 2, body = o.body || WHITE, bp = o.paint ?? 1;
  const H = carBody(B, o), { x0, x1 } = H, bodyS = [body, bp, PAINTM];
  skin(B, H.rows, H.bands, (i, j) => (lv === 0 && j === 0 ? [DARK, 0, RUBBER] : bodyS));
  cap(B, H.rows[H.rows.length - 1], 1, body, bp, PAINTM, .035); cap(B, H.rows[0], -1, body, bp, PAINTM, .03);
  cabin(B, o, H, o.topCol || body, o.topPaint ?? bp);
  // wheels in their dark wells
  for (const c of o.wx) {
    for (const s of [-1, 1]) wheel(B, c, s * (w - .1), r, .18);
    B.quad([c - H.R, .2, -w * .66], [c + H.R, .2, -w * .66], [c + H.R, r + H.R, -w * .66], [c - H.R, r + H.R, -w * .66], DARK);
    B.quad([c - H.R, .2, w * .66], [c + H.R, .2, w * .66], [c + H.R, r + H.R, w * .66], [c - H.R, r + H.R, w * .66], DARK);
    if (lv === 0) for (const s of [-1, 1]) for (let i = 0; i < 8; i++) {      // the lip of the arch
      const q = (k, R) => { const a = k / 8 * 3.1416, x = c - Math.cos(a) * R; return [x, r + Math.sin(a) * R, s * (H.wid(x) * .992 + .006)]; };
      B.quad(q(i, H.R), q(i + 1, H.R), q(i + 1, H.R + .045), q(i, H.R + .045), DARK, 0, RUBBER);
    }
  }
  const fy = interp(deck, x1 - .1) - .11, ry = interp(deck, x0 + .1) - .14, ew = H.wid(x1), tw = H.wid(x0);
  // bumpers, grille, lamps, plates
  for (const [x, d, hw] of [[x1, 1, ew], [x0, -1, tw]]) if (lv < 2) rbox(B, x - d * .06, .37, 0, .2, .2, hw * 1.96, .09, DARK, 0, RUBBER);
  if (lv < 2) rbox(B, x1 + .02, fy - .06, 0, .05, .14, ew * .82, .024, DARK, 0, 0);
  if (lv === 0) for (let k = 0; k < 2; k++) rbox(B, x1 + .046, fy - .08 + k * .045, 0, .012, .012, ew * .78, .004, ALLOY, 0, CHROME);
  for (const s of [-1, 1]) {
    oval(B, x1 + .022, fy, s * ew * .66, 1, ew * .25, .078, DARK, 0, null); oval(B, x1 + .036, fy, s * ew * .67, 1, ew * .2, .055, [.55, .57, .58], 1);
    if (o.tall) oval(B, x0 - .026, ry + .02, s * tw * .8, -1, .055, .15, [.35, .01, .008], 2, null);
    else oval(B, x0 - .026, ry, s * tw * .68, -1, tw * .2, .065, [.35, .01, .008], 2, null);
  }
  if (lv < 2) { plate(B, x1 + .075, .42, 0, 1, .46, o.plate || PLY); plate(B, x0 - .05, o.tall ? .62 : ry - .02, 0, -1, .46, o.plate || PLY); }
  // mirrors at the foot of the windscreen
  const cowl = cab[cab.length - 1][0], by = H.deckAt(cowl - .15);
  if (lv < 2) for (const s of [-1, 1]) {
    rbox(B, cowl - .2, by + .1, s * (w + .085), .1, .12, .18, .045, o.mirror || body, o.mirror ? 0 : bp, PAINTM);
    tube(B, [cowl - .16, by + .02, s * (w * .9)], [cowl - .2, by + .08, s * (w + .02)], .02, .02, DARK, 0, RUBBER);
  }
  if (lv === 0) {
    const along = (x, k) => { const s = H.sec(x)[k]; return s; };
    const line = (x, s) => { const sec = H.sec(x), sec2 = H.sec(x + .012); for (let j = 1; j < 4; j++) { const p = (q) => [q[0], q[1], s * (q[2] + .004)]; B.quad(p(sec[j]), p(sec2[j]), p(sec2[j + 1]), p(sec[j + 1]), DARK, 0, 0); } };
    const bp2 = cab.filter((c) => c[2] === 'p'), mid = bp2[Math.floor(bp2.length / 2)][0];
    for (const s of [-1, 1]) {
      for (const x of [cowl - .12, mid + .04, mid - .92]) if (x > o.wx[0] + H.R * .7) line(x, s);
      for (const x of [mid + .14, mid - .78]) if (x > o.wx[0] + .1) rbox(B, x, H.deckAt(x) - .14, s * (H.wid(x) * .985 + .012), .13, .032, .022, .012, ALLOY, 0, CHROME);
      rbox(B, (o.wx[0] + o.wx[1]) / 2, .25, s * w * .945, o.wx[1] - o.wx[0] - H.R * 2 - .06, .09, .08, .03, DARK, 0, RUBBER);
    }
    // wipers lying on the screen
    const f = cab.findIndex((c) => c[2] === 'f'), a = cab[cab.length - 1], b = cab[f];
    for (const z of [-.3, .22]) {
      const g = (t, dz) => [mix(a[0], b[0], t), mix(H.deckAt(a[0]), b[1], t) + .048 + .012, z + dz];
      tube(B, g(.04, 0), g(.3, .3), .009, .009, DARK, 0, RUBBER, 4);
    }
    if (o.aerial) tube(B, [cab[1][0] + .05, cab[1][1], -w * .5], [cab[1][0] - .2, cab[1][1] + .28, -w * .5], .006, .004, DARK);
  }
  if (o.extra) o.extra(B, H);
  return B;
}
const HATCH = { W: 1.62, r: .3, wx: [-1.25, 1.22], driver: .2,
  deck: [[-1.85, .76], [-1.8, .95], [-1.66, 1.01], [.9, .97], [1.35, .88], [1.68, .79], [1.85, .63]],
  cab: [[-1.76, .98, 'r'], [-1.6, 1.34, 'r'], [-1.45, 1.47, 'p'], [-1.28, 1.51, 'w'], [-.52, 1.54, 'p'], [-.42, 1.54, 'w'], [.28, 1.5, 'f'], [.62, 1.3, 'f'], [1.02, .955]] };
const SEDAN = { W: 1.74, r: .31, wx: [-1.4, 1.42], driver: .02, aerial: true,
  deck: [[-2.2, .77], [-2.14, .99], [-1.95, 1.05], [-1.45, 1.02], [1.0, .96], [1.6, .87], [2.05, .76], [2.2, .59]],
  cab: [[-1.52, 1.01, 'r'], [-1.1, 1.3, 'r'], [-.82, 1.43, 'p'], [-.66, 1.46, 'w'], [-.14, 1.47, 'p'], [-.02, 1.47, 'w'], [.45, 1.43, 'f'], [.78, 1.22, 'f'], [1.14, .945]] };
const CAB = { ...SEDAN, W: 1.7, wx: [-1.3, 1.34], tall: false, aerial: false, driver: .05,
  deck: [[-2.05, .79], [-2.0, 1.01], [-1.8, 1.07], [-1.45, 1.04], [.98, .97], [1.5, .89], [1.92, .78], [2.08, .62]],
  cab: [[-1.55, 1.03, 'r'], [-1.18, 1.36, 'r'], [-.9, 1.49, 'p'], [-.74, 1.52, 'w'], [-.18, 1.53, 'p'], [-.06, 1.53, 'w'], [.42, 1.49, 'f'], [.76, 1.27, 'f'], [1.12, .955]] };
const SUV = { W: 1.82, r: .37, wx: [-1.4, 1.45], driver: .05, tall: true,
  deck: [[-2.17, .9], [-2.13, 1.06], [-2.0, 1.1], [1.0, 1.08], [1.6, 1.02], [2.04, .92], [2.17, .7]],
  cab: [[-2.11, 1.08, 'r'], [-2.02, 1.6, 'r'], [-1.9, 1.76, 'p'], [-1.68, 1.81, 'w'], [-1.06, 1.83, 'p'], [-.94, 1.83, 'w'], [-.2, 1.83, 'p'], [-.08, 1.82, 'w'], [.42, 1.77, 'f'], [.68, 1.52, 'f'], [.98, 1.07]] };
const taxiTop = (B) => {                                        // roof carrier, sign and the meter on the left wing
  const y = 1.66;
  rbox(B, .05, y - .02, 0, .2, .13, .46, .04, YELLOW, 0, 5);
  if (B.lv < 2) {
    for (const s of [-1, 1]) { tube(B, [-1.25, y + .07, s * .52], [-.2, y + .07, s * .52], .018, .018, ALLOY, 0, CHROME); for (const x of [-1.15, -.3]) tube(B, [x, y - .14, s * .55], [x, y + .07, s * .52], .016, .016, DARK); }
    for (let x = -1.2; x < -.2; x += .3) tube(B, [x, y + .07, -.52], [x, y + .07, .52], .014, .014, ALLOY, 0, CHROME);
    rbox(B, 1.0, 1.04, -.74, .1, .16, .13, .035, DARK, 0, 0); oval(B, 1.055, 1.05, -.74, 1, .045, .05, [.85, .83, .75], 0); tube(B, [1.0, .9, -.72], [1.0, .98, -.74], .015, .015, ALLOY, 0, CHROME);
  } else rbox(B, -.7, y + .04, 0, 1.0, .06, 1.0, 0, DARK);
};
const cabTop = (B) => { rbox(B, -.1, 1.615, 0, .24, .12, .42, .04, [.75, .78, .7], 0, 5); if (B.lv === 0) rbox(B, -.1, 1.55, 0, .3, .03, .5, .01, DARK, 0, RUBBER); };
const cabBand = (B, H) => {                                     // a band along the doors in the second colour
  if (B.lv === 2) return;
  for (const s of [-1, 1]) for (let x = H.x0 + .25; x < H.x1 - .3; x += .25) {
    const y = (q) => H.deckAt(q) * .62, z = (q) => s * (H.wid(q) * 1.0 + .006);
    if (Math.abs(x + .12 - CAB.wx[0]) < H.R + .1 || Math.abs(x + .12 - CAB.wx[1]) < H.R + .1) continue;
    B.quad([x, y(x), z(x)], [x + .25, y(x + .25), z(x + .25)], [x + .25, y(x + .25) + .09, z(x + .25)], [x, y(x) + .09, z(x)], WHITE, 2, PAINTM);
  }
};
const suvTop = (B) => {
  if (B.lv === 2) return;
  for (const s of [-1, 1]) { tube(B, [-1.7, 1.92, s * .56], [.15, 1.92, s * .56], .022, .022, DARK, 0, RUBBER); for (const x of [-1.62, -.7, .1]) tube(B, [x, 1.82, s * .56], [x, 1.92, s * .56], .018, .018, DARK, 0, RUBBER); }
  rbox(B, -2.24, .95, 0, .12, .56, .56, .2, TYRE, 0, RUBBER);
};
// far level: one shape for every small car, told apart by its two colours
const FAR = { ...HATCH, W: 1.66, deck: [[-1.9, .7], [-1.75, .95], [.9, .92], [1.6, .78], [1.9, .6]], cab: [[-1.74, .93, 'r'], [-1.3, 1.5, 'w'], [.3, 1.5, 'f'], [1.02, .955]], extra: null };
const carFar = (L) => (lv) => { const B = car(lv, { ...FAR, body: WHITE, paint: 1, topCol: WHITE, topPaint: 2 }); B.stretch = L / 3.8; return B; };

/* ----- two wheelers and their riders ----- */
// hips at (x, y, z); feet at foot, hands at hand
function rider(B, x, y, z, lean, foot, hand, shirt, sp, legs, code = 20, helmet = true) {
  const sh = [x + lean, y + .52, z];
  tube(B, [x, y + .04, z], sh, .125, .16, shirt, sp, code);
  if (B.lv === 2) {                                             // far: trunk, head and two legs
    ball(B, [sh[0] + .06, sh[1] + .22, z], .14, .14, .13, WHITE, 0, helmet ? code + 1 : code);
    for (const s of [-1, 1]) tube(B, [x, y, z + s * .1], [foot[0], foot[1], z + s * foot[2]], .085, .05, legs, 0, code);
    return;
  }
  ball(B, [sh[0] + .01, sh[1] - .02, z], .13, .1, .2, shirt, sp, code);
  const head = [sh[0] + .06, sh[1] + .23, z];
  tube(B, [sh[0] + .02, sh[1] + .04, z], [head[0] - .01, head[1] - .08, z], .05, .048, SKIN, 0, code);
  if (helmet) {
    ball(B, head, .14, .135, .125, WHITE, 0, code + 1);
    if (B.lv < 2) ball(B, [head[0] + .045, head[1] - .012, z], .098, .058, .11, DARK, 0, code);
  } else { ball(B, head, .1, .12, .095, SKIN, 0, code); ball(B, [head[0] - .015, head[1] + .045, z], .11, .095, .105, DARK, 0, code); }
  for (const s of [-1, 1]) {
    const hip = [x + .02, y + .03, z + s * .095], knee = [mix(x, foot[0], .85), y - .02, z + s * .17], ft = [foot[0], foot[1], z + s * foot[2]];
    tube(B, hip, knee, .082, .062, legs, 0, code); tube(B, knee, ft, .058, .045, legs, 0, code);
    if (B.lv < 2) rbox(B, ft[0] + .05, ft[1] - .01, ft[2], .2, .08, .095, .035, DARK, 0, code);
    const s0 = [sh[0], sh[1] - .03, z + s * .19], el = [mix(sh[0], hand[0], .45), mix(sh[1], hand[1], .62) - .05, z + s * .26], hd = [hand[0], hand[1], z + s * hand[2]];
    tube(B, s0, el, .055, .042, shirt, sp, code); tube(B, el, hd, .04, .03, SKIN, 0, code);
  }
}
// a mudguard: a curved strip over a wheel
function guard(B, x, r, w, a0, a1, col, paint) {
  const n = B.lv === 0 ? 8 : 3, R = r + .05;
  const at = (i, z) => { const a = mix(a0, a1, i / n); return [x + Math.cos(a) * R, r + Math.sin(a) * R, z]; }, nr = (i) => { const a = mix(a0, a1, i / n); return [Math.cos(a), Math.sin(a), 0]; };
  for (let i = 0; i < n; i++) { B.tri(at(i, -w), at(i + 1, -w), at(i + 1, w), col, paint, PAINTM, nr(i), nr(i + 1), nr(i + 1)); B.tri(at(i, -w), at(i + 1, w), at(i, w), col, paint, PAINTM, nr(i), nr(i + 1), nr(i)); }
}
function bike(lv, scooter) {
  const B = vbuilder(lv), body = WHITE, r = scooter ? .23 : .31, wb = .66, trousers = lin('#2e3340'), shirt2 = lin('#7c5a86');
  wheel(B, wb, 0, r, .09); wheel(B, -wb, 0, r, .11);
  guard(B, wb, r, .065, .55, 2.45, body, 1); if (scooter) guard(B, -wb, r, .09, .5, 2.6, body, 1);
  for (const s of lv < 2 ? [-1, 1] : [0]) tube(B, [wb, r, s * .07], [wb - .2, .98, s * .075], .022, .022, ALLOY, 0, CHROME);
  if (scooter) {
    // rear body, floorboard, front apron
    const rows = [[-.86, .5, .7, .1], [-.74, .34, .78, .19], [-.45, .3, .78, .22], [-.1, .28, .74, .2], [.04, .28, .5, .14]].map(([x, b, t, w]) => [[x, b, w * .6], [x, b + .08, w], [x, t - .1, w * .95], [x, t, w * .55], [x, t + .015, 0]]);
    const [rr, bb] = lite(B, rows, [[0, 3], [3, 4]]);
    skin(B, rr, bb, () => [body, 1, PAINTM]); if (lv < 2) { cap(B, rows[0], -1, body, 1, PAINTM); cap(B, rows[rows.length - 1], 1, body, 1, PAINTM); }
    rbox(B, .2, .29, 0, .42, .07, .3, .025, DARK, 0, RUBBER);
    const ap = [[.3, .29, .12], [.42, .4, .17], [.47, .6, .2], [.45, .82, .19], [.4, .98, .12]].map(([x, y, w]) => [[x - .07, y, w * .85], [x - .02, y, w], [x + .045, y, w * .8], [x + .07, y, 0]]);
    { const [rr2, bb2] = lite(B, ap, [[0, 3]]); skin(B, rr2.map((r) => r.slice()).reverse(), bb2, () => [body, 1, PAINTM]); }
    rbox(B, .42, 1.05, 0, .16, .13, .27, .055, body, 1, PAINTM);
    rbox(B, -.42, .81, 0, .68, .09, .24, .04, DARK, 0, RUBBER);
  } else {
    rbox(B, -.04, .42, 0, .44, .26, .18, .07, GREY, 0, CHROME); rbox(B, .12, .56, 0, .2, .2, .14, .05, DARK, 0, 0);
    for (const s of lv < 2 ? [-1, 1] : []) { tube(B, [.4, .72, s * .06], [-.02, .3, s * .1], .025, .025, DARK, 0, 0); tube(B, [-.66, r, s * .09], [-.1, .44, s * .09], .025, .025, DARK, 0, 0); tube(B, [-.62, .36, s * .1], [-.42, .75, s * .11], .03, .03, ALLOY, 0, CHROME); }
    rbox(B, .14, .8, 0, .46, .2, .25, .09, body, 1, PAINTM);
    rbox(B, -.34, .78, 0, .56, .09, .22, .04, DARK, 0, RUBBER);
    rbox(B, -.68, .76, 0, .34, .14, .16, .06, body, 1, PAINTM); rbox(B, -.22, .6, 0, .28, .22, .24, .07, body, 1, PAINTM);
    if (lv < 2) tube(B, [.05, .32, .14], [-.82, .34, .16], .045, .055, ALLOY, 0, CHROME);
    rbox(B, .47, .98, 0, .14, .19, .22, .08, body, 1, PAINTM);
    if (lv < 2) tube(B, [-.6, .82, 0], [-.9, .86, 0], .016, .016, ALLOY, 0, CHROME);
  }
  const bar = scooter ? [.34, 1.1] : [.38, 1.07];
  tube(B, [bar[0], bar[1], -.34], [bar[0], bar[1], .34], .018, .018, DARK);
  if (lv === 0) for (const s of [-1, 1]) { tube(B, [bar[0], bar[1], s * .24], [bar[0] + .04, bar[1] + .14, s * .34], .008, .008, ALLOY, 0, CHROME); rbox(B, bar[0] + .045, bar[1] + .16, s * .36, .025, .07, .11, .012, DARK); }
  oval(B, scooter ? .51 : .545, scooter ? 1.05 : .99, 0, 1, .085, .07, [.75, .75, .72], 1);
  oval(B, -.865, scooter ? .7 : .76, 0, -1, .06, .045, [.35, .01, .008], 2);
  if (lv < 2) plate(B, scooter ? -.9 : -.89, scooter ? .56 : .63, 0, -1, .24, PLY);
  if (scooter) rider(B, -.28, .87, 0, .12, [.26, .38, .11], [bar[0] - .02, bar[1], .28], WHITE, 2, trousers);
  else rider(B, -.24, .84, 0, .2, [.08, .38, .2], [bar[0] - .02, bar[1], .28], WHITE, 2, trousers);
  rider(B, -.62, scooter ? .9 : .87, 0, .14, [-.34, .42, .2], [-.34, 1.12, .17], shirt2, 0, lin('#3b3a38'), 22);
  return B;
}

/* ----- the auto rickshaw: black below, yellow canvas hood, open sides ----- */
function auto(lv) {
  const B = vbuilder(lv), blk = lin('#121214');
  const rows = [[-1.36, .42, .72, .56], [-1.3, .34, .86, .63], [-1.0, .3, .88, .65], [-.56, .3, .86, .65], [-.45, .3, .6, .65], [.2, .3, .55, .62], [.5, .3, .62, .5]]
    .map(([x, b, t, w], i) => { const arch = i === 2 ? .5 : b; return [[x, arch, w * .93], [x, arch + .05, w], [x, t - .05, w * .99], [x, t, w * .9], [x, t + .001, w * .86]]; });
  { const [a, b] = lite(B, rows, [[0, 3], [3, 4]]); skin(B, a, b, () => [blk, 0, PAINTM]); if (lv < 2) { cap(B, rows[0], -1, blk, 0, PAINTM); cap(B, rows[rows.length - 1], 1, blk, 0, PAINTM, 0); } }
  B.quad([-1.3, .5, -.6], [.5, .42, -.5], [.5, .42, .5], [-1.3, .5, .6], DARK);                      // floor
  const nose = [[.95, .48, .3], [1.05, .6, .38], [1.07, .82, .42], [1.05, .97, .41], [1.02, 1.05, .38]]        // [front x, height, half width]
    .map(([x, y, w]) => [[x - .42, y, w], [x - .14, y, w * .96], [x, y, w * .66], [x + .025, y, 0]]);
  { const [a, b] = lite(B, nose.slice().reverse(), [[0, 3]]); skin(B, a, b, () => [blk, 0, PAINTM]); }
  for (const s of [-1, 1]) B.quad([.6, 1.05, 0], [.6, 1.05, s * .38], [.88, 1.05, s * .365], [1.045, 1.05, 0], blk, 0, PAINTM);
  if (lv < 2) rbox(B, 1.07, .99, 0, .03, .06, .5, .012, YELLOW, 0, PAINTM);
  // the hood
  const hood = [[-1.38, 1.62, .6], [-1.28, 1.75, .66], [-.9, 1.82, .68], [.1, 1.83, .66], [.62, 1.78, .6], [.86, 1.66, .54]]
    .map(([x, t, w]) => [[x, t - .17, w], [x, t - .07, w * .97], [x, t - .01, w * .76], [x, t + .025, w * .4], [x, t + .03, 0]]);
  { const [a, b] = lite(B, hood, [[0, 4]]); skin(B, a, b, () => [YELLOW, 0, CANVAS]); } if (lv < 2) cap(B, hood[0], -1, YELLOW, 0, CANVAS, .02); if (lv < 2) cap(B, hood[hood.length - 1], 1, YELLOW, 0, CANVAS, 0);
  const back = [[-1.34, .86, .62], [-1.35, 1.2, .64], [-1.37, 1.5, .62]];
  for (let i = 0; i < 2; i++) { const [a, b] = [back[i], back[i + 1]]; B.quad([a[0], a[1], -a[2]], [a[0], a[1], a[2]], [b[0], b[1], b[2]], [b[0], b[1], -b[2]], i ? blk : YELLOW, 0, CANVAS); }
  if (lv < 2) {
    B.quad([-1.377, 1.2, -.3], [-1.377, 1.2, .3], [-1.385, 1.42, .28], [-1.385, 1.42, -.28], [-.5, 1.0, 0], 0, 3);
    for (const s of [-1, 1]) {
      tube(B, [.9, 1.04, s * .4], [.82, 1.55, s * .52], .026, .026, blk);                              // screen posts
      tube(B, [-.56, .86, s * .63], [-.5, 1.66, s * .65], .022, .022, blk);
      B.quad([-1.33, .87, s * .645], [-.95, .87, s * .66], [-.98, 1.62, s * .665], [-1.36, 1.55, s * .625], blk, 0, CANVAS);
      tube(B, [-.5, 1.0, s * .66], [.3, .98, s * .63], .016, .016, ALLOY, 0, CHROME);
    }
    tube(B, [.82, 1.56, -.53], [.82, 1.56, .53], .02, .02, blk); tube(B, [.9, 1.04, -.42], [.9, 1.04, .42], .025, .025, blk);
    tube(B, [.86, 1.07, -.12], [.83, 1.34, .16], .008, .008, DARK);                                    // wiper
    tube(B, [.66, 1.02, -.3], [.66, 1.02, .3], .018, .018, ALLOY, 0, CHROME);
    rbox(B, -.82, .72, 0, .42, .16, 1.04, .05, lin('#3a241c')); rbox(B, -1.16, 1.02, 0, .12, .5, 1.04, .05, lin('#3a241c'));
    rbox(B, .12, .72, 0, .26, .1, .34, .04, lin('#3a241c'));
    rbox(B, .28, 1.14, -.46, .1, .14, .11, .03, DARK); oval(B, .335, 1.15, -.46, 1, .038, .04, [.85, .83, .75], 0);    // the meter
    rbox(B, -1.37, .5, 0, .07, .14, 1.2, .03, DARK, 0, RUBBER);
    for (const s of [-1, 1]) rbox(B, .86, 1.18, s * .6, .05, .14, .1, .02, DARK);
  }
  wheel(B, .93, 0, .23, .12); for (const s of [-1, 1]) wheel(B, -.95, s * .59, .23, .13);
  if (lv < 2) guard(B, .93, .23, .11, .1, 2.6, blk, 0);
  oval(B, 1.088, .8, 0, 1, .11, .095, DARK, 0, null); oval(B, 1.105, .8, 0, 1, .075, .07, [.55, .57, .58], 1);
  for (const s of [-1, 1]) { oval(B, -1.385, .62, s * .46, -1, .06, .08, [.35, .01, .008], 2); if (lv < 2) oval(B, 1.075, .86, s * .28, 1, .04, .035, [.8, .4, .02], 0); }
  if (lv < 2) { plate(B, -1.39, .76, 0, -1, .34, PLY2); plate(B, 1.09, .62, 0, 1, .26, PLY2); }
  const khaki = lin('#b7ab8c');
  rider(B, .1, .8, 0, .06, [.55, .46, .15], [.66, 1.03, .24], khaki, 0, lin('#4a473c'), 20, false);
  rider(B, -.86, .82, -.2, -.04, [-.46, .46, .11], [-.6, .92, .12], lin('#4d6f8f'), 0, lin('#2e3340'), 22, false);
  return B;
}

/* ----- goods and buses ----- */
// a slab-sided body: rows from x = a to b, rounded at both ends, with the roof edge rounded; segs name each stretch
function shell(B, segs, o) {
  const { w, y, roof, r = .14 } = o, x0 = segs[0][0], x1 = segs[segs.length - 1][0];
  const wid = (x) => { const e = Math.min(x - x0, x1 - x) / (r * 2); return w * (e >= 1 ? 1 : .92 + .08 * Math.sqrt(Math.max(0, e * (2 - e)))); };
  const rows = segs.map(([x]) => {
    const k = wid(x), bot = o.bottom ? o.bottom(x) : y[0], lean = o.lean ? o.lean(x) : 0;
    const s = y.map((v, i) => [x, Math.max(v, bot + i * .004), k * (i === 0 ? .97 : 1)]);
    const top = y[y.length - 1];
    s.push([x, mix(top, roof, .65), k * .93], [x, roof - .03, k * .72], [x, roof, 0]);
    if (lean) for (const p of s) p[0] += lean * Math.max(0, p[1] - o.leanFrom);
    return s;
  });
  return { rows, x0, x1, wid };
}
function goodsCab(B, x0, x1, w, y0, sill, head, roof, rake, col, paint, driver) {
  const far = B.lv === 2, X = far ? [x0, mix(x0, x1, .55), x1 - .05, x1] : [x0, x0 + .08, x0 + .3, mix(x0, x1, .52), mix(x0, x1, .58), x1 - .2, x1 - .07, x1];
  const sh = shell(B, X.map((x) => [x]), { w, y: far ? [y0, sill, head] : [y0, mix(y0, sill, .7), sill - .05, sill, head], roof, lean: (x) => -rake * Math.max(0, (x - mix(x0, x1, .55)) / (x1 - mix(x0, x1, .55))), leanFrom: sill });
  const info = [driver, sill, 0];
  skin(B, sh.rows, far ? [[0, 1], [1, 2], [2, 5]] : [[0, 2], [2, 3], [3, 4], [4, 7]], (i, j) => (far ? (j === 1 && i === 1 ? [info, 0, 3] : [col, paint, PAINTM]) : j === 3 && i !== 3 && i > 0 && i < 6 ? [info, 0, 3] : j === 2 ? [DARK, 0, RUBBER] : [col, paint, PAINTM]));
  const front = sh.rows[sh.rows.length - 1], rear = sh.rows[0];
  cap(B, front.slice(0, far ? 3 : 5), 1, col, paint, PAINTM, .01); if (!far) cap(B, rear, -1, col, paint, PAINTM, .01);
  // the front above the sill: the windscreen in its frame
  const fx = (yy) => x1 - rake * Math.max(0, (yy - sill)) + .012, q = (y1, y2, z0, z1, c, p, l, d = 0) => B.quad([fx(y1) + d, y1, z0], [fx(y1) + d, y1, z1], [fx(y2) + d, y2, z1], [fx(y2) + d, y2, z0], c, p, l);
  const fw = sh.wid(x1);
  if (far) { q(sill + .05, head - .05, -fw * .93, fw * .93, info, 0, 3); q(head, roof - .04, -fw * .9, fw * .9, col, paint, PAINTM); return { fx, fw }; }
  q(sill, head, -fw * .99, fw * .99, DARK, 0, RUBBER, -.006);
  q(sill + .05, head - .05, -fw * .93, -.02, info, 0, 3); q(sill + .05, head - .05, .02, fw * .93, info, 0, 3);
  q(head, mix(head, roof, .7), -fw * .94, fw * .94, col, paint, PAINTM, -.004);
  B.quad([fx(head) - .004, mix(head, roof, .7), -fw * .94], [fx(head) - .004, mix(head, roof, .7), fw * .94], [front[6][0], front[6][1], front[6][2]], [front[6][0], front[6][1], -front[6][2]], col, paint, PAINTM);
  if (B.lv === 0) for (const z of [-fw * .55, fw * .15]) tube(B, [fx(sill + .06) + .012, sill + .06, z], [fx(sill + .36) + .012, sill + .36, z + fw * .36], .01, .01, DARK, 0, RUBBER, 4);
  if (B.lv < 2) for (const s of [-1, 1]) { tube(B, [x1 - .1, sill + .1, s * w], [x1 + .12, sill + .2, s * (w + .16)], .018, .018, DARK); rbox(B, x1 + .12, sill + .27, s * (w + .18), .06, .26, .13, .03, DARK); }
  return { fx, fw };
}
function tempo(lv) {
  const B = vbuilder(lv), bed = lin('#2a5d9c'), w = .76;
  const { fw } = goodsCab(B, .72, 1.92, w, .42, 1.12, 1.68, 1.88, .22, WHITE, 1, 1.25);
  rbox(B, -.05, .5, 0, 3.6, .1, .7, .03, DARK);
  rbox(B, -.6, .66, 0, 2.55, .08, w * 2.04, .02, bed, 0, PAINTM);
  for (const s of [-1, 1]) {
    rbox(B, -.6, .9, s * w, 2.55, .42, .06, .02, bed, 0, PAINTM);
    if (lv < 2) { for (let x = -1.8; x <= .6; x += .6) rbox(B, x, .9, s * (w + .035), .05, .46, .03, .01, lin('#1d426e'), 0, PAINTM); rbox(B, -.6, .9, s * (w + .033), 2.5, .05, .02, .008, lin('#d9b21a'), 0, PAINTM); }
  }
  rbox(B, -1.86, .9, 0, .06, .42, w * 2, .02, bed, 0, PAINTM); rbox(B, .65, 1.05, 0, .06, .72, w * 2, .02, bed, 0, PAINTM);
  // a load under a tied tarpaulin, or sacks
  const load = [[-1.75, 1.0], [-1.55, 1.42], [-.9, 1.56], [-.2, 1.44], [.45, 1.5], [.58, 1.1]].map(([x, t]) => [[x, .72, .7], [x, t - .14, .7], [x, t, .45], [x, t + .03, 0]]);
  { const [a, b] = lite(B, load, [[0, 3]]); skin(B, a, b, () => [lin('#1f5fa8'), 0, 22]); }
  if (lv < 2) { cap(B, load[0], -1, lin('#1f5fa8'), 0, 22); cap(B, load[load.length - 1], 1, lin('#1f5fa8'), 0, 22); }
  wheel(B, 1.42, fw - .1, .29, .17); wheel(B, 1.42, -fw + .1, .29, .17);
  for (const s of [-1, 1]) wheel(B, -1.25, s * .7, .29, .18);
  for (const s of [-1, 1]) { if (lv < 2) guard(B, 1.42, .29, .1, .3, 2.85, DARK, 0); oval(B, 1.935, .72, s * .52, 1, .11, .08, [.75, .75, .72], 1); oval(B, -1.9, .72, s * .6, -1, .07, .09, [.35, .01, .008], 2, null); }
  if (lv < 2) { rbox(B, 1.92, .48, 0, .12, .16, w * 1.96, .05, DARK, 0, RUBBER); rbox(B, 1.935, .72, 0, .02, .16, .6, .008, DARK); plate(B, 1.99, .49, 0, 1, .42, PLY2); plate(B, -1.91, .62, 0, -1, .42, PLY2); }
  return B;
}
function truck(lv, tanker) {
  const B = vbuilder(lv), paintCol = WHITE;
  const { fx } = goodsCab(B, 2.05, 3.72, 1.19, .72, 1.95, 2.62, 2.98, .06, paintCol, 1, 2.75);
  rbox(B, 0, .88, 0, 7.3, .24, .86, .04, DARK);
  // painted cab front: grille, bands, bumper
  if (lv < 2) {
    rbox(B, 3.73, 1.3, 0, .04, .48, 1.5, .012, DARK);
    for (let k = 0; k < 5; k++) if (lv === 0) rbox(B, 3.755, 1.14 + k * .085, 0, .012, .025, 1.42, .006, ALLOY, 0, CHROME);
    for (const [y, c] of [[1.66, '#d5a414'], [1.76, '#b0201a'], [2.76, '#1f7a4a']]) rbox(B, fx(y) + .004, y, 0, .012, .07, 2.3, .003, lin(c), 0, PAINTM);
    rbox(B, fx(2.86) + .004, 2.87, 0, .02, .13, 1.5, .006, lin('#d5a414'), 0, PAINTM);
    for (const s of [-1, 1]) for (const [y, c] of [[1.5, '#d5a414'], [1.62, '#b0201a']]) rbox(B, 2.88, y, s * 1.2, 1.55, .07, .014, .003, lin(c), 0, PAINTM);
  }
  rbox(B, 3.74, .78, 0, .2, .26, 2.44, .08, lin('#2a2c30'), 0, 0);
  if (tanker) {
    const steel = lin('#c3c7cb'), band = lin('#1f62b0');
    const at = [[-3.66, .35], [-3.62, .7], [-3.5, .92], [-3.32, 1], [-1.6, 1], [-1.45, 1], [.3, 1], [.45, 1], [1.45, 1], [1.63, .92], [1.75, .7], [1.79, .35]];
    const n = lv === 0 ? 14 : lv === 1 ? 8 : 5;
    const rows = (lv === 2 ? [at[0], at[3], at[6], at[7], at[11]] : at).map(([x, k]) => Array.from({ length: n + 1 }, (_, i) => { const a = -1.5708 + i / n * 3.1416; return [x, 1.98 + Math.sin(a) * .92 * k, Math.cos(a) * 1.14 * k]; }));
    skin(B, rows, [[0, n]], (i) => ((lv === 2 ? i === 2 : i === 4 || i === 6) ? [band, 0, PAINTM] : [steel, 0, PAINTM]));
    cap(B, rows[0], -1, steel, 0, PAINTM, .08); cap(B, rows[rows.length - 1], 1, steel, 0, PAINTM, .08);
    if (lv < 2) {
      for (const x of [-2.2, -.4, .9]) { tube(B, [x, 2.86, 0], [x, 3.0, 0], .26, .24, steel, 0, PAINTM, lv ? 6 : 12); }
      for (const x of [-2.9, -1.3, .8]) rbox(B, x, 1.08, 0, .22, .22, 1.8, .05, DARK);
      for (const z of [-.24, .24]) tube(B, [-3.74, .9, z], [-3.74, 2.9, z], .022, .022, DARK);
      for (let y = 1.05; y < 2.85; y += .3) tube(B, [-3.74, y, -.24], [-3.74, y, .24], .016, .016, DARK);
      tube(B, [-3.62, 1.14, .5], [-3.9, .95, .5], .06, .06, DARK);
      for (const s of [-1, 1]) rbox(B, -.9, 1.02, s * 1.0, 4.6, .1, .18, .03, DARK);
    }
  } else {
    const plank = lin('#c2561f'), green = lin('#1f6b45'), yel = lin('#d5a414');
    rbox(B, -.95, 1.08, 0, 5.55, .14, 2.4, .03, DARK);
    for (const s of [-1, 1]) {
      rbox(B, -.95, 1.62, s * 1.17, 5.55, .96, .08, .025, plank, 0, PAINTM);
      if (lv < 2) {
        for (let x = -3.65; x <= 1.8; x += lv ? 1.82 : .91) rbox(B, x, 1.62, s * 1.22, .08, 1.02, .04, .012, green, 0, PAINTM);
        for (let x = -3.2; x <= 1.4; x += lv ? 1.82 : .91) { rbox(B, x, 1.62, s * 1.215, .62, .56, .02, .008, yel, 0, PAINTM); if (lv === 0) rbox(B, x, 1.62, s * 1.23, .36, .3, .012, .004, lin('#a5231d'), 0, PAINTM); }
        rbox(B, -.95, 2.12, s * 1.19, 5.6, .09, .1, .03, yel, 0, PAINTM);
      }
    }
    rbox(B, -3.7, 1.62, 0, .08, .96, 2.3, .025, plank, 0, PAINTM); rbox(B, 1.83, 1.8, 0, .08, 1.3, 2.3, .025, green, 0, PAINTM);
    if (lv < 2) { rbox(B, -3.745, 1.68, 0, .02, .46, 1.5, .007, yel, 0, PAINTM); if (lv === 0) rbox(B, -3.76, 1.68, 0, .012, .24, 1.1, .004, green, 0, PAINTM); }
    const heap = [[-3.55, 2.1], [-3.2, 2.62], [-2.2, 2.82], [-1.3, 2.68], [-.4, 2.86], [.7, 2.74], [1.4, 2.7], [1.74, 2.2]].map(([x, t]) => [[x, 1.2, 1.09], [x, t - .42, 1.15], [x, t - .08, .82], [x, t, .36], [x, t + .02, 0]]);
    { const [a, b] = lite(B, heap, [[0, 4]]); skin(B, a, b, () => [lin('#4d5f70'), 0, CANVAS]); } if (lv < 2) cap(B, heap[0], -1, lin('#4d5f70'), 0, CANVAS); if (lv < 2) cap(B, heap[heap.length - 1], 1, lin('#4d5f70'), 0, CANVAS);
    if (lv === 0) for (const x of [-2.75, -.85, 1.05]) { const top = [[-1.17, 2.1], [-.84, 2.74], [0, 2.88], [.84, 2.74], [1.17, 2.1]]; for (let i = 0; i + 1 < top.length; i++) tube(B, [x, top[i][1], top[i][0]], [x, top[i + 1][1], top[i + 1][0]], .018, .018, lin('#c9b27a'), 0, 0, 4, false); }
  }
  for (const s of [-1, 1]) for (const x of [2.85, -1.75, -2.95]) { wheel(B, x, s * 1.02, .52, .3); if (lv < 2 && x < 0) rbox(B, x - .66, .7, s * 1.02, .04, .55, .34, .012, DARK, 0, RUBBER); }
  for (const s of [-1, 1]) { if (lv < 2) guard(B, 2.85, .52, .17, .35, 2.8, DARK, 0); oval(B, 3.855, .8, s * .92, 1, .13, .085, [.75, .75, .72], 1); oval(B, -3.76, .92, s * .95, -1, .12, .09, [.35, .01, .008], 2); }
  if (lv < 2) { rbox(B, -3.7, .92, 0, .08, .26, 2.3, .025, DARK); plate(B, 3.85, .8, 0, 1, .5, PLY2); plate(B, -3.75, .92, 0, -1, .5, PLY2); }
  return B;
}
function bus(lv, double) {
  const B = vbuilder(lv), w = 1.27, x0 = -5.2, x1 = 5.2, wr = .5, R = .6, wx = [-2.9, 3.3];
  const pillars = [x0, x0 + .1, x0 + .42];
  for (let x = x0 + .42; lv === 0 && x < x1 - .6;) { x += 1.14; pillars.push(Math.min(x, x1 - .52), Math.min(x + .1, x1 - .42)); x += .1; }
  pillars.push(x1 - .42, x1 - .1, x1);
  if (lv < 2) for (const c of wx) for (let i = 0; i <= (lv ? 3 : 6); i++) pillars.push(c - Math.cos(i / (lv ? 3 : 6) * 3.1416) * R);
  if (lv < 2) for (const c of wx) pillars.push(c - R - .012, c + R + .012);
  let X = pillars.sort((a, b) => a - b).filter((x, i, a) => x <= x1 && (!i || x - a[i - 1] > .008));
  if (lv === 2) X = [x0, x0 + .42, x1 - .42, x1];
  const isWin = (x) => x > x0 + .42 && x < x1 - .42 && (lv > 0 || !((x - (x0 + .42)) % 1.24 > 1.14));
  const bottom = (x) => { let y = .42; for (const c of wx) if (lv < 2 && Math.abs(x - c) <= R) y = Math.max(y, wr + Math.sqrt(R * R - (x - c) ** 2)); return y; };
  const y = double ? [.42, 1.18, 1.3, 2.05, 2.3, 2.55, 2.66, 3.04, 3.14, 3.92, 4.12] : [.42, 1.2, 1.34, 2.3, 2.62];
  const roof = double ? 4.42 : 2.98, win = double ? [2, 8] : [2], cream = double ? [1, 5] : [1];
  const sh = shell(B, X.map((x) => [x]), { w, y: lv === 2 ? [y[0], ...win.flatMap((j) => [y[j], y[j + 1]])] : y, roof, r: .22, bottom });
  if (lv === 2) {
    const m = sh.rows[0].length - 1;
    skin(B, sh.rows, [...Array.from({ length: m - 3 }, (_, j) => [j, j + 1]), [m - 3, m]], (i, j) => (j % 2 && j < m - 3 && i === 1 ? [[0, y[win[(j - 1) / 2]], 0], 0, 4] : [RED, 0, PAINTM]));
  }
  const n = y.length;
  if (lv < 2) skin(B, sh.rows, [...y.slice(0, -1).map((_, j) => [j, j + 1]), [n - 1, n + 2]], (i, j) => {
    const mid = (X[i] + X[i + 1]) / 2;
    if (win.includes(j) && isWin(mid)) return [[mid, y[j], 0], 0, 4];
    return cream.includes(j) ? [CREAM, 0, PAINTM] : [RED, 0, PAINTM];
  });
  if (lv < 2) for (const [row, d] of [[sh.rows[sh.rows.length - 1], 1], [sh.rows[0], -1]]) cap(B, row, d, RED, 0, PAINTM, .03);
  // the front face: screens, route board, lamps; the back: a window
  const quadX = (x, y0, y1, z0, z1, c, l) => B.quad([x, y0, z0], [x, y0, z1], [x, y1, z1], [x, y1, z0], c, 0, l);
  if (lv === 1) for (const s of [-1, 1]) for (let x = x0 + 1.56; x < x1 - .8; x += 1.24) for (const j of win) B.quad([x, y[j], s * (w + .006)], [x + .1, y[j], s * (w + .006)], [x + .1, y[j + 1], s * (w + .006)], [x, y[j + 1], s * (w + .006)], RED, 0, PAINTM);
  const fx = x1 + .045;
  quadX(fx, 1.3, 2.36, -1.1, -.03, [4.6, 1.34, 0], 3); quadX(fx, 1.3, 2.36, .03, 1.1, [4.6, 1.34, 0], 3);
  quadX(fx + .004, 2.42, 2.68, -.8, .8, DARK, 0);
  if (lv === 0) for (let k = 0; k < 9; k++) { const z = -.68 + k * .15 + (k > 2 ? .08 : 0); quadX(fx + .008, 2.48 + (k % 2) * .02, 2.62, z, z + .09, [.9, .55, .05], 5); if (lv === 0 && k % 3) quadX(fx + .01, 2.52, 2.57, z + .025, z + .065, DARK, 0); }
  if (double) { quadX(fx, 3.14, 3.92, -1.1, -.03, [4.4, 3.14, 0], 3); quadX(fx, 3.14, 3.92, .03, 1.1, [4.4, 3.14, 0], 3); }
  const bx = x0 - .045;
  quadX(bx, 1.5, 2.25, -1.0, 1.0, [-4.6, 1.34, 0], 4); if (double) quadX(bx, 3.14, 3.92, -1.0, 1.0, [-4.6, 3.14, 0], 4);
  quadX(bx - .002, .9, 1.0, -.9, .9, DARK, 0);
  // the door, open on the kerb side (left)
  for (const [a, b] of [[3.95, 4.75], [-.5, .42]]) {
    B.quad([a, .5, -w - .012], [b, .5, -w - .012], [b, 2.32, -w - .012], [a, 2.32, -w - .012], DARK);
    if (lv < 2) for (const x of [a, (a + b) / 2, b]) rbox(B, x, 1.4, -w - .02, .05, 1.84, .02, .008, ALLOY, 0, CHROME);
  }
  for (const s of [-1, 1]) {
    for (const c of wx) { wheel(B, c, s * (w - .17), wr, .3); B.quad([c - R, .42, s * (w - .42)], [c + R, .42, s * (w - .42)], [c + R, wr + R, s * (w - .42)], [c - R, wr + R, s * (w - .42)], DARK); }
    oval(B, x1 + .05, .84, s * .88, 1, .13, .085, [.75, .75, .72], 1); oval(B, x0 - .05, 1.0, s * .98, -1, .08, .17, [.35, .01, .008], 2);
    if (lv < 2) { tube(B, [x1 - .05, 2.2, s * w], [x1 + .3, 2.05, s * (w + .14)], .022, .022, DARK); rbox(B, x1 + .31, 1.9, s * (w + .16), .07, .34, .17, .04, DARK); }
  }
  if (lv === 0) for (const z of [-.6, .55]) tube(B, [fx + .012, 1.34, z], [fx + .012, 1.9, z + .35], .012, .012, DARK, 0, RUBBER, 4);
  if (lv < 2) { rbox(B, x1 + .02, .55, 0, .14, .24, w * 1.9, .06, DARK, 0, RUBBER); rbox(B, x0 - .02, .55, 0, .14, .24, w * 1.9, .06, DARK, 0, RUBBER); plate(B, x1 + .1, .58, 0, 1, .5, PLY2); plate(B, x0 - .1, .58, 0, -1, .5, PLY2); }
  return B;
}

/* ----- the handcart and its porter ----- */
function handcart(lv) {
  const B = vbuilder(lv), wood = lin('#7a5a3a'), dark = lin('#5b412a');
  if (lv === 2) rbox(B, -.1, .72, 0, 2.0, .05, 1.17, 0, wood); else for (let k = 0; k < 6; k++) rbox(B, -.1, .72, -.5 + k * .2, 2.0, .05, .17, .012, k % 2 ? wood : dark);
  for (const s of [-1, 1]) { tube(B, [-1.15, .68, s * .5], [.9, .68, s * .5], .04, .04, dark); tube(B, [.9, .68, s * .5], [1.75, .9, s * .42], .035, .03, wood); tube(B, [.75, .66, s * .48], [.8, .02, s * .48], .03, .03, dark); }
  tube(B, [1.72, .895, -.45], [1.72, .895, .45], .024, .024, wood);
  for (const s of [-1, 1]) {
    const z = s * .66, r = .42; B.spin = [r, -.15];
    const n = lv === 0 ? 16 : lv === 1 ? 8 : 6, at = (i, rr) => [-.15 + Math.cos(i / n * 6.2832) * rr, r + Math.sin(i / n * 6.2832) * rr, z];
    for (let i = 0; i < n; i++) { tube(B, at(i, r - .025), at(i + 1, r - .025), .03, .03, dark, 0, 0, 4, false); if (lv === 0 && i % 2 === 0) tube(B, at(i, .04), at(i, r - .04), .016, .016, wood, 0, 0, 3, false); }
    tube(B, [-.15, r, z - .08], [-.15, r, z + .08], .06, .06, DARK);
    B.spin = null;
  }
  for (const [x, y, z, c] of [[-.75, .92, -.24, '#b49a66'], [-.72, .93, .26, '#a98d58'], [-.15, .93, 0, '#c2ab7a'], [-.45, 1.2, .05, '#b49a66'], [.42, .91, -.2, '#8f7b52'], [.4, .9, .28, '#cfc9b8']]) ball(B, [x, y, z], .34, .19, .25, lin(c), 0, CANVAS);
  // the porter between the shafts, leaning to the bar
  const shirt = lin('#d9d6cc'), legs = lin('#8b8b86'), hip = [1.4, .9, 0], sh = [1.55, 1.4, 0];
  tube(B, hip, sh, .12, .16, shirt); ball(B, sh, .13, .1, .2, shirt);
  ball(B, [1.62, 1.66, 0], .1, .12, .095, SKIN); ball(B, [1.61, 1.73, 0], .14, .07, .13, lin('#c4572e'));
  for (const s of [-1, 1]) {
    tube(B, [hip[0], hip[1], s * .1], [1.4 + s * .12, .48, s * .12], .085, .06, legs); tube(B, [1.4 + s * .12, .48, s * .12], [1.34 + s * .24, .06, s * .12], .055, .045, legs);
    rbox(B, 1.38 + s * .24, .045, s * .12, .22, .07, .1, .03, DARK);
    tube(B, [sh[0], sh[1] - .02, s * .19], [1.55, 1.1, s * .3], .052, .04, shirt); tube(B, [1.55, 1.1, s * .3], [1.72, .91, s * .28], .038, .03, SKIN);
  }
  return B;
}

// order: kaali-peeli, cab, hatchback, sedan, SUV, auto, motorbike, scooter, tempo, truck, tanker, BEST, BEST double, handcart.
// make(level) gives the builder; `far` is the model the far level is drawn with (several types share one mesh there).
const carF = carFar(3.8);
export const TYPES = [
  { name: 'taxi', len: 3.7, far: 0, make: (lv = 0) => (lv === 2 ? carF(2) : car(lv, { ...HATCH, deck: HATCH.deck, cab: HATCH.cab.map(([x, y, k]) => [x, y > 1.2 ? y + .08 : y, k]), body: BLACK, paint: 0, topCol: YELLOW, topPaint: 0, mirror: DARK, plate: PLY2, extra: taxiTop })) },
  { name: 'cab', len: 4.2, far: 0, make: (lv = 0) => (lv === 2 ? carF(2) : car(lv, { ...CAB, topPaint: 2, plate: PLY2, extra: (B, H) => { cabTop(B); cabBand(B, H); } })) },
  { name: 'hatch', len: 3.7, far: 0, make: (lv = 0) => (lv === 2 ? carF(2) : car(lv, HATCH)) },
  { name: 'sedan', len: 4.4, far: 0, make: (lv = 0) => (lv === 2 ? carF(2) : car(lv, SEDAN)) },
  { name: 'suv', len: 4.4, far: 4, make: (lv = 0) => car(lv, { ...SUV, extra: suvTop }) },
  { name: 'auto', len: 2.7, far: 5, make: (lv = 0) => auto(lv) },
  { name: 'moto', len: 1.95, far: 6, make: (lv = 0) => bike(lv, false) },
  { name: 'scooter', len: 1.8, far: 6, make: (lv = 0) => bike(lv, true) },
  { name: 'tempo', len: 3.9, far: 8, make: (lv = 0) => tempo(lv) },
  { name: 'truck', len: 7.5, far: 9, make: (lv = 0) => truck(lv, false) },
  { name: 'tanker', len: 7.5, far: 10, make: (lv = 0) => truck(lv, true) },
  { name: 'best', len: 10.4, far: 11, make: (lv = 0) => bus(lv, false) },
  { name: 'best2', len: 10.4, far: 12, make: (lv = 0) => bus(lv, true) },
  { name: 'cart', len: 3, far: 13, make: (lv = 0) => handcart(lv) },
];

/* ---------- people ---------- */
// style 0 shirt and trousers, 1 saree, 2 kurta and salwar. Paint 1 is the upper cloth, 2 the lower.
function standing(B, x = 0, shirt = WHITE, low = GREY, style = 0, paint = false) {
  const p1 = paint ? 1 : 0, p2 = paint ? 2 : 0, hip = .88;
  const at = (x0, x1, y0, y1, z0, z1, c, p) => B.box(x + x0, x + x1, y0, y1, z0, z1, c, p);
  const taper = (a, b, c, p) => B.loft([x - a[0], x + a[0], a[1], a[2]], [x - b[0], x + b[0], b[1], b[2]], c, p);
  if (style === 1) {                                           // saree: one falling shape, the end over a shoulder
    taper([.16, .2, .06], [.11, .15, hip + .1], low, p2); taper([.1, .14, hip + .1], [.1, .18, 1.42], shirt, p1);
    B.quad([x + .12, 1.0, -.15], [x + .125, 1.45, .06], [x + .11, 1.45, .17], [x + .13, 1.0, .03], low, p2);
  } else {
    for (const s of [-1, 1]) { B.limb = s < 0 ? 1 : 2; B.pivot = hip; at(-.07, .07, 0, hip, s * .095 - .065, s * .095 + .065, low, p2); }
    B.limb = 0;
    if (style === 2) taper([.13, .2, .55], [.11, .18, 1.42], shirt, p1); else taper([.11, .15, hip - .04], [.11, .2, 1.42], shirt, p1);
  }
  for (const s of [-1, 1]) { B.limb = s < 0 ? 3 : 4; B.pivot = 1.36; at(-.045, .045, .84, 1.38, s * .235 - .04, s * .235 + .04, shirt, p1); at(-.035, .035, .76, .86, s * .235 - .032, s * .235 + .032, SKIN, 0); }
  B.limb = 0;
  taper([.07, .075, 1.42], [.1, .095, 1.56], SKIN, 0); taper([.1, .095, 1.56], [.07, .07, 1.7], SKIN, 0); taper([.115, .11, 1.6], [.07, .08, 1.74], BLACK, 0);
  if (style === 1) at(-.19, -.08, 1.52, 1.68, -.07, .07, BLACK, 0);
}
export const personGeo = (THREE, style) => { const B = builder(); standing(B, 0, WHITE, GREY, style, true); return B.geometry(THREE); };

/* ---------- market stalls ---------- */
export function stallGeo(THREE, kind) {
  const B = builder(), wood = lin('#6d5139');
  B.box(-.9, .9, .7, .82, -.55, .55, wood);
  for (const [x, z] of [[-.8, -.45], [.8, -.45], [-.8, .45], [.8, .45]]) B.box(x - .04, x + .04, 0, .72, z - .04, z + .04, wood);
  const goods = ['#c23b22', '#e2a012', '#4d7d2b', '#d86b1f', '#7b3f8c', '#d9c9a3'].map(lin);
  for (let i = 0; i < 6; i++) { const x = -.8 + (i % 3) * .56, z = i < 3 ? -.45 : .05; B.loft([x, x + .5, .001, .82], [x, x + .5, .001, .82], goods[i]); B.box(x, x + .48, .82, .96 + (i % 2) * .08, z, z + .4, goods[(i + kind * 2) % 6]); }
  if (kind === 0) {                                            // a big umbrella
    B.box(-.03, .03, .8, 2.3, -.63, -.57, BLACK);
    const n = 8; for (let i = 0; i < n; i++) { const a = i / n * 6.283, b = (i + 1) / n * 6.283; B.tri([0, 2.55, -.3], [Math.cos(b) * 1.35, 2.05, -.3 + Math.sin(b) * 1.35], [Math.cos(a) * 1.35, 2.05, -.3 + Math.sin(a) * 1.35], i % 2 ? WHITE : lin('#2f6fb0'), 1); }
  } else {                                                     // a tarpaulin on bamboo
    for (const [x, z] of [[-1.1, -.9], [1.1, -.9], [-1.1, .75], [1.1, .75]]) B.box(x - .025, x + .025, 0, z < 0 ? 2.35 : 2.05, z - .025, z + .025, lin('#8a743f'));
    B.quad([-1.25, 2.36, -1], [-1.25, 2.04, .9], [1.25, 2.04, .9], [1.25, 2.36, -1], WHITE, 1);
  }
  B.box(-.05, .05, 1.85, 1.95, -.05, .05, [1, .9, .7], 0, 5);
  return B.geometry(THREE);
}

/* ---------- boats, ships, cranes ---------- */
function hull(B, L, W, y0, y1, col, paint, deck) {
  const h = L / 2, w = W / 2, sec = [[-h, .72, .25], [-h * .55, 1, 0], [h * .35, 1, 0], [h * .75, .68, .18], [h, .04, .45]];
  const row = sec.map(([x, k, up]) => ({ tl: [x, y1 + up * (y1 - y0), -w * k], tr: [x, y1 + up * (y1 - y0), w * k], bl: [x * .92, y0, -w * k * .55], br: [x * .92, y0, w * k * .55] }));
  for (let i = 0; i + 1 < row.length; i++) {
    const a = row[i], b = row[i + 1];
    B.quad(a.bl, a.tl, b.tl, b.bl, col, paint); B.quad(a.br, b.br, b.tr, a.tr, col, paint);
    B.quad([a.tl[0], a.tl[1] - .25, a.tl[2]], [a.tr[0], a.tr[1] - .25, a.tr[2]], [b.tr[0], b.tr[1] - .25, b.tr[2]], [b.tl[0], b.tl[1] - .25, b.tl[2]], deck);
  }
  B.quad(row[0].bl, row[0].br, row[0].tr, row[0].tl, col, paint);
}
export function boatGeo(THREE, kind) {
  const B = builder(), wood = lin('#8a6a45');
  if (kind === 0) {                                            // a fishing trawler: high prow, wheelhouse aft, mast with flags
    hull(B, 15, 4.6, -.2, 1.7, WHITE, 1, wood);
    B.box(-.2, .2, 1.1, 1.4, -.2, .2, wood);
    for (const s of [-1, 1]) B.box(-7, 5.2, 1.62, 1.8, s * 2.2 - .09, s * 2.2 + .09, lin('#d8d2bd'));
    B.box(-6, -3, 1.45, 3.4, -1.3, 1.3, lin('#2d7fa8')); B.box(-5.95, -3.05, 2.45, 2.95, -1.33, 1.33, GLASS, 0, 4); B.box(-6.3, -2.7, 3.4, 3.55, -1.5, 1.5, WHITE);
    B.box(1.4, 1.55, 1.4, 6.6, -.08, .08, wood); B.box(-1.9, -1.8, 1.4, 4.4, -.06, .06, wood); B.box(-6.1, -5.95, 3.55, 5.0, -.05, .05, BLACK);
    for (const [x, y, c] of [[1.55, 6.6, '#d7641d'], [1.55, 6.05, '#c22620'], [-1.8, 4.4, '#e0b412'], [-5.95, 5.0, '#2f8a4a']]) { const col = lin(c); B.tri([x, y, 0], [x - 1.0, y - .22, .05], [x, y - .45, 0], col); B.tri([x, y, 0], [x, y - .45, 0], [x - 1.0, y - .22, .05], col); }
    B.box(2.6, 4.6, 1.42, 1.9, -1.1, 1.1, lin('#2b7a62')); B.box(-.9, .6, 1.42, 2.0, -1.4, -.4, lin('#1d5fb4'));
    B.box(1.42, 1.54, 6.6, 6.72, -.06, .06, [1, .85, .6], 0, 5);
  } else if (kind === 1) {
    hull(B, 7, 2.1, -.1, .75, WHITE, 1, wood); for (const x of [-1.8, .2, 1.8]) B.box(x - .15, x + .15, .55, .65, -.95, .95, wood); B.box(-3.7, -3.3, .3, 1.0, -.15, .15, BLACK);
  } else {                                                     // a cargo ship: long hull, red below, white house aft
    hull(B, 170, 27, -.5, 3.2, lin('#8c2f22'), 0, lin('#6b3b30')); hull(B, 171, 27.4, 3.2, 9.5, WHITE, 1, lin('#77463a'));
    B.box(-72, -52, 9.2, 28, -11, 11, lin('#d8d5cc')); for (let y = 13; y < 27; y += 3.4) B.box(-72.2, -51.8, y, y + 1.1, -11.2, 11.2, GLASS, 0, 4);
    B.box(-77, -74, 9.2, 33, -2.5, 2.5, lin('#b8331f'));
    for (let x = -40; x < 60; x += 24) B.box(x, x + 19, 9.2, 12 + ((x + 40) % 48 ? 2.5 : 0), -10, 10, lin(['#40637a', '#8a4b2d', '#5b6b52'][((x + 40) / 24) % 3]));
    for (const x of [-28, 20]) { B.box(x, x + 1.4, 9.2, 30, -.7, .7, lin('#d3b23a')); B.box(x, x + 20, 28.6, 29.8, -.5, .5, lin('#d3b23a')); }
    for (const [x, y] of [[66, 24], [-62, 35], [-75, 35], [20, 31]]) B.box(x - .5, x + .5, y, y + 1, -.5, .5, [1, .92, .75], 0, 5);
    B.box(65.7, 66.3, 9.2, 24, -.3, .3, GREY);
  }
  return B.geometry(THREE);
}
export function craneGeo(THREE) {                              // a quay gantry: four legs, a boom out over the water (+x)
  const B = builder(), red = lin('#c2452a'), white = lin('#d9d6cd');
  for (const x of [-9, 9]) for (const z of [-8, 8]) { B.box(x - .9, x + .9, 0, 38, z - .9, z + .9, red); B.box(x - 1.4, x + 1.4, 0, 1.4, z - 2.4, z + 2.4, BLACK); }
  for (const z of [-8, 8]) { B.box(-9, 9, 20, 21.5, z - .7, z + .7, red); B.box(-28, 44, 38, 41, z * .45 - .7, z * .45 + .7, red); B.box(-1, 1, 41, 58, z * .7 - .6, z * .7 + .6, white); B.loft([-1, 1, .25, 57], [32, 33, .25, 41.5], white); B.loft([-1, 1, .25, 57], [-27, -26, .25, 41.5], white); }
  B.box(-10, 10, 37, 39, -9, 9, red); B.box(-22, -12, 40, 45, -5, 5, white); B.box(20, 23, 35.5, 38, -2, 2, white); B.box(21, 22, 20, 36, -.1, .1, BLACK); B.box(19.5, 23.5, 19, 20, -1.4, 1.4, lin('#e0b412'));
  for (const [x, y] of [[44, 41], [0, 58], [-27, 41], [10, 37]]) B.box(x - .4, x + .4, y, y + .7, -.4, .4, [1, .5, .3], 0, 5);
  return B.geometry(THREE);
}
