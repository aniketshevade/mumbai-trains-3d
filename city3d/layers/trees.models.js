// Tree geometry, built in code from the same crown lumps at both distances, and the drawn leaf atlas.
// Vertex attributes: position, normal, uv, aCol (bark colour), aLeaf (0 bark, 1 leaf card, 2 solid crown), aShade.
import { S, SPECIES } from './trees.species.js';

const rand = (seed) => () => { seed = seed + 0x6D2B79F5 | 0; let t = Math.imul(seed ^ seed >>> 15, 1 | seed); t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t; return ((t ^ t >>> 14) >>> 0) / 4294967296; };
const sub = (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]], add = (a, b) => [a[0] + b[0], a[1] + b[1], a[2] + b[2]], mul = (a, s) => [a[0] * s, a[1] * s, a[2] * s];
const norm = (a) => { const l = Math.hypot(...a) || 1; return [a[0] / l, a[1] / l, a[2] / l]; };
const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];

/* ---------- leaf atlas: four 256 px tiles in a row, pale so the tree's tint gives the colour ---------- */
export function leafAtlas(THREE) {
  const T = 256, c = document.createElement('canvas'); c.width = T * 4; c.height = T; const g = c.getContext('2d'), r = rand(11);
  const leaf = (x, y, a, len, wid, v) => {
    g.save(); g.translate(x, y); g.rotate(a); g.fillStyle = `rgb(${v * .96 | 0},${Math.min(255, v * 1.04) | 0},${v * .8 | 0})`;
    g.beginPath(); g.moveTo(0, 0); g.quadraticCurveTo(len * .45, -wid, len, 0); g.quadraticCurveTo(len * .45, wid, 0, 0); g.fill();
    g.strokeStyle = 'rgba(255,255,230,.25)'; g.lineWidth = 1; g.beginPath(); g.moveTo(0, 0); g.lineTo(len * .85, 0); g.stroke(); g.restore();
  };
  const spray = (tile, count, len, wid) => {
    const mid = tile * T + T / 2;
    for (let i = 0; i < count; i++) {
      const a = r() * 6.283, d = Math.sqrt(r()) * (T / 2 - len - 3), x = mid + Math.cos(a) * d, y = T / 2 + Math.sin(a) * d;
      leaf(x, y, a + (r() - .5) * 1.8, len * (.7 + r() * .4), wid * (.8 + r() * .4), 150 + r() * 80 + (i / count) * 25);
    }
  };
  spray(0, 165, 40, 17);
  for (let i = 0; i < 46; i++) {                                // fine pinnate leaves
    const a = r() * 6.283, d = Math.sqrt(r()) * 78, x = T + T / 2 + Math.cos(a) * d, y = T / 2 + Math.sin(a) * d, b = a + (r() - .5) * 2, v = 160 + r() * 75;
    g.strokeStyle = '#8a8a5c'; g.lineWidth = 1.5; g.beginPath(); g.moveTo(x, y); g.lineTo(x + Math.cos(b) * 44, y + Math.sin(b) * 44); g.stroke();
    for (let k = 1; k < 8; k++) for (const s of [-1, 1]) leaf(x + Math.cos(b) * k * 6, y + Math.sin(b) * k * 6, b + s * 1.25, 14, 4.5, v + r() * 20 - 10);
  }
  spray(2, 130, 58, 11);
  { // palm frond: stem up the middle, leaflets raked towards the tip (tip at v = 1, the top of the canvas)
    const m = 3 * T + T / 2;
    for (let i = 0; i < 44; i++) {
      const y = T - 6 - i * 5.5, w = (T / 2 - 4) * Math.sin(Math.min(1, (i + 4) / 46) * Math.PI * .92 + .12), v = 165 + r() * 80;
      for (const s of [-1, 1]) { const a = -Math.PI / 2 + s * (1.05 - i * .006); leaf(m, y, a, Math.max(14, w / Math.abs(Math.sin(1.05))) * (.85 + r() * .15), 6.5, v); }
    }
    g.strokeStyle = '#b9b27a'; g.lineWidth = 6; g.beginPath(); g.moveTo(m, T); g.lineTo(m, 8); g.stroke();
  }
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 4; return t;
}

/* ---------- geometry builder ---------- */
function mesh() {
  const P = [], N = [], UV = [], C = [], L = [], Sh = [], I = [];
  return {
    v(p, n, uv, col, leaf, shade) { P.push(...p); N.push(...n); UV.push(...uv); C.push(...col); L.push(leaf); Sh.push(shade); return L.length - 1; },
    tri(a, b, c) { I.push(a, b, c); },
    quad(a, b, c, d) { I.push(a, b, c, a, c, d); },
    geometry(THREE) {
      const g = new THREE.BufferGeometry(), f = (a, k) => new THREE.Float32BufferAttribute(a, k);
      g.setAttribute('position', f(P, 3)); g.setAttribute('normal', f(N, 3)); g.setAttribute('uv', f(UV, 2)); g.setAttribute('aCol', f(C, 3)); g.setAttribute('aLeaf', f(L, 1)); g.setAttribute('aShade', f(Sh, 1));
      g.setIndex(I); g.userData.tris = I.length / 3; g.userData.shared = true; return g;
    },
  };
}
// a tapered branch through points, sides around
function tube(m, pts, r0, r1, sides, col) {
  let prev = null;
  for (let i = 0; i < pts.length; i++) {
    const t = i / (pts.length - 1), r = r0 + (r1 - r0) * t, d = norm(sub(pts[Math.min(i + 1, pts.length - 1)], pts[Math.max(0, i - 1)]));
    const a = norm(cross(d, Math.abs(d[1]) > .9 ? [1, 0, 0] : [0, 1, 0])), b = cross(d, a), ring = [];
    for (let k = 0; k < sides; k++) { const q = k / sides * 6.2832, n = add(mul(a, Math.cos(q)), mul(b, Math.sin(q))); ring.push(m.v(add(pts[i], mul(n, r)), n, [k / sides, t], col, 0, .75 + .25 * t)); }
    if (prev) for (let k = 0; k < sides; k++) { const j = (k + 1) % sides; m.quad(prev[k], prev[j], ring[j], ring[k]); }
    prev = ring;
  }
}

/* ---------- crowns: lumps [x, y, z, rx, ry] ---------- */
function lumps(sp, r) {
  const s = SPECIES[sp], out = [], ring = (n, rad, y, rx, ry, jit = .2) => { const a0 = r() * 6.28; for (let i = 0; i < n; i++) { const a = a0 + i / n * 6.283 + (r() - .5) * .6, d = rad * (1 - jit + r() * jit * 2); out.push([Math.cos(a) * d, y + (r() - .5) * ry * .7, Math.sin(a) * d, rx * (.85 + r() * .3), ry * (.85 + r() * .3)]); } };
  if (sp === S.rain) { ring(6, 4.7, 7.9, 2.7, 1.7); ring(3, 2, 9.1, 2.8, 1.8); }
  else if (sp === S.banyan) { ring(6, 4.2, 5.4, 2.6, 2.3); ring(3, 2.2, 7.6, 2.8, 2.4); out.push([0, 6, 0, 3, 2.6]); }
  else if (sp === S.peepal) { ring(4, 2.4, 6.2, 2.2, 2.1); ring(2, 1.1, 8.8, 2.2, 2.2); out.push([0, 5.4, 0, 2.2, 1.8]); }
  else if (sp === S.gulmohar) { ring(6, 3.6, 7.4, 2.3, 1.2); ring(2, 1.2, 8.1, 2.4, 1.2); }
  else if (sp === S.copper) { ring(4, 2.4, 5.6, 2.3, 2.1); out.push([0, 7, 0, 2.7, 2.2]); }
  else if (sp === S.mango) { ring(4, 2.2, 4.6, 2.3, 2.3); ring(2, 1, 6.6, 2.4, 2.3); }
  else if (sp === S.ashoka) { for (let i = 0; i < 7; i++) { const t = i / 6; out.push([(r() - .5) * .25, 1.9 + t * 7.4, (r() - .5) * .25, 1.3 * (1 - t * t * .7), 1.25]); } }
  else if (sp === S.mangrove) { ring(5, 2, 1.7, 1.6, 1.5, .35); out.push([0, 2.4, 0, 1.9, 1.6]); }
  else if (sp === S.teak) { ring(3, 1.6, 5.4, 2, 2.1); ring(2, .9, 7.6, 2, 2); out.push([0, 8.6, 0, 1.6, 1.5]); }
  else if (sp === S.mixed) { ring(4, 2.3, 5, 2.2, 2.1, .35); ring(2, 1.2, 7.4, 2.4, 2.2, .4); }
  else if (sp === S.shrub) { ring(3, .7, .8, .9, .85, .3); }
  return out.length ? out : [[0, s.hi - 2, 0, s.r, 1.6]];
}
const BARK = { [S.rain]: [.10, .072, .05], [S.banyan]: [.17, .14, .11], [S.peepal]: [.22, .19, .15], [S.coconut]: [.2, .165, .12], [S.royal]: [.36, .34, .3], [S.teak]: [.19, .15, .11], default: [.13, .098, .07] };
const isPalm = (sp) => sp === S.coconut || sp === S.royal;

function fronds(m, sp, top, r, near) {
  const royal = sp === S.royal, n = near ? (royal ? 12 : 14) : 8, a0 = r() * 6.28;
  for (let i = 0; i < n; i++) {
    const a = a0 + i * 2.4, lift = i / n, L = (royal ? 3.7 : 4.4) * (.85 + r() * .3), dir = [Math.cos(a), 0, Math.sin(a)], side = [-dir[2], 0, dir[0]];
    const up = royal ? .8 + lift * 1.2 : .35 + lift * 1.6, droop = royal ? 2.2 : 2.6 - lift * 1.1, segs = near ? 6 : 2, W = near ? .95 : 1.15;
    let prev = null;
    for (let k = 0; k <= segs; k++) {
      const t = k / segs, p = add(top, [dir[0] * L * t * .9, L * (up * t - droop * t * t) * .55, dir[2] * L * t * .9]);
      const nrm = norm([dir[0] * t * .6, 1, dir[2] * t * .6]), sh = .62 + .38 * t + lift * .15, mid = m.v(p, nrm, [3.5 / 4, t], BARK.default, near ? 1 : 2, sh);
      const l = m.v(add(p, add(mul(side, W), [0, -W * .45, 0])), norm(add(nrm, mul(side, .5))), [3 / 4 + .004, t], BARK.default, near ? 1 : 2, sh);
      const rr = m.v(add(p, add(mul(side, -W), [0, -W * .45, 0])), norm(add(nrm, mul(side, -.5))), [1 - .004, t], BARK.default, near ? 1 : 2, sh);
      if (prev) { m.quad(prev[0], prev[1], mid, l); m.quad(prev[1], prev[2], rr, mid); }
      prev = [l, mid, rr];
    }
  }
}
function palm(m, sp, r, near) {
  const royal = sp === S.royal, h = SPECIES[sp].h - (royal ? .6 : .4), bark = BARK[sp], lean = royal ? 0 : 1.3 + r() * 1.6, pts = [], n = near ? 8 : 3;
  for (let i = 0; i <= n; i++) { const t = i / n; pts.push([lean * t * t, h * t * (royal ? .9 : 1), 0]); }
  tube(m, pts, royal ? .34 : .24, royal ? .22 : .14, near ? 7 : 3, bark);
  const top = pts[pts.length - 1];
  if (royal) { tube(m, [top, add(top, [0, h * .11, 0])], .24, .16, near ? 7 : 3, [.09, .17, .05]); top[1] += h * .1; }
  else if (near) for (let i = 0; i < 5; i++) { const a = i * 1.3, c = add(top, [Math.cos(a) * .28, -.35, Math.sin(a) * .28]); tube(m, [add(c, [0, -.2, 0]), c, add(c, [0, .2, 0])], .06, .06, 5, [.16, .17, .04]); tube(m, [add(c, [0, -.16, 0]), add(c, [0, .16, 0])], .2, .2, 5, [.17, .19, .05]); }
  fronds(m, sp, top, r, near);
}

export function nearTree(THREE, sp, variant) {
  const r = rand(sp * 97 + variant * 13 + 5), m = mesh(), s = SPECIES[sp], bark = BARK[sp] || BARK.default;
  if (isPalm(sp)) { palm(m, sp, r, true); return m.geometry(THREE); }
  const L = lumps(sp, r);
  if (sp !== S.shrub) {
    const forkY = sp === S.ashoka ? 8 : sp === S.mangrove ? .5 : Math.max(1.6, s.lo * .72), tr = sp === S.banyan ? .65 : sp === S.rain ? .48 : sp === S.ashoka ? .14 : .26;
    tube(m, [[0, -.2, 0], [(r() - .5) * .3, forkY * .55, (r() - .5) * .3], [(r() - .5) * .4, forkY, (r() - .5) * .4]], tr * 1.25, tr * .75, 7, bark);
    if (sp !== S.ashoka) for (const l of L) tube(m, [[0, forkY - .3, 0], [l[0] * .45, (forkY + l[1]) * .52, l[2] * .45], [l[0] * .9, l[1], l[2] * .9]], tr * .5, .05, 4, bark);
    if (sp === S.banyan) for (let i = 0; i < 18; i++) {     // aerial roots: some have reached the ground and thickened
      const a = r() * 6.28, d = 1.2 + r() * 3.6, x = Math.cos(a) * d, z = Math.sin(a) * d, thick = i < 5, end = thick ? -.1 : 1 + r() * 2.2;
      tube(m, [[x * .9, 5.4, z * .9], [x, end, z]], thick ? .09 : .035, thick ? .16 : .02, 4, bark);
    }
  }
  const per = { [S.rain]: 46, [S.banyan]: 48, [S.peepal]: 38, [S.gulmohar]: 38, [S.copper]: 50, [S.mango]: 46, [S.ashoka]: 24, [S.mangrove]: 30, [S.teak]: 34, [S.mixed]: 40, [S.shrub]: 22 }[sp];
  const size = { [S.rain]: 1.9, [S.banyan]: 1.7, [S.gulmohar]: 1.75, [S.ashoka]: 1.15, [S.mangrove]: 1.15, [S.shrub]: .7 }[sp] || 1.55;
  for (const [cx, cy, cz, rx, ry] of L) for (let i = 0; i < per; i++) {
    const u = r() * 2 - 1, a = r() * 6.283, q = Math.sqrt(1 - u * u), d = [q * Math.cos(a), u, q * Math.sin(a)], k = .5 + .5 * Math.sqrt(r());
    const p = [cx + d[0] * rx * k, cy + d[1] * ry * k, cz + d[2] * rx * k];
    const out = norm([d[0] / rx + (cx / (s.r * s.r)) * .5, d[1] / ry + .22, d[2] / rx + (cz / (s.r * s.r)) * .5]);
    // the card mostly faces outwards, tipped at random; ashoka leaves hang down
    const face = norm(add(out, [(r() - .5) * 1.4, (r() - .5) * 1.4 + .3, (r() - .5) * 1.4]));
    let ax = norm(cross(face, [r() - .5, r() - .5, r() - .5])); if (sp === S.ashoka) ax = norm(cross(face, cross([0, 1, 0], face)));
    const ay = cross(face, ax), h = size * (.75 + r() * .5) / 2, tile = s.leaf, shade = Math.max(.35, Math.min(1.12, .72 + .3 * d[1] + .18 * (p[1] - (s.lo + s.hi) / 2) / Math.max(1, s.hi - s.lo)));
    const c = [[-1, -1], [1, -1], [1, 1], [-1, 1]].map(([x, y]) => m.v(add(p, add(mul(ax, x * h), mul(ay, y * h))), out, [(tile + (x + 1) / 2 * .99 + .005) / 4, (y + 1) / 2], bark, 1, shade));
    m.quad(...c);
  }
  return m.geometry(THREE);
}

// twelve corners of an icosahedron
const F = (1 + Math.sqrt(5)) / 2, ICO = [[-1, F, 0], [1, F, 0], [-1, -F, 0], [1, -F, 0], [0, -1, F], [0, 1, F], [0, -1, -F], [0, 1, -F], [F, 0, -1], [F, 0, 1], [-F, 0, -1], [-F, 0, 1]].map(norm);
const FACE = [0, 11, 5, 0, 5, 1, 0, 1, 7, 0, 7, 10, 0, 10, 11, 1, 5, 9, 5, 11, 4, 11, 10, 2, 10, 7, 6, 7, 1, 8, 3, 9, 4, 3, 4, 2, 3, 2, 6, 3, 6, 8, 3, 8, 9, 4, 9, 5, 2, 4, 11, 6, 2, 10, 8, 6, 7, 9, 8, 1];

export function midTree(THREE, sp) {
  const r = rand(sp * 97 + 5), m = mesh(), s = SPECIES[sp], bark = BARK[sp] || BARK.default;
  if (isPalm(sp)) { palm(m, sp, r, false); return m.geometry(THREE); }
  let L = lumps(sp, r);
  if (sp === S.ashoka) L = [[0, 3.2, 0, 1.25, 2.3], [0, 6, 0, 1.05, 2.4], [0, 8.6, 0, .7, 1.9]];
  if (sp !== S.shrub && sp !== S.mangrove && sp !== S.ashoka) tube(m, [[0, -.2, 0], [0, s.lo + 1.2, 0]], sp === S.banyan ? .9 : .34, .18, 3, bark);
  for (const [cx, cy, cz, rx, ry] of L) {
    const a = r() * 6.28, ca = Math.cos(a), sa = Math.sin(a);
    const base = ICO.map((d) => {
      const q = [d[0] * ca - d[2] * sa, d[1], d[0] * sa + d[2] * ca], k = 1.02 + (r() - .5) * .42;
      return m.v([cx + q[0] * rx * k, cy + q[1] * ry * k, cz + q[2] * rx * k], norm([q[0] / rx + cx / (s.r * s.r) * .6, q[1] / ry + .12, q[2] / rx + cz / (s.r * s.r) * .6]), [0, 0], bark, 2,
        Math.max(.4, Math.min(1.1, .76 + .28 * q[1] + .16 * (cy - (s.lo + s.hi) / 2) / Math.max(1, s.hi - s.lo))));
    });
    for (let i = 0; i < FACE.length; i += 3) m.tri(base[FACE[i]], base[FACE[i + 1]], base[FACE[i + 2]]);
  }
  return m.geometry(THREE);
}
