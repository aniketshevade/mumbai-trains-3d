/* The showpieces of the south: Gateway, Taj, CSMT, BMC, the university and the High Court.
   Each model: (k, f) with f the footprint parts, local metres x east, z south. */
import { S, TAU, offset, centre } from './landmarks.kit.js';
import { RAD, face, facade, corners, turret, domeOn, rooftop, tower, wallQuad } from './landmarks.parts.js';

/* ---------- Gateway of India: yellow Kharodi basalt, faces the plaza (322) and the harbour (142) ---------- */
export function gateway(k) {
  const STONE = '#c9a46c', PALE = '#d9ba86', DEEP = '#a9854f';
  k.at(0, 0, face(322), () => {
    k.use(S.ashlar, '#9d9484'); k.box(-23, 0, -11.5, -5.3, 0.7, 11.5, false); k.box(5.3, 0, -11.5, 23, 0.7, 11.5, false);
    k.use(S.ashlar, STONE);
    // central block: the great arch runs right through it
    k.archWall(0, 0, 20.4, 18.4, 10.6, 12.6, 0.16, 9, 18, true);
    k.quad([-9.2, 0, 9], [-9.2, 0, -9], [-9.2, 20.4, -9], [-9.2, 20.4, 9]); k.quad([9.2, 0, -9], [9.2, 0, 9], [9.2, 20.4, 9], [9.2, 20.4, -9]);
    for (const side of [0, Math.PI]) k.at(0, 0, side, () => {
      k.use(S.ashlar, PALE);
      k.archivolt(0, 10.6, 12.6, 0.16, 9, 0.55, 0.5); k.archivolt(0, 11.7, 12.6, 0.16, 9, 0.35, 0.25); k.archivolt(0, 12.4, 12.6, 0.16, 9, 0.3, 0.12);
      // the rectangular frame round the arch, and roundels in the spandrels
      k.box(-7.5, 0, 8.95, -6.9, 20.4, 9.4, false); k.box(6.9, 0, 8.95, 7.5, 20.4, 9.4, false); k.box(-7.5, 19.9, 8.95, 7.5, 20.4, 9.4, true);
      if (!k.lod) for (const x of [-5.2, 5.2]) { k.archivolt(x, 1.1, 17.6, 0, 9.05, 0.28, 0.2); k.at(x, 9.05, 0, () => { k.use(S.ashlar, DEEP); k.archFill(0, 17.55, 1.1, 17.6, 0, 0.03); k.use(S.ashlar, PALE); }); }
      k.use(S.ashlar, PALE); k.cornice(-9.6, 9.6, 20.4, 1.1, 1.0, true, 9);
      // the attic: a row of little arches under the crowning cornice
      k.use(S.ashlar, STONE); wallQuad(k, -9.2, 9.2, 21.5, 24.6, 8.7);
      if (!k.lod) for (let i = -5; i <= 5; i++) k.window(i * 1.55, 21.9, 0.8, 1.9, 0.3, PALE, '#5a4a36', 8.7, 0.22);
      k.use(S.ashlar, PALE); k.cornice(-9.6, 9.6, 24.6, 0.8, 0.85, true, 8.8); k.merlons(-9.2, 9.2, 25.4, 0.45, 0.8, 8.8);
      // corbels carrying the deep cornice
      if (!k.lod) for (let x = -8.8; x <= 8.8; x += 0.75) k.box(x - 0.13, 19.7, 8.95, x + 0.13, 20.4, 9.7, true);
    });
    k.use(S.ashlar, STONE); wallQuad(k, -9.2, 9.2, 0, 0, 0); k.box(-9.2, 20.4, -8.7, 9.2, 25.2, 8.7, false);
    // jambs inside the passage carry their own string courses
    k.use(S.ashlar, PALE); for (const x of [-5.3, 5.3]) { k.box(x - 0.22, 12.2, -9, x + 0.22, 12.8, 9, true); k.box(x - 0.15, 0, -9, x + 0.15, 1.4, 9, false); }
    // the four turrets
    for (const x of [-9.3, 9.3]) for (const z of [-9, 9]) {
      turret(k, x, z, 1.55, 0, 26.4, { wall: STONE, trim: PALE, roofCol: PALE, roof: 'chhatri', band: 6.8, lancets: false });
    }
    // side halls with their arched windows and jali screens
    for (const s of [-1, 1]) {
      const x0 = s < 0 ? -20.6 : 9.2, x1 = s < 0 ? -9.2 : 20.6, cx = (x0 + x1) / 2, w = x1 - x0;
      for (const [turn, cz, at] of [[0, 0, 7.2], [Math.PI, 0, 7.2]]) k.at(0, cz, turn, () => {
        const c = turn ? -cx : cx;
        k.use(S.ashlar, STONE); k.archWall(c, 0, 15.6, w, 6.2, 9.4, 0.14, at, 0.9);
        k.use(S.ashlar, PALE); k.archivolt(c, 6.2, 9.4, 0.14, at, 0.4, 0.35); k.archivolt(c, 7, 9.4, 0.14, at, 0.25, 0.15);
        k.use(S.jali, '#c2a172'); k.archFill(c, 8.2, 6.2, 9.4, 0.14, at - 0.55);
        k.use(S.ashlar, PALE); k.box(c - 3.1, 7.5, at - 0.9, c + 3.1, 8.2, at + 0.2, true);
        k.use(S.ashlar, STONE); wallQuad(k, c - 3.1, c + 3.1, 0, 7.5, at - 0.85);
        k.use(S.smooth, '#4a3422'); k.archFill(c, 0.7, 2.6, 4.6, 0.2, at - 0.8); k.use(S.ashlar, PALE); k.archivolt(c, 2.6, 4.6, 0.2, at - 0.84, 0.35, 0.3);
        k.cornice(c - w / 2, c + w / 2 + 0.3, 15.6, 0.9, 0.9, true, at);
        k.use(S.ashlar, STONE); wallQuad(k, c - w / 2, c + w / 2, 16.5, 18.4, at - 0.15); k.use(S.ashlar, PALE); k.cornice(c - w / 2, c + w / 2 + 0.2, 18.4, 0.5, 0.5, false, at - 0.1); k.merlons(c - w / 2, c + w / 2, 18.9, 0.4, 0.7, at);
      });
      k.at(s * 20.6, 0, s * Math.PI / 2, () => {
        k.use(S.ashlar, STONE); k.archWall(0, 0, 15.6, 14.4, 4.6, 8.4, 0.14, 0, 0.8);
        k.use(S.jali, '#c2a172'); k.archFill(0, 6.6, 4.6, 8.4, 0.14, -0.55); k.use(S.glass, '#3d342a'); k.archFill(0, 0.7, 3.4, 4.6, 0.14, -0.5);
        k.use(S.ashlar, STONE); wallQuad(k, -2.3, 2.3, 4.6, 6.6, -0.75);
        k.use(S.ashlar, PALE); k.archivolt(0, 4.6, 8.4, 0.14, 0, 0.35, 0.3); k.cornice(-7.5, 7.5, 15.6, 0.9, 0.9, true);
        k.use(S.ashlar, STONE); wallQuad(k, -7.2, 7.2, 16.5, 18.4, -0.15); k.use(S.ashlar, PALE); k.cornice(-7.4, 7.4, 18.4, 0.5, 0.5); k.merlons(-7.2, 7.2, 18.9, 0.4, 0.7);
      });
      k.use(S.plaster, '#b59a6f'); k.box(x0, 18.2, -7.1, x1, 18.4, 7.1, false);
      domeOn(k, cx + s * 0.2, 0, 18.4, 4.6, { wall: STONE, trim: PALE, dome: '#b99865', surf: S.ashlar, drum: 1.6, rise: 4.2, ribs: PALE, lantern: false, finial: 1.8, sides: 12 });
    }
    domeOn(k, 0, 0, 25.2, 5.2, { wall: STONE, trim: PALE, dome: '#b99865', surf: S.ashlar, drum: 0.6, rise: 2.6, lantern: false, finial: 1.6, sides: 12 });
    // harbour steps
    k.use(S.basalt, '#77716a'); if (!k.lod) for (let i = 0; i < 5; i++) k.box(-9, 0, -11.6 - i * 0.7, 9, 0.6 - i * 0.12, -10.9 - i * 0.7, false);
  });
}

/* ---------- the Taj Mahal Palace (1903) and the tower beside it (1973) ---------- */
export function taj(k, f) {
  const STONE = '#c3b6a4', TRIM = '#e9e3d5', RED = '#9d4a37', PALE = '#d9cdb9';
  const floors = [{ h: 5.6, t: 'arcade', point: 0.0, aw: 0.72, depth: 2.2, col: '#b4a591', door: true },
    { h: 4.3, t: 'arch', point: 0, aw: 0.42, balcony: 2 }, { h: 4.3, t: 'arch', point: 0.35, aw: 0.42, balcony: 3 }, { h: 4.3, t: 'arch', point: 0, aw: 0.42, balcony: 2 }, { h: 4.3, t: 'rect', aw: 0.4, balcony: 3 },
    { h: 4.2, t: 'arcade', point: 0.3, aw: 0.76, depth: 1.5, rail: true }];
  const top = facade(k, f.palace, { wall: STONE, trim: TRIM, surf: S.ashlar, bay: 3.9, floors, top: 'balustrade', quoins: PALE });
  k.use(S.tile, RED); k.hip(f.palace, top + 0.1, 4.8, 4.6, -0.2, false); k.use(S.plaster, '#8f7d70'); k.cap(offset(f.palace.slice(), 0), top);
  k.use(S.plaster, '#8a6a5c'); k.cap(k.hip(f.palace, top + 0.1, 4.8, 4.6, -0.2, false), top + 4.7);
  // octagonal bay turrets with red caps at the outer corners
  for (const [x, z] of corners(f.palace, 14)) turret(k, x, z, 3.1, 0, top + 3.2, { wall: PALE, trim: TRIM, roofCol: RED, roof: 'dome', band: 4.3 });
  // the harbour front is the long side facing east-south-east: its centre carries the great dome
  const long = (() => {
    let best = null; const p = f.palace;
    for (let i = 0; i < p.length; i++) { const a = p[i], b = p[(i + 1) % p.length], l = Math.hypot(b[0] - a[0], b[1] - a[1]), m = [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2]; if (m[0] > 0 && (!best || l > best.l)) best = { l, m }; }
    return best;
  })();
  const br = 113 * RAD, nx = Math.sin(br), nz = -Math.cos(br), cx = long.m[0] - nx * 10.5, cz = long.m[1] - nz * 10.5;
  k.at(long.m[0], long.m[1], face(113), () => {
    // projecting centrepiece with a gable and two slim turrets
    k.use(S.ashlar, PALE); k.box(-9, 0, -3, 9, top + 1, 1.2, false);
    for (let y = 0, i = 0; y < top - 3; y += 4.4, i++) for (let j = -2; j <= 2; j++) k.window(j * 3.3, y + 1, i ? 1.7 : 2.2, 2.7, j % 2 ? 0 : 0.35, TRIM, '#35404a', 1.2, 0.35);
    k.use(S.ashlar, TRIM); for (const y of [5.6, 14.2, 22.8, top + 0.3]) k.cornice(-9.3, 9.3, y, 0.55, 0.65, y > top, 1.2);
    if (!k.lod) for (const y of [9.9, 18.5]) { k.use(S.ashlar, TRIM); k.box(-7.5, y, 1.1, 7.5, y + 0.25, 2.3, true); k.balustrade(-7.5, 7.5, y + 0.25, 1, 2.25); }
    k.use(S.ashlar, PALE); k.gable(0, top + 1, 12, 5.5, 1.2, 1.2, TRIM); k.use(S.glass, '#36414b'); k.archFill(0, top + 1.8, 2.4, top + 3, 0, 1.25);
    for (const x of [-9.4, 9.4]) turret(k, x, 0.2, 2.1, 0, top + 6, { wall: PALE, trim: TRIM, roofCol: RED, roof: 'onion', band: 8.6 });
  });
  // the great red dome
  k.use(S.ashlar, PALE); k.at(cx, cz, face(113), () => { k.box(-10.5, top, -10.5, 10.5, top + 6.5, 10.5, false); for (let i = 0; i < 4; i++) k.at(0, 0, i * Math.PI / 2, () => { for (let j = -2; j <= 2; j++) k.window(j * 3.6, top + 2, 1.8, 3.4, 0, TRIM, '#35404a', 10.5, 0.35); k.use(S.ashlar, TRIM); k.cornice(-10.9, 10.9, top + 6.5, 0.7, 0.7, true, 10.5); }); });
  for (const [dx, dz] of [[-1, -1], [-1, 1], [1, -1], [1, 1]]) k.at(cx, cz, face(113), () => turret(k, dx * 10, dz * 10, 1.7, top, top + 9.5, { wall: PALE, trim: TRIM, roofCol: RED, roof: 'onion', band: 20 }));
  domeOn(k, cx, cz, top + 6.5, 10, { wall: PALE, trim: TRIM, dome: '#a2452f', ribs: '#e3d9c6', drum: 6, rise: 14.5, point: 0.14, nribs: 16, finial: 4.5 });
  // the tower: white-buff, rows of arched windows, a crown of tall arches
  const t = f.tower, th = 70;
  const tf = [{ h: 6, t: 'arcade', point: 0.3, aw: 0.7, depth: 1.5, door: true }];
  for (let i = 0; i < 17; i++) tf.push({ h: 3.5, t: 'arch', point: i % 5 === 4 ? 0.35 : 0, aw: 0.5, sill: 0.8, wh: 0.68, cornice: i % 5 === 4 ? [0.3, 0.4] : 0 });
  tf.push({ h: 7, t: 'arch', point: 0.35, aw: 0.6, sill: 1.2, wh: 0.72 });
  const tt = facade(k, t, { wall: '#d8cfbd', trim: '#efeae0', surf: S.plaster, bay: 3.5, floors: tf, top: 'merlon', quoins: '#e6dfcf' });
  k.use(S.plaster, '#9c9486'); k.cap(t, tt); rooftop(k, t, tt, 7, 5);
}

/* ---------- Chhatrapati Shivaji Maharaj Terminus (F. W. Stevens, 1887) ---------- */
export function csmt(k, f) {
  const STONE = '#c0a179', TRIM = '#dccaa4', RED = '#a25f48', ROOF = '#83513f', DARK = '#8b7a66';
  const floors = [{ h: 6.6, t: 'arcade', point: 0.32, aw: 0.74, depth: 2.6, col: '#b39470', door: true },
    { h: 6.2, t: 'arcade', point: 0.34, aw: 0.72, depth: 2.2, rail: true, trim: TRIM },
    { h: 5.4, t: 'arch', point: 0.32, aw: 0.6, n: 2, sill: 0.9, wh: 0.72, piers: TRIM },
    { h: 2.4, t: 'arch', point: 0.3, aw: 0.34, n: 2, sill: 0.4, wh: 0.66, band: RED }];
  const ring = f.main;
  const top = facade(k, ring, { wall: STONE, trim: TRIM, surf: S.ashlar, bay: 4.1, floors, top: 'merlon', quoins: TRIM });
  // red string courses and the steep roofs behind the parapet
  if (!k.lod) k.edges(ring, (L) => { k.use(S.ashlar, RED); for (const y of [6.1, 12.3, 17.8]) k.box(0, y - 0.45, -0.05, L, y - 0.15, 0.2, false); });
  const roofIn = k.hip(ring, top - 0.2, 6.5, 7.2, -0.9, false); k.use(S.tile, ROOF); k.hip(ring, top - 0.2, 6.5, 7.2, -0.9, false);
  k.use(S.metal, '#77695f'); k.cap(roofIn, top + 7);
  k.use(S.plaster, DARK); k.cap(ring, top - 0.3);
  // turrets with spires at the corners
  for (const [x, z] of corners(ring, 9)) turret(k, x, z, 2.3, 0, top + 4.4, { wall: STONE, trim: TRIM, roofCol: '#7d5a48', roof: 'cone', band: 6.2, rise: 8 });
  // gabled wing ends on the west front, each with a great traceried window and a statue-like finial
  const gableEnd = (x, z, w, bearing) => k.at(x, z, face(bearing), () => {
    k.use(S.ashlar, STONE); k.box(-w / 2, 0, -2.5, w / 2, top + 1.2, 0.9, false);
    for (let y = 0, i = 0; i < 3; i++, y += [6.6, 6.2][i - 1] || 0) { const n = Math.max(2, Math.round(w / 4)); for (let j = 0; j < n; j++) k.window((j - (n - 1) / 2) * w / n, y + 1.1, w / n * 0.55, i ? 4.4 : 4.8, 0.34, TRIM, '#323b43', 0.9, 0.45); }
    k.use(S.ashlar, TRIM); for (const y of [6.6, 12.8, top]) k.cornice(-w / 2 - 0.3, w / 2 + 0.3, y, 0.6, 0.7, y === top, 0.9);
    k.use(S.ashlar, STONE); k.gable(0, top + 1.2, w, w * 0.56, 0.9, 1.4, TRIM);
    k.use(S.glass, '#3b4a58'); k.archFill(0, top + 2.2, w * 0.3, top + 3.6, 0.3, 0.95); k.use(S.ashlar, TRIM); k.archivolt(0, w * 0.3, top + 3.6, 0.3, 0.9, 0.5, 0.4);
    k.use(S.tile, ROOF); const y = top + 1.2, r = w * 0.52; k.quad([-w / 2, y, -0.5], [0, y + r, -0.5], [0, y + r, -9], [-w / 2, y, -9]); k.quad([0, y + r, -0.5], [w / 2, y, -0.5], [w / 2, y, -9], [0, y + r, -9]);
    k.use(S.ashlar, TRIM); k.pinnacle(0, 0.2, top + 1.2 + w * 0.56, 0.9, 3.6);
    for (const s of [-1, 1]) turret(k, s * (w / 2 + 0.2), 0.3, 1.5, 0, top + 6.5, { wall: STONE, trim: TRIM, roofCol: '#7d5a48', roof: 'cone', band: 6.2, rise: 6 });
  });
  gableEnd(-57.5, -35.5, 17, 265); gableEnd(-52, 32, 19, 264);
  gableEnd(44, 49, 14, 174); gableEnd(-15, -56.5, 14, 353);
  // central block at the back of the court: entrance porch, clock, gable, and the dome with "Progress" on top
  k.at(-1, -9, face(266), () => {
    k.use(S.ashlar, STONE); k.box(-9, 0, -5, 9, 28.5, 2.4, false);
    k.use(S.ashlar, TRIM); k.archivolt(0, 6, 5.4, 0.34, 2.4, 0.7, 0.55); k.archivolt(0, 7.4, 5.4, 0.34, 2.4, 0.4, 0.28);
    k.use(S.smooth, '#3b2c20'); k.archFill(0, 0, 6, 5.4, 0.34, 2.46);
    for (const x of [-6.6, 6.6]) k.window(x, 1.2, 2.2, 6, 0.34, TRIM, '#323b43', 2.4, 0.4);
    for (let j = -2; j <= 2; j++) { k.window(j * 3.4, 12, 2, 6, 0.34, TRIM, '#323b43', 2.4, 0.45); k.window(j * 3.4, 20, 1.6, 4, 0.3, TRIM, '#323b43', 2.4, 0.4); }
    k.use(S.ashlar, TRIM); for (const y of [10.8, 19, 25]) k.cornice(-9.3, 9.3, y, 0.6, 0.75, true, 2.4);
    k.use(S.ashlar, STONE); k.gable(0, 28.5, 15, 8.5, 2.4, 1.4, TRIM);
    k.use(S.glow, '#f3ecd6'); k.lathe(0, 0, [[0, 0]], 3); k.at(0, 2.5, 0, () => { k.archFill(0, 31.1, 3.4, 31.1, 0, 0.02); });
    k.at(0, 2.5, 0, () => { const c = k.curve(0, 3.4, 31.1, 0, 12); for (let i = 0; i + 1 < c.length; i++) k.tri([0, 31.1, 0.02], [c[i][0], 62.2 - c[i][1], 0.02], [c[i + 1][0], 62.2 - c[i + 1][1], 0.02]); k.use(S.smooth, '#2a2a28'); k.box(-0.07, 31.1, 0.04, 0.07, 32.4, 0.08); k.box(0, 31.03, 0.04, 0.9, 31.17, 0.08); });
    for (const s of [-1, 1]) turret(k, s * 9.2, 1.6, 2, 0, 33, { wall: STONE, trim: TRIM, roofCol: '#7d5a48', roof: 'cone', band: 6.2, rise: 8.5 });
  });
  // the dome on its octagonal tower, with the drum's tall windows and flying ribs
  const dx = 13, dz = -8;
  k.use(S.ashlar, STONE); k.lathe(dx, dz, [[12.2, top], [12.2, 30.5]], 8, Math.PI / 8);
  k.use(S.ashlar, TRIM); k.lathe(dx, dz, [[12.2, 29.6], [13.4, 30.4], [13.4, 31.4], [0, 31.4]], 8, Math.PI / 8);
  for (let i = 0; i < 8; i++) {
    const a = i * TAU / 8;
    k.at(dx, dz, Math.PI / 2 - a, () => { for (const x of [-2.1, 2.1]) k.window(x, 23.5, 2.4, 5.4, 0.34, TRIM, '#3b4a58', 11.28, 0.4); k.use(S.ashlar, STONE); k.gable(0, 31.4, 7.6, 3.6, 11.6, 0.7, TRIM); });
    const b = a + TAU / 16; turret(k, dx + Math.cos(b) * 12.4, dz + Math.sin(b) * 12.4, 1.05, 22, 35.5, { wall: STONE, trim: TRIM, roofCol: TRIM, roof: 'cone', band: 30, rise: 4.6, lancets: false, roofSurf: S.ashlar });
  }
  const tip = domeOn(k, dx, dz, 31.4, 9.6, { wall: STONE, trim: TRIM, dome: '#b9a888', surf: S.ashlar, drum: 7, rise: 13.5, point: 0.1, ribs: TRIM, nribs: 16, sides: 8, finial: 1.2 });
  // the figure of Progress, torch raised
  k.use(S.smooth, '#c9bda6'); k.lathe(dx, dz, [[1.1, tip - 1.2], [0.75, tip + 0.6], [0.5, tip + 1.8], [0.62, tip + 2.5], [0.25, tip + 2.9], [0.34, tip + 3.2], [0.28, tip + 3.5], [0, tip + 3.7]], 8);
  k.cube(dx - 0.55, tip + 1.9, dz, 0.24, 2.2, 0.24); k.use(S.gilt, '#e0b64a'); k.cube(dx - 0.55, tip + 4.1, dz, 0.45, 0.55, 0.45);
  // smaller crowning turrets and roof lanterns along the arms
  for (const [x, z] of [[-28, -40], [12, -42], [-28, 32], [20, 32], [36, 12]]) { turret(k, x, z, 2, top + 3, top + 10, { wall: STONE, trim: TRIM, roofCol: '#8d6a52', roof: 'cone', band: 30, rise: 6 }); }
  // the train sheds to the north: long pitched roofs on iron columns, open below so the trains show
  for (const key of ['shed1', 'shed2', 'shed3']) {
    const p = f[key]; if (!p) continue;
    const e = []; for (let i = 0; i < p.length; i++) e.push([p[i], p[(i + 1) % p.length]]);
    e.sort((a, b) => Math.hypot(b[0][0] - b[1][0], b[0][1] - b[1][1]) - Math.hypot(a[0][0] - a[1][0], a[0][1] - a[1][1]));
    const [a, b] = e[0], c = centre(p), len = Math.hypot(b[0] - a[0], b[1] - a[1]), wid = Math.hypot(e[2][0][0] - e[2][1][0], e[2][0][1] - e[2][1][1]);
    k.at(c[0], c[1], Math.atan2(-(b[1] - a[1]), b[0] - a[0]), () => {
      const spans = Math.max(1, Math.round(wid / 17)), sw = wid / spans;
      for (let s = 0; s < spans; s++) {
        const z = (s - (spans - 1) / 2) * sw;
        k.roof(0, 8.6, z, len, sw, 4.2, 0.15, '#a4655a', null, S.metal);
        k.use(S.glass, '#8fa7b3'); if (!k.lod) k.box(-len / 2 + 3, 12.4, z - 1.3, len / 2 - 3, 13.3, z + 1.3, false);
      }
      if (!k.lod) { k.use(S.metal, '#57636b'); for (let s = 0; s <= spans; s++) { const z = (s - spans / 2) * sw; k.box(-len / 2, 8.2, z - 0.16, len / 2, 8.65, z + 0.16, true); for (let x = -len / 2 + 2; x < len / 2; x += 14) k.box(x - 0.16, 0, z - 0.16, x + 0.16, 8.4, z + 0.16, false); } }
      for (const x of [-len / 2, len / 2]) { k.use(S.metal, '#8a5a50'); for (let s = 0; s < spans; s++) { const z = (s - (spans - 1) / 2) * sw; k.tri([x, 8.6, z - sw / 2], [x, 12.8, z], [x, 8.6, z + sw / 2]); } }
    });
  }
}

/* ---------- Municipal Corporation headquarters (Stevens again, 1893): the prow points south to the junction ---------- */
export function bmc(k, f) {
  const STONE = '#bd9d74', TRIM = '#dbc7a0', RED = '#9a5a45', DOME = '#c4b08c';
  const floors = [{ h: 6, t: 'arcade', point: 0.34, aw: 0.72, depth: 2.2, col: '#a98c6a', door: true }, { h: 5.6, t: 'arcade', point: 0.4, aw: 0.72, depth: 2, rail: true },
    { h: 5.4, t: 'arcade', point: 0.4, aw: 0.66, depth: 1.6, rail: true }, { h: 4, t: 'arch', point: 0.4, aw: 0.34, n: 2, piers: TRIM }];
  const top = facade(k, f.main, { wall: STONE, trim: TRIM, surf: S.ashlar, bay: 3.9, floors, top: 'merlon', quoins: TRIM });
  if (!k.lod) k.edges(f.main, (L) => { k.use(S.ashlar, RED); for (const y of [6, 11.6, 17]) k.box(0, y - 0.6, -0.05, L, y - 0.3, 0.2, false); });
  const inner = k.hip(f.main, top - 0.2, 5, 5.6, -0.8, false); k.use(S.tile, '#8a5846'); k.hip(f.main, top - 0.2, 5, 5.6, -0.8, false); k.use(S.plaster, '#8b7a66'); k.cap(inner, top + 5.4); k.cap(f.main, top - 0.3);
  for (const [x, z] of corners(f.main, 9)) turret(k, x, z, 2, 0, top + 3.5, { wall: STONE, trim: TRIM, roofCol: DOME, roof: 'onion', band: 5.6 });
  // the great central tower above the entrance, with the onion-ringed dome
  const tx = 17, tz = 24;
  k.at(tx, tz, face(196), () => {
    k.use(S.ashlar, STONE); k.box(-8.5, 0, -8.5, 8.5, 41, 8.5, false);
    for (let i = 0; i < 4; i++) k.at(0, 0, i * Math.PI / 2, () => {
      for (const x of [-3.4, 3.4]) { k.window(x, 24.5, 2.8, 8, 0.4, TRIM, '#39444e', 8.5, 0.55); k.window(x, 34, 2, 4.6, 0.4, TRIM, '#39444e', 8.5, 0.4); }
      k.use(S.ashlar, TRIM); for (const y of [23, 33, 40.2]) k.cornice(-8.9, 8.9, y, 0.8, 0.9, true, 8.5);
      k.use(S.ashlar, STONE); k.gable(0, 41, 10, 6.5, 8.6, 0.8, TRIM); k.use(S.glass, '#39444e'); k.archFill(0, 42, 2.4, 43.6, 0.4, 8.65);
    });
    // the front porch with its great arch and winged figure above
    k.use(S.ashlar, STONE); k.gable(0, 24, 13, 9, 9.2, 1, TRIM); k.use(S.ashlar, TRIM); k.archivolt(0, 7, 5, 0.35, 8.5, 0.7, 0.6); k.use(S.smooth, '#32261d'); k.archFill(0, 0, 7, 5, 0.35, 8.56);
    k.use(S.smooth, '#d7ccb4'); k.lathe(0, 9.2, [[0.8, 33], [0.5, 34.6], [0.3, 35.6], [0.36, 36.2], [0, 36.6]], 8); k.cube(0, 34.4, 9.2, 3, 0.25, 0.2);
  });
  for (const [x, z] of [[-1, -1], [-1, 1], [1, -1], [1, 1]]) k.at(tx, tz, face(196), () => turret(k, x * 8.6, z * 8.6, 2.1, 0, 47, { wall: STONE, trim: TRIM, roofCol: DOME, roof: 'onion', band: 8 }));
  for (let i = 0; i < 8; i++) { const a = i * TAU / 8 + TAU / 16; turret(k, tx + Math.cos(a) * 7.8, tz + Math.sin(a) * 7.8, 0.9, 41, 52.5, { wall: STONE, trim: TRIM, roofCol: DOME, roof: 'onion', band: 30, lancets: false }); }
  domeOn(k, tx, tz, 41, 7.4, { wall: STONE, trim: TRIM, dome: DOME, surf: S.ashlar, drum: 12, rise: 14, onion: true, ribs: TRIM, nribs: 16, sides: 12, finial: 7 });
}

/* ---------- Rajabai Clock Tower, the university library and Convocation Hall (G. G. Scott, 1878) ---------- */
export function rajabai(k, f) {
  const STONE = '#c6a574', TRIM = '#e0cda2', ROOF = '#8a5644', DARK = '#7a6a58';
  // the tower, its porch, shaft, clock stage, octagon and crown: 85 m
  const stage = (w, y0, y1) => {
    k.use(S.ashlar, STONE); k.box(-w / 2, y0, -w / 2, w / 2, y1, w / 2, false);
    k.use(S.ashlar, TRIM); for (let i = 0; i < 4; i++) k.at(0, 0, i * Math.PI / 2, () => k.cornice(-w / 2 - 0.3, w / 2 + 0.3, y1 - 0.7, 0.7, 0.7, true, w / 2));
  };
  const buttress = (w, y0, y1, s) => { for (const [x, z] of [[-1, -1], [-1, 1], [1, -1], [1, 1]]) { k.use(S.ashlar, STONE); k.cube(x * w / 2, y0, z * w / 2, s, y1 - y0, s); k.use(S.ashlar, TRIM); k.cube(x * w / 2, y1, z * w / 2, s * 1.25, 0.4, s * 1.25); k.pinnacle(x * w / 2, z * w / 2, y1 + 0.4, s * 0.7, s * 3); } };
  k.at(0, 0, face(269), () => {
    k.use(S.ashlar, STONE);
    for (let i = 0; i < 4; i++) k.at(0, 0, i * Math.PI / 2, () => { k.use(S.ashlar, STONE); k.archWall(0, 0, 11, 10.4, 5.2, 5.4, 0.4, 5.2, 0.9); k.use(S.ashlar, TRIM); k.archivolt(0, 5.2, 5.4, 0.4, 5.2, 0.5, 0.45); k.archivolt(0, 6.4, 5.4, 0.4, 5.2, 0.3, 0.2); k.gable(0, 11, 8, 4.2, 5.5, 0.5, TRIM); k.use(S.smooth, '#3a2a1d'); k.archFill(0, 0, 5.2, 5.4, 0.4, 4.4); });
    stage(10.4, 11, 25); stage(10, 25, 39); buttress(10.6, 0, 37, 1.5);
    for (let i = 0; i < 4; i++) k.at(0, 0, i * Math.PI / 2, () => {
      for (const x of [-1.9, 1.9]) { k.window(x, 14.5, 2.2, 8, 0.45, TRIM, '#35414b', 5.2, 0.45); k.window(x, 27.5, 2, 8.6, 0.45, TRIM, '#35414b', 5, 0.45); }
    });
    // the clock stage with a face on each side under a steep gable
    stage(9.4, 39, 50); buttress(9.8, 37, 50, 1.25);
    for (let i = 0; i < 4; i++) k.at(0, 0, i * Math.PI / 2, () => {
      k.use(S.ashlar, TRIM); k.box(-3, 40.6, 4.6, 3, 46.8, 4.95, true);
      const ring = (r, z, s, c) => { k.use(s, c); for (let j = 0; j < 20; j++) { const a = j / 20 * TAU, b = (j + 1) / 20 * TAU; k.tri([0, 43.7, z], [Math.cos(a) * r, 43.7 + Math.sin(a) * r, z], [Math.cos(b) * r, 43.7 + Math.sin(b) * r, z]); } };
      ring(2.6, 4.99, S.smooth, '#7b5f3a'); ring(2.25, 5.01, S.glow, '#f4eedc');
      k.use(S.smooth, '#26241f'); k.box(-0.09, 43.7, 5.02, 0.09, 45.4, 5.06); k.box(0, 43.62, 5.02, 1.3, 43.8, 5.06);
      for (let j = 0; j < 12; j++) { const a = j / 12 * TAU; k.cube(Math.cos(a) * 1.9, 43.55 + Math.sin(a) * 1.9, 5.03, 0.16, 0.3, 0.04); }
      k.use(S.ashlar, STONE); k.gable(0, 49.6, 7.6, 6.4, 4.8, 0.45, TRIM); k.use(S.glass, '#35414b'); k.archFill(0, 50.6, 1.6, 52, 0.4, 4.85);
    });
    // the octagonal lantern with tall openings, then the crown
    k.use(S.ashlar, STONE); k.lathe(0, 0, [[4.1, 50], [4.1, 66], [0, 66]], 8, Math.PI / 8);
    for (let i = 0; i < 8; i++) { const a = i * TAU / 8;
      k.at(0, 0, Math.PI / 2 - a, () => { k.window(0, 55, 1.7, 8.4, 0.45, TRIM, '#2b333b', 3.77, 0.4); k.use(S.ashlar, STONE); k.gable(0, 66, 3.1, 4, 3.9, 0.3, TRIM); });
      const b = a + TAU / 16; k.use(S.ashlar, STONE); k.cyl(Math.cos(b) * 4.2, Math.sin(b) * 4.2, 50, 67, 0.45, 6); k.cone(Math.cos(b) * 4.2, Math.sin(b) * 4.2, 67, 0.62, 4, 6);
    }
    k.use(S.ashlar, TRIM); k.lathe(0, 0, [[4.1, 65], [4.8, 65.8], [4.8, 66.5], [0, 66.5]], 8, Math.PI / 8);
    k.use(S.ashlar, STONE); k.lathe(0, 0, [[3.2, 66.5], [3.2, 70], [0, 70]], 8, Math.PI / 8);
    k.use(S.ashlar, '#b9a179'); k.lathe(0, 0, [[3.3, 70], [2.5, 73], [1.45, 77], [0.55, 81], [0.3, 82.6], [0, 82.6]], 8, Math.PI / 8);
    for (let i = 0; i < 8; i++) { const a = i * TAU / 8 + TAU / 16; k.use(S.ashlar, TRIM); k.cone(Math.cos(a) * 3.3, Math.sin(a) * 3.3, 70, 0.45, 3.4, 4); }
    k.use(S.gilt, '#c9a24a'); k.finial(0, 0, 82.2, 3);
  });
  // library: two storeys of Venetian arcades, steep roof, pinnacles
  const uni = { wall: STONE, trim: TRIM, surf: S.ashlar, bay: 3.8, top: 'merlon', quoins: TRIM, floors: [{ h: 6.5, t: 'arcade', point: 0.3, aw: 0.76, depth: 2.4, door: true }, { h: 7.5, t: 'arcade', point: 0.38, aw: 0.72, depth: 2.2, rail: true }] };
  const lt = facade(k, f.library, uni), li = k.hip(f.library, lt - 0.2, 6, 6.5, -0.7, false); k.use(S.tile, ROOF); k.hip(f.library, lt - 0.2, 6, 6.5, -0.7, false); k.use(S.plaster, DARK); k.cap(li, lt + 6.3); k.cap(f.library, lt - 0.3);
  for (const [x, z] of corners(f.library, 7)) turret(k, x, z, 1.3, 0, lt + 3, { wall: STONE, trim: TRIM, roofCol: '#b39a70', roof: 'cone', band: 6.5, rise: 5, roofSurf: S.ashlar });
  // Convocation Hall: one tall nave, buttresses, a rose window in the north gable, apse to the south
  const ht = facade(k, f.hall, { wall: STONE, trim: TRIM, surf: S.ashlar, bay: 4.6, top: 'none', floors: [{ h: 5, t: 'arch', point: 0.35, aw: 0.34, n: 2 }, { h: 9, t: 'arch', point: 0.42, aw: 0.56, sill: 0.8, wh: 0.82 }] });
  if (!k.lod) k.edges(f.hall, (L) => { const n = Math.max(1, Math.round(L / 4.6)); for (let i = 0; i <= n; i++) { k.use(S.ashlar, STONE); k.box(i * L / n - 0.45, 0, -0.1, i * L / n + 0.45, 10, 1.1, false); k.box(i * L / n - 0.4, 10, -0.1, i * L / n + 0.4, ht, 0.6, false); k.use(S.ashlar, TRIM); k.pinnacle(i * L / n, 0.2, ht, 0.55, 2.8); } });
  k.at(18, 82, -Math.PI / 2 + Math.atan(1 / 36), () => k.roof(0, ht, 0, 35, 22, 9, 0.3, ROOF, STONE));
  k.at(18, 64.2, face(359), () => {
    k.use(S.ashlar, STONE); k.gable(0, ht, 22, 10.4, 0.4, 0.8, TRIM);
    k.use(S.glass, '#4a5663'); k.archFill(0, ht + 2.4, 5.6, ht + 2.4, 0, 0.5); const c = k.curve(0, 5.6, ht + 2.4, 0, 12); for (let i = 0; i + 1 < c.length; i++) k.tri([0, ht + 2.4, 0.5], [c[i][0], 2 * ht + 4.8 - c[i][1], 0.5], [c[i + 1][0], 2 * ht + 4.8 - c[i + 1][1], 0.5]);
    k.use(S.ashlar, TRIM); k.archivolt(0, 5.6, ht + 2.4, 0, 0.45, 0.5, 0.35); if (!k.lod) for (let j = 0; j < 8; j++) { const a = j / 8 * Math.PI; const x = Math.cos(a) * 2.8, y = Math.sin(a) * 2.8; k.quad([x - 0.06, ht + 2.4 + y, 0.56], [x + 0.06, ht + 2.4 + y, 0.56], [-x + 0.06, ht + 2.4 - y, 0.56], [-x - 0.06, ht + 2.4 - y, 0.56]); }
    for (const s of [-11, 11]) turret(k, s, 0, 1.6, 0, ht + 6, { wall: STONE, trim: TRIM, roofCol: '#b39a70', roof: 'cone', band: 7, rise: 7, roofSurf: S.ashlar });
  });
}

/* ---------- Bombay High Court (1878): dark basalt, two spired octagons beside the gabled centre, facing the Oval ---------- */
export function highcourt(k, f) {
  const STONE = '#8e8578', TRIM = '#cbbb98', ROOF = '#8f4f3c';
  const floors = [{ h: 5.6, t: 'arcade', point: 0.0, aw: 0.74, depth: 2.4, door: true }, { h: 5.6, t: 'arcade', point: 0.3, aw: 0.72, depth: 2.2, rail: true },
    { h: 5.4, t: 'arcade', point: 0.3, aw: 0.68, depth: 2, rail: true }, { h: 4.6, t: 'arch', point: 0.3, aw: 0.3, n: 2 }];
  const top = facade(k, f.main, { wall: STONE, trim: TRIM, surf: S.basalt, bay: 4.2, floors, top: 'parapet', quoins: TRIM });
  const inner = k.hip(f.main, top, 4.2, 5, -0.5, false); k.use(S.tile, ROOF); k.hip(f.main, top, 4.2, 5, -0.5, false); k.use(S.plaster, '#8a6f62'); k.cap(inner, top + 4.8); k.cap(f.main, top - 0.3);
  for (const [x, z] of corners(f.main, 16)) turret(k, x, z, 1.9, 0, top + 3, { wall: STONE, trim: TRIM, roofCol: ROOF, roof: 'cone', band: 5.6, rise: 5.5 });
  // centre of the west front
  k.at(-30, -3, face(278), () => {
    k.use(S.basalt, STONE); k.box(-8, 0, -6, 8, 30, 3, false);
    for (let y = 1, i = 0; i < 4; i++, y += 6) for (let j = -1; j <= 1; j++) k.window(j * 4.4, y, 2.6, 4.6, 0.3, TRIM, '#333d46', 3, 0.45);
    k.use(S.ashlar, TRIM); for (const y of [6, 12, 18, 29.4]) k.cornice(-8.3, 8.3, y, 0.6, 0.7, y > 25, 3);
    k.use(S.basalt, STONE); k.gable(0, 30, 15, 11, 3, 1.4, TRIM); k.use(S.glass, '#333d46'); k.archFill(0, 31.5, 3.4, 33.6, 0.3, 3.05);
    k.use(S.tile, ROOF); k.quad([-7.5, 30, 1.6], [0, 41, 1.6], [0, 41, -10], [-7.5, 30, -10]); k.quad([0, 41, 1.6], [7.5, 30, 1.6], [7.5, 30, -10], [0, 41, -10]);
    for (const s of [-1, 1]) {
      turret(k, s * 11, 1.5, 3.7, 0, 39, { wall: STONE, trim: TRIM, roofCol: '#77625a', roof: 'cone', band: 6, rise: 13, roofSurf: S.ashlar });
      k.use(S.smooth, '#cfc4ad'); k.lathe(s * 11, 1.5, [[0.45, 52], [0.3, 53.6], [0.22, 54.4], [0, 54.8]], 6);
    }
  });
}
