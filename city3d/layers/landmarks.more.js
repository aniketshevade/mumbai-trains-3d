/* The rest of old Bombay: civic buildings, Art Deco, the Nariman Point blocks. */
import { S, TAU, offset, centre, box2, outward } from './landmarks.kit.js';
import { face, facade, corners, turret, domeOn, rooftop, tower, wallQuad } from './landmarks.parts.js';
export * from './landmarks.far.js';
export * from './landmarks.west.js';

// Venetian Gothic offices: arcaded floors, a steep tiled roof, spired corners
function gothic(k, poly, o) {
  const floors = o.floors.map((h, i) => (i < o.floors.length - 1 ? { h, t: 'arcade', point: 0.34, aw: 0.72, depth: 2, door: !i, rail: i > 0 } : { h, t: 'arch', point: 0.34, aw: 0.34, n: 2 }));
  const top = facade(k, poly, { wall: o.wall, trim: o.trim, surf: S.ashlar, bay: 4, floors, top: 'merlon', quoins: o.trim });
  const inner = k.hip(poly, top - 0.2, o.inset ?? 5, 5, -0.6, false); k.use(S.tile, '#8d5443'); k.hip(poly, top - 0.2, o.inset ?? 5, 5, -0.6, false);
  k.use(S.plaster, '#8a7a68'); k.cap(inner, top + 4.8); k.cap(poly, top - 0.3);
  for (const [x, z] of corners(poly, 12)) turret(k, x, z, 1.5, 0, top + 2.5, { wall: o.wall, trim: o.trim, roofCol: o.cap ?? '#8d5443', roof: o.turret ?? 'cone', band: o.floors[0], rise: 5 });
  return top;
}
// a gabled frontispiece standing out from a wing
function frontispiece(k, x, z, bearing, w, top, o) {
  k.at(x, z, face(bearing), () => {
    k.use(S.ashlar, o.wall); k.box(-w / 2, 0, -3, w / 2, top + 1, 0.6, false);
    for (let y = 1; y < top - 3; y += 5.6) for (let j = 0; j < 3; j++) k.window((j - 1) * w / 3.4, y, w / 5.4, 4.2, 0.34, o.trim, '#323b43', 0.6, 0.4);
    k.use(S.ashlar, o.trim); k.cornice(-w / 2 - 0.3, w / 2 + 0.3, top, 0.8, 0.8, true, 0.6); k.use(S.ashlar, o.wall); k.gable(0, top + 1, w, w * 0.55, 0.6, 1.2, o.trim);
    k.use(S.glass, '#323b43'); k.archFill(0, top + 1.8, w * 0.2, top + 2.8, 0.34, 0.65);
    for (const s of [-1, 1]) turret(k, s * w / 2, 0.2, 1.3, 0, top + 5, { wall: o.wall, trim: o.trim, roofCol: o.cap, roof: 'cone', band: 5.6, rise: 6 });
  });
}

export function oldsec(k, f) {
  const o = { floors: [6, 6.4, 5.4], wall: '#b7a183', trim: '#dccaa2' };
  const t = gothic(k, f.main, o); if (f.back) gothic(k, f.back, { ...o, floors: [5, 5, 4], inset: 4 });
  frontispiece(k, -18, 0, 269, 13, t + 2, { wall: o.wall, trim: o.trim, cap: '#8d5443' });
}
export function pwd(k, f) { const t = gothic(k, f.main, { floors: [5.6, 6, 5], wall: '#ae987b', trim: '#d8c6a0' }); const b = box2(f.main); frontispiece(k, b.x - b.d / 2 + 4, b.z, 278, 11, t + 1, { wall: '#ae987b', trim: '#d8c6a0', cap: '#8d5443' }); }
export function cto(k, f) { gothic(k, f.main, { floors: [5.5, 5.5, 4.5], wall: '#c2ad8a', trim: '#e2d2ae', turret: 'dome', cap: '#c4b08c' }); }

/* CSMVS museum (George Wittet): basalt below, yellow stone above, a white dome picked out in blue; faces south-west */
export function museum(k, f) {
  const BAS = '#8b8478', YEL = '#c6a672', TRIM = '#e0d0a8';
  const floors = [{ h: 6, t: 'arch', point: 0.3, aw: 0.46, col: BAS, sill: 1.2 }, { h: 5.8, t: 'arcade', point: 0.3, aw: 0.72, depth: 2.2, rail: true, col: YEL }, { h: 3.6, t: 'arch', point: 0.3, aw: 0.34, col: YEL }];
  const top = facade(k, f.main, { wall: YEL, trim: TRIM, surf: S.ashlar, bay: 3.9, floors, top: 'merlon', quoins: TRIM });
  k.use(S.tile, '#99604a'); const inner = k.hip(f.main, top - 0.2, 4, 3, -0.4, false); k.hip(f.main, top - 0.2, 4, 3, -0.4, false); k.use(S.plaster, '#a3957c'); k.cap(inner, top + 2.8); k.cap(f.main, top - 0.3);
  for (const [x, z] of corners(f.main, 14)) turret(k, x, z, 1.5, 0, top + 2.4, { wall: YEL, trim: TRIM, roofCol: '#e8e4da', roof: 'chhatri', band: 6 });
  k.at(0, 0, face(219), () => {
    // the entrance: a tall pointed arch in a yellow frame, jharokha balconies, the dome behind
    k.use(S.ashlar, YEL); k.box(-10, 0, -13, 10, 19.5, 17, false);
    k.use(S.ashlar, TRIM); k.archivolt(0, 8, 7.5, 0.4, 17, 0.8, 0.6); k.archivolt(0, 9.6, 7.5, 0.4, 17, 0.4, 0.3); k.use(S.smooth, '#35281c'); k.archFill(0, 0, 8, 7.5, 0.4, 17.06);
    for (const x of [-7.4, 7.4]) { k.window(x, 2, 2.4, 6, 0.4, TRIM, '#323b43', 17, 0.4); k.use(S.ashlar, TRIM); k.box(x - 1.8, 10.6, 17, x + 1.8, 11.2, 18.6, true); k.window(x, 11.2, 2, 4, 0.3, TRIM, '#323b43', 17.9, 0.5); k.gable(x, 15.8, 4, 1.6, 18.4, 1.5, TRIM); }
    for (let j = -2; j <= 2; j++) k.window(j * 2, 15, 1.2, 2.6, 0.3, TRIM, '#323b43', 17, 0.3);
    k.use(S.ashlar, TRIM); k.cornice(-10.3, 10.3, 19.5, 0.9, 1.1, true, 17); k.merlons(-10, 10, 20.4, 0.5, 0.9, 17);
    for (const x of [-10.4, 10.4]) turret(k, x, 16.4, 1.6, 0, 24, { wall: YEL, trim: TRIM, roofCol: '#ece8de', roof: 'chhatri', band: 6 });
    k.use(S.ashlar, YEL); k.box(-10, 18, -10, 10, 24, 10, false);
    for (let i = 0; i < 4; i++) k.at(0, 0, i * Math.PI / 2, () => { for (let j = -2; j <= 2; j++) k.window(j * 3.6, 19.5, 1.8, 3.4, 0.4, TRIM, '#323b43', 10, 0.3); k.use(S.ashlar, TRIM); k.cornice(-10.4, 10.4, 24, 0.8, 0.8, true, 10); k.merlons(-10, 10, 24.8, 0.4, 0.8, 10); });
    for (const x of [-9.4, 9.4]) for (const z of [-9.4, 9.4]) turret(k, x, z, 1.3, 18, 28, { wall: YEL, trim: TRIM, roofCol: '#ece8de', roof: 'chhatri', band: 30, lancets: false });
    for (let i = 0; i < 8; i++) { const a = i * TAU / 8 + TAU / 16; k.chhatri(Math.cos(a) * 9, Math.sin(a) * 9, 24.6, 0.9, 1.6, YEL, '#e8e4da'); }
    domeOn(k, 0, 0, 24, 8.6, { wall: YEL, trim: TRIM, dome: '#dfe3e6', onion: true, rise: 13, drum: 4, ribs: '#5f7f9e', nribs: 24, sides: 16, finial: 4 });
  });
}

/* General Post Office (1913): dark basalt with yellow and white stone, and a great dome after the Gol Gumbaz */
export function gpo(k, f) {
  const BAS = '#877d70', YEL = '#c2a06c', TRIM = '#e3d8bc';
  const floors = [{ h: 6.4, t: 'arcade', point: 0.25, aw: 0.76, depth: 2.4, col: BAS, door: true }, { h: 6.4, t: 'arcade', point: 0.25, aw: 0.72, depth: 2.2, rail: true, col: YEL }, { h: 5.2, t: 'arch', point: 0.25, aw: 0.34, n: 2, col: BAS }];
  const top = facade(k, f.main, { wall: BAS, trim: TRIM, surf: S.ashlar, bay: 4.4, floors, top: 'merlon', quoins: YEL });
  k.use(S.plaster, '#a0937d'); k.cap(f.main, top); rooftop(k, f.main, top, 3, 6);
  for (const [x, z] of corners(f.main, 14)) turret(k, x, z, 2.2, 0, top + 4, { wall: BAS, trim: TRIM, roofCol: '#d9d0bc', roof: 'onion', band: 6.4 });
  k.at(-1, -3, face(196), () => {
    k.use(S.ashlar, BAS); k.box(-15, 0, -15, 15, top + 4, 17, false);
    for (let j = -2; j <= 2; j++) { k.window(j * 5.4, 1, 3.4, 7.5, 0.25, TRIM, '#323b43', 17, 0.6); k.window(j * 5.4, 10, 3, 6.5, 0.25, TRIM, '#323b43', 17, 0.5); k.window(j * 5.4, 18.4, 1.8, 3.2, 0.25, YEL, '#323b43', 17, 0.3); }
    k.use(S.ashlar, TRIM); for (const y of [9, 17.4, top + 4]) k.cornice(-15.3, 15.3, y, 0.8, 1, true, 17);
    for (const x of [-15, 15]) for (const z of [-15, 17]) turret(k, x, z, 2.6, 0, top + 10, { wall: YEL, trim: TRIM, roofCol: '#d9d0bc', roof: 'onion', band: 9 });
    domeOn(k, 0, 0, top + 4, 14.5, { wall: YEL, trim: TRIM, dome: '#cabd9f', surf: S.ashlar, drum: 8, rise: 17, point: 0.1, ribs: TRIM, nribs: 16, sides: 16, finial: 5 });
    for (let i = 0; i < 8; i++) { const a = i * TAU / 8; k.chhatri(Math.cos(a) * 15.6, Math.sin(a) * 15.6, top + 12.5, 1.4, 2.4, YEL, '#d9d0bc'); }
  });
}

/* Town Hall (1833): white neoclassical, a great flight of steps up to eight Doric columns, facing Horniman Circle */
export function townhall(k, f) {
  const W = '#e8e4d8', T = '#f2efe6';
  const top = facade(k, f.main, { wall: W, trim: T, surf: S.plaster, bay: 4.4, y0: 3.2, floors: [{ h: 6, t: 'rect', aw: 0.42, sill: 1 }, { h: 6.4, t: 'arch', point: 0, aw: 0.42, sill: 1 }], top: 'parapet', quoins: T });
  k.use(S.ashlar, '#b9b3a6'); k.walls(f.main, 0, 3.2);
  k.use(S.tile, '#a39b8d'); const inner = k.hip(f.main, top + 0.1, 8, 2.6, -0.8, false); k.hip(f.main, top + 0.1, 8, 2.6, -0.8, false); k.use(S.plaster, '#a7a298'); k.cap(inner, top + 2.7); k.cap(f.main, top);
  k.at(-18.5, -2.5, face(279), () => {
    k.use(S.ashlar, '#cdc7ba'); for (let i = 0; i < 16; i++) k.box(-16 - (16 - i) * 0.05, 0, -2, 16 + (16 - i) * 0.05, 3.2 - i * 0.2, 5.6 + i * 0.42, false);
    k.use(S.smooth, T);
    const col = (x, z) => { k.cube(x, 3.2, z, 2.1, 0.4, 2.1); k.lathe(x, z, [[0.92, 3.6], [0.9, 7], [0.74, 13.6]], 16); k.lathe(x, z, [[0.74, 13.6], [1.05, 14.1], [0, 14.1]], 16); k.cube(x, 14.1, z, 2.1, 0.4, 2.1); };
    for (let i = 0; i < 8; i++) col((i - 3.5) * 3.9, 4.4);
    k.box(-15.4, 14.5, -1, 15.4, 16.4, 5.5, true); k.use(S.ashlar, T); k.cornice(-15.6, 15.6, 16.4, 0.6, 0.9, true, 5.5);
    k.use(S.smooth, W); k.gable(0, 17, 31, 5.4, 5.5, 6, T);
    k.window(0, 4.2, 3, 6, -1, T, '#4a3626', 0.2, 0.3);
  });
}

/* Flora Fountain: Portland stone, basins, the goddess Flora on top */
export function flora(k) {
  k.use(S.basalt, '#8d857a'); k.lathe(0, 0, [[9, 0], [9, 0.6], [7.6, 0.6], [7.6, 0.3], [0, 0.3]], 16, 0, true);
  k.use(S.smooth, '#4f7380'); k.lathe(0, 0, [[7.5, 0.45], [0, 0.45]], 16, 0, true);
  k.use(S.ashlar, '#e6dfcd'); k.lathe(0, 0, [[3.4, 0.3], [3.4, 1.2], [2.4, 1.6], [2.2, 3.4], [2.9, 3.8], [2.9, 4.1], [1.5, 4.5], [1.2, 6], [2, 6.4], [2.1, 6.7], [0.8, 7], [0.55, 8.2], [1.05, 8.5], [0.4, 8.8], [0, 8.8]], 16);
  for (let i = 0; i < 4; i++) { const a = i * TAU / 4 + 0.78; k.lathe(Math.cos(a) * 3.3, Math.sin(a) * 3.3, [[0.55, 0.3], [0.5, 1.9], [1.5, 2.3], [1.55, 2.5], [0, 2.3]], 12); k.lathe(Math.cos(a) * 2.2, Math.sin(a) * 2.2, [[0.34, 3.8], [0.22, 4.9], [0.24, 5.2], [0, 5.5]], 8); }
  k.lathe(0, 0, [[0.45, 8.8], [0.34, 9.7], [0.2, 10.1], [0.24, 10.4], [0.18, 10.7], [0, 10.85]], 10);
}

/* Western Railway headquarters (Stevens): yellow stone, domed towers, facing Churchgate station */
export function churchgate(k, f) {
  const YEL = '#c9aa74', TRIM = '#e4d4ac', DOME = '#c2b59a', RED = '#a86a52';
  const top = facade(k, f.main, { wall: YEL, trim: TRIM, surf: S.ashlar, bay: 3.8, floors: [{ h: 5.6, t: 'arcade', point: 0.3, aw: 0.72, depth: 2, door: true }, { h: 5.6, t: 'arcade', point: 0, aw: 0.72, depth: 2, rail: true }, { h: 5.2, t: 'arcade', point: 0.3, aw: 0.68, depth: 1.8, rail: true, band: RED }, { h: 4, t: 'arch', point: 0.3, aw: 0.34, n: 2 }], top: 'merlon', quoins: TRIM });
  k.use(S.plaster, '#a3937a'); k.cap(f.main, top); rooftop(k, f.main, top, 5, 3);
  for (const [x, z] of corners(f.main, 11)) turret(k, x, z, 1.9, 0, top + 4, { wall: YEL, trim: TRIM, roofCol: DOME, roof: 'onion', band: 5.6 });
  domeOn(k, 0, -3, top, 9, { wall: YEL, trim: TRIM, dome: DOME, surf: S.ashlar, drum: 9, rise: 12, onion: true, ribs: TRIM, nribs: 16, finial: 4.5 });
  for (const x of [-11, 11]) for (const z of [-14, 8]) turret(k, x, z, 2.4, top - 2, top + 9, { wall: YEL, trim: TRIM, roofCol: DOME, roof: 'onion', band: 30 });
  k.at(27, -5, face(86), () => { k.use(S.ashlar, YEL); k.gable(0, top, 11, 7, 0.4, 1, TRIM); k.use(S.glass, '#323b43'); k.archFill(0, top + 1, 2.6, top + 2.6, 0.3, 0.45); });
}

// Art Deco: streamlined bands and a flat roof
function deco(k, poly, o) {
  const floors = o.floors.map((h, i) => ({ h, t: i ? 'rect' : 'arcade', aw: i ? 0.62 : 0.8, depth: 2, point: -0.45, sill: 1, wh: 0.55, cornice: i ? [0.3, 0.7] : [0.6, 1.3], band: o.band, trim: o.trim, col: i ? o.wall : o.base }));
  const top = facade(k, poly, { wall: o.wall, trim: o.trim, surf: S.plaster, bay: 3.6, floors, top: 'parapet' });
  k.use(S.plaster, '#a89e8c'); k.cap(poly, top); rooftop(k, offset(outward(poly), -3), top, 2, 4);
  return top;
}
export function eros(k, f) {
  const CREAM = '#ddd0b2', RED = '#b0563f';
  const top = deco(k, f.main, { floors: [6, 3.6, 3.6, 3.6, 3.6, 3.4], wall: CREAM, base: '#a8584a', trim: '#efe6cf', band: RED });
  // the stepped tower over the rounded corner that faces Churchgate station
  k.at(-1, -25, face(350), () => {
    let w = 13, y = 0; for (const h of [top + 4, 4, 3.5, 3]) { k.use(S.plaster, CREAM); k.box(-w / 2, y, -5, w / 2, y + h, 5 - (13 - w) * 0.25, false); k.use(S.smooth, RED); k.box(-w / 2 - 0.2, y + h - 0.3, -5.2, w / 2 + 0.2, y + h, 5.2 - (13 - w) * 0.25, true); y += h; w -= 3; }
    k.use(S.glass, '#3a4650'); for (const x of [-2, 0, 2]) wallQuad(k, x - 0.7, x + 0.7, 8, top + 2, 5.05);
    for (const x of [-3, -1, 1, 3]) { k.use(S.smooth, RED); k.box(x - 0.25, 6, 5, x + 0.25, top + 3.5, 6, true); }
    k.use(S.glow, '#d9483b'); k.box(-3.5, top + 0.2, 5.1, 3.5, top + 2.6, 5.5, true);
  });
}
export function regal(k, f) {
  const CREAM = '#e3d6b6';
  const top = deco(k, f.main, { floors: [5.5, 4.4, 4.4], wall: CREAM, base: '#b9a888', trim: '#f2ead4', band: '#a86048' });
  const b = box2(f.main);
  k.at(b.x, b.z, face(321), () => { const z = b.w / 2 - 1; k.use(S.plaster, CREAM); k.box(-7, 0, z - 4, 7, top + 3, z + 0.6, false); k.box(-4.5, top + 3, z - 3, 4.5, top + 5, z + 0.4, false); k.use(S.smooth, '#a86048'); for (const x of [-5, -3, 3, 5]) k.box(x - 0.2, 6, z + 0.6, x + 0.2, top + 2.6, z + 1.3, true); k.box(-7.6, 5.2, z, 7.6, 5.8, z + 3, true); k.use(S.glow, '#e2503f'); k.box(-2.2, top - 3, z + 0.65, 2.2, top + 1.5, z + 0.9, true); });
}

/* ---------- Nariman Point and Cuffe Parade ---------- */
export function airindia(k, f) {                                              // white, narrow windows in a regular screen
  tower(k, f.main, { h: 100, col: '#3b4a56', fins: '#eeeae0', finGap: 2.4, finW: 0.55, finOut: 0.55, slabs: '#e2ded3', slabOut: 0.5, slabH: 1.3, floor: 4, podium: 8, podiumCol: '#cfc9bb' });
  const b = box2(f.main); k.use(S.smooth, '#e6e2d8'); k.at(b.x, b.z, -b.dir, () => k.box(-b.w * 0.22, 101, -b.d * 0.22, b.w * 0.22, 106, b.d * 0.22, false));
}
export function express(k, f) { tower(k, f.main, { h: 103, col: '#53636d', fins: '#d9d2c2', finGap: 2.6, finW: 0.3, finOut: 0.8, slabs: '#b9b1a0', slabH: 0.7, slabOut: 0.3, floor: 3.9, podium: 9, podiumCol: '#bdb5a3' }); }
export function oberoi(k, f) {
  tower(k, f.oberoi, { h: 72, col: '#56707f', slabs: '#eae6da', slabH: 1.25, slabOut: 0.9, floor: 3.5, podium: 9, podiumCol: '#d8d2c4' });
  tower(k, f.trident, { h: 115, col: '#4f6675', slabs: '#e4dfd2', slabH: 1.1, slabOut: 0.6, floor: 3.3, fins: '#e8e3d6', finGap: 9, finW: 0.8, finOut: 1.1, podium: 9, podiumCol: '#d8d2c4' });
}
export function wtc(k, f) {
  const b = box2(f.main);
  tower(k, f.main, { h: 142, col: '#4b4438', fins: '#c3ab86', finGap: 3, finW: 0.5, finOut: 0.9, slabs: '#8f7c60', every: 4, slabH: 1.4, slabOut: 0.9, floor: 4.6, podium: 12, podiumCol: '#b9a585' });
  k.use(S.curtain, '#4b4438'); k.at(b.x, b.z, -b.dir, () => { k.box(-b.w * 0.3, 143, -b.d * 0.3, b.w * 0.3, 150, b.d * 0.3, false); k.use(S.smooth, '#b7b2a8'); k.cyl(0, 0, 150, 168, 0.25, 6, 0.1); });
}
export function ncpa(k, f) {
  for (const [key, h] of [['bhabha', 20], ['tata', 13]]) {
    const p = f[key]; if (!p) continue;
    facade(k, p, { wall: '#a8705a', trim: '#d9d0be', surf: S.ashlar, bay: 6, floors: [{ h: 6, t: 'arcade', point: -0.45, aw: 0.82, depth: 2.5, door: true }, { h: h - 6, t: 'rect', aw: 0.14, sill: 1.5, wh: 0.6 }], top: 'parapet' });
    k.use(S.plaster, '#b7b0a2'); k.cap(p, h);
    // stepped, fan-ribbed roofs over the halls
    const c = centre(p), inner = (d) => p.map(([x, z]) => [c[0] + (x - c[0]) * d, c[1] + (z - c[1]) * d]);
    k.use(S.smooth, '#d4ccbc'); k.prism(inner(0.72), h, h + 2.5); k.prism(inner(0.45), h + 2.5, h + 5);
    if (!k.lod) for (const [x, z] of p) { const dx = x - c[0], dz = z - c[1], l = Math.hypot(dx, dz); k.at(c[0], c[1], Math.atan2(dx, dz), () => k.box(-0.25, h, 0, 0.25, h + 0.9, l * 0.96, true)); }
  }
}
export function planetarium(k, f) {
  const c = centre(f.main);
  facade(k, f.main, { wall: '#d6cfc0', trim: '#ece7da', surf: S.plaster, bay: 5, floors: [{ h: 6.5, t: 'arcade', point: -0.45, aw: 0.7, depth: 2, door: true }], top: 'parapet' });
  k.use(S.plaster, '#bdb7a9'); k.cap(f.main, 6.5);
  k.use(S.smooth, '#dcd6c8'); k.cyl(c[0], c[1], 6.5, 12, 15, 32);
  if (!k.lod) for (let i = 0; i < 24; i++) k.at(c[0], c[1], i * TAU / 24, () => k.box(-0.35, 6.5, 14.8, 0.35, 13, 16.4, true));
  k.use(S.smooth, '#eeece4'); k.dome(c[0], c[1], 12, 14.6, 11.5, 40);
}
