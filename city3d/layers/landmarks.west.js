/* Dadar beach to Elephanta: Chaitya Bhoomi, Bandra station, the racecourse stands, Hiranandani Gardens, the island. */
import { S, TAU, hash, offset, centre, box2, outward } from './landmarks.kit.js';
import { face, facade } from './landmarks.parts.js';

const rect = (u0, v0, u1, v1) => [[u0, v0], [u1, v0], [u1, v1], [u0, v1]];

/* ---------- Chaitya Bhoomi: square white base, round drum, dome and parasol; the carved gate where the path comes in ---------- */
export function chaitya(k, f) {
  const W = '#dedbd1', T = '#e8e6de', q = box2(f.main), h = Math.min(q.w, q.d) / 2;
  const front = 33;                                                           // the bearing of the mapped path
  k.at(0, 0, face(front), () => {
    facade(k, rect(-h, -h, h, h), { wall: W, trim: T, surf: S.plaster, bay: 4, floors: [{ h: 5, t: 'arch', point: 0, aw: 0.55, sill: 0.3, wh: 0.78 }], top: 'parapet' });
    k.use(S.plaster, '#c9c5b9'); k.cap(rect(-h, -h, h, h), 5);
    k.use(S.plaster, W); k.lathe(0, 0, [[4.8, 5], [4.8, 8.4], [5.3, 8.7], [5.3, 9.1], [4.4, 9.1]], k.lod ? 8 : 32);
    if (!k.lod) for (let i = 0; i < 12; i++) k.at(0, 0, i * TAU / 12, () => k.window(0, 5.8, 0.9, 1.9, 0, T, '#3a434c', 4.78, 0.2));
    k.use(S.smooth, T); k.dome(0, 0, 9.1, 4.4, 4.4, k.lod ? 8 : 32);
    k.cube(0, 13.3, 0, 1.7, 0.9, 1.7); k.cyl(0, 0, 14.2, 17, 0.14, 6);
    for (const [y, r] of [[14.9, 1.15], [15.7, 0.85], [16.5, 0.55]]) k.cyl(0, 0, y, y + 0.16, r, k.lod ? 6 : 16);
  });
  const g = f.gate?.[0] ?? [0, -30];
  k.at(g[0], g[1], face(front), () => {
    const STONE = '#e3ddcc';
    k.use(S.ashlar, STONE);
    for (const s of [-1, 1]) {
      k.cube(s * 3.3, 0, 0, 1.3, 0.8, 1.3); k.cube(s * 3.3, 0.8, 0, 0.8, 8.6, 0.8);
      if (!k.lod) for (const y of [2.4, 4.4, 5.9]) k.cube(s * 3.3, y, 0, 1.05, 0.28, 1.05);
    }
    for (const [y, half] of [[6.6, 5.3], [7.9, 5.0], [9.2, 4.7]]) {          // three architraves with rolled ends
      k.use(S.ashlar, STONE); k.box(-half, y, -0.28, half, y + 0.55, 0.28, true);
      if (k.lod) continue;
      for (const s of [-1, 1]) k.at(s * half, 0, Math.PI / 2, () => k.lathe(0, 0, [[0.02, y - 0.1], [0.42, y - 0.02], [0.42, y + 0.55], [0.02, y + 0.66]], 8));
      if (y < 9) for (let x = -2; x <= 2; x++) k.cube(x, y + 0.55, 0, 0.3, 0.75, 0.3);
    }
    if (!k.lod) { k.use(S.gilt, '#c9a24a'); for (const x of [-3.3, 0, 3.3]) k.finial(x, 0, 9.7, 1.1); }
    // the Ashoka pillar beside it: shaft, bell, drum and four lions back to back
    const px = -7.5;
    k.use(S.ashlar, '#cfc6b0'); k.cube(px, 0, 0, 2.2, 0.7, 2.2); k.lathe(px, 0, [[0.55, 0.7], [0.38, 9.4]], k.lod ? 6 : 14);
    k.lathe(px, 0, [[0.38, 9.4], [0.82, 9.7], [0.55, 10.4], [0.78, 10.5], [0.78, 11], [0, 11]], k.lod ? 6 : 14);
    for (let i = 0; i < 4; i++) k.at(px, 0, i * Math.PI / 2, () => { k.box(-0.28, 11, 0.05, 0.28, 11.9, 0.62, false); if (!k.lod) k.lathe(0, 0.48, [[0.2, 11.8], [0.3, 12.1], [0.2, 12.4], [0, 12.5]], 8); });
  });
}

/* ---------- Bandra station, west side: long tiled roofs, gables, a clock turret over the porch ---------- */
export function bandrastn(k) {                                                // the plan below is the mapped footprint, +z to the road
  const W = '#d9b77c', T = '#f0e6d0', TILE = '#a4523a', IRON = '#48605a';
  k.at(0, 0, face(252), () => {
    const floors = [{ h: 4.6, t: 'arch', point: 0, aw: 0.52, sill: 0.5, wh: 0.82 }, { h: 3, t: 'arch', point: 0, aw: 0.32, sill: 0.5 }];
    for (const [u0, u1] of [[-25.2, -12], [15.1, 24.6]]) {
      facade(k, rect(u0, -8.2, u1, 4.6), { wall: W, trim: T, surf: S.plaster, bay: 3.3, floors, top: 'none', quoins: T });
      k.roof((u0 + u1) / 2, 7.6, -1.8, u1 - u0, 12.8, 4.2, 0.7, TILE, W);
    }
    const mid = rect(-12, -8.2, 15.1, 8);
    facade(k, mid, { wall: W, trim: T, surf: S.plaster, bay: 3.4, floors: [floors[0], { h: 4.2, t: 'arch', point: 0.25, aw: 0.4 }], top: 'none', quoins: T });
    k.roof(1.55, 8.8, -0.1, 27.1, 16.2, 5.4, 0.6, TILE, W);
    // three gables to the road, each with its own little roof running back into the main one
    for (const [x, w, y] of [[-7.5, 7.4, 8.8], [10.4, 7.4, 8.8], [-18.6, 6.4, 7.6], [19.8, 6, 7.6]]) {
      const z = Math.abs(x - 1.5) > 14 ? 4.6 : 8;
      k.use(S.plaster, W); k.gable(x, y, w, w * 0.46, z + 0.1, 0.4, T);
      k.at(x, z - 3.4, Math.PI / 2, () => k.roof(0, y, 0, 6.6, w, w * 0.46, 0.3, TILE));
      if (!k.lod) { k.use(S.glass, '#323b43'); k.archFill(x, y + 0.5, 1.2, y + 1.4, 0, z + 0.14); k.use(S.smooth, T); k.finial(x, z + 0.1, y + w * 0.46 + 0.3, 1.3); }
    }
    // the porch: posts, a beam and a gable over the way in
    const x0 = -3.4, x1 = 4.3, xm = (x0 + x1) / 2;
    k.use(S.smooth, T); for (const x of [x0 + 0.3, xm - 1.5, xm + 1.5, x1 - 0.3]) for (const z of [11, 13.7]) k.cyl(x, z, 0, 4.4, 0.18, k.lod ? 4 : 8);
    k.use(S.ashlar, T); k.box(x0, 4.4, 8, x1, 5.1, 14, true);
    k.use(S.plaster, W); k.gable(xm, 5.1, x1 - x0, 2.6, 14, 0.35, T);
    k.at(xm, 11, Math.PI / 2, () => k.roof(0, 5.1, 0, 6, x1 - x0, 2.6, 0.3, TILE));
    // iron verandahs along the wings
    for (const [u0, u1] of [[-25.2, -12], [15.1, 24.6]]) {
      k.use(S.tile, '#8f4a36'); k.quad([u0, 3.3, 7.6], [u1, 3.3, 7.6], [u1, 4.3, 4.6], [u0, 4.3, 4.6]);
      k.use(S.metal, IRON); if (!k.lod) for (let x = u0 + 0.3; x <= u1; x += (u1 - u0 - 0.6) / 4) { k.cyl(x, 7.3, 0, 3.35, 0.09, 6); k.box(x - 0.5, 3, 7.24, x + 0.5, 3.15, 7.36, true); }
    }
    // the clock turret
    const cz = 5.6;
    k.use(S.plaster, W); k.box(xm - 2, 9, cz - 2, xm + 2, 16.4, cz + 2, false);
    k.use(S.ashlar, T); for (const y of [13, 16.4]) k.box(xm - 2.35, y, cz - 2.35, xm + 2.35, y + 0.45, cz + 2.35, true);
    for (let i = 0; i < 4; i++) k.at(xm, cz, i * Math.PI / 2, () => {
      const n = k.lod ? 6 : 20, disc = (r, z) => { for (let j = 0; j < n; j++) { const a = j / n * TAU, b = (j + 1) / n * TAU; k.tri([0, 14.8, z], [Math.cos(a) * r, 14.8 + Math.sin(a) * r, z], [Math.cos(b) * r, 14.8 + Math.sin(b) * r, z]); } };
      k.use(S.smooth, '#3a2c22'); disc(1.35, 2.02); k.use(S.glow, '#e8e0c6'); disc(1.12, 2.05);
      if (!k.lod) { k.use(S.metal, '#222222'); k.box(-0.06, 14.8, 2.07, 0.06, 15.75, 2.1, true); k.box(-0.06, 14.74, 2.07, 0.65, 14.86, 2.1, true); }
    });
    k.use(S.tile, TILE); k.lathe(xm, cz, [[3.3, 16.85], [1.1, 19.6], [0, 21]], 4, Math.PI / 4, true);
    k.use(S.gilt, '#b99a58'); k.finial(xm, cz, 20.8, 1.8);
  });
}

/* ---------- Mahalaxmi grandstands: raked seats to the track, thin iron columns, long roofs ---------- */
function stand(k, u0, u1, v0, v1) {                                           // +z is the track side
  const W = '#ded3b8', T = '#f1ece0', L = u1 - u0, rows = k.lod ? 1 : 11, foot = 2, head = 8.6, back = v0 + 3;
  // the back of the stand: two storeys of arched openings between piers, a string course
  k.use(k.lod ? S.punched : S.plaster, W); k.walls(rect(u0, v0, u1, back), 0, head);
  if (!k.lod) {
    k.use(S.plaster, T); k.box(u0 - 0.2, 4.4, v0 - 0.3, u1 + 0.2, 4.75, v0 + 0.1, true); k.box(u0 - 0.2, head, v0 - 0.45, u1 + 0.2, head + 0.35, v0 + 0.1, true);
    const nb = Math.round(L / 5);
    k.at(0, v0, Math.PI, () => { for (let i = 0; i < nb; i++) { const x = -u1 + (i + 0.5) * L / nb; k.use(S.glass, '#39424a'); k.archFill(x, 0.5, 2.4, 2.9, 0, 0.06); k.archFill(x, 5.4, 1.8, 6.9, 0, 0.06); k.use(S.smooth, T); k.archivolt(x, 2.4, 2.9, 0, 0, 0.22, 0.1); if (i) k.box(-u1 + i * L / nb - 0.25, 0, -0.05, -u1 + i * L / nb + 0.25, head, 0.2, false); } });
  }
  for (let i = 0; i < rows; i++) {
    const za = v1 - (v1 - back) * i / rows, zb = v1 - (v1 - back) * (i + 1) / rows, y = foot + (head - foot) * (i + 1) / rows, yp = foot + (head - foot) * i / rows;
    k.use(S.plaster, '#b9b3a4'); k.quad([u0, yp, za], [u1, yp, za], [u1, y, za], [u0, y, za]);
    k.use(S.smooth, i % 2 ? '#c9c2b0' : '#5f7d68'); k.quad([u0, y, za], [u1, y, za], [u1, y, zb], [u0, y, zb]);
  }
  k.use(S.plaster, W); k.quad([u0, 0, v1], [u1, 0, v1], [u1, foot, v1], [u0, foot, v1]);
  for (const x of [u0, u1]) { k.tri([x, foot, v1], [x, head, back], [x, foot, back]); k.quad([x, 0, v1], [x, 0, back], [x, foot, back], [x, foot, v1]); }
  if (!k.lod) {
    k.use(S.smooth, '#8d877a'); for (let x = u0 + 12; x < u1 - 6; x += 20) k.quad([x, foot + 0.05, v1], [x + 1.4, foot + 0.05, v1], [x + 1.4, head + 0.08, back], [x, head + 0.08, back]);
    k.use(S.metal, '#e8e6de'); k.balustrade(u0, u1, foot, 1.05, v1);
  }
  // columns at the front and half way up, under a shallow pitched roof
  const n = Math.max(1, Math.round(L / (k.lod ? 40 : 6.4))), zm = (v1 + back) / 2;
  k.use(S.metal, '#e4e2d8');
  for (let i = 0; i <= n; i++) {
    if (k.lod) { k.quad([u0 + L * i / n, foot, v1 - 0.4], [u0 + L * i / n + 0.4, foot, v1 - 0.4], [u0 + L * i / n + 0.4, 11.6, v1 - 0.4], [u0 + L * i / n, 11.6, v1 - 0.4]); continue; }
    const x = u0 + 0.3 + (L - 0.6) * i / n;
    k.cyl(x, v1 - 0.4, foot, 11.6, 0.14, 4); k.cyl(x, zm, (foot + head) / 2, 13.3, 0.14, 4);
    if (!k.lod) for (const s of [-1, 1]) k.quad([x, 10.4, v1 - 0.4], [x + s * 1.3, 11.6, v1 - 0.4], [x + s * 1.3, 11.45, v1 - 0.4], [x, 10.2, v1 - 0.4]);
  }
  k.roof((u0 + u1) / 2, 11.6, (v0 + v1) / 2, L, v1 - v0, 3.4, 0.9, '#a2553c', W);
  k.use(S.smooth, T); k.box(u0 - 0.9, 11.15, v1 + 0.8, u1 + 0.9, 11.65, v1 + 0.95, true);
  if (!k.lod) for (let x = u0; x < u1 - 0.6; x += 1.2) k.tri([x, 11.15, v1 + 0.9], [x + 0.6, 10.65, v1 + 0.9], [x + 1.2, 11.15, v1 + 0.9]);
}
export function racestands(k) {                                               // runs measured from the two footprints
  k.at(0, 0, face(347), () => {
    stand(k, -104, -38, -13, 17); stand(k, -34, 50, -11, 16); stand(k, 54, 108, -9, 14);
    stand(k, -273, -212, -45, -25); stand(k, -208, -170, -45, -27);
    // the building behind the middle stand
    const b = rect(21, -38, 43, -12);
    if (k.lod) { k.use(S.punched, '#ded3b8'); k.walls(b, 0, 9.4); }
    else facade(k, b, { wall: '#ded3b8', trim: '#f1ece0', surf: S.plaster, bay: 4.2, floors: [{ h: 5, t: 'arch', point: 0, aw: 0.5 }, { h: 4.4, t: 'arch', point: 0, aw: 0.44 }], top: 'none' });
    k.at(32, -25, Math.PI / 2, () => k.roof(0, 9.4, 0, 26, 22, 4.6, 0.8, '#a2553c', null, S.tile, 0.8));
  });
}

/* ---------- Hiranandani Gardens: cream towers with arches, columns, pediments and domes ---------- */
function classical(k, fp, h, o) {
  const P = outward(fp), b = box2(P), W = o.wall, T = '#f1eadb', base = 9;
  if (k.lod) {
    k.use(S.punched, W); k.walls(P, 0, h); k.use(S.plaster, '#b3aa98'); k.cap(P, h);
    const r = Math.min(8, b.d * 0.24), c = centre(P); k.use(S.smooth, o.dome); k.lathe(c[0], c[1], [[r, h], [r, h + 6], [r * 0.7, h + 11], [0, h + 14]], 8);
    return;
  }
  k.use(S.ashlar, '#c8a98c'); k.walls(P, 0, base);
  k.use(S.punched, W); k.walls(P, base, h - 9);
  const band = (poly, y, ht, out, col = T) => { k.use(S.ashlar, col); const q = offset(poly, out); k.walls(q, y, y + ht); q.forEach((a, i) => { const j = (i + 1) % q.length; k.quad([a[0], y + ht, a[1]], [q[j][0], y + ht, q[j][1]], [poly[j][0], y + ht, poly[j][1]], [poly[i][0], y + ht, poly[i][1]]); }); };
  band(P, base, 0.9, 0.7); band(P, h - 9.6, 0.9, 0.9);
  if (!k.lod) for (let y = base + 21; y < h - 24; y += 21) band(P, y, 0.5, 0.4);
  // the top stage, set back behind its own row of columns, and the roof
  const top = offset(P, -1.3);
  k.use(S.punched, W); k.walls(top, h - 9, h); band(top, h, 0.8, 1.7); k.use(S.plaster, '#b3aa98'); k.cap(top, h + 0.8); k.cap(P, h - 8.7);
  const edges = P.map((a, i) => ({ a, b: P[(i + 1) % P.length], L: Math.hypot(P[(i + 1) % P.length][0] - a[0], P[(i + 1) % P.length][1] - a[1]) })).sort((p, q) => q.L - p.L);
  if (!k.lod) {
    // arched ground floors
    k.edges(P, (L) => { const n = Math.floor(L / 4.4); k.use(S.glass, '#39414a'); for (let i = 0; i < n; i++) k.archFill((i + 0.5) * L / n, 0.4, 2.4, 5.6, 0, 0.08); });
    // tall pilasters at the ends of the longest faces and a colonnade under the roof
    for (const e of edges.slice(0, 7)) k.edge(e.a, e.b, (L) => {
      k.use(S.smooth, T);
      for (const x of [0.6, L - 0.6]) { k.box(x - 0.4, base + 0.9, 0, x + 0.4, h - 9.6, 0.45, false); k.box(x - 0.6, h - 11, 0, x + 0.6, h - 9.6, 0.65, true); }
      const n = Math.max(1, Math.round(L / 3.8));
      for (let i = 0; i <= n; i++) k.cyl(0.5 + (L - 1) * i / n, -0.25, h - 8.7, h, 0.32, 4);
    });
  }
  // pediments on the four broadest faces
  for (const e of edges.slice(0, 4)) k.edge(e.a, e.b, (L) => { const w = Math.min(L, 11); k.use(S.plaster, W); k.gable(L / 2, h + 0.8, w, w * 0.26, 0.4, 0.5, k.lod ? null : T); if (!k.lod) { k.use(S.glass, '#39414a'); k.archFill(L / 2, h + 1, w * 0.18, h + 1.8, 0, 0.45); } });
  const c = centre(P), r = Math.min(8, b.d * 0.24), n = k.lod ? 8 : 16;
  // the middle of an L-shaped plan can sit near a wall: use the box's middle when it is inside
  const inside = P.reduce((v, a, i) => { const q = P[(i + 1) % P.length]; return (a[1] > b.z) !== (q[1] > b.z) && b.x < a[0] + (b.z - a[1]) / (q[1] - a[1]) * (q[0] - a[0]) ? !v : v; }, false);
  const [x, z] = inside ? [b.x, b.z] : c;
  k.use(S.plaster, W); k.lathe(x, z, [[r, h + 0.8], [r, h + 6.2], [r * 1.14, h + 6.5], [r * 1.14, h + 7.1], [r * 0.96, h + 7.1]], n, Math.PI / n, true);
  if (!k.lod) { k.use(S.smooth, T); for (let i = 0; i < 12; i++) { const a = i / 12 * TAU; k.cyl(x + Math.cos(a) * r * 1.06, z + Math.sin(a) * r * 1.06, h + 0.8, h + 6.3, 0.3, 4); } }
  k.use(S.smooth, o.dome); k.dome(x, z, h + 7.1, r * 0.96, r * 1.05, k.lod ? 8 : 20, 0.06);
  k.use(S.gilt, '#c9a24a'); k.finial(x, z, h + 6.8 + r * 1.05, r * 0.6);
}
export function powai(k, f) {
  for (const [key, h, wall, dome] of [['torino', 99, '#dcc7a6', '#77888c'], ['avalon', 96, '#e2d5bb', '#a8735c'], ['verona', 92, '#d9b9a0', '#77888c'],
    ['heights', 98, '#e2d5bb', '#77888c'], ['classic', 93, '#dcc7a6', '#a8735c'], ['gate', 90, '#d9b9a0', '#77888c']]) {
    if (f[key]) k.at(0, 0, 0, () => classical(k, f[key], h, { wall, dome }), f.lift?.[key] ?? 0);
  }
}

/* ---------- Elephanta: the long jetty, the walk ashore and the stone stairs lined with stalls ---------- */
export function elejetty(k, f) {
  const CON = '#a49e90';
  if (f.head) { k.use(S.plaster, CON); const p = outward(f.head.slice(0, -1)); k.walls(p, -2, 1.3); k.cap(p, 1.3); }
  const run = (pts, fn) => { let s = 0; for (let i = 0; i + 1 < pts.length; i++) { const a = pts[i], b = pts[i + 1], L = Math.hypot(b[0] - a[0], b[1] - a[1]); if (L < 0.3) continue; k.at(a[0], a[1], Math.atan2(b[0] - a[0], b[1] - a[1]), () => fn(a, b, L, i, s)); s += L; } };
  const walk = f.walk || [], far = k.lod ? 8 : 1;
  const thin = walk.filter((p, i) => i % far === 0 || i === walk.length - 1);
  run(thin, (a, b, L, i) => {
    const y = i > thin.length - 4 ? 0.35 : 1.2;
    k.use(S.plaster, CON); k.box(-2.4, -1.5, -0.3, 2.4, y, L + 0.3, false);
    if (k.lod) return;
    k.use(S.metal, '#5d6a70'); for (const x of [-2.25, 2.25]) { k.box(x - 0.04, y + 1, 0, x + 0.04, y + 1.08, L, true); k.box(x - 0.06, y, 0, x + 0.06, y + 1.05, 0.12, false); }
    if (i % 4 === 0) { k.box(-2.3, y, 0, -2.18, y + 5, 0.12, false); k.use(S.glow, '#ffdca0'); k.cube(-2.24, y + 5, 0.06, 0.45, 0.3, 0.45); }
  });
  // a plain waiting shed on the jetty head
  if (walk.length > 6) { const a = walk[1], b = walk[6]; k.at(a[0], a[1], Math.atan2(b[0] - a[0], b[1] - a[1]), () => { const L = Math.hypot(b[0] - a[0], b[1] - a[1]); k.use(S.metal, '#6d7478'); for (let z = 0; z <= L; z += L / (k.lod ? 1 : 6)) for (const x of [-2, 2]) k.cube(x, 1.2, z, 0.14, 2.9, 0.14); k.roof(0, 4.1, L / 2, 5, L, 0.9, 0.4, '#5f7f9a', null, S.metal); }); }
  const up = f.stairs || [];
  const coarse = up.filter((p, i) => i % (k.lod ? 8 : 1) === 0 || i === up.length - 1);
  run(coarse, (a, b, L, i, s) => {
    const y0 = a[2] + 0.3, y1 = b[2] + 0.3, rise = y1 - y0;
    k.use(S.basalt, '#8f877a');
    if (k.lod) { k.quad([-1.8, y0, 0], [-1.8, y1, L], [1.8, y1, L], [1.8, y0, 0]); return; }
    const n = Math.max(1, Math.round(L / (Math.abs(rise) > 0.25 ? 0.8 : L)));
    for (let j = 0; j < n; j++) {
      const za = L * j / n, zb = L * (j + 1) / n, y = y0 + rise * (j + 1) / n, low = y0 + rise * j / n - 0.6;
      k.quad([-1.8, y, za], [-1.8, y, zb + 0.05], [1.8, y, zb + 0.05], [1.8, y, za]); k.quad([1.8, low, za], [-1.8, low, za], [-1.8, y, za], [1.8, y, za]);
    }
    k.use(S.plaster, '#968d7c');
    for (const x of [-1.95, 1.95]) { k.quad([x, y0 - 1.4, 0], [x, y1 - 1.4, L], [x, y1 + 0.45, L], [x, y0 + 0.45, 0]); }
    // stalls under tarpaulin along both sides
    if (i % 2 === 0 && i > 1 && i < coarse.length * 0.8) for (const side of [-1, 1]) {
      if (hash(i * 7 + side) < 0.25) continue;
      const x = side * 3.6, y = Math.max(y0, y1) - 0.2;
      k.use(S.plaster, '#6f6254'); k.box(x - 1.2, y - 1.6, 0.4, x + 1.2, y + 0.9, 3.2, false);
      k.use(S.metal, '#565c60'); for (const px of [x - 1.3, x + 1.3]) for (const pz of [0.3, 3.3]) k.cube(px, y, pz, 0.08, 2.5, 0.08);
      k.use(S.smooth, ['#2f63a8', '#c4662f', '#2f63a8', '#4a8a6a'][(i + side + 4) % 4]);
      k.quad([x - side * 1.7, y + 2.35, 0], [x - side * 1.7, y + 2.35, 3.6], [x + side * 1.5, y + 2.9, 3.6], [x + side * 1.5, y + 2.9, 0]);
    }
  });
}

/* The main cave's north front: a pillared porch cut into black basalt, the hill carrying on over it. */
export function elecave(k, f) {
  const G = f.ground, ROCK = '#6f685e', STONE = '#8a8175';
  // ground above the porch floor at x, z of this frame (+z north, out of the hill); the bake samples rows south to north
  const ground = (x, z) => {
    if (!G) return 0;
    const u = Math.max(0, Math.min(7.999, (24 - x) / 6)), v = Math.max(0, Math.min(7.999, (13 - z) / 6)), i = u | 0, j = v | 0, a = u - i, b = v - j;
    return (G[j][i] * (1 - a) + G[j][i + 1] * a) * (1 - b) + (G[j + 1][i] * (1 - a) + G[j + 1][i + 1] * a) * b;
  };
  k.at(0, -5, Math.PI, () => {
    const HW = 9.5, H = 5.6, D = 5;
    // the forecourt on its retaining wall, with a few steps up from the path
    k.use(S.basalt, '#7b746a'); k.box(-13, -6, -0.2, 13, -0.02, 7, false);
    for (let i = 1; i <= 7; i++) k.box(-4, -6, 7, 4, -0.02 - i * 0.42, 7 + i * 0.6, false);
    k.use(S.plaster, '#8c8478'); k.quad([-HW, 0.02, 0], [HW, 0.02, 0], [HW, 0.02, -D], [-HW, 0.02, -D]);
    // inside: dark walls, a ceiling and a doorway deeper still
    k.use(S.smooth, '#231f1c'); k.quad([-HW, 0, -D], [HW, 0, -D], [HW, H, -D], [-HW, H, -D]); k.quad([HW, H, 0], [-HW, H, 0], [-HW, H, -D], [HW, H, -D]);
    for (const x of [-HW, HW]) k.quad([x, 0, 0], [x, 0, -D], [x, H, -D], [x, H, 0]);
    k.use(S.smooth, '#0e0c0b'); k.quad([-1.3, 0, -D + 0.05], [1.3, 0, -D + 0.05], [1.3, 3.6, -D + 0.05], [-1.3, 3.6, -D + 0.05]);
    // pillars: square below, a fluted round shaft, a ribbed cushion capital
    const pillar = (x, z) => {
      k.use(S.basalt, STONE); k.cube(x, 0, z, 1.35, 2.5, 1.35);
      if (k.lod) { k.cube(x, 2.5, z, 1, H - 2.5, 1); return; }
      k.lathe(x, z, [[0.66, 2.5], [0.56, 2.8], [0.5, 3.9], [0.6, 4.05], [0.5, 4.2]], 16, 0, true);
      k.lathe(x, z, [[0.5, 4.2], [0.8, 4.45], [0.86, 4.7], [0.72, 4.95], [0.48, 5.05], [0.48, 5.2]], 20);
      k.cube(x, 5.2, z, 1.45, H - 5.2, 1.45);
    };
    for (const x of [-3.2, 3.2]) { pillar(x, -0.7); pillar(x, -3.6); }
    for (const x of [-HW + 0.3, HW - 0.3]) pillar(x, -0.7);
    // the rock: a broken face round the opening, then its top running back into the slope
    const nx = k.lod ? 6 : 26, ny = k.lod ? 3 : 8, X = 22;
    const xs = Array.from({ length: nx + 1 }, (_, i) => -X + 2 * X * i / nx).filter((x) => Math.abs(Math.abs(x) - HW) > 1).concat([-HW, HW]).sort((a, b) => a - b);
    const crest = (x) => 12.5 - (Math.abs(x) / X) ** 2 * 9 + (hash(x * 3.1) - 0.5) * 1.4;
    const jit = (x, y) => (y === H || Math.abs(Math.abs(x) - HW) < 0.01 ? 0 : (hash(x * 1.7 + y * 4.3) - 0.5) * 0.8);
    const col = (x, low) => { const t = crest(x); return Array.from({ length: ny + 1 }, (_, j) => { const y = low + (t - low) * j / ny; return [x + (j && Math.abs(Math.abs(x) - HW) > 0.01 ? (hash(x + y) - 0.5) * 0.9 : 0), y, jit(x, y)]; }); };
    for (let i = 0; i + 1 < xs.length; i++) {
      const xa = xs[i], xb = xs[i + 1], mouth = xa >= -HW - 0.01 && xb <= HW + 0.01;
      const foot = (x) => (mouth ? H : Math.min(-0.5, ground(x, 0) - 1.5));         // by column, so neighbours meet
      const A = col(xa, foot(xa)), B = col(xb, foot(xb));
      for (let j = 0; j < ny; j++) { k.use(S.basalt, ['#6f685e', '#655f56', '#7a7266'][(i + j * 2 + (hash(i * 9 + j) * 3 | 0)) % 3]); k.quad(A[j], B[j], B[j + 1], A[j + 1]); }
      const back = (p, x) => [[x, p[1] * 0.45 + (ground(x, -9) + 2) * 0.55, -8], [x, ground(x, -18) - 0.6, -18]];
      const [a1, a2] = back(A[ny], xa), [b1, b2] = back(B[ny], xb);
      k.use(S.leaf, '#4c5c38'); k.quad(A[ny], B[ny], b1, a1); k.quad(a1, b1, b2, a2);
    }
    for (const x of [-X, X]) { k.use(S.basalt, ROCK); k.quad([x, -6, 0], [x, crest(x), 0], [x, ground(x, -8) + 1, -8], [x, -6, -8]); }
    // the lintel band over the pillars
    k.use(S.basalt, STONE); k.box(-HW - 0.6, H, -0.9, HW + 0.6, H + 0.9, 0.75, true); if (!k.lod) k.box(-HW - 1, H + 0.9, -0.5, HW + 1, H + 1.4, 1.15, true);
  });
}
