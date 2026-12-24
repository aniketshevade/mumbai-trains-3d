/* The player's road vehicles as triangles. The body starts as the traffic's nearest model (so a borrowed one keeps its shape
   and colour), is rounded, loses its riders, its drawn wheels and the walls that would blind a driver, and gains seats,
   dashboard, wheel or bars. Same vertex format as life.models.js, so the traffic's own vehicle material draws it.
   Front +x, up +y, right (the driver's side in India) +z. */
import { TYPES } from '../layers/life.models.js';

const lin = (hex) => [1, 3, 5].map((i) => Math.pow(parseInt(hex.slice(i, i + 2), 16) / 255, 2.2));
const DARK = lin('#1a1b1e'), BLACK = lin('#101113'), TRIM = lin('#2b2c30'), LINER = lin('#8d8a82'), ALLOY = lin('#b4b8bc'), TYRE = lin('#1b1b1d'), STEEL = lin('#777b80'),
  SEAT = lin('#34302d'), TAN = lin('#4a2f22'), RED = lin('#b01c17'), CREAM = lin('#e3d7b0'), WOOD = lin('#7a5a3a'), WOOD2 = lin('#5b412a'), WHITE = lin('#dcdad2'), FLOOR = lin('#3b3c40'), BLUE = lin('#1f4f8f'), FASCIA = lin('#55534f'), DIAL = lin('#8a9296'), NEEDLE = lin('#c8402a');
const LIT = 5, PAINT = 6, CHROME = 7, RUBBER = 8;                // LIT glows once it is dark: dials
const add = (a, b) => [a[0] + b[0], a[1] + b[1], a[2] + b[2]], sub = (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]], mul = (a, k) => [a[0] * k, a[1] * k, a[2] * k];
const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]], unit = (a) => mul(a, 1 / (Math.hypot(...a) || 1));
const mid = (v) => [(v.p[0][0] + v.p[1][0] + v.p[2][0]) / 3, (v.p[0][1] + v.p[1][1] + v.p[2][1]) / 3, (v.p[0][2] + v.p[1][2] + v.p[2][2]) / 3];
const face = (v) => unit(cross(sub(v.p[1], v.p[0]), sub(v.p[2], v.p[0])));

/* ---------- a list of triangles and the few shapes added to it ---------- */
function shapes(list) {
  const tri = (a, b, c, col, lamp = 0, paint = 0, na, nb, nc, car) => { const f = na || unit(cross(sub(b, a), sub(c, a))); list.push({ p: [a, b, c], n: [f, nb || f, nc || f], c: col, lamp, paint, car: car || [0, 0] }); };
  const quad = (a, b, c, d, col, lamp, paint) => { tri(a, b, c, col, lamp, paint); tri(a, c, d, col, lamp, paint); };
  const T = {
    tri, quad,
    // a box; tilt leans it about z (top towards -x for tilt > 0)
    box(x, y, z, sx, sy, sz, col, lamp = 0, tilt = 0, paint = 0) {
      const c = Math.cos(tilt), s = Math.sin(tilt), at = (i, j, k) => [x + i * sx / 2 * c - j * sy / 2 * s, y + i * sx / 2 * s + j * sy / 2 * c, z + k * sz / 2];
      const q = (a, b, cc, d) => quad(at(...a), at(...b), at(...cc), at(...d), col, lamp, paint);
      q([1, -1, -1], [1, 1, -1], [1, 1, 1], [1, -1, 1]); q([-1, -1, 1], [-1, 1, 1], [-1, 1, -1], [-1, -1, -1]); q([-1, 1, -1], [-1, 1, 1], [1, 1, 1], [1, 1, -1]);
      q([-1, -1, 1], [-1, -1, -1], [1, -1, -1], [1, -1, 1]); q([-1, -1, 1], [1, -1, 1], [1, 1, 1], [-1, 1, 1]); q([1, -1, -1], [-1, -1, -1], [-1, 1, -1], [1, 1, -1]);
    },
    // a round bar through points
    rod(pts, r, col, lamp = 0, sides = 7, paint = 0, r1 = r) {
      for (let k = 0; k + 1 < pts.length; k++) {
        const a = pts[k], b = pts[k + 1], d = unit(sub(b, a)), u = unit(cross(d, Math.abs(d[1]) > .9 ? [1, 0, 0] : [0, 1, 0])), v = cross(d, u);
        const nn = Array.from({ length: sides + 1 }, (_, i) => { const t = i / sides * 6.2832; return add(mul(u, Math.cos(t)), mul(v, Math.sin(t))); });
        for (let i = 0; i < sides; i++) { const p = add(a, mul(nn[i], r)), q = add(a, mul(nn[i + 1], r)), s = add(b, mul(nn[i + 1], r1)), t = add(b, mul(nn[i], r1)); tri(p, q, s, col, lamp, paint, nn[i], nn[i + 1], nn[i + 1]); tri(p, s, t, col, lamp, paint, nn[i], nn[i + 1], nn[i]); tri(a, q, p, col, lamp, paint, mul(d, -1)); tri(b, t, s, col, lamp, paint, d); }
      }
    },
    // a ring about the axis u x v through c
    ring(c, u, v, R, r, col, lamp = 0, n = 28, from = 0, to = 6.2832) {
      const at = (t) => add(c, add(mul(u, Math.cos(t) * R), mul(v, Math.sin(t) * R)));
      for (let i = 0; i < n; i++) T.rod([at(from + (to - from) * i / n), at(from + (to - from) * (i + 1) / n)], r, col, lamp, 6);
    },
    disc(c, u, v, R, col, lamp = 0, n = 16) { const at = (t) => add(c, add(mul(u, Math.cos(t) * R), mul(v, Math.sin(t) * R))), d = unit(cross(u, v)); for (let i = 0; i < n; i++) tri(c, at(i / n * 6.2832), at((i + 1) / n * 6.2832), col, lamp, 0, d); },
  };
  return T;
}

/* ---------- rounding: split curved edges and push the middle out along the normals (crack free) ---------- */
function round(list) {
  const key = (p) => `${p[0].toFixed(3)},${p[1].toFixed(3)},${p[2].toFixed(3)}`, edges = new Map(), mids = new Map();
  const ek = (a, b) => { const A = key(a), B = key(b); return A < B ? [`${A}|${B}`, false] : [`${B}|${A}`, true]; };
  for (const v of list) if (v.lamp === PAINT || v.lamp === 9 || v.lamp === 3 || v.lamp === 4) for (let i = 0; i < 3; i++) {
    const j = (i + 1) % 3, [k, flip] = ek(v.p[i], v.p[j]), n = flip ? [v.n[j], v.n[i]] : [v.n[i], v.n[j]], e = edges.get(k);
    if (!e) edges.set(k, { n, crease: false }); else if (Math.hypot(...sub(e.n[0], n[0])) > .03 || Math.hypot(...sub(e.n[1], n[1])) > .03) e.crease = true;
  }
  const split = (a, b, na, nb) => {
    const [k] = ek(a, b); if (mids.has(k)) return mids.get(k);
    const e = edges.get(k); let m = null;
    if (e && Math.hypot(...sub(a, b)) > .11 && na[0] * nb[0] + na[1] * nb[1] + na[2] * nb[2] < .99) {
      const lin_ = mul(add(a, b), .5), bend = (p, n) => sub(lin_, mul(n, (lin_[0] - p[0]) * n[0] + (lin_[1] - p[1]) * n[1] + (lin_[2] - p[2]) * n[2]));
      m = e.crease ? lin_ : add(mul(lin_, .35), mul(add(bend(a, na), bend(b, nb)), .325));
    }
    mids.set(k, m); return m;
  };
  const out = [];
  const go = (v, deep) => {
    const M = deep < 1 && (v.lamp === PAINT || v.lamp === 9 || v.lamp === 3 || v.lamp === 4) ? [0, 1, 2].map((i) => split(v.p[i], v.p[(i + 1) % 3], v.n[i], v.n[(i + 1) % 3])) : [null, null, null];
    if (!M.some(Boolean)) { out.push(v); return; }
    const P = [], N = [];
    for (let i = 0; i < 3; i++) { P.push(v.p[i]); N.push(v.n[i]); if (M[i]) { P.push(M[i]); N.push(unit(add(v.n[i], v.n[(i + 1) % 3]))); } }
    const emit = (i, j, k) => go({ ...v, p: [P[i], P[j], P[k]], n: [N[i], N[j], N[k]] }, deep + 1);
    const count = M.filter(Boolean).length;
    if (count === 3) { emit(0, 1, 5); emit(1, 2, 3); emit(3, 4, 5); emit(1, 3, 5); }
    else { const s = P.indexOf(M.find(Boolean)); for (let i = 1; i + 1 < P.length; i++) emit(s, (s + i) % P.length, (s + i + 1) % P.length); }
  };
  for (const v of list) go(v, 0);
  return out;
}

export function toGeometry(THREE, list) {
  const n = list.length * 3, P = new Float32Array(n * 3), N = new Float32Array(n * 3), C = new Float32Array(n * 3), Pt = new Float32Array(n), L = new Float32Array(n), W = new Float32Array(n * 4);
  let k = 0;
  for (const v of list) for (let i = 0; i < 3; i++, k++) { P.set(v.p[i], k * 3); N.set(v.n[i], k * 3); C.set(v.c, k * 3); Pt[k] = v.paint; L[k] = v.lamp; W.set([v.car[0], v.car[1], 0, 0], k * 4); }
  const g = new THREE.BufferGeometry(), f = (a, s) => new THREE.BufferAttribute(a, s);
  g.setAttribute('position', f(P, 3)); g.setAttribute('normal', f(N, 3)); g.setAttribute('aCol', f(C, 3)); g.setAttribute('aPaint', f(Pt, 1)); g.setAttribute('aLamp', f(L, 1)); g.setAttribute('aW', f(W, 4));
  return g;
}

/* ---------- wheels, about their own centre, the outer face towards +z ---------- */
function wheel(r, w, style) {
  const list = [], T = shapes(list), n = 28;
  const at = (a, rr, z) => [Math.cos(a) * rr, Math.sin(a) * rr, z];
  const band = (z0, r0, z1, r1, col, lamp) => {
    const l = Math.hypot(z1 - z0, r1 - r0) || 1, nr = (a) => [Math.cos(a) * (z1 - z0) / l, Math.sin(a) * (z1 - z0) / l, -(r1 - r0) / l];
    for (let i = 0; i < n; i++) { const a = i / n * 6.2832, b = (i + 1) / n * 6.2832; T.tri(at(a, r0, z0), at(b, r0, z0), at(b, r1, z1), col, lamp, 0, nr(a), nr(b), nr(b)); T.tri(at(a, r0, z0), at(b, r1, z1), at(a, r1, z1), col, lamp, 0, nr(a), nr(b), nr(a)); }
  };
  const spoke = (a, r0, r1, z, wide, col, lamp) => { const d = [Math.cos(a), Math.sin(a)], e = [-d[1], d[0]], q = (rr, s) => [d[0] * rr + e[0] * s, d[1] * rr + e[1] * s, z]; T.quad(q(r0, -wide), q(r1, -wide * .7), q(r1, wide * .7), q(r0, wide), col, lamp); };
  const hw = w / 2;
  if (style === 'bicycle' || style === 'cart') {
    const wood = style === 'cart', thick = wood ? .03 : .019, col = wood ? WOOD2 : TYRE;
    band(-thick, r - thick, -thick * .6, r, col, RUBBER); band(-thick * .6, r, thick * .6, r, col, RUBBER); band(thick * .6, r, thick, r - thick, col, RUBBER);
    for (const z of [-thick, thick]) band(z, r - thick * 2.4, z + .001, r - thick, wood ? WOOD : ALLOY, wood ? 0 : CHROME);
    const k = wood ? 12 : 18;
    for (let i = 0; i < k; i++) { const a = i / k * 6.2832; T.rod([at(a, .03, wood ? 0 : (i % 2 ? .03 : -.03)), at(a + (wood ? 0 : .25), r - thick * 2, 0)], wood ? .018 : .0028, wood ? WOOD : ALLOY, wood ? 0 : CHROME, wood ? 6 : 3); }
    T.rod([[0, 0, -.07], [0, 0, .07]], wood ? .06 : .025, wood ? BLACK : STEEL, 0, 10);
    return list;
  }
  band(-hw, r * .7, -hw * .95, r * .93, TYRE, RUBBER); band(-hw * .95, r * .93, -hw * .6, r, TYRE, RUBBER); band(-hw * .6, r, hw * .6, r, TYRE, RUBBER); band(hw * .6, r, hw * .95, r * .93, TYRE, RUBBER); band(hw * .95, r * .93, hw * .9, r * .68, TYRE, RUBBER);
  const rr = r * .68, thin = style === 'moto';
  band(hw * .9, rr, hw * 1.02, rr * .9, ALLOY, CHROME); band(hw * 1.02, rr * .9, hw * .5, rr * .82, ALLOY, CHROME); band(-hw * .7, rr, hw * .9, rr, STEEL, CHROME);
  if (thin) {                                                      // open alloy: five pairs of spokes, seen from both sides
    band(hw * .2, rr * .82, hw * .22, rr * .7, ALLOY, CHROME);
    for (let i = 0; i < 5; i++) for (const d of [-.09, .09]) T.rod([at(i / 5 * 6.2832, r * .1, 0), at(i / 5 * 6.2832 + d * 2.6, rr * .8, 0)], .012, STEEL, CHROME, 5);
    T.rod([[0, 0, -hw], [0, 0, hw]], r * .13, STEEL, CHROME, 12); T.disc([0, 0, hw * .3], [1, 0, 0], [0, 1, 0], rr * .45, BLACK);
  } else {
    T.disc([0, 0, hw * .15], [1, 0, 0], [0, 1, 0], rr * .9, BLACK, RUBBER, n); T.disc([0, 0, hw * .25], [1, 0, 0], [0, 1, 0], rr * .62, STEEL, CHROME, n);
    const k = style === 'heavy' ? 8 : 5;
    if (style === 'heavy') { T.disc([0, 0, hw * .5], [1, 0, 0], [0, 1, 0], rr * .84, ALLOY, CHROME, n); for (let i = 0; i < k; i++) { const a = i / k * 6.2832; T.disc(at(a, rr * .55, hw * .52), [1, 0, 0], [0, 1, 0], rr * .13, BLACK, RUBBER, 10); T.rod([at(a + .39, rr * .3, hw * .5), at(a + .39, rr * .3, hw * .8)], rr * .04, STEEL, CHROME, 6); } }
    else for (let i = 0; i < k; i++) { const a = i / k * 6.2832; for (const d of [-.13, .13]) spoke(a + d, rr * .2, rr * .84, hw * .72, rr * .075, ALLOY, CHROME); }
    T.rod([[0, 0, hw * .2], [0, 0, hw * .92]], rr * .22, ALLOY, CHROME, 16);
  }
  return list;
}

/* ---------- what each one needs: seat (hip), eyes, what the hands and feet rest on ---------- */
const car = (dx, hip) => ({ seat: [dx - .05, hip, .36, 'car'], eye: [dx - .14, hip + .71, .23] });
const CAB = (x0, x1, w, sill, head, rake, floor, dx, wheel) => ({ x0, x1, w, sill, head, rake, floor, dx, wheel });
const GOODS = { tempo: CAB(.72, 1.92, .76, 1.12, 1.68, .22, .5, 1.25, [1.6, 1.08, .19]), truck: CAB(2.05, 3.72, 1.19, 1.95, 2.62, .06, 1.12, 2.75, [3.25, 1.93, .25]) };
GOODS.tanker = GOODS.truck;

const cache = new Map();
/* the parts of one kind of vehicle, shared between all of that kind, counted: release() when one is disposed */
export function parts(THREE, id) {
  let p = cache.get(id);
  if (!p) cache.set(id, p = build(THREE, id));
  p.users++; return p;
}
export function release(id) {
  const p = cache.get(id); if (!p || --p.users > 0) return false;
  for (const g of [p.body, p.glass, p.steer, p.crank, ...p.wheels.map((w) => w.g)]) g?.dispose();
  cache.delete(id); return true;
}

function build(THREE, id) {
  const type = id === 'bestdd' ? 'best2' : id;
  let list = [], wheels = [];
  const steer = [], T = shapes(list), S = shapes(steer);
  const out = { users: 0, seat: null, eye: null, grips: null, feet: null, helm: null, two: false, crank: null, lamp: null };

  if (id !== 'bicycle') {
    const g = TYPES.find((t) => t.name === type).make(0).geometry(THREE), a = g.attributes, P = a.position.array, N = a.normal.array, C = a.aCol.array, W = a.aW.array, spun = new Map();
    for (let i = 0; i < a.aLamp.count; i += 3) {
      const lamp = a.aLamp.array[i], at = (A, k, s) => [A[k * s], A[k * s + 1], A[k * s + 2]];
      const v = { p: [0, 1, 2].map((k) => at(P, i + k, 3)), n: [0, 1, 2].map((k) => at(N, i + k, 3)), c: at(C, i, 3), lamp, paint: a.aPaint.array[i], car: [W[i * 4], W[i * 4 + 1]] };
      if (lamp === 30 || lamp >= 20 && lamp <= 23) continue;      // the ground shade and the riders
      if (W[i * 4] > 0) {                                          // a wheel: note where, draw our own
        const r = W[i * 4], x = W[i * 4 + 1], z = mid(v)[2], side = z > .04 ? 1 : z < -.04 ? -1 : 0, key = `${x.toFixed(2)},${type === 'moto' || type === 'scooter' || type === 'cart' && !side ? 0 : side}`;
        let w = spun.get(key); if (!w) spun.set(key, w = { r, x, z0: 9, z1: -9 });
        for (const p of v.p) { w.z0 = Math.min(w.z0, p[2]); w.z1 = Math.max(w.z1, p[2]); }
        continue;
      }
      list.push(v);
    }
    g.dispose();
    for (const w of spun.values()) wheels.push({ r: w.r, x: w.x, z: (w.z0 + w.z1) / 2, w: Math.min(.32, Math.max(.07, w.z1 - w.z0 - .012)) });
  }
  const cut = (test) => { let i = 0; for (const v of list) if (!test(v, mid(v))) list[i++] = v; list.length = i; };
  // from a seat the roof and pillars are trim, not paint: a skin just inside
  // (which side is inside is told by the middle of the cab: not every face is wound outwards)
  const lining = (where, from) => { for (const v of list.slice()) { if (v.lamp !== PAINT) continue; const c = mid(v); if (!where(c)) continue;
    const s = sub(c, [from, c[1] - .4, 0]).reduce((t, d, i) => t + d * v.n[0][i], 0) < 0 ? -1 : 1;
    list.push({ ...v, p: v.p.map((q, i) => sub(q, mul(v.n[i], .014 * s))), n: v.n.map((n) => mul(n, -s)), c: face(v)[1] * s > .7 ? LINER : TRIM, lamp: RUBBER, paint: 0 }); } };
  const take = (test) => { cut((v, c) => { if (!test(v, c)) return false; steer.push(v); return true; }); };

  if (['taxi', 'cab', 'hatch', 'sedan', 'suv'].includes(id)) {
    let gx0 = 9, gx1 = -9, dx = 0, sill = 1, W = 0, roof = 0;
    // (dx and sill come from the glass: the traffic model keeps them there)
    for (const v of list) if (v.lamp === 3) { for (const p of v.p) { gx0 = Math.min(gx0, p[0]); gx1 = Math.max(gx1, p[0]); roof = Math.max(roof, p[1]); } dx = v.c[0]; sill = v.c[1]; }
    for (const v of list) if (v.lamp === PAINT) for (const p of v.p) if (p[1] < sill - .15) W = Math.max(W, p[2] * 2);   // below the mirrors
    let ceil = 0;                                                  // the roof over the driver's head
    for (const v of list) if (v.lamp === PAINT) for (const p of v.p) if (Math.abs(p[0] - dx + .15) < .4 && Math.abs(p[2]) < .6) ceil = Math.max(ceil, p[1]);
    Object.assign(out, car(dx, Math.min(sill - .34, ceil - .93)));
    const hip = out.seat[1];
    const wz = W / 2 - .1;
    cut((v, c) => v.lamp === PAINT && face(v)[1] > .55 && c[0] > gx0 + .05 && c[0] < gx1 - .06 && Math.abs(c[2]) < wz && c[1] > sill - .22 && c[1] < sill + .2);   // the deck across the cabin
    // the traffic's front pillar is a broad band, a wall from the driver's seat: a slim post down its middle instead
    const post = [[], []];
    cut((v, c) => { if (v.lamp !== PAINT || c[0] < dx + .12 || c[0] > gx1 + .02 || Math.abs(c[2]) < .5 || Math.abs(c[2]) > .76 || c[1] < sill + .02) return false;   // (the mirrors are further out)
      post[c[2] > 0 ? 1 : 0].push(...v.p); return true; });
    for (const m of post) if (m.length) T.rod([m.reduce((a, p) => p[0] > a[0] ? p : a), m.reduce((a, p) => p[1] > a[1] ? p : a)], .026, WHITE, PAINT, 7, 1);
    lining((c) => c[1] > sill + .03 && c[0] > gx0 - .1 && c[0] < gx1 + .02, (gx0 + gx1) / 2);
    T.box((gx0 + gx1) / 2, .29, 0, gx1 - gx0, .04, W * .82, FLOOR, RUBBER);
    for (const s of [-1, 1]) { T.box((gx0 + gx1) / 2, (.3 + sill - .03) / 2, s * (W / 2 - .085), gx1 - gx0 - .05, sill - .33, .03, TRIM, RUBBER); T.box(dx + .05, sill - .17, s * (W / 2 - .12), .5, .05, .06, SEAT); }
    // front seats, rear bench, parcel shelf, headliner
    for (const z of [-.36, .36]) { T.box(dx - .02, hip - .155, z, .46, .14, .46, SEAT); T.box(dx - .34, hip + .17, z, .12, .58, .46, SEAT, 0, .25); T.box(dx - .45, hip + .53, z, .08, .14, .24, SEAT, 0, .25); }
    T.box(gx0 + .5, sill - .5, 0, .46, .18, W * .78, SEAT); T.box(gx0 + .25, sill - .22, 0, .14, .5, W * .78, SEAT, 0, .25); T.box(gx0 + .16, sill - .02, 0, .2, .04, W * .74, TRIM, RUBBER);
    // dashboard with its hooded dials, centre screen, gear lever, mirror
    const d = gx1 - .2;
    T.box(d, sill - .13, 0, .42, .17, W * .84, FASCIA, RUBBER); T.box(gx1 - .05, sill - .05, 0, .2, .05, W * .8, BLACK, RUBBER, -.05); T.box(d - .2, sill - .2, 0, .06, .07, W * .82, CREAM);
    T.box(d - .2, sill - .025, .36, .1, .045, .34, BLACK, RUBBER, -.2);
    for (const z of [.29, .43]) { T.disc([d - .253, sill - .075, z], [0, 0, 1], [0, 1, 0], .05, BLACK); T.ring([d - .256, sill - .075, z], [0, 0, 1], [0, 1, 0], .05, .004, DIAL, LIT, 18); T.box(d - .262, sill - .06, z, .004, .045, .004, NEEDLE, LIT); }
    T.box(d - .23, sill - .09, 0, .025, .11, .2, BLACK, 7); T.box(d - .246, sill - .09, 0, .004, .07, .15, lin('#2a4a63'), LIT);
    for (const z of [-.6, -.15, .15, .6]) T.box(d - .225, sill - .07, z, .01, .03, .09, STEEL, CHROME);
    T.rod([[dx + .28, .34, 0], [dx + .34, sill - .34, 0]], .014, STEEL, CHROME); T.box(dx + .34, sill - .32, 0, .06, .06, .06, BLACK, RUBBER);
    T.rod([[d - .02, roof - .1, 0], [d - .12, roof - .15, 0]], .01, BLACK); T.box(d - .14, roof - .15, .02, .025, .05, .15, BLACK, RUBBER); T.box(d - .154, roof - .15, .02, .004, .038, .135, ALLOY, CHROME);
    for (const s of [-1, 1]) T.rod([[gx1 - .12, sill + .04, s * (W / 2 - .09)], [gx1 - .08, sill + .1, s * (W / 2 + .03)]], .02, DARK);
    out.helm = { c: [d - .28, sill - .045, .36], tilt: .42, r: .175 };
    out.feet = [[dx + .62, .32, .23], [dx + .62, .32, .49]];
  }

  if (GOODS[id]) {
    const G = GOODS[id], { x1, w, sill, head, floor, dx } = G, z = w * .5, seatY = id === 'tempo' ? .92 : sill - .34;
    // open the windscreen: the slab-fronted cab has walls behind its glass
    cut((v, c) => v.lamp !== 3 && Math.abs(face(v)[0]) > .6 && c[0] > x1 - G.rake - .14 && c[0] < x1 + .05 && Math.abs(c[2]) < w * 1.01 && v.p.some((p) => p[1] > sill + .02 && p[1] < head + .04) && v.p.every((p) => p[1] < head + .12));
    T.quad([x1 - .004, floor, -w * .96], [x1 - .004, sill, -w * .98], [x1 - .004, sill, w * .98], [x1 - .004, floor, w * .96], WHITE, PAINT, 1);
    for (const s of [-1, 1]) T.rod([[x1, sill, s * w * .95], [x1 - G.rake, head, s * w * .95]], .035, BLACK, RUBBER);
    T.rod([[x1 - .01, sill, 0], [x1 - G.rake - .01, head, 0]], .018, BLACK, RUBBER); T.rod([[x1, sill, -w * .95], [x1, sill, w * .95]], .025, BLACK, RUBBER);
    T.box((G.x0 + x1) / 2, floor, 0, x1 - G.x0, .05, w * 1.9, FLOOR, RUBBER);
    T.box((G.x0 + x1) / 2, (floor + sill) / 2, -w * .95, x1 - G.x0 - .1, sill - floor - .08, .02, TRIM, RUBBER); T.box((G.x0 + x1) / 2, (floor + sill) / 2, w * .95, x1 - G.x0 - .1, sill - floor - .08, .02, TRIM, RUBBER);
    for (const s of [z, -z]) { T.box(dx - .06, seatY - .12, s, .46, .14, .52, TAN); T.box(dx - .32, seatY + .2, s, .13, .56, .52, TAN, 0, .12); }
    T.box(x1 - G.rake - .12, sill - .14, 0, .3, .2, w * 1.86, DARK, RUBBER); T.box(x1 - G.rake - .28, sill - .03, z, .1, .06, .36, BLACK, RUBBER, -.3);
    for (const s of [z - .08, z + .08]) { T.disc([x1 - G.rake - .335, sill - .07, s], [0, 0, 1], [0, 1, 0], .055, BLACK); T.ring([x1 - G.rake - .338, sill - .07, s], [0, 0, 1], [0, 1, 0], .055, .005, DIAL, LIT, 16); T.box(x1 - G.rake - .345, sill - .05, s, .004, .05, .005, NEEDLE, LIT); }
    T.rod([[dx + .3, floor, 0], [dx + .38, seatY + .08, 0]], .018, STEEL, CHROME); T.box(dx + .38, seatY + .1, 0, .07, .07, .07, BLACK, RUBBER);
    lining((c) => c[1] > sill - .06 && c[0] > G.x0 - .1, (G.x0 + x1) / 2);
    out.helm = { c: [G.wheel[0], G.wheel[1], z], tilt: .95, r: G.wheel[2] };
    out.seat = [dx - .06, seatY, z, 'car']; out.eye = [dx, seatY + .69, z]; out.feet = [[G.wheel[0] + .05, floor + .06, z - .1], [G.wheel[0] + .05, floor + .06, z + .1]];
  }

  if (id === 'best' || id === 'bestdd') {
    const dd = id === 'bestdd', bands = dd ? [[1.3, 2.36], [3.14, 3.92]] : [[1.3, 2.36]], roof = dd ? 4.42 : 2.98;
    // both ends are one rounded red sheet with glass laid on it: replace by panels round the windows
    cut((v, c) => v.lamp === PAINT && Math.abs(c[0]) > 5.19 && Math.abs(face(v)[0]) > .5);
    cut((v, c) => (v.lamp === 3 || v.lamp === 4) && c[0] < -5.1);
    for (const x of [-5.21, 5.21]) {
      const d = Math.sign(x), panel = (y0, y1, z0, z1, col) => T.quad([x, y0, z0 * d], [x, y1, z0 * d], [x, y1, z1 * d], [x, y0, z1 * d], col, PAINT);
      const rows = dd ? [[.45, 1.18, RED], [1.18, 1.3, CREAM], [2.36, 2.55, RED], [2.55, 2.66, RED], [2.66, 3.14, CREAM], [3.92, roof - .22, RED]] : [[.45, 1.2, RED], [1.2, 1.3, CREAM], [2.36, roof - .22, RED]];
      for (const [a, b, col] of rows) panel(a, b, -1.23, 1.23, col);
      panel(roof - .22, roof - .04, -1.08, 1.08, RED);
      for (const [a, b] of bands) { for (const s of [-1, 1]) panel(a, b, s * 1.1, s * 1.23, RED); panel(a, b, -.03, .03, BLACK); }
    }
    // the driver's own window, where the traffic's bus has a blank panel
    cut((v, c) => v.lamp === PAINT && c[2] > 1.1 && c[0] > 4.8 && c[0] < 5.12 && c[1] > 1.36 && c[1] < 2.3);
    T.tri([4.78, 1.34, 1.265], [5.1, 1.34, 1.255], [5.1, 2.3, 1.255], [0, 0, 0], 3); T.tri([4.78, 1.34, 1.265], [5.1, 2.3, 1.255], [4.78, 2.3, 1.265], [0, 0, 0], 3);
    lining((c) => c[1] > 1.0, 0);
    const floors = dd ? [.92, 2.68] : [.92];
    for (const f of floors) {
      T.box(0, f, 0, 10.3, .07, 2.46, FLOOR, RUBBER);
      for (let x = -4.5; x < (f > 2 ? 4.3 : 3.3); x += .86) for (const s of [-.82, .82]) {
        T.box(x, f + .46, s, .42, .09, .72, BLUE); T.box(x - .2, f + .76, s, .08, .56, .72, BLUE, 0, .08); T.rod([[x, f, s], [x, f + .44, s]], .035, STEEL, CHROME);
        T.rod([[x - .24, f + 1.06, s - .34], [x - .24, f + 1.06, s + .34]], .018, ALLOY, CHROME);
      }
      for (const x of [-3.2, -.6, 2.2]) for (const s of [-.4, .4]) T.rod([[x, f, s], [x, f + (dd ? 1.6 : 1.9), s]], .019, lin('#d8b21c'), 0);
    }
    if (dd) for (let i = 0; i < 6; i++) T.box(-4.2 - i * .16, 1.05 + i * .3, -.7, .28, .05, .8, STEEL, CHROME);
    // the driver: front right, on a sprung seat, big flat wheel, dash across
    T.box(4.4, 1.355, .75, .46, .12, .5, BLACK, RUBBER); T.box(4.14, 1.75, .75, .12, .68, .5, BLACK, RUBBER, .1); T.rod([[4.4, .95, .75], [4.4, 1.34, .75]], .06, STEEL, CHROME);
    T.box(5.04, 1.2, 0, .24, .24, 2.3, DARK, RUBBER); T.box(4.96, 1.33, .75, .14, .05, .6, BLACK, RUBBER, -.35);
    for (const z of [.62, .75, .88]) { T.disc([4.884, 1.31, z], [0, 0, 1], [0, 1, 0], .048, BLACK); T.ring([4.882, 1.31, z], [0, 0, 1], [0, 1, 0], .048, .004, DIAL, LIT, 16); T.box(4.875, 1.33, z, .004, .044, .005, NEEDLE, LIT); }
    T.box(3.92, 1.45, .75, .04, 1.0, .86, TRIM, RUBBER);
    out.helm = { c: [4.84, 1.68, .75], tilt: 1.1, r: .25 };
    out.seat = [4.42, 1.5, .75, 'car']; out.eye = [4.55, 2.2, .75]; out.feet = [[4.95, 1.02, .65], [4.95, 1.02, .85]];
  }

  if (id === 'auto') {
    cut((v, c) => v.lamp === 7 && c[0] > .6 && c[0] < .72 && c[1] > .99 && c[1] < 1.06);   // the traffic's fixed bar
    for (const v of list) if (v.lamp === 3) v.lamp = RUBBER, v.c = DARK;
    T.tri([.905, 1.07, -.4], [.905, 1.07, .4], [.83, 1.54, .5], [.3, .5, .6], 3); T.tri([.905, 1.07, -.4], [.83, 1.54, .5], [.83, 1.54, -.5], [.3, .5, .6], 3);
    S.rod([[.66, 1.03, -.27], [.6, 1.02, -.1], [.68, 1.0, 0], [.6, 1.02, .1], [.66, 1.03, .27]], .017, ALLOY, CHROME);
    for (const s of [-1, 1]) { S.rod([[.66, 1.03, s * .19], [.66, 1.03, s * .31]], .024, BLACK, RUBBER); S.rod([[.66, 1.04, s * .17], [.72, 1.04, s * .29]], .006, ALLOY, CHROME); }
    S.rod([[.68, 1.0, 0], [.82, .7, 0]], .022, STEEL, CHROME); S.box(.69, 1.05, 0, .07, .05, .12, BLACK, RUBBER); S.disc([.652, 1.055, 0], [0, 0, 1], [0, 1, 0], .03, WHITE);
    for (const s of [-1, 1]) T.box(.832, 1.18, s * .6, .004, .11, .075, ALLOY, CHROME);
    out.axis = { p: [.68, 1.0, 0], d: [-.2, .97, 0] };
    out.seat = [.12, .85, 0, 'scooter']; out.eye = [.14, 1.5, 0]; out.grips = [[.66, 1.03, -.24], [.66, 1.03, .24]]; out.feet = [[.55, .46, -.15], [.55, .46, .15]];
  }

  if (id === 'moto' || id === 'scooter') {
    const sc = id === 'scooter', r = sc ? .23 : .31, bx = sc ? .34 : .38, by = sc ? 1.1 : 1.07;
    out.two = true;
    take((v, c) => sc ? c[0] > .36 && c[1] > .992 || c[0] > .25 && c[1] > 1.07 || Math.hypot(c[0] - .66, c[1] - r) < r + .075 || v.lamp === CHROME && c[0] > .44 && Math.abs(c[2]) < .1 : c[0] > .36);
    for (const s of [-1, 1]) {
      S.rod([[bx, by, s * .25], [bx, by, s * .35]], .024, BLACK, RUBBER); S.rod([[bx + .03, by, s * .18], [bx + .06, by - .005, s * .31]], .007, ALLOY, CHROME);
      S.box(bx + .03, by + .16, s * .36, .004, .058, .098, ALLOY, CHROME);                     // the mirror's glass, facing the rider
    }
    S.box(bx + .01, by + .035, 0, .09, .05, .13, BLACK, RUBBER, .35); S.disc([bx - .02, by + .068, 0], [0, 0, 1], unit([.9, .43, 0]), .042, lin('#c9ccc6')); S.box(bx - .012, by + .075, 0, .045, .004, .004, RED, 0, .45);
    out.axis = { p: [bx, by, 0], d: unit([bx - .66, by - r, 0]) };
    out.seat = sc ? [-.2, .94, 0, 'scooter'] : [-.2, .91, 0, 'bike'];
    out.eye = sc ? [-.16, 1.59, 0] : [-.16, 1.56, 0]; out.grips = [[bx - .02, by, -.29], [bx - .02, by, .29]]; out.feet = sc ? [[.26, .325, -.11], [.26, .325, .11]] : [[.06, .37, -.2], [.06, .37, .2]];
  }

  if (id === 'bicycle') {
    const r = .335, green = lin('#1f6b52'), P = (l, w = .017) => T.rod(l, w, green, PAINT, 9);
    out.two = true;
    const bb = [-.08, .3, 0], seatTube = [-.22, .84, 0], head = [.34, .82, 0], rear = [-.53, r, 0];
    P([bb, seatTube], .019); P([bb, [.37, .72, 0]], .022); P([seatTube, head]); P([[.37, .72, 0], [.32, .9, 0]], .024);
    for (const s of [-1, 1]) { P([bb, [rear[0], rear[1], s * .06]], .011); P([seatTube, [rear[0], rear[1], s * .06]], .01); }
    T.rod([seatTube, [-.24, .9, 0]], .012, ALLOY, CHROME); T.box(-.25, .92, 0, .2, .045, .09, TAN); T.box(-.14, .915, 0, .1, .03, .045, TAN);
    T.ring(bb, [1, 0, 0], [0, 1, 0], .1, .006, STEEL, CHROME, 24); T.ring([rear[0], rear[1], .04], [1, 0, 0], [0, 1, 0], .045, .006, STEEL, CHROME, 14);
    T.rod([[bb[0], bb[1] + .1, .04], [rear[0], rear[1] + .045, .04]], .005, BLACK); T.rod([[bb[0], bb[1] - .1, .04], [rear[0], rear[1] - .045, .04]], .005, BLACK);
    T.ring([rear[0], r, 0], [1, 0, 0], [0, 1, 0], r + .035, .012, green, PAINT, 14, .5, 2.7);
    T.rod([[rear[0] - r - .03, r + .1, 0], [rear[0] - r - .05, r + .1, 0]], .02, RED, 2);
    // carrier over the back wheel
    for (const s of [-1, 1]) { T.rod([[-.82, .74, s * .08], [-.34, .76, s * .08]], .007, BLACK); T.rod([[-.72, .74, s * .08], [rear[0], r, s * .07]], .007, BLACK); }
    for (const x of [-.82, -.65, -.48]) T.rod([[x, .745, -.08], [x, .745, .08]], .006, BLACK);
    // front: fork, stem, swept-back bar, bell, lamp
    
    for (const s of [-1, 1]) { S.rod([[.36, .74, s * .045], [.5, .5, s * .048], [.55, r, s * .055]], .013, green, PAINT, 8); S.rod([[.32, 1.07, 0], [.35, 1.1, s * .14], [.27, 1.12, s * .24], [.21, 1.12, s * .27]], .011, ALLOY, CHROME); S.rod([[.26, 1.12, s * .245], [.19, 1.12, s * .28]], .017, BLACK, RUBBER); S.rod([[.32, 1.11, s * .2], [.3, 1.08, s * .25]], .005, STEEL, CHROME); }
    S.rod([[.32, .88, 0], [.3, 1.05, 0], [.33, 1.07, 0]], .014, ALLOY, CHROME); S.ring([.33, 1.13, -.09], [1, 0, 0], [0, 0, 1], .018, .012, ALLOY, CHROME, 12);
    S.rod([[.4, .84, 0], [.47, .84, 0]], .035, STEEL, CHROME, 12); S.disc([.472, .84, 0], [0, 0, 1], [0, 1, 0], .032, WHITE, 1);
    S.ring([.55, r, 0], [1, 0, 0], [0, 1, 0], r + .035, .012, green, PAINT, 12, .7, 2.5);
    // cranks and pedals about the bottom bracket, drawn turning
    const crank = [], C = shapes(crank);
    for (const s of [-1, 1]) { C.rod([[0, 0, s * .075], [s * .15, 0, s * .09]], .012, ALLOY, CHROME); C.box(s * .15, 0, s * .13, .09, .025, .09, BLACK, RUBBER); }
    out.crank = toGeometry(THREE, crank); out.bb = bb;
    wheels = [{ r, x: -.53, z: 0, w: .04 }, { r, x: .55, z: 0, w: .04 }];
    out.axis = { p: [.32, .88, 0], d: unit([.32 - .55, .88 - r, 0]) };
    out.seat = [-.24, 1.02, 0, 'cycle']; out.eye = [-.19, 1.62, 0]; out.grips = [[.22, 1.12, -.265], [.22, 1.12, .265]]; out.feet = [[bb[0], bb[1], -.13], [bb[0], bb[1], .13]];   // feet: the crank's centre
  }

  if (id === 'cart') {
    // no porter: the player is the porter. Keep only what is wood or load ahead of the bed
    const near = (c, k) => Math.hypot(c[0] - k[0], c[1] - k[1], c[2] - k[2]) < .02;
    cut((v, c) => c[0] > 1.0 && !near(v.c, WOOD) && !near(v.c, WOOD2));
    out.seat = [1.28, .9, 0, 'push']; out.eye = [1.3, 1.6, 0]; out.grips = [[1.72, .9, -.27], [1.72, .9, .27]]; out.feet = null;                      // the character walks
  }

  if (out.helm) {
    const { c, tilt, r } = out.helm, up = [Math.sin(tilt), Math.cos(tilt), 0], right = [0, 0, 1], a = unit(cross(up, right));
    S.ring(c, right, up, r, r * .095, BLACK, RUBBER, 30);
    for (const t of [3.14, 0, -1.5708]) S.rod([c, add(c, add(mul(right, Math.cos(t) * r), mul(up, Math.sin(t) * r)))], r * .07, TRIM, RUBBER);
    S.rod([add(c, mul(a, -.01)), add(c, mul(a, .035))], r * .24, DARK, RUBBER, 14); S.rod([add(c, mul(a, .03)), add(c, mul(a, .2))], .025, BLACK);
    out.axis = { p: c, d: mul(a, -1), ratio: 3.5 };
    out.grips = [-1, 1].map((s) => add(c, add(mul(right, s * r * .97), mul(up, r * .22))));
  }

  // where the wheels go; the left ones are the same wheel turned round
  const style = id === 'bicycle' || id === 'cart' ? id : id === 'moto' ? 'moto' : /truck|tanker|best|tempo/.test(id) ? 'heavy' : 'car';
  // one shared wheel shape (one draw for all of them); others are it, scaled
  const first = wheels[0];
  const wg = toGeometry(THREE, wheel(first.r, first.w, style));
  out.wheels = wheels.map((w) => ({ ...w, g: wg, scale: [w.r / first.r, w.r / first.r, w.w / first.w] }));
  out.front = Math.max(...wheels.map((w) => w.x)); out.rear = id === 'cart' ? -.15 : wheels.filter((w) => w.x < 0).reduce((s, w, _, a) => s + w.x / a.length, 0);
  if (id === 'cart') out.front = 1.3;

  list = round(list);
  const glass = list.filter((v) => v.lamp === 3 || v.lamp === 4); list = list.filter((v) => v.lamp !== 3 && v.lamp !== 4);
  let x0 = 9, x1 = -9, y1 = 0, wmax = 0; const lamps = [];
  for (const v of list.concat(steer)) { for (const p of v.p) { x0 = Math.min(x0, p[0]); x1 = Math.max(x1, p[0]); y1 = Math.max(y1, p[1]); } }
  for (const v of list) { if (v.lamp === 1) lamps.push(mid(v)); if (v.lamp === PAINT || v.lamp === 9 || out.two) for (const p of v.p) wmax = Math.max(wmax, Math.abs(p[2])); }
  out.lamp = lamps.length ? { x: Math.max(...lamps.map((p) => p[0])), y: lamps[0][1], z: Math.max(...lamps.map((p) => Math.abs(p[2]))) } : id === 'bicycle' ? { x: .47, y: .84, z: 0 } : null;
  out.x0 = x0; out.x1 = x1; out.L = x1 - x0; out.H = y1; out.W = id === 'cart' ? 1.45 : Math.max(wmax * 2, out.two ? .55 : 0);
  out.body = toGeometry(THREE, list); out.glass = glass.length ? toGeometry(THREE, glass) : null; out.steer = steer.length ? toGeometry(THREE, steer) : null;
  out.tris = (list.length + glass.length + steer.length) + wg.attributes.position.count / 3 * wheels.length + (out.crank ? out.crank.attributes.position.count / 3 : 0);
  return out;
}
