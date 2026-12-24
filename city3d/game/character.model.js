// The two people's bodies and clothes, built from rings into one skinned geometry per person and look. Front +x, up +y, right +z, metres.
// Colour and what a surface is (face, hair, denim, check ...) ride on the vertices; character.js paints the fine things in the shader.
import * as THREE from 'three';

export const BONES = ['hips', 'spine', 'chest', 'neck', 'head', 'armL', 'foreL', 'handL', 'armR', 'foreR', 'handR', 'thighL', 'shinL', 'footL', 'thighR', 'shinR', 'footR', 'hairTop', 'hairTail', 'hat', 'helmet', 'phone'];
export const B = Object.fromEntries(BONES.map((n, i) => [n, i]));
const PARENT = [-1, 0, 1, 2, 3, 2, 5, 6, 2, 8, 9, 0, 11, 12, 0, 14, 15, 4, 4, 4, 4, 10];
// what a surface is
const CLOTH = 0, FACE = 1, HAIR = 2, SKIN = 3, DENIM = 4, CHECK = 5, PRINT = 6, BLOCK = 7, HARD = 8;

export const PEOPLE = [
  { id: 'f', name: 'Riya', looks: [{ name: 'Short kurti and baggy jeans' }, { name: 'Oversized tee and cargos' }, { name: 'Co-ord set and tote' }, { name: 'Monsoon hoodie' }] },
  { id: 'm', name: 'Kabir', looks: [{ name: 'Printed tee and cargos' }, { name: 'Open check shirt and cap' }, { name: 'Linen co-ord and tote' }, { name: 'Monsoon hoodie' }] },
];

/* joint heights and widths: about 7.4 heads */
export function dims(id) {
  const f = id === 'f', H = f ? 1.635 : 1.755, k = H / 1.755, HH = f ? .227 : .241;
  const d = { f, H, HH, k, chin: H - HH, hip: .925 * k, knee: .505 * k, ankle: .083 * k, spine: 1.05 * k, chestY: 1.21 * k, sho: 1.425 * k, neckY: 1.455 * k, headY: H - HH + .045,
    sw: f ? .15 : .176, hz: f ? .093 : .092, ua: f ? .272 : .3, fa: f ? .238 : .262, hand: f ? .165 : .182 };
  d.thigh = d.hip - d.knee; d.shin = d.knee - d.ankle;
  d.joint = [[0, d.hip, 0], [0, d.spine, 0], [0, d.chestY, 0], [-.008, d.neckY, 0], [.004, d.headY, 0]];
  for (const s of [-1, 1]) d.joint.push([0, d.sho, s * d.sw], [-.006, d.sho - d.ua, s * (d.sw + .034)], [0, d.sho - d.ua - d.fa, s * (d.sw + .056)]);
  for (const s of [-1, 1]) d.joint.push([0, d.hip, s * d.hz], [.004, d.knee, s * d.hz], [-.008, d.ankle, s * d.hz]);
  d.joint.push([.004, d.headY, 0], [-.05, d.headY + .02, 0], [.004, d.headY, 0], [.004, d.headY, 0], [...d.joint[B.handR]]);
  return d;
}
export function skeleton(d) {
  const bones = BONES.map((n) => Object.assign(new THREE.Bone(), { name: n }));
  bones.forEach((b, i) => { const p = PARENT[i], j = d.joint[i], o = p < 0 ? [0, 0, 0] : d.joint[p]; b.position.set(j[0] - o[0], j[1] - o[1], j[2] - o[2]); if (p >= 0) bones[p].add(b); });
  return bones;
}

/* ---------- builder ---------- */
const clamp = (v, a = 0, b = 1) => Math.max(a, Math.min(b, v)), mix = (a, b, t) => a + (b - a) * t, step = (a, b, v) => { const t = clamp((v - a) / (b - a)); return t * t * (3 - 2 * t); };
const bell = (d, w) => Math.exp(-(d / w) * (d / w));
const add = (a, b, k = 1) => [a[0] + b[0] * k, a[1] + b[1] * k, a[2] + b[2] * k], sub = (a, b) => add(a, b, -1);
const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]], norm = (a) => { const l = Math.hypot(...a) || 1; return [a[0] / l, a[1] / l, a[2] / l]; };
const hash = (n) => { const x = Math.sin(n * 127.1 + 11.7) * 43758.5453; return x - Math.floor(x); };
const colours = new Map(), lin = (hex) => colours.get(hex) || colours.set(hex, new THREE.Color(hex).toArray()).get(hex);
const shade = (hex, k) => lin(hex).map((v) => v * k);
const ROUGH = [.92, .55, .66, .58, .86, .9, .9, .9, .45];

function builder() {
  const P = [], N = [], C = [], M = [], SI = [], SW = [], I = [];
  const q = {
    w: () => [0, 0, 0],                 // weights of a point: [bone, other bone, share of the other]
    // rows x cols of points, smooth over the whole sheet. o: { closed, col (colour or (r, c, p) -> colour), zone, rough, w, uv(r, c, p), flip }
    sheet(rows, o) {
      const R = rows.length, n = rows[0].length, closed = o.closed !== false, base = P.length / 3;
      const at = (r, c) => rows[clamp(r, 0, R - 1)][closed ? (c + n) % n : clamp(c, 0, n - 1)];
      const nor = [], mid = rows.map((row) => row.reduce((s, p) => add(s, p, 1 / n), [0, 0, 0]));
      let vote = 0;
      for (let r = 0; r < R; r++) for (let c = 0; c < n; c++) {
        let v = cross(sub(at(r, c + 1), at(r, c - 1)), sub(at(r + 1, c), at(r - 1, c)));
        if (Math.hypot(...v) < 1e-9) v = sub(mid[r], mid[r ? r - 1 : 1]); else vote += (v[0] * (rows[r][c][0] - mid[r][0]) + v[1] * (rows[r][c][1] - mid[r][1]) + v[2] * (rows[r][c][2] - mid[r][2])) > 0 ? 1 : -1;
        nor.push(norm(v));
      }
      const sign = (vote < 0) !== !!o.flip ? -1 : 1;
      for (let r = 0; r < R; r++) for (let c = 0; c < n; c++) {
        const p = rows[r][c], v = nor[r * n + c]; let out = [v[0] * sign, v[1] * sign, v[2] * sign];
        if ((r === 0 || r === R - 1) && Math.hypot(...sub(p, mid[r])) < 1e-6) out = norm(sub(mid[r], mid[r ? r - 1 : 1]));       // a closed end
        const col = typeof o.col === 'function' ? o.col(r, c, p) : o.col, zone = o.zone || 0, uv = o.uv ? o.uv(r, c, p) : [c / n, p[1]];
        const [a, b, t] = (o.w || q.w)(p);
        P.push(...p); N.push(...out); C.push(...col); M.push(zone, o.rough ?? ROUGH[zone], uv[0], uv[1]); SI.push(a, b, 0, 0); SW.push(1 - t, t, 0, 0);
      }
      for (let r = 0; r + 1 < R; r++) for (let c = 0; c < (closed ? n : n - 1); c++) {
        const a = base + r * n + c, b = base + r * n + (c + 1) % n, d = a + n, e = b + n;
        for (const [i, j, k] of [[a, b, e], [a, e, d]]) {                  // wound to agree with the normals
          const A = P.slice(i * 3, i * 3 + 3), f = cross(sub(P.slice(j * 3, j * 3 + 3), A), sub(P.slice(k * 3, k * 3 + 3), A)); if (Math.hypot(...f) < 1e-10) continue;
          const s = f[0] * (N[i * 3] + N[j * 3] + N[k * 3]) + f[1] * (N[i * 3 + 1] + N[j * 3 + 1] + N[k * 3 + 1]) + f[2] * (N[i * 3 + 2] + N[j * 3 + 2] + N[k * 3 + 2]);
          if (s < 0) I.push(i, k, j); else I.push(i, j, k);
        }
      }
    },
    // a tube along a path, rings square to it; r(t, angle) -> radius or [across, up]
    tube(path, r, n, o) {
      let side = null;
      const rows = path.map((p, i) => {
        const d = norm(sub(path[Math.min(i + 1, path.length - 1)], path[Math.max(i - 1, 0)]));
        side = norm(cross(d, side ? cross(side, d) : o.up || (Math.abs(d[1]) > .9 ? [1, 0, 0] : [0, 1, 0])));
        const up = cross(side, d), t = i / (path.length - 1);
        return Array.from({ length: n }, (_, c) => { const a = c / n * 6.28318, v = r(t, a), [u, w] = Array.isArray(v) ? v : [v, v]; return add(add(p, side, Math.cos(a) * u), up, Math.sin(a) * w); });
      });
      q.sheet(rows, o);
    },
    // an ellipsoid; e < 1 squares it towards a rounded box
    blob(c, rx, ry, rz, nu, nv, o, e = 1) {
      const s = (v) => Math.sign(v) * Math.abs(v) ** e;
      q.sheet(Array.from({ length: nv + 1 }, (_, j) => { const b = -1.5708 + Math.PI * j / nv; return Array.from({ length: nu }, (_, i) => { const a = i / nu * 6.28318; return [c[0] + rx * s(Math.cos(b)) * s(Math.cos(a)), c[1] + ry * s(Math.sin(b)), c[2] + rz * s(Math.cos(b)) * s(Math.sin(a))]; }); }), o);
    },
    ribbon(path, half, side, o) { q.sheet(path.map((p) => [add(p, side, -half), add(p, side, half)]), { ...o, closed: false }); },
    geometry() {
      const g = new THREE.BufferGeometry(), f = (a, k) => new THREE.Float32BufferAttribute(a, k);
      g.setAttribute('position', f(P, 3)); g.setAttribute('normal', f(N, 3)); g.setAttribute('aCol', f(C, 3)); g.setAttribute('aMat', f(M, 4));
      g.setAttribute('skinIndex', new THREE.Uint16BufferAttribute(SI, 4)); g.setAttribute('skinWeight', f(SW, 4)); g.setIndex(I); g.userData.tris = I.length / 3; return g;
    },
  };
  return q;
}
// a smooth curve through a few points, n pieces
function curve(pts, n) {
  return Array.from({ length: n + 1 }, (_, i) => {
    const s = i / n * (pts.length - 1), k = Math.min(Math.floor(s), pts.length - 2), u = s - k, p0 = pts[Math.max(k - 1, 0)], p1 = pts[k], p2 = pts[k + 1], p3 = pts[Math.min(k + 2, pts.length - 1)];
    return [0, 1, 2].map((j) => .5 * (2 * p1[j] + (p2[j] - p0[j]) * u + (2 * p0[j] - 5 * p1[j] + 4 * p2[j] - p3[j]) * u * u + (3 * p1[j] - p0[j] - 3 * p2[j] + p3[j]) * u * u * u));
  });
}
// values of a table [[y, ...], ...] at y
const lerpRow = (t, y) => { let k = 0; while (k < t.length - 2 && y > t[k + 1][0]) k++; const a = t[k], b = t[k + 1], u = clamp((y - a[0]) / (b[0] - a[0])); return a.map((v, i) => (i ? mix(v, b[i], u) : y)); };

/* ---------- the head: chin to crown, v 0..1; front, back and half width in head heights ---------- */
const SKULL = [[0, .24, .1, .0], [.025, .33, .05, .12], [.07, .37, .0, .2], [.13, .378, -.06, .258], [.2, .385, -.11, .296], [.3, .39, -.2, .322], [.4, .383, -.31, .335], [.5, .372, -.39, .336], [.6, .392, -.43, .34], [.72, .375, -.45, .338], [.82, .33, -.43, .315], [.9, .25, -.37, .263], [.955, .15, -.27, .183], [.99, .04, -.15, .08], [1, -.04, -.06, 0]];
const VS = [0, .025, .055, .09, .13, .165, .19, .207, .225, .25, .283, .305, .325, .355, .4, .445, .475, .49, .51, .54, .575, .62, .7, .78, .85, .91, .955, .99, 1];
const AF = [0, .07, .15, .24, .34, .46, .59, .74, .92, 1.15, 1.45, 1.85, 2.3, 2.75];
const ANGLES = [...AF, Math.PI, ...AF.slice(1).reverse().map((a) => -a)];
// how far the face stands out of the plain skull at (z, v)
const relief = (z, v, f) => {
  const az = Math.abs(z), tip = step(.53, .34, v) * step(.262, .318, v);
  return (.012 * step(.56, .5, v) * step(.3, .36, v) + (f ? .05 : .064) * tip) * bell(z, mix(.03, .045, tip)) + .022 * bell(v - .315, .022) * bell(az - .052, .022)       // nose and its wings
    - .022 * bell(az - .148, .072) * bell(v - .49, .05) + .009 * bell(v - .578, .028) * bell(az - .13, .11)                                                              // eye sockets, brow
    + (f ? .026 : .018) * bell(v - .228, .017) * bell(z, .085) + (f ? .024 : .017) * bell(v - .18, .018) * bell(z, .075) - .016 * bell(v - .207, .007) * bell(z, .11)        // lips
    + .014 * bell(v - .075, .04) * bell(z, .09) + .012 * bell(v - .335, .085) * bell(az - .19, .085);                                                                          // chin, the hollow under the cheekbone
};
// a point of the head at angle a (0 straight ahead) and height v, pushed out by `off` metres
function skull(d, v, a, off = 0, features = false) {
  const [, fr, bk, hw] = lerpRow(SKULL, v), e = .9, c = Math.cos(a), s = Math.sin(a);
  const jaw = d.f ? mix(.92, 1, step(.0, .42, v)) : mix(1.02, 1, step(.1, .4, v)), rx = (fr - bk) / 2, cx = (fr + bk) / 2;
  let x = cx + rx * Math.sign(c) * Math.abs(c) ** e; const z = hw * jaw * Math.sign(s) * Math.abs(s) ** e;
  if (features && c > 0) x += relief(z, v, d.f) * step(0, .35, c);
  const up = step(.75, 1, v);                              // off the crown, "out" is up
  return [.012 + x * d.HH + c * off * (1 - up * .7), d.chin + v * d.HH + up * up * off, z * d.HH + s * off * (1 - up * .7)];
}

/* ---------- what each of the eight wears ---------- */
const LOOKS = {
  f: [
    { hair: 'waves', top: 'kurti', tc: '#b4492f', t2: '#e8c989', sleeve: 'three', legs: 'baggy', lc: '#5d7fa6', shoe: '#e9e6de', sole: '#cdc7bb', ears: 'jhumka', bag: 'sling', bc: '#5a3826' },
    { hair: 'clip', top: 'tee', tc: '#e9e3d5', t2: '#d26a45', sleeve: 'half', legs: 'cargo', lc: '#5d6245', shoe: '#ece9e2', sole: '#a9a39a', ears: 'hoop', phones: '#8d99a6', bag: 'sling', bc: '#26282b' },
    { hair: 'clip', top: 'coord', tc: '#8fa58a', t2: '#e6e2d4', sleeve: 'half', legs: 'wide', lc: '#8fa58a', shoe: '#d9d2c4', sole: '#b98f62', ears: 'jhumka', bag: 'tote', bc: '#d8cdb4' },
    { hair: 'braid', top: 'hoodie', tc: '#c79a2a', t2: '#efe6cf', sleeve: 'full', legs: 'jeans', lc: '#2b3038', shoe: '#3c4149', sole: '#d8d4ca', ears: 'stud', bag: 'sling', bc: '#2f3b52' },
  ],
  m: [
    { hair: 'crop', top: 'tee', tc: '#2c2f36', t2: '#d9a441', sleeve: 'half', legs: 'cargo', lc: '#8a7a5b', shoe: '#e7e4dc', sole: '#b9b3a8', phones: '#b6babf', stubble: .1 },
    { hair: 'curls', top: 'shirt', tc: '#7a2e2c', t2: '#e9e6de', sleeve: 'roll', legs: 'baggy', lc: '#4c6788', shoe: '#e4dfd2', sole: '#8f8a80', hat: '#2f4a44', stubble: .1 },
    { hair: 'bun', top: 'coord', tc: '#c9b79a', t2: '#4a5560', sleeve: 'half', legs: 'wide', lc: '#c9b79a', shoe: '#6b4a33', sole: '#e3ddd0', bag: 'tote', bc: '#35424a', stubble: .28, specs: true },
    { hair: 'curls', top: 'hoodie', tc: '#2f6a66', t2: '#d8d2c0', sleeve: 'full', legs: 'jogger', lc: '#23252a', shoe: '#d3d6d8', sole: '#e9e7e0', bag: 'sling', bc: '#1e1f22', stubble: .2 },
  ],
};
export const SKINS = { f: '#b97f5c', m: '#a26c49' };
export const lookOf = (id, i) => LOOKS[id][((i | 0) % 4 + 4) % 4];

export function build(id, look) {
  const d = dims(id), o = lookOf(id, look), g = builder(), f = d.f, k = d.k, skin = SKINS[id], HH = d.HH, side = (fn) => { fn(-1); fn(1); };
  const to = (bone) => () => [bone, bone, 0], two = (a, b, t) => [a, b, clamp(t)];
  const arm = (s, bone) => (s < 0 ? bone : bone + 3), leg = (s, bone) => (s < 0 ? bone : bone + 3);
  const trunkW = (p) => { const y = p[1]; return y < d.chestY - .06 ? two(B.hips, B.spine, step(d.spine - .06, d.spine + .06, y)) : two(B.spine, B.chest, step(d.chestY - .06, d.chestY + .06, y)); };

  /* head, ears, neck */
  g.sheet(VS.map((v) => ANGLES.map((a) => skull(d, v, a, 0, true))), { col: lin(skin), zone: FACE, w: to(B.head), uv: (r, c, p) => [Math.cos(ANGLES[c]) > .1 ? (p[2]) / HH : 9, VS[r]] });
  side((s) => {
    const c = skull(d, .43, s * 1.68, -.003);
    const loop = Array.from({ length: 11 }, (_, i) => { const a = i / 10 * 6.28318; return [c[0] - .004 + .013 * Math.cos(a) - .006 * Math.sin(a) * .4, c[1] + .027 * Math.sin(a), c[2] + s * (.004 + .003 * Math.sin(a * .5))]; });
    g.tube(loop, () => [.0055, .0048], 5, { col: shade(skin, .97), zone: SKIN, w: to(B.head) });
    g.blob([c[0] - .004, c[1] - .002, c[2] + s * .001], .015, .029, .004, 6, 4, { col: shade(skin, .9), zone: SKIN, w: to(B.head) });
    if (o.ears === 'jhumka') {
      const e = [c[0] + .001, c[1] - .033, c[2] + s * .008], gold = lin('#c9962e');
      g.blob(e, .005, .005, .005, 6, 4, { col: gold, zone: HARD, rough: .3, w: to(B.head) });
      g.sheet([[.0022, -.006], [.011, -.014], [.0135, -.027], [.009, -.028]].map(([r, y]) => Array.from({ length: 8 }, (_, i) => [e[0] + r * Math.cos(i * .785), e[1] + y, e[2] + r * Math.sin(i * .785)])), { col: gold, zone: HARD, rough: .3, w: to(B.head) });
      for (let i = 0; i < 4; i++) g.blob([e[0] + .011 * Math.cos(i * 1.57), e[1] - .032, e[2] + .011 * Math.sin(i * 1.57)], .0028, .0035, .0028, 4, 3, { col: lin('#e9e2d0'), zone: HARD, w: to(B.head) });
    } else if (o.ears) g.blob([c[0] + .002, c[1] - .026, c[2] + s * .008], .004, o.ears === 'hoop' ? .011 : .004, .004, 6, 4, { col: lin('#cfae55'), zone: HARD, rough: .3, w: to(B.head) });
  });
  const neckR = f ? .044 : .056;
  g.sheet([[d.sho - .03, 1.5, -.012], [d.neckY, 1.14, -.01], [d.neckY + .03, 1, -.004], [d.chin + .02, .97, .004], [d.chin + .055, 1, .012]].map(([y, r, x]) => Array.from({ length: 14 }, (_, i) => { const a = i / 14 * 6.28318; return [x + neckR * r * Math.cos(a), y, neckR * r * 1.02 * Math.sin(a)]; })),
    { col: shade(skin, .94), zone: SKIN, w: (p) => (p[1] < d.neckY + .03 ? two(B.chest, B.neck, step(d.neckY - .02, d.neckY + .03, p[1])) : two(B.neck, B.head, step(d.chin, d.chin + .06, p[1]))) });
  if (o.specs) {
    const frame = lin('#1c1a19'), y = d.chin + .49 * HH, x = .012 + .425 * HH;
    side((s) => { g.tube(Array.from({ length: 13 }, (_, i) => [x - .006 * Math.cos(i * .5236) ** 2, y + .017 * Math.sin(i * .5236), s * .034 + .024 * Math.cos(i * .5236)]), () => .0016, 4, { col: frame, zone: HARD, w: to(B.head) });
      g.tube([[x - .008, y + .005, s * .056], [x - .045, y + .008, s * .074], [x - .1, y + .004, s * .078], [x - .118, y - .014, s * .074]], () => .0017, 4, { col: frame, zone: HARD, w: to(B.head) }); });
    g.tube([[x, y + .006, -.011], [x + .004, y + .009, 0], [x, y + .006, .011]], () => .0015, 4, { col: frame, zone: HARD, w: to(B.head) });
  }

  /* hair */
  hair(g, d, o, to);

  /* trunk: base widths at heights of the 1.755 m body: [y, front, back, half width] */
  const T = (f ? [[.82, .07, .08, .12], [.89, .088, .112, .166], [.96, .082, .102, .158], [1.03, .068, .072, .122], [1.12, .074, .072, .122], [1.23, .096, .08, .134], [1.31, .104, .086, .14], [1.37, .082, .085, .138], [1.415, .06, .07, .114], [1.45, .046, .056, .076], [1.48, .036, .04, .042]]
    : [[.82, .075, .085, .13], [.89, .09, .108, .154], [.96, .088, .098, .148], [1.04, .08, .082, .134], [1.13, .088, .086, .14], [1.24, .11, .096, .158], [1.33, .11, .104, .164], [1.38, .09, .1, .163], [1.42, .072, .088, .138], [1.455, .056, .07, .092], [1.485, .046, .05, .05]]).map(([y, ...r]) => [y * k, ...r]);
  const trunkAt = (y, a, ease = 0) => { const [, fr, bk, hw] = lerpRow(T, y), c = Math.cos(a), s = Math.sin(a), e = .82; return [(c > 0 ? fr + ease : bk + ease) * Math.sign(c) * Math.abs(c) ** e, y, (hw + ease) * Math.sign(s) * Math.abs(s) ** e]; };
  const NT = 26, round = (n, from = 0, span = 6.28318, ends = 0) => Array.from({ length: n }, (_, i) => from + span * i / (n - ends));
  // a garment over the trunk from `hem` to the neck: ease is how loose, flare widens the lower part, folds ripple it
  const garment = (hem, ease, col, extra = {}) => {
    const { zone = CLOTH, flare = 0, folds = .035, boxy = 0, neck = 0, gap = 0, uv = null, band = null, w = trunkW } = extra;
    const top = d.sho + .012 - neck, ys = [hem, hem + .026, hem + .027, mix(hem, d.spine, .45), d.spine - .03, d.spine + .05, d.chestY - .02, d.chestY + .075, d.sho - .075, d.sho - .03, d.sho - .002, top + .016, d.neckY + .008];
    ys.sort((a, b) => a - b);
    const angles = gap ? round(NT, gap, 6.28318 - 2 * gap, 1) : round(NT);
    const rows = ys.map((y, r) => angles.map((a) => {
      const loose = step(d.sho + .0, d.spine, y), yy = Math.max(y, .86 * k);
      // below the chest a loose thing hangs straight instead of following the waist
      const p = trunkAt(yy, a, ease * (.35 + .65 * loose)), hang = trunkAt(d.chestY + .05, a, ease), lower = trunkAt(.9 * k, a, ease);
      const h = boxy * step(d.chestY + .08, d.chestY - .1, y);
      if (h) for (const j of [0, 2]) { const want = Math.abs(hang[j]) > Math.abs(lower[j]) ? hang[j] : lower[j]; p[j] = mix(p[j], want, h); }
      const low = step(d.spine + .12, hem, y), ripple = 1 + folds * low * Math.sin(a * 9 + 1.7) + folds * .55 * bell(y - d.spine, .09) * Math.sin(a * 5 + y * 60) + (r < 3 ? .012 : 0);
      const fl = 1 + flare * step(d.hip + .08, hem, y);
      return [p[0] * ripple * fl, y, p[2] * ripple * fl];
    }));
    g.sheet(rows, { col: (r, c, p) => (band && p[1] < hem + .0265 ? band : col), zone, closed: !gap, w, uv: uv || ((r, c, p) => [Math.abs(angles[c] > Math.PI ? angles[c] - 6.28318 : angles[c]), p[1]]) });
    // the inside of the hem, so it has thickness and nothing shows through from below
    g.sheet([rows[0], rows[0].map((p) => [p[0] * .9, p[1] + .025, p[2] * .9])], { col: col.map((v) => v * .45), closed: !gap, w });
    return { rows, angles };
  };
  const collarRing = (y, rx, rz, x, col, r = .006, from = 0, span = 6.28318) => g.tube(Array.from({ length: 17 }, (_, i) => { const a = from + span * i / 16; return [x + rx * Math.cos(a), y - .016 * Math.max(0, Math.cos(a)), rz * Math.sin(a)]; }), () => [r, r * 1.2], 5, { col, w: to(B.chest) });

  const tc = lin(o.tc), t2 = lin(o.t2), neckY = d.neckY + .002;
  const lower = (p) => { const t = clamp((d.hip + .03 - p[1]) / .24) * .72 * step(-.07, .05, p[0]); return t > 0 ? two(B.hips, p[2] < 0 ? B.thighL : B.thighR, t) : trunkW(p); };
  if (o.top === 'tee' || o.top === 'coord') {
    const tee = o.top === 'tee';
    garment(tee ? (f ? .815 : .86) * k : (f ? .93 : .87) * k, tee ? .026 : .018, tc, { zone: tee ? PRINT : CLOTH, boxy: 1, neck: .0, folds: tee ? .05 : .03, w: lower, band: shade(o.tc, .86) });
    if (tee) collarRing(neckY, neckR + .016, neckR + .024, -.006, shade(o.tc, .82));
    else {                                                        // camp collar and a button placket
      collarRing(neckY, neckR + .012, neckR + .018, -.01, shade(o.tc, 1.08), .007, .55, 5.18);
      side((s) => g.sheet([[[.042, neckY - .004, s * .016], [.052, neckY + .006, s * .05]], [[trunkAt(d.sho - .035, .1, .024)[0] + .006, d.sho - .045, s * .012], [trunkAt(d.sho - .03, .6, .022)[0], d.sho - .02, s * .085]]], { closed: false, col: shade(o.tc, 1.12) }));
      const x = (y) => Math.max(trunkAt(y, 0, .02)[0], y < d.chestY ? trunkAt(d.chestY + .05, 0, .018)[0] : 0) + .004;
      g.ribbon(curve([[x(d.sho - .05), d.sho - .05, 0], [x(d.chestY), d.chestY, 0], [x(d.spine), d.spine, 0], [x(.94 * k), .94 * k, 0]], 8), .014, [0, 0, 1], { col: shade(o.tc, .9) });
      for (let i = 0; i < 5; i++) { const y = d.sho - .09 - i * .088; g.blob([x(y) + .003, y, 0], .003, .0065, .0065, 6, 3, { col: t2, zone: HARD, w: trunkW }); }
    }
  } else if (o.top === 'kurti') {
    garment((f ? .66 : .7) * k, .025, tc, { zone: BLOCK, flare: .15, boxy: .35, folds: .05, neck: .02, w: lower, band: t2 });
    collarRing(neckY - .004, neckR + .013, neckR + .02, -.004, t2, .0055);
    const pl = curve([[trunkAt(d.sho - .06, 0, .012)[0] + .004, d.sho - .06, 0], [trunkAt(d.chestY + .05, 0, .013)[0] + .006, d.chestY + .05, 0], [trunkAt(d.chestY - .04, 0, .012)[0] + .01, d.chestY - .04, 0]], 6);
    g.ribbon(pl, .012, [0, 0, 1], { col: t2 });
    pl.slice(1, 6).forEach((p, i) => i % 2 === 0 && g.blob([p[0] + .004, p[1], 0], .003, .005, .005, 6, 3, { col: lin('#6e4a1c'), zone: HARD, w: trunkW }));
  } else if (o.top === 'shirt') {
    garment((f ? .9 : .9) * k, .006, t2, { boxy: .6, folds: .02, w: lower });
    collarRing(neckY, neckR + .013, neckR + .019, -.006, shade(o.t2, .85), .005);
    const { rows, angles } = garment(.82 * k, .032, tc, { zone: CHECK, boxy: 1, gap: .34, folds: .05, w: lower, neck: -.004 });
    for (const c of [0, angles.length - 1]) g.tube(rows.map((r) => [r[c][0] + .003, r[c][1], r[c][2]]), () => [.004, .011], 4, { col: shade(o.tc, 1.15), zone: CHECK, w: lower, uv: (r, i, p) => [p[2] * 9, p[1]] });
    collarRing(neckY + .012, neckR + .019, neckR + .03, -.012, shade(o.tc, .9), .011, .7, 4.9);
  } else {                                                        // hoodie
    garment((f ? .84 : .855) * k, .03, tc, { boxy: 1, folds: .03, w: lower, band: shade(o.tc, .78) });
    // the hood lying down the back, and the roll of it round the neck
    const hood = (u, v) => { const a = mix(1.45, 4.83, u), y = mix(d.neckY + .045, d.chestY + .09, v), p = trunkAt(Math.min(y, d.sho - .02), a, .044 + .022 * Math.sin(v * 3.1) * Math.sin(u * 3.14)); const near = 1 - step(0, .35, v); return [mix(p[0], (neckR + .042) * Math.cos(a) - .016, near) - .012 * Math.sin(u * 3.14) * Math.sin(v * 3.14), y - .05 * v * v * Math.sin(u * 3.14), mix(p[2] * (1 - .5 * v * v), (neckR + .052) * Math.sin(a), near)]; };
    g.sheet([0, .18, .4, .65, .85, 1].map((v) => round(17, 0, 1, 1).map((_, i) => hood(i / 16, v))), { closed: false, col: shade(o.tc, .9), w: to(B.chest) });
    collarRing(neckY + .016, neckR + .026, neckR + .036, -.014, tc, .02, .55, 5.18);
    side((s) => { const p = [trunkAt(d.sho - .035, .2, .045)[0], d.sho - .035, s * .027]; const q = [trunkAt(d.chestY, .15, .038)[0] + .012, d.chestY + .0, s * .034]; g.tube(curve([p, [q[0], mix(p[1], q[1], .5), s * .03], q], 5), () => .0035, 4, { col: t2, w: trunkW }); g.blob(q, .006, .016, .006, 5, 3, { col: t2, zone: HARD, w: trunkW }); });
    const zx = (y, z) => Math.max(trunkAt(y, Math.asin(z / .19), .03)[0], .112 * k) + .014;                             // the front pocket
    g.sheet([[1.12, .072], [1.06, .1], [.99, .112], [.94, .11]].map(([y, w]) => [-1, -.66, -.33, 0, .33, .66, 1].map((u) => [zx(y * k, u * w) - .006 * u * u, y * k, u * w])), { closed: false, col: shade(o.tc, .93), w: trunkW });
  }

  /* arms and hands */
  side((s) => {
    const sh = d.joint[arm(s, B.armL)], el = d.joint[arm(s, B.foreL)], wr = d.joint[arm(s, B.handL)], AU = arm(s, B.armL), AF_ = arm(s, B.foreL), AH = arm(s, B.handL);
    const w = (p) => (p[1] > sh[1] - .075 ? two(AU, B.chest, step(sh[1] - .075, sh[1] + .035, p[1]) * .75) : p[1] > el[1] - .045 ? two(AF_, AU, step(el[1] - .04, el[1] + .04, p[1])) : two(AH, AF_, step(wr[1] - .012, wr[1] + .022, p[1])));
    const along = (t) => (t < .5 ? add(sh, sub(el, sh), t * 2) : add(el, sub(wr, el), t * 2 - 1));      // 0 shoulder, .5 elbow, 1 wrist
    const limb = (stops, col, zone, n = 11, fold = 0, uv = null) => g.sheet(stops.map(([t, rx, rz], r) => { const c = along(clamp(t)); if (t < 0) c[1] -= t * .1; if (t < .25) c[2] -= s * .024 * (1 - t * 4); return Array.from({ length: n }, (_, i) => { const a = i / n * 6.28318, q = 1 + fold * Math.sin(a * 4 + r * 2.1) * (r % 2 ? 1 : -.6); return [c[0] + rx * q * Math.cos(a), c[1], c[2] + rz * q * Math.sin(a)]; }); }), { col, zone, w, uv: uv || ((r, i, p) => [Math.abs(((i / n + .5) % 1) - .5) * 6.28318, p[1]]) });
    const m = f ? .87 : 1;
    const arms = [[.1, .044, .043], [.24, .041, .038], [.38, .036, .033], [.47, .031, .03], [.53, .033, .032], [.62, .036, .033], [.76, .03, .027], [.9, .022, .019], [1.02, .022, .016]].map(([t, a, b]) => [t, a * m, b * m]);
    const skinFrom = o.sleeve === 'full' ? .93 : o.sleeve === 'three' ? .68 : .36;
    limb(arms.filter((r) => r[0] >= skinFrom - .14), lin(skin), SKIN);
    const loose = o.top === 'hoodie' ? 1.18 : o.top === 'kurti' ? .84 : o.top === 'shirt' ? 1.05 : 1;
    const cap = [[-.05, .004, .004], [-.025, .022, .018], [.035, .037, .031], [.13, .048, .042]].map(([t, a, b]) => [t, a * m * (loose > 1 ? 1.06 : 1), b * m]);
    const sleeve = (o.sleeve === 'half' ? [[.22, .048, .045], [.36, .046, .043], [.45, .048, .045], [.465, .043, .04]] : o.sleeve === 'three' ? [[.22, .05, .046], [.36, .045, .042], [.5, .043, .041], [.62, .044, .042], [.72, .043, .04], [.735, .036, .033]]
      : o.sleeve === 'roll' ? [[.22, .052, .049], [.36, .048, .046], [.44, .05, .048], [.48, .061, .058], [.53, .052, .05], [.57, .06, .057], [.6, .045, .042]] : [[.22, .054, .05], [.36, .05, .047], [.46, .052, .05], [.54, .048, .046], [.68, .05, .047], [.82, .048, .045], [.89, .05, .046], [.915, .033, .03], [.96, .032, .027], [.97, .027, .022]]).map(([t, a, b]) => [t, a * m * loose, b * m * loose]);
    const sz = o.top === 'kurti' ? BLOCK : o.top === 'shirt' ? CHECK : CLOTH;
    limb([...cap, ...sleeve], tc, sz, 11, o.sleeve === 'full' ? .07 : .04);
    if (o.sleeve === 'three') limb([[.7, .045, .042], [.735, .044, .041]].map(([t, a, b]) => [t, a * m, b * m]), t2, CLOTH, 13);
    if (s < 0) limb([[.93, .024, .019], [.975, .024, .019]].map(([t, a, b]) => [t, a * m, b * m]), lin(f ? '#c9a24a' : '#15161a'), HARD, 10);        // bangle or watch

    // hand: the palm faces the thigh, four fingers with a little curl, the thumb forward
    const hl = d.hand, hw = f ? .034 : .04, at = (x, y, z) => [wr[0] + x, wr[1] - y, wr[2] - s * z];
    g.sheet([[-.005, .6, .016, 0], [.022, .82, .015, 0], [.052, 1, .014, .001], [.082, 1.02, .012, .002], [.094, .94, .008, .003]].map(([y, wk, th, z]) => Array.from({ length: 10 }, (_, i) => { const a = i / 10 * 6.28318, c = Math.cos(a); return at(hw * wk * Math.sign(c) * Math.abs(c) ** .7, y * hl / .182, z + th * Math.sin(a)); })), { col: lin(skin), zone: SKIN, w: to(AH) });
    const finger = (pts, r) => g.tube(curve(pts, 4).concat([add(pts[pts.length - 1], sub(pts[pts.length - 1], pts[pts.length - 2]), .12)]), (t) => (t > .99 ? .001 : r * (1 - .28 * t) * (1 + .08 * Math.sin(t * 19))), 5, { col: shade(skin, .98), zone: SKIN, w: to(AH) });
    [[.73, .93], [.245, 1], [-.245, .95], [-.73, .76]].forEach(([x, len], i) => { const L = hl * .46 * len, b = x * hw, y = hl * .49; finger([at(b, y, .002), at(b * 1.04, y + L * .42, .006), at(b * 1.07, y + L * .74, .016 + i * .002), at(b * 1.08, y + L * .93, .03 + i * .003)], f ? .0075 : .0088); });
    finger([at(hw * .5, hl * .14, .006), at(hw * 1.22, hl * .3, .012), at(hw * 1.38, hl * .45, .018), at(hw * 1.4, hl * .57, .024)], f ? .0095 : .011);
  });

  /* legs: the seat of the trousers, two legs, pockets, shoes */
  const lc = lin(o.lc), denim = o.legs === 'baggy' || o.legs === 'jeans' ? DENIM : CLOTH, waist = (o.top === 'kurti' ? .99 : 1.01) * k;
  const seatRows = [.79, .83, .89, .95, 1.0].map((y) => y * k).concat([waist + .012]);
  g.sheet(seatRows.map((y) => round(20).map((a) => { const p = trunkAt(Math.max(y, .835 * k), a, .008); const narrow = y < .85 * k ? mix(.72, 1, step(.79 * k, .85 * k, y)) : 1; return [p[0] * mix(.55, 1, step(.8 * k, .93 * k, y)), y, p[2] * narrow]; })),
    { col: lc, zone: denim, w: (p) => { const t = step(d.hip - .01, d.hip - .14, p[1]) * step(.015, .1, Math.abs(p[2])); return two(B.hips, p[2] < 0 ? B.thighL : B.thighR, t * .8); }, uv: (r, c, p) => [Math.abs(((c / 20 + .5) % 1) - .5) * 6.28318, p[1]] });
  collarRingFlat(waist + .006, shade(o.lc, .82));
  function collarRingFlat(y, col) { g.tube(Array.from({ length: 21 }, (_, i) => trunkAt(y, i / 20 * 6.28318, .014)), () => [.004, .014], 4, { col, zone: denim, up: [0, 1, 0], w: trunkW, uv: (r, c, p) => [1, p[1]] }); }
  // [height, front, back, half width] of one trouser leg
  const cuts = {
    baggy: [[.93, .082, .1, .082], [.8, .084, .094, .084], [.66, .076, .08, .077], [.56, .071, .074, .073], [.505, .073, .074, .074], [.44, .07, .073, .073], [.32, .07, .074, .075], [.22, .072, .077, .076], [.155, .079, .084, .083], [.125, .073, .082, .075], [.083, .074, .086, .074]],
    wide: [[.93, .082, .098, .082], [.8, .083, .092, .084], [.66, .076, .082, .078], [.56, .073, .078, .078], [.505, .074, .078, .08], [.44, .074, .08, .083], [.32, .078, .086, .09], [.22, .083, .09, .097], [.155, .087, .094, .102], [.115, .09, .097, .106], [.076, .093, .1, .11]],
    cargo: [[.93, .082, .1, .082], [.8, .085, .094, .085], [.66, .077, .081, .078], [.56, .068, .072, .07], [.505, .073, .072, .074], [.44, .066, .07, .069], [.32, .07, .074, .074], [.22, .068, .074, .072], [.16, .077, .084, .082], [.125, .072, .081, .072], [.085, .072, .084, .07]],
    jeans: [[.93, .08, .098, .08], [.8, .078, .086, .078], [.66, .064, .068, .064], [.56, .055, .058, .056], [.505, .057, .058, .058], [.44, .054, .06, .056], [.32, .052, .058, .054], [.22, .05, .056, .053], [.155, .058, .068, .059], [.125, .056, .076, .057], [.086, .064, .083, .06]],
    jogger: [[.93, .082, .098, .082], [.8, .081, .09, .082], [.66, .07, .074, .07], [.56, .062, .065, .063], [.505, .065, .065, .066], [.44, .061, .064, .062], [.32, .058, .064, .06], [.22, .054, .058, .056], [.165, .061, .066, .063], [.142, .048, .055, .05], [.12, .046, .058, .048]],
  }[o.legs].map(([y, a, b, c], r) => { const q = (f ? .93 : 1) * (r || o.top !== 'kurti' ? 1 : .76); return [y * k, a * q, b * q, c * q]; });
  side((s) => {
    const T_ = leg(s, B.thighL), S_ = leg(s, B.shinL);
    const w = (p) => (p[1] > d.hip - .1 ? two(T_, B.hips, step(d.hip - .1, d.hip + .03, p[1]) * .85) : two(S_, T_, step(d.knee - .06, d.knee + .06, p[1])));
    const rows = cuts.map(([y, fr, bk, hw], r) => round(16).map((a) => {
      // folds die out towards the hem, so its edge is one clean line, higher in front where it breaks over the shoe
      const c = Math.cos(a), sn = Math.sin(a), calm = step(cuts.length - 1, cuts.length - 4, r), q = 1 + ((r >= 3 && r <= 5 ? .03 : .022) * Math.sin(a * 3 + r * 2.4 + s)) * calm;
      const z = s * d.hz * mix(1, 1.06, step(d.hip, .1, y)) + hw * sn * q, lift = .036 * clamp((.17 * k - y) / (.09 * k)) * Math.max(0, c) ** .6;
      return [(c > 0 ? fr : bk) * c * q - .004, y + lift, s < 0 ? Math.min(z, -.003) : Math.max(z, .003)];       // the two legs never cross
    }));
    g.sheet(rows, { col: lc, zone: denim, w, uv: (r, c, p) => [Math.abs(((c / 16 + .5) % 1) - .5) * 6.28318, p[1]] });
    const last = rows[rows.length - 1], cz = last.reduce((v, p) => v + p[2] / last.length, 0);
    g.sheet([last, last.map((p) => [p[0] * .72, p[1] + .03, cz + (p[2] - cz) * .72])], { col: shade(o.lc, .4), w });
    if (o.legs === 'cargo') {
      const c = [-.006, .66 * k, s * (d.hz + (f ? .074 : .079))];
      g.blob(c, .05, .072, .01, 8, 6, { col: shade(o.lc, .95), w }, .35);
      g.blob([c[0], c[1] + .065, c[2] + s * .002], .053, .019, .011, 8, 4, { col: shade(o.lc, .84), w }, .35);
    }

    /* shoe: a thick sole, the upper lofted heel to toe, laces */
    const F = leg(s, B.footL), ax = d.joint[F][0], z = s * d.hz * 1.04, q = f ? .92 : 1;
    const sec = (x, hw, top, y0, sq = .62) => Array.from({ length: 12 }, (_, i) => { const a = i / 12 * 6.28318, c = Math.cos(a), sn = Math.sin(a); return [ax + x * q, y0 + (top - y0) * (.5 + .5 * Math.sign(sn) * Math.abs(sn) ** sq), z + hw * q * Math.sign(c) * Math.abs(c) ** .8]; });
    const sole = lin(o.sole);
    g.sheet([sec(-.084, .004, .03, .012), sec(-.078, .042, .042, .004, .3), sec(-.045, .056, .043, 0, .25), sec(.03, .052, .036, 0, .25), sec(.1, .058, .034, 0, .25), sec(.15, .052, .036, .003, .25), sec(.178, .032, .038, .012, .3), sec(.186, .004, .032, .02)], { col: sole, zone: HARD, rough: .6, w: to(F) });
    const up = lin(o.shoe);
    g.sheet([sec(-.076, .004, .07, .04), sec(-.07, .036, .098, .035), sec(-.045, .048, .122, .034), sec(-.008, .05, .12, .034), sec(.03, .048, .108, .032), sec(.075, .05, .085, .03), sec(.12, .052, .068, .03), sec(.155, .045, .06, .032), sec(.174, .025, .052, .032), sec(.18, .002, .04, .034)],
      { col: (r, c) => (r >= 7 || r <= 1 ? up.map((v) => v * .8) : up), zone: CLOTH, rough: .7, w: to(F) });
    g.tube(Array.from({ length: 13 }, (_, i) => [ax + (-.018 + .034 * Math.cos(i * .5236)) * q, .12 + .004 * Math.cos(i * .5236), z + .033 * q * Math.sin(i * .5236)]), () => .0085, 5, { col: up.map((v) => v * .86), w: to(F) });
    for (let i = 0; i < 4; i++) { const x = .03 + i * .024, y = .11 - i * .0115 - (i === 0 ? .002 : 0); g.tube([[ax + x * q, y - .012, z - .028], [ax + (x + .006) * q, y + .002, z], [ax + x * q, y - .012, z + .028]], () => [.0045, .0026], 4, { col: shade(o.sole, .9), w: to(F) }); }
    g.tube([sec(.002, .052, .072, .04)[0], [ax + .05 * q, .062, z + .052 * q], [ax + .1 * q, .05, z + .053 * q]], () => [.002, .006], 4, { col: shade(o.sole, .75), zone: HARD, w: to(F) });
    g.tube([[ax + .002 * q, .072, z - .052 * q], [ax + .05 * q, .062, z - .052 * q], [ax + .1 * q, .05, z - .053 * q]], () => [.002, .006], 4, { col: shade(o.sole, .75), zone: HARD, w: to(F) });
  });

  /* things carried and worn */
  const ease = o.top === 'hoodie' ? .046 : o.top === 'shirt' ? .045 : o.top === 'tee' ? .036 : .024;
  const onTrunk = (y, a, e = ease) => { const p = trunkAt(clamp(y, .9 * k, d.sho + .005), a, e), h = y < d.chestY ? trunkAt(d.chestY + .05, a, e - .004) : p; return [Math.abs(h[0]) > Math.abs(p[0]) ? h[0] : p[0], y, Math.abs(h[2]) > Math.abs(p[2]) ? h[2] : p[2]]; };
  const bc = o.bc && lin(o.bc);
  if (o.bag === 'sling') {                                       // strap from the left shoulder across to the right hip
    const front = [[d.sho - .004, -1.57], [d.sho - .05, -.95], [d.chestY + .05, -.45], [d.chestY - .07, .15], [d.spine - .01, .7], [.95 * k, 1.25]].map(([y, a]) => onTrunk(y, a, ease + .006));
    const back = [[d.sho - .004, -1.57], [d.sho - .05, -2.25], [d.chestY + .05, -2.75], [d.chestY - .07, 2.9], [d.spine - .01, 2.35], [.95 * k, 1.85]].map(([y, a]) => onTrunk(y, a, ease + .006));
    for (const path of [front, back]) g.tube(curve(path, 16), () => [.0035, .016], 4, { col: shade(o.bc, .85), zone: HARD, rough: .75, w: trunkW, up: [0, 1, 0] });
    const c = onTrunk(.93 * k, 1.5, ease + .03);
    g.blob(c, .1, .07, .036, 12, 7, { col: bc, zone: CLOTH, w: to(B.hips) }, .5);
    g.blob([c[0], c[1] + .045, c[2] + .003], .102, .028, .04, 10, 5, { col: shade(o.bc, .8), w: to(B.hips) }, .5);
    g.blob([c[0], c[1] + .018, c[2] + .044], .012, .012, .004, 6, 4, { col: lin('#b9a26a'), zone: HARD, w: to(B.hips) });
  } else if (o.bag === 'tote') {
    const zo = d.sw + .085, top = .99 * k;
    for (const x of [.042, -.042]) g.tube(curve([[x * 1.3, top - .01, zo - .012], [x * 1.45, d.chestY, d.sw + .048], [x, d.sho - .035, d.sw + .022], [x * .35, d.sho + .012, d.sw - .028]], 10), () => [.012, .0035], 4, { col: shade(o.bc, .9), w: (p) => (p[1] < d.spine ? two(B.hips, B.spine, .5) : trunkW(p)), up: [0, 0, 1] });
    g.sheet([[1, .9, .012], [.985, 1, .03], [.86, 1.04, .045], [.73, 1.02, .05], [.715, .9, .02]].map(([y, wx, wz]) => round(20).map((a) => { const c = Math.cos(a), s = Math.sin(a); return [.125 * wx * Math.sign(c) * Math.abs(c) ** .45 - .006, y * k, zo + wz * s * (1 + .12 * Math.sin(a * 6))]; })), { col: bc, zone: PRINT, w: (p) => two(B.hips, B.spine, .5), uv: (r, c, p) => [0, p[1] + .25] });
  }
  if (o.phones) {
    const col = lin(o.phones), r = neckR + .036, y = d.neckY + .012;
    g.tube(Array.from({ length: 17 }, (_, i) => { const a = 1.05 + 4.18 * i / 16; return [r * Math.cos(a) - .014, y + .02 * -Math.cos(a) - .006, (r + .014) * Math.sin(a)]; }), () => [.009, .006], 6, { col, zone: HARD, w: to(B.chest) });
    side((s) => {
      const c = [trunkAt(d.sho - .03, .6, ease)[0] + .004, d.sho - .022, s * .082];
      g.tube([[r * Math.cos(1.05) - .014, y - .014, s * (r + .014) * Math.sin(1.05)], c], () => .006, 5, { col: shade(o.phones, .7), zone: HARD, w: to(B.chest) });
      g.blob(c, .017, .031, .028, 10, 6, { col, zone: HARD, w: to(B.chest) }, .7);
      g.blob([c[0] - .006, c[1], c[2] - s * .02], .016, .027, .012, 8, 4, { col: lin('#17181a'), zone: CLOTH, w: to(B.chest) }, .8);
    });
  }

  /* put away until wanted: phone, helmet */
  const h = d.joint[B.handR];
  g.blob([h[0] + .018, h[1] - .085, h[2] - .03], .037, .075, .0055, 8, 6, { col: lin('#22252b'), zone: HARD, rough: .2, w: to(B.phone) }, .3);
  helmet(g, d, f ? '#e8e4da' : '#2b3a55', to);
  return g.geometry();
}

function helmet(g, d, hex, to) {
  const shell = lin(hex), w = to(B.helmet), n = 22, dark = lin('#1b1b1d'), HH = d.HH, cy = d.chin + .53 * HH, rx = .42 * HH + .036, ry = .48 * HH + .034, rz = .34 * HH + .042;
  const at = (e, a, k = 1) => [.01 + rx * k * Math.cos(e) * Math.cos(a), cy + ry * k * Math.sin(e), rz * k * Math.cos(e) * Math.sin(a)];
  // full over the top and down to the nape, open at the face
  const rows = [-.62, -.46, -.28, -.08, .1, .27, .45, .68, .92, 1.16, 1.38, 1.5708].map((e) => { const open = mix(1.15, .85, step(.1, .45, e)) * step(.52, .28, e); return Array.from({ length: n }, (_, i) => at(e, open + (6.28318 - 2 * open) * i / (n - 1), e < -.4 ? .93 : 1)); });
  g.sheet(rows, { closed: false, col: shell, zone: HARD, rough: .25, w });
  g.tube(rows[0], () => .007, 5, { col: dark, zone: HARD, w });
  g.tube(Array.from({ length: 13 }, (_, i) => at(.34, -1 + i / 6, 1.02)), () => [.006, .009], 5, { col: dark, zone: HARD, w });
  for (const k of [-.32, 0, .32]) g.tube(Array.from({ length: 11 }, (_, i) => { const e = .55 + i * .2, up = Math.min(e, 3.1416 - e); return at(up, (e > 1.5708 ? Math.PI : 0) + k * Math.cos(up) * (e > 1.5708 ? -1 : 1), 1.006); }), () => [k ? .004 : .014, .0016], 4, { col: shell.map((v) => v * .45), zone: HARD, w });
  for (const s of [-1, 1]) g.tube([skull(d, .34, s * 1.35, .02), skull(d, .06, s * .75, .012), skull(d, -.0, s * .1, .016)], () => [.0022, .006], 4, { col: lin('#1b1b1d'), zone: CLOTH, w });
}

/* ---------- hair ---------- */
function hair(g, d, o, to) {
  const HH = d.HH, dark = lin(o.hair === 'waves' ? '#2a170e' : o.hair === 'braid' ? '#1d110b' : '#22140c'), top = to(B.hairTop), tail = (p) => [B.head, B.hairTail, clamp((d.chin + .1 - p[1]) / .14)];
  // where hair begins at angle a: high on the forehead, down to the nape behind
  const line = (a, set) => { const t = Math.abs(a); const L = set; let i = 0; while (i < L.length - 2 && t > L[i + 1][0]) i++; return mix(L[i][1], L[i + 1][1], clamp((t - L[i][0]) / (L[i + 1][0] - L[i][0]))); };
  const paint = (strands) => (r, c) => [c * strands, r];
  // a shell over the skull from the hairline to the crown, thick(a, s) metres proud of it
  const shell = (set, thick, n = 30, m = 8, col = dark, w = top) => {
    const ang = Array.from({ length: n }, (_, i) => -Math.PI + 6.28318 * i / n);
    g.sheet(Array.from({ length: m + 1 }, (_, r) => { const s = r / m; return ang.map((a) => { const v = mix(line(a, set), 1, s ** .9); return skull(d, v, a, .0015 + thick(a, s, v) * step(0, .28, s)); }); }), { col, zone: HAIR, w, uv: (r, c) => [c, r] });
  };
  // one lock: a flattened tapering rope of hair
  const lock = (pts, wide, thin, seed, w = top, n = 8, k = 1) => g.tube(curve(pts, n), (t) => { const s = Math.min(1, .35 + t * 4) * (1 - step(.55, 1, t) * .82); return [wide * s, thin * s]; }, 5, { col: dark.map((v) => v * (.9 + .22 * hash(seed)) * k), zone: HAIR, w, uv: (r, c) => [seed * 7 + c, r], up: [1, 0, 0] });

  const fem = [[0, .84], [.55, .815], [.95, .7], [1.3, .55], [1.75, .56], [2.0, .3], [2.6, .17], [3.15, .14]];
  const man = [[0, .815], [.6, .805], [.95, .7], [1.2, .52], [1.45, .6], [1.95, .56], [2.3, .3], [3.15, .21]];
  if (o.hair === 'waves') {
    shell(fem, (a, s) => .014 + .006 * Math.sin(a * 11 + s * 4) * s + .006 * step(0, .5, s), 30, 8);
    // one sheet of hair falling from the crown, open round the face, so no gaps show between the locks; locks over it give the waves
    const fall = (a, t, out, seed) => {                        // t 0 crown .. 1 tips; a is the angle round the head
      const back = clamp((Math.abs(a) - .9) / 2.2), sd = Math.sign(a) || 1, len = mix(.22, .3, back) + .045 * hash(seed);
      if (t < .45) { const u = t / .45, v = mix(.975, .42, u), aa = sd * mix(Math.max(.25, Math.abs(a) - .5), Math.abs(a), step(0, .6, u)); return skull(d, v, aa, out * step(0, .4, u) + .01 + .012 * step(.3, 1, u)); }
      const u = (t - .45) / .55, e = skull(d, .42, a, out + .022), y = e[1] - len * u, wave = Math.sin(u * 8.5 + a * 2.6) * .014 * u, low = step(d.sho + .1, d.sho - .02, y);
      return [mix(e[0], mix(.035 + .045 * low, -.118 - .02 * low, step(.05, .6, back)), step(0, .8, u)) + wave * .7, y, mix(e[2], sd * mix(.125, .02, back), step(0, .9, u) * .75) + wave * sd];
    };
    const cols = Array.from({ length: 25 }, (_, i) => mix(1.02, 5.26, i / 24)).map((a) => (a > Math.PI ? a - 6.28318 : a));
    g.sheet([0, .12, .25, .36, .45, .56, .67, .78, .89, 1].map((t) => cols.map((a, c) => fall(a, t * (t === 1 ? .9 + .1 * (c % 2) : 1), .004, c))), { closed: false, col: dark, zone: HAIR, w: tail, uv: (r, c) => [c * 1.3, r] });
    for (let i = 0; i < 18; i++) { const a = mix(1.05, 5.23, (i + .5) / 18), aa = a > Math.PI ? a - 6.28318 : a; lock([0, .2, .4, .55, .72, .87, 1].map((t) => fall(aa + .06 * Math.sin(t * 7 + i), t, .012, i)), .017, .006, i, tail, 12); }
    for (const sd of [-1, 1]) lock([skull(d, .99, sd * .2, .012), skull(d, .9, sd * .55, .02), skull(d, .73, sd * .95, .022), skull(d, .48, sd * 1.22, .022), skull(d, .24, sd * 1.25, .03)], .02, .006, 40 + sd, tail, 12, 1.15);
  } else if (o.hair === 'clip') {
    shell(fem, (a, s) => .011 + .004 * Math.sin(a * 13 - s * 5) * s + .012 * step(2.1, 3.1, Math.abs(a)) * Math.sin(s * 3.14));
    for (let i = 0; i < 11; i++) { const a = mix(-2.7, 2.7, i / 10) + (i === 5 ? .4 : 0); lock([skull(d, line(a, fem) + .03, a, .008), skull(d, .78, a * .9 + Math.sign(a) * .3, .018), skull(d, .8, Math.sign(a || 1) * mix(2.2, 3.05, Math.abs(a) / 2.7), .022), skull(d, .74, Math.sign(a || 1) * 3.1, .028)], .018, .006, i + 3); }
    const c = skull(d, .72, Math.PI, .03);
    // the twist, and the ends fanning over the clip
    for (let i = 0; i < 12; i++) { const z = (i - 5.5) / 5.5; lock([add(c, [.012, -.05, z * .02]), add(c, [-.012, .008, z * .024]), add(c, [-.024 - .008 * hash(i), .04 + .012 * hash(i + 2), z * .038]), add(c, [-.038 - .016 * hash(i), .008 - .045 * hash(i + 5), z * .05])], .019, .008, 60 + i); }
    const gold = lin('#8a5a2c');
    for (const s of [-1, 1]) {
      g.tube([add(c, [-.04, .032, s * .012]), add(c, [-.043, -.006, s * .034]), add(c, [-.025, -.045, s * .026])], () => [.0055, .0075], 5, { col: gold, zone: HARD, rough: .3, w: top });
      for (let i = 0; i < 3; i++) g.tube([add(c, [-.04, .018 - i * .02, s * .022]), add(c, [-.032, .014 - i * .02, -s * .012])], () => .0035, 4, { col: gold, zone: HARD, rough: .3, w: top });
    }
    for (const s of [-1, 1]) lock([skull(d, .9, s * .35, .012), skull(d, .72, s * .95, .022), skull(d, .48, s * 1.12, .02), skull(d, .2, s * 1.0, .02)], .009, .004, 80 + s, tail, 12);
  } else if (o.hair === 'braid') {
    shell(fem, (a, s) => .012 + .004 * Math.sin(a * 15 + s * 3) * s);
    for (let i = 0; i < 10; i++) { const a = mix(-2.6, 2.6, i / 9); lock([skull(d, mix(line(a, fem), 1, .8), a * .35, .01), skull(d, mix(line(a, fem), .9, .45), a, .016), skull(d, .34, Math.sign(a) * mix(2.4, 3.05, Math.abs(a) / 2.6), .02), skull(d, .2, Math.PI, .02)], .02, .006, i + 90); }
    for (const s of [-1, 1]) lock([skull(d, .92, s * .3, .012), skull(d, .72, s * .95, .02), skull(d, .5, s * 1.2, .018), skull(d, .28, s * 1.15, .02)], .009, .004, 70 + s, tail, 10);
    const path = curve([skull(d, .2, Math.PI, .014), [-.115, d.neckY, .01], [-.15, d.sho - .09, .02], [-.15, d.chestY, .02], [-.142, d.spine + .06, .02]], 16);
    path.forEach((p, i) => { if (i === path.length - 1) return; const r = .031 - i * .0011, s = i % 2 ? 1 : -1, q = path[i + 1];
      g.tube(curve([add(p, [0, .018, s * r * .75]), add(add(p, sub(q, p), .5), [-r * .55, 0, 0]), add(q, [0, -.012, -s * r * .6])], 5), (t) => r * (.35 + .65 * Math.sin(t * 2.6 + .25)), 7, { col: dark.map((v) => v * (i % 2 ? 1.25 : .9)), zone: HAIR, w: tail, uv: (rr, c) => [c + i * 3, rr] }); });
    const end = path[path.length - 1];
    g.blob(end, .017, .014, .017, 8, 5, { col: lin('#b4492f'), zone: CLOTH, w: tail });
    for (let i = 0; i < 4; i++) lock([end, add(end, [0, -.035, (i - 1.5) * .008]), add(end, [-.004, -.075, (i - 1.5) * .016])], .007, .005, 100 + i, tail, 5);
  } else {
    const curly = o.hair === 'curls', bun = o.hair === 'bun';
    shell(man, (a, s, v) => (bun ? .008 + .003 * Math.sin(a * 17 + s * 3) : curly ? .012 + .012 * step(.55, .9, v) : .004 + .016 * step(.6, .82, v)) + .0025 * Math.sin(a * 13 + s * 9), 30, 8, dark.map((v) => v * .9));
    if (curly) for (let i = 0; i < 60; i++) {                  // ringlets: little open loops of hair
      const t = (i + .5) / 60, v = 1 - .42 * t, a = i * 2.39996 % 6.28318 - Math.PI; if (v < line(a, man) + .015 || (o.hat && v > .68)) continue;      // the cap holds the top ones down
      const big = .5 + .5 * step(.55, .85, v), c = skull(d, v, a, .016 + .012 * big + .006 * hash(i)), n = norm(sub(c, [.0, d.chin + .55 * HH, 0])), u = norm(cross(n, [hash(i + 1) - .5, hash(i + 2) - .5, hash(i + 3) - .5])), w = cross(n, u), r = .01 + .006 * hash(i + 4);
      g.tube(Array.from({ length: 6 }, (_, j) => add(add(add(c, u, r * Math.cos(j * 1.05)), w, r * Math.sin(j * 1.05)), n, (j - 3) * .0026)), (t) => .0064 * (1 - .4 * t) * big + .002, 4, { col: dark.map((x) => x * (.8 + .7 * hash(i + 7))), zone: HAIR, w: top, uv: (rr, cc) => [i + cc, rr] });
    } else if (!bun) for (let i = 0; i < 60; i++) {             // a textured crop: short pieces pushed forward and up
      const t = (i + .5) / 52, v = 1 - .24 * t, a = i * 2.39996 % 6.28318 - Math.PI; if (v < line(a, man) + .02) continue;
      const p = skull(d, v, a, .011), fw = skull(d, Math.min(1, v - .04), a * .7, .017 + .004 * hash(i)), tip = add(fw, [.006, .003 * hash(i + 2), 0]);
      lock([p, add(add(p, sub(fw, p), .5), [0, .005, 0]), tip], .012, .0045, i + 20, top, 4, .9);
    } else {
      for (let i = 0; i < 14; i++) { const a = -Math.PI + 6.28318 * (i + .5) / 14; lock([skull(d, line(a, man) + .02, a, .008), skull(d, mix(line(a, man), .96, .6), Math.sign(a) * mix(Math.abs(a), 3.14, .35), .015), skull(d, .9, Math.PI, .02)], .02, .006, i + 120); }
      const c = skull(d, .9, Math.PI, .032);
      g.blob(c, .033, .032, .036, 12, 8, { col: dark, zone: HAIR, w: top });
      for (let i = 0; i < 4; i++) g.tube(Array.from({ length: 13 }, (_, j) => add(c, [.031 * Math.cos(j * .5236) * Math.cos(i * .8), .033 * Math.sin(j * .5236), .037 * Math.cos(j * .5236) * Math.sin(i * .8 + .3)])), () => [.009, .004], 4, { col: dark.map((v) => v * (1 + .2 * i)), zone: HAIR, w: top });
    }
  }
  if (o.hat) {                                                   // a six-panel cap, brim forward
    const col = lin(o.hat), w = to(B.hat);
    const rows = [0, .3, .55, .76, .92, 1].map((s) => Array.from({ length: 28 }, (_, i) => { const a = i / 28 * 6.28318, v = mix(.735 - .07 * (1 - Math.cos(a)) * .5, 1, s); return skull(d, v, a, .034 + .004 * Math.sin(s * 3.14) - .008 * (s === 0)); }));
    g.sheet(rows, { col, zone: CLOTH, w });
    g.tube(Array.from({ length: 29 }, (_, i) => rows[0][i % 28]), () => .0045, 5, { col: col.map((v) => v * .7), w });
    g.blob(add(rows[5][0], [0, .004, 0]), .008, .005, .008, 8, 4, { col: col.map((v) => v * .7), w });
    const brim = (out) => Array.from({ length: 11 }, (_, i) => { const a = -.95 + i * .19, b = skull(d, .735, a, .03); return out ? [b[0] + .072 * Math.cos(a) ** 1.5, b[1] - .012 - .012 * Math.sin(a) ** 2, b[2] * (1 + .12)] : b; });
    g.sheet([brim(0), brim(.5).map((p, i) => add(p, sub(brim(0)[i], p), .35)), brim(1)], { closed: false, col: col.map((v) => v * .82), w });
    g.tube(brim(1), () => .0028, 4, { col: col.map((v) => v * .6), w });
  }
}
