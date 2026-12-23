// Tree geometry, built in code from the same crown lumps at both distances, and the drawn leaf atlas.
// Vertex attributes: position, normal, uv, aCol (bark colour; on leaves a shade of the tint), aLeaf (0 bark, 1 leaf card, 2 solid crown),
// aShade, aPrune (height under which a street tree is kept clear, its full height; 0: not pruned). On bark uv.x is 2 * style + the way round:
// styles 0 palm and root, 1 rain tree, 2 peepal, 3 gulmohar, 4 banyan, 5 other, 6 the soil pit.
import { S, SPECIES } from './trees.species.js';

const rand = (seed) => () => { seed = seed + 0x6D2B79F5 | 0; let t = Math.imul(seed ^ seed >>> 15, 1 | seed); t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t; return ((t ^ t >>> 14) >>> 0) / 4294967296; };
const sub = (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]], add = (a, b) => [a[0] + b[0], a[1] + b[1], a[2] + b[2]], mul = (a, s) => [a[0] * s, a[1] * s, a[2] * s];
const norm = (a) => { const l = Math.hypot(...a) || 1; return [a[0] / l, a[1] / l, a[2] / l]; };
const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];

/* ---------- leaf atlas: eight 512 px tiles (4 x 2), a card of about 1.5 m, so each leaf is drawn at its true size. Pale, the tree's tint
   gives the colour. 0 banyan ovals, 1 feathery (rain tree, gulmohar), 2 ashoka, 3 palm frond, 4 mango, 5 peepal, 6 copper pod, 7 mixed ---------- */
export function leafAtlas(THREE) {
  const T = 512, AW = T * 4, AH = T * 2, CUT = 107, r = rand(11), data = new Uint8Array(AW * AH * 4);
  const c = document.createElement('canvas'); c.width = c.height = T; const g = c.getContext('2d', { willReadFrequently: true });
  const tone = (v) => `rgb(${v * .96 | 0},${Math.min(255, v * 1.04) | 0},${v * .8 | 0})`;
  // shape: 0 pointed, 1 oval, 2 peepal heart with a drip tip, 3 long with wavy edges
  const leaf = (x, y, a, len, wid, v, shape = 0) => {
    g.save(); g.translate(x, y); g.rotate(a); g.fillStyle = tone(v); g.beginPath(); g.moveTo(0, 0);
    if (shape === 1) { g.bezierCurveTo(len * .1, -wid * 1.3, len * .9, -wid * 1.3, len, 0); g.bezierCurveTo(len * .9, wid * 1.3, len * .1, wid * 1.3, 0, 0); }
    else if (shape === 2) { g.bezierCurveTo(-len * .05, -wid * 1.5, len * .55, -wid * 1.2, len * .72, -wid * .18); g.lineTo(len * 1.12, 0); g.lineTo(len * .72, wid * .18); g.bezierCurveTo(len * .55, wid * 1.2, -len * .05, wid * 1.5, 0, 0); }
    else if (shape === 3) { for (const s of [-1, 1]) for (let k = 1; k <= 10; k++) { const t = s < 0 ? k / 10 : 1 - k / 10; g.lineTo(len * t, s * wid * Math.sin(Math.PI * t) * (1 + .28 * Math.sin(t * 22))); } }
    else { g.quadraticCurveTo(len * .45, -wid * 1.6, len, 0); g.quadraticCurveTo(len * .45, wid * 1.6, 0, 0); }
    g.fill();
    if (len > 26) { g.strokeStyle = 'rgba(255,255,225,.22)'; g.lineWidth = 1.2; g.beginPath(); g.moveTo(0, 0); g.lineTo(len * .85, 0); g.stroke(); }
    g.restore();
  };
  const stem = (x, y, x1, y1, w) => { g.strokeStyle = '#77704c'; g.lineWidth = w; g.beginPath(); g.moveTo(x, y); g.lineTo(x1, y1); g.stroke(); };
  // a point in the round card, leaving room for what grows from it
  const spot = (room) => { const a = r() * 6.283, d = Math.sqrt(r()) * (T / 2 - room); return [T / 2 + Math.cos(a) * d, T / 2 + Math.sin(a) * d]; };
  // twigs with leaves along them; later twigs lie on top and are lighter
  const twigs = (n, per, len, wid, shape, long) => {
    for (let i = 0; i < n; i++) {
      const [x, y] = spot(long * .5 + len * .8), b = r() * 6.283, x0 = x - Math.cos(b) * long / 2, y0 = y - Math.sin(b) * long / 2, v = 130 + r() * 55 + i / n * 45;
      stem(x0, y0, x0 + Math.cos(b) * long, y0 + Math.sin(b) * long, 2.2);
      for (let k = 0; k < per; k++) {
        const t = (k + .5) / per, side = k & 1 ? 1 : -1, a = b + side * (.95 - t * .6) + (r() - .5) * .7;
        leaf(x0 + Math.cos(b) * long * t, y0 + Math.sin(b) * long * t, a, len * (.8 + r() * .35), wid * (.85 + r() * .3), v + r() * 30 - 15, shape);
      }
    }
  };
  const feather = (n, len, gap, lw, ll) => {
    for (let i = 0; i < n; i++) {
      const [x, y] = spot(len * .5 + 6), b = r() * 6.283, x0 = x - Math.cos(b) * len / 2, y0 = y - Math.sin(b) * len / 2, v = 135 + r() * 55 + i / n * 45;
      stem(x0, y0, x0 + Math.cos(b) * len, y0 + Math.sin(b) * len, 1.6);
      for (let k = 4; k < len; k += gap) for (const s of [-1, 1]) leaf(x0 + Math.cos(b) * k, y0 + Math.sin(b) * k, b + s * 1.3, ll, lw, v + r() * 24 - 12, 1);
    }
  };
  const draw = [
    () => twigs(40, 8, 50, 14, 1, 100),
    () => feather(125, 112, 8, 3, 13),
    () => {   // ashoka: long wavy leaves hanging (the card's u axis is up)
      for (let i = 0; i < 150; i++) { const [x, y] = spot(50); leaf(x + 45, y + (r() - .5) * 8, Math.PI + (r() - .5) * .6, 84 + r() * 30, 9 + r() * 3, 130 + r() * 55 + i / 150 * 50, 3); }
    },
    () => {   // palm frond: stem up the middle, leaflets raked towards the tip (tip at the top)
      const F = T / 2, m = F / 2; g.save(); g.scale(2, 2);
      for (let i = 0; i < 44; i++) {
        const y = F - 6 - i * 5.5, w = (F / 2 - 4) * Math.sin(Math.min(1, (i + 4) / 46) * Math.PI * .92 + .12), v = 165 + r() * 80;
        for (const s of [-1, 1]) { const a = -Math.PI / 2 + s * (1.05 - i * .006); leaf(m, y, a, Math.max(14, w / Math.abs(Math.sin(1.05))) * (.85 + r() * .15), 4, v); }
      }
      g.strokeStyle = '#b9b27a'; g.lineWidth = 6; g.beginPath(); g.moveTo(m, F); g.lineTo(m, 8); g.stroke(); g.restore();
    },
    () => twigs(44, 8, 60, 9, 0, 76),
    () => twigs(52, 7, 36, 14, 2, 90),
    () => feather(100, 118, 13, 4.5, 17),
    () => twigs(56, 8, 38, 9, 0, 84),
  ];
  const levels = [{ data, width: AW, height: AH }], want = [];
  const cover = (d, W, x0, y0, s, k) => { let n = 0; for (let y = 0; y < s; y++) for (let x = 0; x < s; x++) if (d[((y0 + y) * W + x0 + x) * 4 + 3] * k >= CUT) n++; return n / (s * s); };
  draw.forEach((f, i) => {
    g.clearRect(0, 0, T, T); f(); const px = g.getImageData(0, 0, T, T).data, x0 = (i % 4) * T, y0 = (i >> 2) * T;
    let R = 0, G = 0, B = 0, n = 0; for (let k = 0; k < px.length; k += 4) if (px[k + 3] > 200) { R += px[k]; G += px[k + 1]; B += px[k + 2]; n++; }
    for (let y = 0; y < T; y++) for (let x = 0; x < T; x++) {      // flipped, row 0 is v = 0; empty pixels take the leaves' colour, no dark fringe
      const a = ((T - 1 - y) * T + x) * 4, b = ((y0 + y) * AW + x0 + x) * 4, al = px[a + 3];
      data[b] = al > 8 ? px[a] : R / n; data[b + 1] = al > 8 ? px[a + 1] : G / n; data[b + 2] = al > 8 ? px[a + 2] : B / n; data[b + 3] = al;
    }
    want[i] = cover(data, AW, x0, y0, T, 1);
  });
  // mip levels by hand: plain averaging thins the leaves away with distance, so each tile's alpha is scaled back to its own coverage
  let raw = data, w = AW, h = AH;
  for (let lv = 1; w > 1 || h > 1; lv++) {
    const W = Math.max(1, w >> 1), H = Math.max(1, h >> 1), d = new Uint8Array(W * H * 4);
    for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) for (let k = 0; k < 4; k++) {
      const x1 = Math.min(w - 1, x * 2 + 1), y1 = Math.min(h - 1, y * 2 + 1);
      d[(y * W + x) * 4 + k] = (raw[(y * 2 * w + x * 2) * 4 + k] + raw[(y * 2 * w + x1) * 4 + k] + raw[(y1 * w + x * 2) * 4 + k] + raw[(y1 * w + x1) * 4 + k] + 2) >> 2;
    }
    const out = d.slice(), s = T >> lv;
    if (s >= 4) want.forEach((cv, i) => {
      const x0 = (i % 4) * s, y0 = (i >> 2) * s; let lo = .5, hi = 6;
      for (let it = 0; it < 12; it++) { const m = (lo + hi) / 2; if (cover(d, W, x0, y0, s, m) > cv) hi = m; else lo = m; }
      for (let y = 0; y < s; y++) for (let x = 0; x < s; x++) { const a = ((y0 + y) * W + x0 + x) * 4 + 3; out[a] = Math.min(255, d[a] * hi); }
    });
    levels.push({ data: out, width: W, height: H }); raw = d; w = W; h = H;
  }
  const t = new THREE.DataTexture(data, AW, AH, THREE.RGBAFormat);
  t.mipmaps = levels; t.generateMipmaps = false; t.magFilter = THREE.LinearFilter; t.minFilter = THREE.LinearMipmapLinearFilter;
  t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 4; t.needsUpdate = true; return t;
}

/* ---------- geometry builder ---------- */
function mesh() {
  const P = [], N = [], UV = [], C = [], L = [], Sh = [], I = [];
  return {
    prune: [0, 1],
    v(p, n, uv, col, leaf, shade) { P.push(...p); N.push(...n); UV.push(...uv); C.push(...col); L.push(leaf); Sh.push(shade); return L.length - 1; },
    tri(a, b, c) { I.push(a, b, c); },
    quad(a, b, c, d) { I.push(a, b, c, a, c, d); },
    geometry(THREE) {
      const g = new THREE.BufferGeometry(), f = (a, k) => new THREE.Float32BufferAttribute(a, k);
      g.setAttribute('position', f(P, 3)); g.setAttribute('normal', f(N, 3)); g.setAttribute('uv', f(UV, 2)); g.setAttribute('aCol', f(C, 3)); g.setAttribute('aLeaf', f(L, 1)); g.setAttribute('aShade', f(Sh, 1));
      g.setAttribute('aPrune', f(L.flatMap(() => this.prune), 2));
      g.setIndex(I); g.userData.tris = I.length / 3; g.userData.shared = true; return g;
    },
  };
}
// a tapered branch through points, sides around (the seam vertex is doubled so the bark does not run backwards there)
function tube(m, pts, r0, r1, sides, col, style = 0, radii, flute = 0) {
  let prev = null;
  for (let i = 0; i < pts.length; i++) {
    const t = i / (pts.length - 1), r = radii ? radii[i] : r0 + (r1 - r0) * t, d = norm(sub(pts[Math.min(i + 1, pts.length - 1)], pts[Math.max(0, i - 1)]));
    const a = norm(cross(d, Math.abs(d[1]) > .9 ? [1, 0, 0] : [0, 1, 0])), b = cross(d, a), ring = [];
    for (let k = 0; k <= sides; k++) { const q = (k % sides) / sides * 6.2832, n = add(mul(a, Math.cos(q)), mul(b, Math.sin(q))); ring.push(m.v(add(pts[i], mul(n, r * (1 + (k % sides % 2 ? -flute : flute)))), n, [style * 2 + k / sides, t], col, 0, .75 + .25 * t)); }
    if (prev) for (let k = 0; k < sides; k++) m.quad(prev[k], prev[k + 1], ring[k + 1], ring[k]);
    prev = ring;
  }
}
// the opening left in the paving round a street tree's foot: a low ragged six-sided slab, soil inside, broken paving round it
function pit(m, r, R) {
  const col = [.2, .18, .16], top = [], foot = [];
  const mid = m.v([0, .345, 0], [0, 1, 0], [12, 0], col, 0, 1);
  for (let k = 0; k < 6; k++) {
    const a = k / 6 * 6.2832, d = R * (.85 + r() * .3), x = Math.cos(a) * d, z = -Math.sin(a) * d;
    top.push(m.v([x, .335, z], [0, 1, 0], [13, 0], col, 0, 1)); foot.push(m.v([x * 1.08, -.06, z * 1.08], norm([x, .3, z]), [13, 0], col, 0, .8));
  }
  for (let k = 0; k < 6; k++) { const j = (k + 1) % 6; m.tri(mid, top[k], top[j]); m.quad(top[k], foot[k], foot[j], top[j]); }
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
const STYLE = { [S.rain]: 1, [S.peepal]: 2, [S.gulmohar]: 3, [S.banyan]: 4, default: 5 };
// street trees are cut back to this height; 0: left as they grow (mangrove, shrub, palms)
const clear = (sp) => (sp === S.ashoka ? 1.8 : sp === S.mangrove || sp === S.shrub || isPalm(sp) ? 0 : 2.7);
const WHITE = [1, 1, 1];
const BARK = { [S.rain]: [.085, .062, .046], [S.banyan]: [.2, .17, .13], [S.peepal]: [.3, .27, .215], [S.gulmohar]: [.21, .19, .165], [S.coconut]: [.2, .165, .12], [S.royal]: [.36, .34, .3], [S.teak]: [.19, .15, .11], default: [.13, .098, .07] };
const isPalm = (sp) => sp === S.coconut || sp === S.royal;

function fronds(m, sp, top, r, near) {
  const royal = sp === S.royal, n = near ? (royal ? 12 : 14) : 8, a0 = r() * 6.28;
  for (let i = 0; i < n; i++) {
    const a = a0 + i * 2.4, lift = i / n, L = (royal ? 3.7 : 4.4) * (.85 + r() * .3), dir = [Math.cos(a), 0, Math.sin(a)], side = [-dir[2], 0, dir[0]];
    const up = royal ? .8 + lift * 1.2 : .35 + lift * 1.6, droop = royal ? 2.2 : 2.6 - lift * 1.1, segs = near ? 6 : 2, W = near ? .95 : 1.15;
    let prev = null;
    for (let k = 0; k <= segs; k++) {
      const t = k / segs, p = add(top, [dir[0] * L * t * .9, L * (up * t - droop * t * t) * .55, dir[2] * L * t * .9]);
      const nrm = norm([dir[0] * t * .6, 1, dir[2] * t * .6]), sh = .62 + .38 * t + lift * .15, mid = m.v(p, nrm, [3.5 / 4, t * .5], WHITE, near ? 1 : 2, sh);
      const l = m.v(add(p, add(mul(side, W), [0, -W * .45, 0])), norm(add(nrm, mul(side, .5))), [3 / 4 + .004, t * .5], WHITE, near ? 1 : 2, sh);
      const rr = m.v(add(p, add(mul(side, -W), [0, -W * .45, 0])), norm(add(nrm, mul(side, -.5))), [1 - .004, t * .5], WHITE, near ? 1 : 2, sh);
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
  const L = lumps(sp, r), F = clear(sp), style = STYLE[sp] || STYLE.default;
  m.prune = [F, s.h];
  if (sp !== S.shrub) {
    const forkY = sp === S.ashoka ? 8 : sp === S.mangrove ? .5 : Math.max(2.5, s.lo * .72), tr = sp === S.banyan ? .65 : sp === S.rain ? .48 : sp === S.ashoka ? .14 : .26;
    const bend = [(r() - .5) * .3, forkY * .55, (r() - .5) * .3], end = [(r() - .5) * .4, forkY, (r() - .5) * .4];
    // the foot spreads where the roots go in
    if (sp === S.mangrove) tube(m, [[0, -.2, 0], bend, end], tr * 1.25, tr * .75, 7, bark, style);
    else tube(m, [[0, -.1, 0], [0, .34, 0], [bend[0] * .3, .85, bend[2] * .3], bend, end], 0, 0, sp === S.ashoka ? 5 : sp === S.peepal ? 9 : 7, bark, style,
      [tr * 1.75, tr * 1.5, tr * 1.15, tr, tr * .75], sp === S.peepal ? .2 : 0);
    if (sp !== S.mangrove) pit(m, r, Math.max(.4, tr * 1.35));
    if (sp !== S.ashoka) for (const l of L) tube(m, [[0, forkY - .3, 0], [l[0] * .45, Math.max(forkY, (forkY + l[1]) * .52), l[2] * .45], [l[0] * .9, Math.max(forkY, l[1]), l[2] * .9]], tr * .5, .05, 4, bark, style);
    if (sp === S.banyan) for (let i = 0; i < 18; i++) {     // aerial roots: some have reached the ground by the trunk and thickened
      const thick = i < 5, a = r() * 6.28, d = thick ? .7 + r() * .9 : 1.2 + r() * 3.6, x = Math.cos(a) * d, z = Math.sin(a) * d, end = thick ? -.1 : 2.8 + r() * 1.4;
      tube(m, [[x * .9, 5.4, z * .9], [x, end, z]], thick ? .09 : .035, thick ? .16 : .02, 4, [.2, .17, .13]);
    }
  }
  const per = { [S.rain]: 46, [S.banyan]: 48, [S.peepal]: 38, [S.gulmohar]: 38, [S.copper]: 50, [S.mango]: 46, [S.ashoka]: 24, [S.mangrove]: 30, [S.teak]: 34, [S.mixed]: 40, [S.shrub]: 22 }[sp];
  const size = { [S.rain]: 1.9, [S.banyan]: 1.7, [S.gulmohar]: 1.75, [S.ashoka]: 1.15, [S.mangrove]: 1.15, [S.shrub]: .7 }[sp] || 1.55;
  for (const [cx, cy, cz, rx, ry] of L) for (let i = 0; i < per; i++) {
    const u = r() * 2 - 1, a = r() * 6.283, q = Math.sqrt(1 - u * u), d = [q * Math.cos(a), u, q * Math.sin(a)], k = .5 + .5 * Math.sqrt(r());
    const p = [cx + d[0] * rx * k, cy + d[1] * ry * k, cz + d[2] * rx * k], h = size * (.75 + r() * .5) / 2;
    if (F) p[1] = Math.max(p[1], F + h * 1.15 + r() * .25);
    const out = norm([d[0] / rx + (cx / (s.r * s.r)) * .5, d[1] / ry + .22, d[2] / rx + (cz / (s.r * s.r)) * .5]);
    // the card mostly faces outwards, tipped at random; ashoka leaves hang down
    const face = norm(add(out, [(r() - .5) * 1.4, (r() - .5) * 1.4 + .3, (r() - .5) * 1.4]));
    let ax = norm(cross(face, [r() - .5, r() - .5, r() - .5])); if (sp === S.ashoka) ax = norm(cross(face, cross([0, 1, 0], face)));
    const ay = cross(face, ax), tx = s.leaf % 4, ty = s.leaf >> 2;
    // dark inside the crown, lighter at its skin; each card its own green, a few going yellow
    const shade = Math.max(.32, Math.min(1.15, (.72 + .3 * d[1] + .18 * (p[1] - (s.lo + s.hi) / 2) / Math.max(1, s.hi - s.lo)) * (.55 + .9 * (k - .5)) * 1.17));
    const v = .82 + r() * .34, hue = r() < .1 ? [1.2, 1.08, .75] : [v, v, v * (.88 + r() * .24)];
    const c = [[-1, -1], [1, -1], [1, 1], [-1, 1]].map(([x, y]) => m.v(add(p, add(mul(ax, x * h), mul(ay, y * h))), out, [(tx + (x + 1) / 2 * .99 + .005) / 4, (ty + (y + 1) / 2 * .99 + .005) / 2], hue, 1, shade));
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
  const F = clear(sp); m.prune = [F, s.h];
  if (sp === S.ashoka) L = [[0, 3.2, 0, 1.25, 2.3], [0, 6, 0, 1.05, 2.4], [0, 8.6, 0, .7, 1.9]];
  if (sp !== S.shrub && sp !== S.mangrove && sp !== S.ashoka) tube(m, [[0, -.2, 0], [0, s.lo + 1.2, 0]], sp === S.banyan ? .9 : .34, .18, 3, bark, STYLE[sp] || STYLE.default);
  for (const [cx, cy, cz, rx, ry] of L) {
    const a = r() * 6.28, ca = Math.cos(a), sa = Math.sin(a);
    const v = .9 + r() * .2, hue = [v, v, v];
    const base = ICO.map((d) => {
      const q = [d[0] * ca - d[2] * sa, d[1], d[0] * sa + d[2] * ca], k = 1.02 + (r() - .5) * .42;
      return m.v([cx + q[0] * rx * k, Math.max(F, cy + q[1] * ry * k), cz + q[2] * rx * k], norm([q[0] / rx + cx / (s.r * s.r) * .6, q[1] / ry + .12, q[2] / rx + cz / (s.r * s.r) * .6]), [0, 0], hue, 2,
        Math.max(.4, Math.min(1.1, .76 + .28 * q[1] + .16 * (cy - (s.lo + s.hi) / 2) / Math.max(1, s.hi - s.lo))));
    });
    for (let i = 0; i < FACE.length; i += 3) m.tri(base[FACE[i]], base[FACE[i + 1]], base[FACE[i + 2]]);
  }
  return m.geometry(THREE);
}
