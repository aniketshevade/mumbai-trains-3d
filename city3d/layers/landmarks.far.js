/* Beyond the Fort: the dargah, temples, the basilica, forts, stadiums, the pagoda, airports, BKC and the tall towers. */
import { S, TAU, offset, centre, box2, outward, earcut, area2 } from './landmarks.kit.js';
import { face, facade, corners, turret, domeOn, rooftop, tower, wallQuad } from './landmarks.parts.js';

const towards = (c, s) => ([x, z]) => [c[0] + (x - c[0]) * s, c[1] + (z - c[1]) * s];
// points every `step` metres round a polygon
function resample(p, step) {
  const out = [];
  for (let i = 0; i < p.length; i++) { const a = p[i], b = p[(i + 1) % p.length], n = Math.max(1, Math.round(Math.hypot(b[0] - a[0], b[1] - a[1]) / step)); for (let j = 0; j < n; j++) out.push([a[0] + (b[0] - a[0]) * j / n, a[1] + (b[1] - a[1]) * j / n]); }
  return out;
}

/* ---------- Haji Ali Dargah on its islet, with the causeway ---------- */
export function hajiali(k, f) {
  const W = '#efece2', T = '#fbfaf5', GREEN = '#4c8a68', c = [0, 0], P = outward(f.compound);
  // black rock all round, a paved terrace on top
  k.use(S.basalt, '#6e675c'); const out = offset(P, 9), mid = offset(P, 3);
  P.forEach((a, i) => { const j = (i + 1) % P.length; k.quad([out[j][0], -2, out[j][1]], [out[i][0], -2, out[i][1]], [mid[i][0], 1.8, mid[i][1]], [mid[j][0], 1.8, mid[j][1]]); });
  k.use(S.ashlar, '#d8d2c4'); k.cap(mid, 1.8);
  facade(k, P, { wall: W, trim: T, surf: S.plaster, bay: 3.4, y0: 1.8, floors: [{ h: 4.6, t: 'arcade', point: 0.25, aw: 0.72, depth: 2.2, door: true, glass: '#3d5a50' }], top: 'merlon' });
  if (!k.lod) for (const [x, z] of corners(P, 6)) k.chhatri(x, z, 6.4, 1.3, 2, W, T);
  // the mosque range and the tomb under its white dome
  const hall = (p, h) => { if (!p) return; facade(k, p, { wall: W, trim: T, surf: S.plaster, bay: 3, y0: 1.8, floors: [{ h, t: 'arch', point: 0.3, aw: 0.5, glass: '#3d6656' }], top: 'merlon' }); k.use(S.plaster, '#e4e0d4'); k.cap(p, 1.8 + h); };
  hall(f.a, 6); hall(f.c, 5); hall(f.b, 8);
  const d = centre(f.b || P);
  domeOn(k, d[0], d[1], 9.8, 5.6, { wall: W, trim: T, dome: T, onion: true, rise: 9, drum: 3, ribs: '#e6e2d6', nribs: 16, sides: 8, finial: 3.2, gilt: '#d8b25a' });
  for (const [dx, dz] of [[-5.5, -5.5], [-5.5, 5.5], [5.5, -5.5], [5.5, 5.5]]) turret(k, d[0] + dx, d[1] + dz, 0.8, 1.8, 16, { wall: W, trim: T, roofCol: T, roof: 'onion', band: 4.6, lancets: false });
  k.chhatri(c[0] - 10, c[1] - 8, 7.8, 2.2, 2, W, T);
  // the minaret, three galleries and a green onion cap
  const mx = -22, mz = 24;
  k.use(S.plaster, W); k.lathe(mx, mz, [[2.3, 1.8], [1.7, 24]], 8);
  k.use(S.smooth, T); for (const y of [9, 16, 23]) { k.lathe(mx, mz, [[1.7, y], [2.9, y + 0.8], [2.9, y + 1], [0, y + 1]], 8); if (!k.lod) k.lathe(mx, mz, [[2.8, y + 1], [2.8, y + 2], [2.6, y + 2], [2.6, y + 1]], 8); }
  k.chhatri(mx, mz, 24, 1.8, 2.2, W, GREEN);
  // entrance arch facing the causeway
  k.at(-2, 36, face(190), () => { k.use(S.plaster, W); k.archWall(0, 1.8, 13, 11, 5, 8, 0.3, 4, 3, true); k.use(S.smooth, GREEN); k.archivolt(0, 5, 8, 0.3, 4, 0.6, 0.3); k.use(S.smooth, T); k.cornice(-5.7, 5.7, 13, 0.6, 0.6, true, 4); k.merlons(-5.5, 5.5, 13.6, 0.4, 0.8, 4); for (const x of [-5.5, 5.5]) turret(k, x, 2.5, 0.9, 1.8, 15, { wall: W, trim: T, roofCol: GREEN, roof: 'onion', band: 20, lancets: false }); });
  // the causeway: a low stone deck with kerbs and lamp posts
  const way = f.way || [];
  for (let i = 0; i + 1 < way.length; i++) {
    const a = way[i], b = way[i + 1], L = Math.hypot(b[0] - a[0], b[1] - a[1]);
    k.at(a[0], a[1], Math.atan2(b[0] - a[0], b[1] - a[1]), () => {
      k.use(S.basalt, '#8d867a'); k.box(-4, -1.5, -0.5, 4, 1.0, L + 0.5, false);
      if (!k.lod) for (let z = 0; z < L; z += 3) for (const x of [-3.8, 3.8]) { k.use(S.plaster, '#d9d4c6'); k.box(x - 0.15, 1, z, x + 0.15, 1.7, z + 0.5, false); if (z % 18 < 3 && x < 0) { k.use(S.metal, '#4a5055'); k.box(x - 0.1, 1, z + 1, x + 0.1, 5, z + 1.2, false); k.use(S.glow, '#ffdca0'); k.cube(x, 5, z + 1.1, 0.5, 0.35, 0.5); } }
    });
  }
}

/* ---------- temples ---------- */
// a curvilinear north-Indian spire: stacked mouldings, a ribbed disc and a pot
function shikhara(k, x, z, y, r, h, col, top) {
  k.use(S.plaster, col);
  const prof = []; const n = k.lod ? 4 : 11;
  for (let i = 0; i < n; i++) { const t = i / n, t1 = (i + 0.8) / n, w = (u) => r * (1 - 0.68 * u * u); prof.push([w(t), y + h * t], [w(t1), y + h * t1], [w(t1) * 0.9, y + h * t1], [w(t1) * 0.9, y + h * (i + 1) / n]); }
  prof.push([0, y + h]);
  k.lathe(x, z, prof, 8, Math.PI / 8, true);
  if (!k.lod) for (let j = 0; j < 4; j++) { const a = j * Math.PI / 2; for (let i = 0; i < 4; i++) { const t = i / 6, rr = r * (1 - 0.68 * t * t); k.cone(x + Math.cos(a) * rr * 0.98, z + Math.sin(a) * rr * 0.98, y + h * t, r * 0.26 * (1 - t * 0.5), h * 0.2, 6); } }
  k.use(S.gilt, top); k.lathe(x, z, [[r * 0.2, y + h], [r * 0.46, y + h + r * 0.12], [r * 0.46, y + h + r * 0.22], [r * 0.15, y + h + r * 0.34]], 16); k.finial(x, z, y + h + r * 0.3, r * 0.9);
  k.use(S.metal, '#d8561f'); k.box(x - 0.04, y + h + r * 0.9, z - 0.04, x + 0.04, y + h + r * 1.7, z + 0.04, false); k.tri([x, y + h + r * 1.7, z], [x + r * 0.7, y + h + r * 1.5, z], [x, y + h + r * 1.3, z]);
}
export function mahalaxmi(k, f) {
  const b = box2(f.main), W = '#e8d3b4', T = '#f5e8cf', RED = '#a8503a';
  k.at(b.x, b.z, -b.dir, () => {
    const hx = b.w / 2, hz = b.d / 2;
    facade(k, [[-hx, -hz], [-2, -hz], [-2, hz], [-hx, hz]], { wall: W, trim: T, surf: S.plaster, bay: 3, floors: [{ h: 5.5, t: 'arch', point: 0.3, aw: 0.5 }], top: 'merlon' });
    k.use(S.tile, RED); k.hip([[-hx, -hz], [-2, -hz], [-2, hz], [-hx, hz]], 5.6, 4, 2.4);
    facade(k, [[-2, -hz], [hx, -hz], [hx, hz], [-2, hz]], { wall: W, trim: T, surf: S.plaster, bay: 3.2, floors: [{ h: 5.5, t: 'arcade', point: 0.35, aw: 0.74, depth: 2, door: true }], top: 'merlon' });
    k.use(S.plaster, '#d3bfa0'); k.cap([[-2, -hz], [hx, -hz], [hx, hz], [-2, hz]], 5.5);
    shikhara(k, -hx + 7, 0, 5.5, 5.8, 13.5, '#e4c49a', '#d9ad45');
    for (const [dx, dz] of [[-4.4, -4.4], [-4.4, 4.4], [4.4, -4.4], [4.4, 4.4]]) shikhara(k, -hx + 7 + dx, dz, 5.5, 1.6, 5.5, '#e4c49a', '#d9ad45');
    domeOn(k, hx - 8, 0, 5.5, 3.8, { wall: W, trim: T, dome: '#e7b88a', surf: S.plaster, drum: 1.4, rise: 3.8, sides: 8, finial: 2 });
    k.use(S.ashlar, '#b7a284'); for (const z of [-4, 4]) { k.lathe(hx + 4, z, [[1, 0], [0.45, 9], [0.8, 9.6], [0, 9.8]], 8); if (!k.lod) for (let y = 1.4; y < 8.5; y += 1.1) { k.lathe(hx + 4, z, [[0.9 - y * 0.055, y], [1.6 - y * 0.08, y + 0.25], [0.9 - y * 0.055, y + 0.3]], 12); k.use(S.glow, '#ffb347'); for (let j = 0; j < 6; j++) k.cube(hx + 4 + Math.cos(j) * (1.5 - y * 0.08), y + 0.3, z + Math.sin(j) * (1.5 - y * 0.08), 0.16, 0.2, 0.16); k.use(S.ashlar, '#b7a284'); } }
  });
}
export function siddhivinayak(k, f) {
  const b = box2(f.main), W = '#e9c9a2', T = '#f7e6c8', GOLD = '#e0ae3c';
  k.at(b.x, b.z, -b.dir, () => {
    const hx = b.w / 2, hz = b.d / 2, base = [[-hx, -hz], [hx, -hz], [hx, hz], [-hx, hz]];
    facade(k, base, { wall: W, trim: T, surf: S.ashlar, bay: 3.2, floors: [{ h: 5.5, t: 'arcade', point: 0.3, aw: 0.75, depth: 1.8, door: true }, { h: 4, t: 'arch', point: 0.3, aw: 0.5 }, { h: 4, t: 'arch', point: 0.3, aw: 0.5 }], top: 'merlon' });
    k.use(S.plaster, '#cfae8c'); k.cap(base, 13.5);
    for (const [r, y0, y1] of [[6.6, 13.5, 18], [5.4, 18, 22], [4.4, 22, 26]]) {
      k.use(S.ashlar, W); k.lathe(0, 0, [[r, y0], [r, y1], [0, y1]], 8, Math.PI / 8); k.use(S.ashlar, T); k.lathe(0, 0, [[r, y1 - 0.5], [r * 1.14, y1], [r * 1.14, y1 + 0.3], [0, y1 + 0.3]], 8, Math.PI / 8);
      for (let i = 0; i < 8; i++) k.at(0, 0, i * Math.PI / 4, () => k.window(0, y0 + 0.8, r * 0.36, (y1 - y0) * 0.6, 0.4, T, '#4a3020', r * 0.92, 0.22));
      for (let i = 0; i < 8; i++) { const a = i * Math.PI / 4 + Math.PI / 8; k.use(S.gilt, GOLD); k.onion(Math.cos(a) * r * 1.05, Math.sin(a) * r * 1.05, y1 + 0.3, 0.75, 1.7, 10); }
    }
    k.use(S.gilt, GOLD); k.onion(0, 0, 26.3, 4.4, 8, 32); if (!k.lod) k.ribs(0, 0, 26.3, 4.4, 8, 16, 0.16, 0, true); k.finial(0, 0, 33.8, 3.6);
    for (const [x, z] of [[-hx + 1.4, -hz + 1.4], [-hx + 1.4, hz - 1.4], [hx - 1.4, -hz + 1.4], [hx - 1.4, hz - 1.4]]) k.chhatri(x, z, 14.3, 1.1, 1.8, W, GOLD);
  });
}
export function iskcon(k, f) {                                                 // white marble, three domed shrines
  const b = box2(f.main), W = '#ece7da', T = '#faf7ee', PINK = '#d8b3a0';
  facade(k, f.main, { wall: W, trim: T, surf: S.smooth, bay: 4, floors: [{ h: 5, t: 'arcade', point: 0.25, aw: 0.74, depth: 2, door: true }, { h: 4.6, t: 'arch', point: 0.25, aw: 0.46 }, { h: 4, t: 'arch', point: 0.25, aw: 0.4 }], top: 'merlon' });
  k.use(S.plaster, PINK); k.cap(f.main, 13.6);
  k.at(b.x, b.z, -b.dir, () => {
    for (const [x, r, h] of [[-b.w * 0.26, 6.5, 16], [0, 4.8, 12], [b.w * 0.26, 4.8, 12]]) {
      domeOn(k, x, 0, 13.6, r, { wall: W, trim: T, dome: T, surf: S.smooth, drum: 3.5, rise: r * 0.95, sides: 8, ribs: W, nribs: 16, finial: 1 });
      shikhara(k, x, 0, 13.6 + 4 + r * 0.9, r * 0.36, h * 0.42, W, '#d9ad45');
      for (const [dx, dz] of [[-1, -1], [-1, 1], [1, -1], [1, 1]]) k.chhatri(x + dx * r, dz * r, 13.6, 1.2, 2.2, W, T);
    }
  });
}

/* ---------- Mount Mary Basilica: cream front between two towers, looking west over the sea ---------- */
export function mountmary(k, f) {
  const W = '#e9e2cf', T = '#f6f1e2', ROOF = '#8a8f96';
  const top = facade(k, f.main, { wall: W, trim: T, surf: S.plaster, bay: 4.6, floors: [{ h: 5.5, t: 'arch', point: 0.45, aw: 0.4 }, { h: 7, t: 'arch', point: 0.45, aw: 0.42, sill: 1, wh: 0.75, glass: '#3d5a86' }], top: 'none' });
  if (!k.lod) k.edges(f.main, (L) => { const n = Math.max(1, Math.round(L / 4.6)); for (let i = 0; i <= n; i++) { k.use(S.plaster, T); k.box(i * L / n - 0.4, 0, -0.1, i * L / n + 0.4, 9, 0.9, false); k.pinnacle(i * L / n, 0.4, 9, 0.5, 2.6); } });
  k.use(S.tile, '#96584a'); const inner = k.hip(f.main, top, 8.4, 6.5, -0.6, false); k.hip(f.main, top, 8.4, 6.5, -0.6, false); k.use(S.tile, '#96584a'); k.cap(inner, top + 6.4);
  k.at(-30.5, 4, face(266), () => {
    k.use(S.plaster, W); k.box(-6, 0, -3, 6, 17, 1, false); k.gable(0, 17, 12, 8, 1, 1, T);
    k.use(S.ashlar, T); k.archivolt(0, 4.6, 4.6, 0.45, 1, 0.6, 0.5); k.use(S.smooth, '#4a2f20'); k.archFill(0, 0, 4.6, 4.6, 0.45, 1.06);
    k.window(0, 8.4, 4, 7.4, 0.45, T, '#3d5a86', 1, 0.45); k.use(S.smooth, T); k.box(-0.14, 24.8, 0.4, 0.14, 28, 0.66); k.box(-0.8, 26.7, 0.4, 0.8, 27, 0.66);
    for (const s of [-1, 1]) {
      const x = s * 8.5; k.use(S.plaster, W); k.box(x - 3.2, 0, -5.4, x + 3.2, 23, 1, false);
      for (let i = 0; i < 4; i++) k.at(x, -2.2, i * Math.PI / 2, () => { k.window(0, 16.4, 2, 5, 0.45, T, '#27313c', 3.2, 0.4); k.use(S.ashlar, T); for (const y of [8, 15, 22.4]) k.cornice(-3.5, 3.5, y, 0.6, 0.6, y > 20, 3.2); k.use(S.plaster, W); k.gable(0, 23, 5, 3.2, 3.2, 0.4, T); });
      k.window(x, 2.5, 2, 4.6, 0.45, T, '#3d5a86', 1, 0.4); k.window(x, 9.4, 2, 4.6, 0.45, T, '#3d5a86', 1, 0.4);
      k.use(S.metal, ROOF); k.lathe(x, -2.2, [[3.1, 23], [0, 38]], 8, Math.PI / 8); k.use(S.gilt, '#c9a24a'); k.box(x - 0.09, 37.5, -2.29, x + 0.09, 40, -2.11); k.box(x - 0.55, 38.8, -2.29, x + 0.55, 39, -2.11);
    }
  });
}

/* ---------- the old Portuguese and British sea forts: thick battered walls, broken parapets ---------- */
function ruin(k, p, h, seed) {
  const P = outward(p), Pt = resample(P, 4);
  const inner = offset(Pt, -1.6), foot = offset(Pt, 1.1);
  Pt.forEach((a, i) => {
    const j = (i + 1) % Pt.length, ht = (q) => h * (0.72 + 0.4 * Math.abs(Math.sin(q * 2.3 + seed) * Math.sin(q * 0.71))), y0 = ht(i), y1 = ht(j);
    k.use(S.basalt, i % 7 < 2 ? '#8d8170' : '#9b8d76');
    k.quad([foot[j][0], -1, foot[j][1]], [foot[i][0], -1, foot[i][1]], [Pt[i][0], y0, Pt[i][1]], [Pt[j][0], y1, Pt[j][1]]);
    k.quad([inner[i][0], 0, inner[i][1]], [inner[j][0], 0, inner[j][1]], [inner[j][0], y1, inner[j][1]], [inner[i][0], y0, inner[i][1]]);
    k.quad([Pt[j][0], y1, Pt[j][1]], [Pt[i][0], y0, Pt[i][1]], [inner[i][0], y0, inner[i][1]], [inner[j][0], y1, inner[j][1]]);
    if (i % 2 === 0 && !k.lod) { const m = [(Pt[i][0] + inner[i][0]) / 2, (Pt[i][1] + inner[i][1]) / 2]; k.cube(m[0], y0 - 0.1, m[1], 1.1, 1.1, 1.1); }
  });
}
export function bandrafort(k, f) {
  ruin(k, f.main, 6.5, 1);
  const b = box2(f.main);
  k.at(b.x, b.z, -b.dir, () => { k.use(S.basalt, '#9b8d76'); k.archWall(-b.w * 0.2, 0, 7.5, 9, 3.4, 5, 0, 1, 2, true); k.lathe(b.w * 0.42, 0, [[5.5, -1], [4.6, 7.5], [4, 7.5], [4, 6]], 12); });
}
export function worlifort(k, f) {
  ruin(k, f.main, 8.5, 4);
  const b = box2(f.main);
  k.at(b.x, b.z, -b.dir, () => { k.use(S.basalt, '#9b8d76'); for (const [x, z] of [[-b.w / 2 + 2, -b.d / 2 + 2], [b.w / 2 - 2, b.d / 2 - 2]]) { k.lathe(x, z, [[4.4, -1], [3.7, 10], [0, 10]], 12); for (let i = 0; i < 10; i++) k.cube(x + Math.cos(i * 0.63) * 3.4, 10, z + Math.sin(i * 0.63) * 3.4, 0.9, 0.9, 0.9); } k.archWall(0, 0, 9, 6, 2.8, 5.5, 0, b.d / 2 - 0.5, 1.6, true); });
}

/* ---------- stadiums: raked seats round the real outline, white roofs on cantilevers, light masts ---------- */
function bowl(k, outline, c, o) {
  const P = resample(outward(outline), o.step ?? 8), n = P.length;
  const at = (i, t, y) => { const p = towards(c, t)(P[i % n]); return [p[0], y, p[1]]; };
  const band = (t0, y0, t1, y1, i) => k.quad(at(i + 1, t0, y0), at(i, t0, y0), at(i, t1, y1), at(i + 1, t1, y1));
  const inT = o.inner ?? 0.6, mid = inT + (1 - inT) * 0.52;
  for (let i = 0; i < n; i++) {
    const seat = o.seats[Math.floor(i / 6) % o.seats.length];
    k.use(S.plaster, '#d9d6ce'); band(inT, 0, inT, 2.2, i);
    // lower tier, a gallery, the upper tier: each in steps so the rows read
    const rows = k.lod ? 1 : 5;
    for (let r = 0; r < rows; r++) {
      const a = inT + (mid - inT) * r / rows, b = inT + (mid - inT) * (r + 1) / rows, ya = 2.2 + o.h * 0.36 * r / rows, yb = 2.2 + o.h * 0.36 * (r + 1) / rows;
      k.use(S.smooth, i % 6 === 0 ? '#bdbab2' : seat); band(a, ya, b, (ya + yb) / 2, i); k.use(S.plaster, '#c9c5bc'); band(b, (ya + yb) / 2, b, yb, i);
    }
    k.use(S.glass, '#44525e'); band(mid, 2.2 + o.h * 0.36, mid, 2.2 + o.h * 0.5, i);
    for (let r = 0; r < rows; r++) {
      const a = mid + (1 - mid) * r / rows, b = mid + (1 - mid) * (r + 1) / rows, ya = o.h * 0.52 + o.h * 0.46 * r / rows, yb = o.h * 0.52 + o.h * 0.46 * (r + 1) / rows;
      k.use(S.smooth, i % 6 === 0 ? '#bdbab2' : seat); band(a, ya, b, (ya + yb) / 2, i); k.use(S.plaster, '#c9c5bc'); band(b, (ya + yb) / 2, b, yb, i);
    }
    // the outer wall: piers and open galleries
    k.use(S.punched, o.wall ?? '#d8cfbc'); band(1, o.h, 1, 0, i);
    if (!k.lod) { k.use(S.plaster, '#ece7da'); const p = at(i, 1.004, 0); k.cube(p[0], 0, p[2], 1.1, o.h + 0.6, 1.1); for (const y of [o.h * 0.33, o.h * 0.66, o.h]) band(1.012, y, 1.012, y + 0.7, i); }
    // roof: white fabric bays on masts, with a gap between each
    if (o.roof && i % 4 !== 3) {
      const lift = i % 4 === 1 || i % 4 === 2 ? 1.2 : 0;
      k.use(S.smooth, '#f4f3ee'); band(inT + (1 - inT) * 0.3, o.h + 6 + lift, mid, o.h + 8 + lift, i); band(mid, o.h + 8 + lift, 1.03, o.h + 4, i);
    }
    if (o.roof && i % 4 === 0 && !k.lod) { k.use(S.metal, '#c3c8cc'); const p = at(i, 1.03, 0); k.cube(p[0], 0, p[2], 0.9, o.h + 9, 0.9); }
  }
}
function field(k, outline, c, t) {
  k.use(S.grass, '#5d9b45'); k.cap(outline.map(towards(c, t)), 0.25);
  if (k.lod) return; const b = box2(outline);
  k.use(S.plaster, '#c7ab74'); k.at(c[0], c[1], -b.dir, () => k.box(-10, 0.2, -1.6, 10, 0.3, 1.6, false));
}
function masts(k, c, r, n, h, turn = 0.6) {
  for (let i = 0; i < n; i++) {
    const a = turn + i * TAU / n, x = c[0] + Math.cos(a) * r, z = c[1] + Math.sin(a) * r;
    k.use(S.metal, '#aab1b7'); k.cyl(x, z, 0, h, 1.1, 8, 0.6);
    k.at(x, z, Math.atan2(c[0] - x, c[1] - z), () => { k.use(S.metal, '#70777d'); k.box(-6.5, h - 1, -0.5, 6.5, h + 6, 0.4, true); k.use(S.glow, '#fffbe8'); if (k.lod) wallQuad(k, -6, 6, h - 0.5, h + 5.5, 0.42); else for (let u = -5; u <= 5; u += 2) for (let v = 0; v < 3; v++) wallQuad(k, u - 0.7, u + 0.7, h + v * 2, h + v * 2 + 1.4, 0.42); });
  }
}
export function wankhede(k, f) {
  const c = centre(f.main);
  bowl(k, f.main, c, { h: 25, inner: 0.62, roof: true, seats: ['#2f66b3', '#2f66b3', '#3f7fc4', '#2f66b3', '#c7503f'] });
  field(k, f.main, c, 0.63); masts(k, c, 108, 4, 52, 0.75);
}
export function brabourne(k, f) {
  const all = [...f.north, ...f.south], c = centre(all);
  for (const [key, h] of [['north', 14], ['east', 12], ['south', 11]]) {
    const P = resample(outward(f[key]), 7), R = P.map((p) => Math.hypot(p[0] - c[0], p[1] - c[1])), r0 = Math.min(...R), r1 = Math.max(...R);
    const y = (p) => 2 + (h - 2) * Math.min(1, Math.max(0, (Math.hypot(p[0] - c[0], p[1] - c[1]) - r0) / (r1 - r0 || 1)));
    P.forEach((a, i) => { const b = P[(i + 1) % P.length]; k.use(S.punched, '#e6dcc4'); k.quad([b[0], 0, b[1]], [a[0], 0, a[1]], [a[0], y(a), a[1]], [b[0], y(b), b[1]]); });
    k.use(S.smooth, '#7d9bb8'); for (const [i, j, l] of earcut(P)) k.tri([P[i][0], y(P[i]), P[i][1]], [P[l][0], y(P[l]), P[l][1]], [P[j][0], y(P[j]), P[j][1]]);
    // the roof over the back half, on thin columns
    const poly = outward(f[key]);
    k.use(S.tile, '#a5573f');
    poly.forEach((a, i) => { const b = poly[(i + 1) % poly.length], far = (p) => Math.hypot(p[0] - c[0], p[1] - c[1]); if (far(a) > (r0 + r1) / 2 && far(b) > (r0 + r1) / 2) { const a2 = towards(c, 0.9)(a), b2 = towards(c, 0.9)(b); k.quad([b2[0], h + 4, b2[1]], [a2[0], h + 4, a2[1]], [a[0], h + 6, a[1]], [b[0], h + 6, b[1]]); if (!k.lod) { k.use(S.metal, '#d8d4c8'); const n = Math.ceil(Math.hypot(b[0] - a[0], b[1] - a[1]) / 9); for (let j = 0; j <= n; j++) k.cube(a2[0] + (b2[0] - a2[0]) * j / n, 0, a2[1] + (b2[1] - a2[1]) * j / n, 0.35, h + 4, 0.35); k.use(S.tile, '#a5573f'); } } });
  }
  field(k, [...f.north], c, 0.62); k.use(S.grass, '#5d9b45'); k.lathe(c[0], c[1], [[68, 0.2], [0, 0.2]], 40);
}
export function dypatil(k, f) {
  const P = f.main, b = box2(P), c = [b.x, b.z];
  // the footprint is a ring with a gap: keep only its outer edge
  const outer = P.filter(([x, z]) => Math.hypot(x - c[0], z - c[1]) > 90).sort((a, q) => Math.atan2(a[1] - c[1], a[0] - c[0]) - Math.atan2(q[1] - c[1], q[0] - c[0]));
  bowl(k, outer, c, { h: 30, inner: 0.64, roof: true, seats: ['#3f8f8a', '#d9a441', '#3f8f8a', '#3f8f8a'] });
  field(k, outer, c, 0.65); masts(k, c, 118, 4, 48, 0.78);
}

/* ---------- Global Vipassana Pagoda: gold, 96 m, on its terraces ---------- */
export function pagoda(k, f) {
  const GOLD = '#e3b23c', DEEP = '#c9952a', CREAM = '#efdcaa', RED = '#a8483a';
  k.use(S.plaster, '#d9c79a'); k.lathe(0, 0, [[62, 0], [62, 4], [56, 4], [56, 8], [49, 8], [49, 11.5], [0, 11.5]], 48, 0, true);
  // the dome hall with its ring of arched doors
  k.use(S.gilt, GOLD);
  const bell = [[46, 11.5], [46.6, 14], [44, 14.6], [43.6, 17], [45, 18], [43, 20], [42, 26], [39, 33], [35, 39], [29, 45], [23, 50], [18.5, 54], [16, 57]];
  k.lathe(0, 0, bell, 64);
  // the rings, lotus mouldings, bud and umbrella of the spire
  const spire = [[16, 57]]; let r = 15.4, y = 57;
  for (let i = 0; i < 7; i++) { spire.push([r + 1.1, y + 0.5], [r + 1.1, y + 1.2], [r, y + 1.5], [r - 1.2, y + 2.7]); r -= 1.6; y += 2.7; }
  spire.push([4.4, y + 0.5], [6, y + 2], [4, y + 3.4], [3, y + 5], [3.8, y + 7], [2.2, y + 11], [1.2, y + 13]);
  k.lathe(0, 0, spire, 32);
  k.use(S.gilt, DEEP); k.lathe(0, 0, [[1.2, y + 13], [3.4, y + 13.4], [2.2, y + 14.4], [2.4, y + 14.8], [1.3, y + 15.8], [1.5, y + 16.2], [0.4, y + 17.2], [0.25, y + 19], [0.8, y + 19.6], [0, y + 20.4]], 24);
  if (!k.lod) for (const [rr, yy] of [[46.4, 14.3], [44.4, 18], [35.2, 39]]) k.lathe(0, 0, [[rr, yy], [rr + 0.9, yy + 0.5], [rr, yy + 1]], 64);
  const ring = (n, rad, fn) => { for (let i = 0; i < n; i++) { const a = i * TAU / n; fn(Math.cos(a) * rad, Math.sin(a) * rad, a, i); } };
  // the lesser spires standing round the foot
  ring(k.lod ? 12 : 36, 49.5, (x, z) => { k.use(S.gilt, GOLD); k.lathe(x, z, [[2.2, 8], [2, 11.5], [2.4, 12], [1.8, 13], [1.6, 15], [0.6, 17], [0.9, 17.6], [0.3, 19], [0, 21]], 10); });
  ring(k.lod ? 0 : 24, 45.4, (x, z, a) => k.at(x, z, Math.PI / 2 - a, () => { k.use(S.ashlar, CREAM); k.archWall(0, 11.5, 18.5, 6, 3, 15.5, 0.3, 1.2, 1.2); k.use(S.smooth, '#6d2f22'); k.archFill(0, 11.5, 3, 15.5, 0.3, 0.4); k.use(S.gilt, DEEP); k.gable(0, 18.5, 6, 3.4, 1.2, 0.8); k.pinnacle(0, 0.8, 21.5, 0.6, 2.6); }));
  // four gateways and the corner pagodas of the terrace
  ring(4, 60, (x, z, a) => k.at(x, z, Math.PI / 2 - a, () => { k.use(S.ashlar, CREAM); k.archWall(0, 0, 14, 16, 7, 10, 0.3, 2, 5, true); k.use(S.smooth, RED); k.archivolt(0, 7, 10, 0.3, 2, 0.8, 0.5); for (let i = 0; i < 4; i++) { const w = 17 - i * 3.6; k.use(S.tile, RED); k.box(-w / 2, 14 + i * 2.6, -3.4 + i * 0.5, w / 2, 14.6 + i * 2.6, 2.6 - i * 0.5, true); k.use(S.gilt, GOLD); k.box(-w / 2 + 2, 14.6 + i * 2.6, -2.6 + i * 0.5, w / 2 - 2, 16.6 + i * 2.6, 1.8 - i * 0.5, false); } k.finial(0, -0.4, 24.4, 6); }));
  for (const key of ['s1', 's2']) { if (!f[key]) continue; const c = centre(f[key]); k.use(S.plaster, CREAM); k.prism(f[key], 0, 7); k.use(S.gilt, GOLD); k.lathe(c[0], c[1], [[9, 7], [8, 9], [8.4, 11], [6, 16], [3, 20], [3.4, 21], [1, 26], [1.6, 27], [0, 32]], 24); }
}

/* ---------- airports ---------- */
const clipZ = (p, zMax) => {
  const out = [];
  for (let i = 0; i < p.length; i++) { const a = p[i], b = p[(i + 1) % p.length], ia = a[1] <= zMax, ib = b[1] <= zMax; if (ia) out.push(a); if (ia !== ib) { const t = (zMax - a[1]) / (b[1] - a[1]); out.push([a[0] + (b[0] - a[0]) * t, zMax]); } }
  return out;
};
const inside = (p, x, z) => { let c = false; for (let i = 0, j = p.length - 1; i < p.length; j = i++) if ((p[i][1] > z) !== (p[j][1] > z) && x < (p[j][0] - p[i][0]) * (z - p[i][1]) / (p[j][1] - p[i][1]) + p[i][0]) c = !c; return c; };
// glass walls with mullion fins and a white eaves band round a footprint
function glassHall(k, p, h, col = '#5f7f8a') {
  const P = outward(p);
  k.use(S.curtain, col); k.walls(P, 0, h); k.use(S.smooth, '#dcd9d2'); k.cap(P, h);
  if (k.lod) return;
  k.edges(P, (L) => { if (L < 3) return; k.use(S.smooth, '#e8e6df'); k.box(-0.3, h - 0.9, -0.5, L + 0.3, h + 0.6, 1.0, true); for (let x = 0; x <= L; x += 9) k.box(x - 0.18, 0, -0.1, x + 0.18, h - 0.9, 0.5, false); });
}
export function t2(k, f) {
  const WHITE = '#eeece6', P = outward(f.main);
  glassHall(k, P, 17);
  // the head house under one great coffered roof, carried on columns that flare like lotus stalks (or peacock feathers)
  const head = outward(clipZ(P, 35)), roof = offset(head, 22), y = 34;
  k.use(S.curtain, '#6c8791'); k.walls(head, 17, y - 3);
  k.use(S.smooth, WHITE); k.walls(roof, y, y + 3.2); k.cap(roof, y + 3.2);
  k.use(S.plaster, '#d6cfc0'); k.cap(roof, y);
  const xs = roof.map((p) => p[0]), zs = roof.map((p) => p[1]), x0 = Math.min(...xs), x1 = Math.max(...xs), z0 = Math.min(...zs), z1 = Math.max(...zs);
  if (!k.lod) {
    // coffers: a lattice of deep beams under the roof, with round skylights on top
    for (let x = x0 + 8; x < x1; x += 11) for (let z = z0 + 8; z < z1; z += 11) if (inside(roof, x, z) && inside(roof, x + 5, z) && inside(roof, x - 5, z)) { k.use(S.smooth, WHITE); k.box(x - 5.5, y - 1.1, z - 0.35, x + 5.5, y, z + 0.35, true); k.box(x - 0.35, y - 1.1, z - 5.5, x + 0.35, y, z + 5.5, true); }
    for (let x = x0 + 16; x < x1; x += 22) for (let z = z0 + 16; z < z1; z += 22) if (inside(head, x, z)) { k.use(S.glow, '#cfe0e6'); k.lathe(x, z, [[2.2, y + 3.25], [1.6, y + 3.9], [0, y + 4.1]], 10); }
  }
  const col = (x, z) => { k.use(S.smooth, WHITE); k.lathe(x, z, [[1.5, 0], [1.2, y * 0.42], [1.6, y * 0.62], [3.4, y * 0.8], [6.6, y * 0.92], [9, y - 0.9], [9, y]], k.lod ? 8 : 20); if (!k.lod) { k.use(S.smooth, '#cfc9bb'); for (let i = 0; i < 12; i++) k.at(x, z, i * TAU / 12, () => k.box(-0.12, y - 3.4, 2.6, 0.12, y - 0.9, 7.6, true)); } };
  for (const p of resample(offset(head, 12), 33)) if (p[1] < 20) col(p[0], p[1]);
}
/* Navi Mumbai's first terminal: low glass concourses and a roof of lotus petals over the middle (opened 2025) */
export function nmia(k, f) {
  const P = outward(f.main), WHITE = '#f1efe9';
  glassHall(k, P, 15, '#62828e');
  // one petal: a curved shell rising from the hub side to a lifted tip
  const petal = (cx, cz, a, len, wid, h0, rise) => {
    const n = k.lod ? 4 : 10, m = k.lod ? 2 : 6, ca = Math.cos(a), sa = Math.sin(a);
    const pt = (i, j, drop) => { const u = i / n, v = j / m * 2 - 1, w = wid / 2 * Math.sin(Math.PI * (0.12 + 0.88 * u)), x = u * len, z = v * w; return [cx + x * ca - z * sa, h0 + rise * Math.sin(u * Math.PI * 0.62) + v * v * 4 * Math.sin(Math.PI * u) - drop, cz + x * sa + z * ca]; };
    for (let i = 0; i < n; i++) for (let j = 0; j < m; j++) { k.use(S.smooth, WHITE); k.quad(pt(i, j, 0), pt(i + 1, j, 0), pt(i + 1, j + 1, 0), pt(i, j + 1, 0)); k.use(S.smooth, '#cbbfa8'); k.quad(pt(i, j, 1.2), pt(i, j + 1, 1.2), pt(i + 1, j + 1, 1.2), pt(i + 1, j, 1.2)); }
    for (let i = 0; i < n; i++) for (const j of [0, m]) { k.use(S.smooth, WHITE); k.quad(pt(i, j, 0), pt(i + 1, j, 0), pt(i + 1, j, 1.2), pt(i, j, 1.2)); }
    k.use(S.smooth, WHITE); const p = pt(Math.round(n * 0.6), m / 2, 1.2); k.lathe(p[0], p[2], [[1.4, 0], [1, p[1] * 0.7], [3.2, p[1]]], 10);
  };
  const hub = [-12, -35];
  for (let i = 0; i < 12; i++) petal(hub[0], hub[1], i * TAU / 12, i % 2 ? 118 : 92, i % 2 ? 58 : 44, 19, i % 2 ? 13 : 19);
  k.use(S.curtain, '#7b98a2'); k.lathe(hub[0], hub[1], [[34, 15], [28, 28], [16, 36], [0, 39]], 32);
  for (let x = -460; x <= 400; x += 46) if (Math.hypot(x - hub[0], 0) > 130) { const z = x < -100 ? 112 - (x + 500) * 0.02 : 30; if (inside(P, x, z)) petal(x, z - 26, Math.PI / 2, 52, 40, 16, 6); }
}

/* ---------- Bandra Kurla Complex ---------- */
export function bkc_jio(k, f) {
  // the convention centre: a long glass front under a swept roof; the arts centre beside it in pale stone with lotus lattice
  const h = f.hall, b = box2(h);
  glassHall(k, h, 22, '#8a7a62');
  k.at(b.x, b.z, -b.dir, () => {
    const n = k.lod ? 6 : 20, hw = b.w / 2 + 4, hd = b.d / 2 + 6, y = (u) => 24 + 6 * Math.sin(u * Math.PI) + 1.5 * Math.sin(u * Math.PI * 5);
    for (let i = 0; i < n; i++) { const a = i / n, c = (i + 1) / n, xa = -hw + 2 * hw * a, xc = -hw + 2 * hw * c; k.use(S.smooth, '#d9c9a4'); k.quad([xa, y(a), hd], [xc, y(c), hd], [xc, y(c) + 2, 0], [xa, y(a) + 2, 0]); k.quad([xa, y(a) + 2, 0], [xc, y(c) + 2, 0], [xc, y(c), -hd], [xa, y(a), -hd]); k.quad([xa, y(a) - 1.6, hd], [xc, y(c) - 1.6, hd], [xc, y(c), hd], [xa, y(a), hd]); k.quad([xc, y(c) - 1.6, -hd], [xa, y(a) - 1.6, -hd], [xa, y(a), -hd], [xc, y(c), -hd]); }
  });
  const P = outward(f.nmacc);
  k.use(S.ashlar, '#d9cdb2'); k.walls(P, 0, 26); k.use(S.plaster, '#b7ad97'); k.cap(P, 26);
  if (!k.lod) k.edges(P, (L) => { if (L < 6) return; k.use(S.jali, '#cdb98e'); wallQuad(k, 0.5, L - 0.5, 9, 24, 0.5); k.use(S.glass, '#54463a'); wallQuad(k, 0.5, L - 0.5, 0.5, 8.4, 0.1); k.use(S.smooth, '#e8dfca'); k.box(-0.2, 24.4, -0.2, L + 0.2, 26.4, 0.9, true); });
}
export function bkc_bdb(k, f) {                                                // the diamond bourse: nine floors of granite and glass
  const P = outward(f.main);
  k.use(S.punched, '#b99c86'); k.walls(P, 0, 36); k.use(S.plaster, '#9e978a'); k.cap(P, 36); rooftop(k, offset(P, -12), 36, 11, 14);
  if (!k.lod) k.edges(P, (L) => { if (L < 4) return; k.use(S.smooth, '#d8cbb8'); for (const y of [7.5, 36]) k.box(-0.2, y, -0.2, L + 0.2, y + 0.9, 0.8, true); if (L > 9) { k.use(S.curtain, '#4d6672'); wallQuad(k, L * 0.2, L * 0.8, 8.4, 35, 0.35); k.use(S.smooth, '#cbb7a2'); for (const x of [L * 0.2, L * 0.5, L * 0.8]) k.box(x - 0.4, 0, -0.1, x + 0.4, 36.5, 0.8, false); } });
}
export function bkc_nse(k, f) { tower(k, f.main, { h: 38, col: '#3f6578', fins: '#d5cdbd', finGap: 7.5, finW: 0.7, finOut: 0.7, slabs: '#c6bca9', every: 2, slabH: 0.6, slabOut: 0.45, floor: 3.9, podium: 7, podiumCol: '#c9bfaa' }); }

/* ---------- Vashi: the station that carries an IT park, vaulted concourse between towers ---------- */
export function vashi(k, f) {
  const P = outward(f.main), b = box2(P);
  facade(k, P, { wall: '#cdbfa8', trim: '#e8e0cf', surf: S.plaster, bay: 7, floors: [{ h: 9, t: 'arcade', point: -0.45, aw: 0.8, depth: 3.5, door: true }, { h: 5, t: 'rect', aw: 0.75, wh: 0.6 }, { h: 5, t: 'rect', aw: 0.75, wh: 0.6 }], top: 'parapet' });
  k.use(S.plaster, '#a49d90'); k.cap(P, 19);
  k.at(b.x, b.z, -b.dir, () => {
    for (let t = -3; t <= 3; t += 2) for (const s of [-1, 1]) { const x = t * b.w * 0.13, z = s * b.d * 0.13; const p = [[x - 13, z - 9], [x + 13, z - 9], [x + 13, z + 9], [x - 13, z + 9]]; tower(k, p, { y0: 19, h: 38, col: '#4f7383', slabs: '#dcd3c0', floor: 3.8, fins: '#d8cfba', finGap: 6.5, finW: 0.5 }); }
    const r = 12, L = b.w * 0.8, n = k.lod ? 5 : 14;
    for (let i = 0; i < n; i++) { const a = i / n * Math.PI, c = (i + 1) / n * Math.PI, q = (t) => [19 + Math.sin(t) * r * 0.7, Math.cos(t) * r]; k.use(S.metal, i % 3 === 1 ? '#8fb0bd' : '#c9ccce'); const [ya, za] = q(a), [yc, zc] = q(c); k.quad([-L / 2, ya, za], [L / 2, ya, za], [L / 2, yc, zc], [-L / 2, yc, zc]); k.use(S.glass, '#54707c'); for (const x of [-L / 2, L / 2]) k.tri([x, 19, 0], [x, ya, za], [x, yc, zc]); }
  });
}

/* ---------- the skyline: Antilia, the Lodha Park towers, Palais Royale ---------- */
export function antilia(k, f) {
  const P = outward(f.main), c = centre(P), b = box2(P);
  const slab = (s, y0, y1, dx = 0, dz = 0, surf = S.curtain, col = '#43606c') => { const q = P.map(towards(c, s)).map(([x, z]) => [x + dx, z + dz]); k.use(surf, col); k.walls(q, y0, y1); k.use(S.smooth, '#d9d6cf'); k.walls(q, y1, y1 + 0.9); k.cap(q, y1 + 0.9); if (!k.lod) k.walls(q, y0 - 0.5, y0); return q; };
  const green = (q, y) => { k.use(S.leaf, '#3f6b33'); for (const p of resample(q, 4.5)) { const s = 0.9 + Math.abs(Math.sin(p[0] * 7 + p[1])) * 1.1; k.lathe(p[0], p[1], [[s, y], [s * 1.15, y + s * 0.8], [0, y + s * 1.9]], 6); } };
  // parking floors behind a screen, then stacked and shifted storeys with hanging gardens between
  k.use(S.punched, '#b9b4aa'); k.walls(P.map(towards(c, 0.82)), 0, 30);
  if (!k.lod) for (let y = 4; y <= 30; y += 4.3) { k.use(S.smooth, '#e0ddd5'); const q = P.map(towards(c, 0.85)); k.walls(q, y, y + 0.7); k.cap(q, y + 0.7); }
  slab(0.6, 30, 52);
  const steps = [[0.86, 52, 58, 0, 0], [0.55, 58.9, 66, -3, 2], [0.8, 66, 71, 3, -2], [0.62, 71.9, 85, 1, 1], [0.9, 85, 90, -2, 3], [0.58, 90.9, 101, 2, 0], [0.76, 101, 106, -3, -2], [0.66, 106.9, 120, 0, 2], [0.88, 120, 126, 2, -1], [0.6, 126.9, 140, -1, 0], [0.82, 140, 148, 3, 2], [0.68, 148.9, 160, -2, -1], [0.78, 160, 168, 0, 0]];
  for (const [s, y0, y1, dx, dz] of steps) { const q = slab(s, y0, y1, dx, dz); if (s > 0.7 && !k.lod) green(q.map(towards([c[0] + dx, c[1] + dz], 0.93)), y1 + 0.9); }
  // the tall planted wall and its struts
  k.at(c[0], c[1], -b.dir, () => {
    k.use(S.leaf, '#3c6a34'); k.box(-b.w * 0.34, 8, b.d * 0.25, -b.w * 0.12, 120, b.d * 0.29, false); k.box(b.w * 0.16, 30, -b.d * 0.29, b.w * 0.3, 148, -b.d * 0.25, false);
    k.use(S.smooth, '#d9d6cf'); for (const x of [-b.w * 0.36, -b.w * 0.1, b.w * 0.14, b.w * 0.32]) k.box(x - 0.45, 0, b.d * 0.27, x + 0.45, 122, b.d * 0.32, false);
    k.box(-4, 169, -4, 4, 172, 4, false);
  });
}
// a slender tapering tower: stacked segments of its real footprint, fins and a crown
function skyTower(k, p, h, o) {
  const P = outward(p), c = centre(P), steps = o.steps;
  let y = 0;
  for (let i = 0; i < steps.length; i++) {
    const [frac, s] = steps[i], y1 = h * frac, q = P.map(towards(c, s));
    k.use(S.curtain, o.col); k.walls(q, y, y1); k.use(S.smooth, o.trim); k.cap(q, y1);
    if (!k.lod) {
      k.edges(q, (L) => { if (L < 2) return; k.use(S.smooth, o.fins); k.box(-0.35, y, -0.3, 0.35, y1 + (i === steps.length - 1 ? 5 : 2), 0.6, false); if (L > 7 && o.mid) for (let x = L / Math.round(L / 4.5); x < L - 1; x += L / Math.round(L / 4.5)) k.box(x - 0.14, y, -0.1, x + 0.14, y1, 0.4, false); k.use(S.smooth, o.trim); k.box(0, y1 - 1, -0.3, L, y1 + 0.6, 0.45, true); for (let yy = y + o.band; yy < y1 - 3; yy += o.band) k.box(0, yy, -0.1, L, yy + 0.5, 0.3, true); });
    }
    y = y1;
  }
  const b = box2(P); k.use(o.crownSurf ?? S.smooth, o.fins); k.at(b.x, b.z, -b.dir, () => k.box(-b.w * 0.14, h, -b.d * 0.14, b.w * 0.14, h + 6, b.d * 0.14, false));
}
export function worldone(k, f) {
  skyTower(k, f.one, 278, { col: '#6b7f86', trim: '#d9d1bd', fins: '#e6dec8', band: 14, mid: true, steps: [[0.62, 1], [0.8, 0.9], [0.92, 0.76], [1, 0.58]] });
  skyTower(k, f.view, 270, { col: '#647d88', trim: '#d5cdb9', fins: '#e2dac4', band: 14, mid: true, steps: [[0.74, 1], [0.9, 0.86], [1, 0.66]] });
  skyTower(k, f.crest, 222, { col: '#5e7680', trim: '#cfc7b4', fins: '#ddd5c0', band: 14, mid: true, steps: [[0.82, 1], [1, 0.8]] });
  skyTower(k, f.trump, 266, { col: '#8c7138', trim: '#c8a95e', fins: '#d9bd74', band: 10, steps: [[0.72, 1], [0.88, 0.88], [1, 0.72]] });
}
export function palais(k, f) {
  // unfinished for years: an octagon of bare floor plates, part glazed, on a broad base
  const P = outward(f.main), c = centre(P);
  k.use(S.punched, '#c9c0ae'); k.walls(P, 0, 24); k.use(S.plaster, '#a9a294'); k.cap(P, 24);
  const body = (s) => P.map(towards(c, s));
  k.use(S.curtain, '#5d747c'); k.walls(body(0.5), 24, 195); k.use(S.punched, '#b8b2a6'); k.walls(body(0.47), 195, 268); k.walls(body(0.34), 268, 288);
  if (!k.lod) for (let y = 28; y < 290; y += 4.2) { const q = body(y < 268 ? 0.53 : 0.37); k.use(S.smooth, y < 195 ? '#dcd6c6' : '#aba597'); k.walls(q, y, y + 0.55); k.cap(q, y + 0.55); }
  k.use(S.smooth, '#d3ccbb'); for (const [x, z] of body(0.54)) k.cube(x, 0, z, 1.6, 270, 1.6);
  k.lathe(c[0], c[1], [[14, 288], [12, 294], [7, 299], [0, 302]], 16);
}
