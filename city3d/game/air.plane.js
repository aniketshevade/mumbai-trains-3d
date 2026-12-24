/* The propeller plane: a small high-winged twin of our own shape. Front +x, right +z, wheels on y = 0. */
import { builder, loft, lettering, paint, glazing, discMaterial, discs, mesh } from './air.kit.js';

const WHITE = '#d8d5cc', BAND = '#14707c', DARK = '#26282b', METAL = '#8c9096', SEAT = '#3a3f47', TRIM = '#1d1f22';
export const SEATPOS = { x: 2.3, y: 1.48, z: .36, pose: 'car', show: true };
export const EYE = [2.42, 2.16, .36];
const HUBS = [[1.95, 2.58, -2.55], [1.95, 2.58, 2.55]], PR = 1.02;

export function planeModel(T, ctx) {
  const uL = { value: new T.Vector4() }, uSpin = { value: new T.Vector3(0, 0, 4) };
  const body = builder(T), glass = builder(T);
  const ctl = [[-6.1, 2.25, .1, .06], [-4.8, 2.05, .34, .22], [-3, 1.82, .66, .55], [-1, 1.7, .86, .8], [1.4, 1.7, .88, .82], [2.6, 1.76, .9, .8], [3.3, 1.56, .68, .68], [4.1, 1.36, .4, .46], [4.65, 1.38, .14, .16]];
  const xs = [-6.1, -5.5, -4.8, -4, -3, -2.45, -2.05, -1.9, -1.5, -1.35, -.95, -.8, -.4, -.25, .15, .3, .7, .85, 1.25, 1.4, 1.75, 1.82, 2.35, 2.9, 2.97, 3.25, 3.55, 3.8, 4.1, 4.4, 4.65];
  const vs = [-1, -.9, -.7, -.45, -.34, -.18, -.08, .04, .2, .4, .62, .72, .85, .95, .999];
  const skin = (x, v, z) => {
    if (x > 2.9 && x < 3.8 && v > .15) return 'glass';       // windscreen
    if (x > 1.82 && x < 2.9 && v > .04 && v < .72) return 'glass';                                  // cockpit side windows
    if (x > -2.05 && x < 1.75 && v > .04 && v < .62 && [-1.9, -.8, .3, 1.4].some((a) => x > a - .15 && x < a + .4)) return 'glass';
    if (v > -.34 && v < -.08) return BAND;
    if (x > 4.1 && v > -.08) return BAND;
    return v < -.7 ? '#b9b6ae' : WHITE;
  };
  loft(T, body, glass, ctl, xs, vs, skin, { lined: 3.5 });       // no lining in the nose: from the seat one looks out past it
  /* inside: floor, two front seats, four behind, the panel and the yokes */
  body.box(.5, 1.02, 0, 5.2, .04, 1.3, '#2e3034', [.9, 0]);
  for (const [x, z] of [[2.3, .36], [2.3, -.36], [.9, .36], [.9, -.36], [-.5, .36], [-.5, -.36]]) { body.pad(x, 1.38, z, .46, .16, .44, SEAT, [.85, 0]); body.pad(x - .27, 1.72, z, .14, .66, .44, SEAT, [.85, 0], .12); body.rod([x, 1.04, z], [x, 1.32, z], .05, METAL, [.4, .8]); }
  const panel = body.count;
  body.pad(3.12, 1.78, 0, .18, .34, 1.16, TRIM, [.8, 0], -.14); body.pad(3.1, 1.96, 0, .3, .07, 1.2, TRIM, [.9, 0]);
  for (const [z, y, r] of [[.5, 1.84, .065], [.35, 1.84, .065], [.2, 1.84, .065], [.43, 1.7, .05], [.28, 1.7, .05], [-.3, 1.82, .055], [-.46, 1.82, .055]]) {
    body.rod([3.03, y, z], [3.015, y, z], r + .008, METAL, [.3, .8], r + .008, 14); body.rod([3.02, y, z], [3.01, y, z], r, '#10161c', [.2, 0, 0], r, 14);
    body.box(3.008, y + r * .3, z, .004, r * .7, .008, '#e8f0d8', [.5, 0, 6], 0, z * 4);
  }
  body.box(3.015, 1.8, -.04, .012, .17, .24, '#1c4a55', [.1, 0, 6]);
  body.lower(panel, .11);
  // the deck under the windscreen, from the panel to the nose: without it one looks down into the hollow nose
  const deck = [[3.05, 1.8, .7], [3.85, 1.56, .5], [3.85, 1.56, -.5], [3.05, 1.8, -.7]];
  for (const i of [0, 1, 2, 0, 2, 3]) body.vert(deck[i], [.26, .97, 0], TRIM, [.9, 0]);
  body.pad(2.9, 1.32, 0, .35, .55, .22, TRIM, [.7, 0]); for (const z of [-.05, .05]) { body.rod([2.86, 1.55, z], [2.8, 1.72, z], .012, METAL, [.3, .8]); body.ball(2.8, 1.73, z, .028, BAND, [.5, 0]); }
  for (const z of [.36, -.36]) { body.rod([3.1, 1.62, z], [2.76, 1.66, z], .022, METAL, [.3, .8]); body.tube([[2.74, 1.76, z - .14], [2.74, 1.66, z - .12], [2.74, 1.63, z], [2.74, 1.66, z + .12], [2.74, 1.76, z + .14]], .02, TRIM, [.7, 0]); }

  /* wing: a symmetric profile in pieces, tapering outboard, over the roof */
  const foil = (x0, chord, th) => [[1, 0], [.7, .45], [.35, .85], [.12, .75], [0, 0], [.1, -.4], [.4, -.45], [.7, -.3]].map(([u, v]) => [x0 - (1 - u) * chord, v * th]);
  const wing = (B, sections, color) => { for (let i = 0; i + 1 < sections.length; i++) {
    const [z0, x0, y0, c0, t0] = sections[i], [z1, x1, y1, c1, t1] = sections[i + 1], a = foil(x0, c0, t0), b = foil(x1, c1, t1);
    for (let j = 0; j < a.length; j++) {
      const k = (j + 1) % a.length, P = [[a[j][0], y0 + a[j][1], z0], [a[k][0], y0 + a[k][1], z0], [b[k][0], y1 + b[k][1], z1], [b[j][0], y1 + b[j][1], z1]];
      const nx = a[k][1] - a[j][1], ny = a[j][0] - a[k][0], l = Math.hypot(nx, ny) || 1, n = [nx / l, ny / l, 0];       // the profile runs anticlockwise from the nose
      for (const q of z1 > z0 ? [0, 1, 2, 0, 2, 3] : [0, 2, 1, 0, 3, 2]) B.vert(P[q], n, color, [.36, .12]);
    }
  } };
  for (const s of [1, -1]) {
    wing(body, [[0, 1.15, 2.68, 1.9, .2], [2.55 * s, 1.12, 2.72, 1.75, .19], [6.6 * s, .85, 2.86, 1.15, .11]], WHITE);
    wing(body, [[6.6 * s, .85, 2.86, 1.15, .11], [7.45 * s, .72, 2.9, .9, .08]], BAND);
    body.rod([.45, 1.15, .72 * s], [.5, 2.62, 3.3 * s], .06, WHITE, [.4, .2]);                       // strut
    // nacelle and spinner
    body.pad(.85, 2.55, 2.55 * s, 2.05, .62, .6, WHITE, [.36, .12]); body.rod([1.8, 2.57, 2.55 * s], [1.93, 2.58, 2.55 * s], .24, BAND, [.34, .1], .2, 18);
    body.rod([1.93, 2.58, 2.55 * s], [2.22, 2.58, 2.55 * s], .15, METAL, [.25, .85], .01, 14);
    body.rod([-.1, 2.4, 2.55 * s], [-.45, 2.42, 2.55 * s], .08, DARK, [.45, .7]);
    body.ball(.55, 2.9, 7.55 * s, .06, s > 0 ? '#10ff50' : '#ff1808', [.2, 0, s > 0 ? 2 : 1]);
    wing(body, [[0, -4.75, 2.28, 1.15, .1], [2.7 * s, -5.05, 2.34, .72, .06]], WHITE);                // tailplane
    body.pad(-.35, 1.05, .78 * s, 1.5, .42, .36, WHITE, [.36, .12]);                                 // sponson for the wheel
  }
  body.plate([[-3.9, 2.25], [-5.55, 4.25], [-6.3, 4.3], [-6.05, 2.25]], 0, .09, BAND);
  body.ball(-6.2, 4.42, 0, .065, '#ff1808', [.2, 0, 4]); body.ball(-6.15, 2.25, 0, .05, '#fff6e0', [.2, 0, 3]);
  const belly = (x) => { const c = [[-4.8, .22], [-3, .55], [-1.5, .75]]; return x < -3 ? .22 + (x + 4.8) / 1.8 * .33 : .55 + (x - c[1][0]) / 1.5 * .2; };
  lettering(body, 'VT-AIM', -2.9, 1.86, .3, (x) => belly(x) + .02, TRIM);
  body.rod([4.45, 1.3, 0], [4.62, 1.32, 0], .08, METAL, [.2, .8]); body.ball(4.62, 1.32, 0, .055, '#fff2d0', [.1, 0, 5]);

  /* wheels on their legs: one mesh, pulled up after take-off */
  const gear = builder(T);
  const wheel = (x, y, z, r) => { gear.add(new T.TorusGeometry(r * .7, r * .3, 8, 16), DARK, [.85, 0], new T.Matrix4().makeTranslation(x, y, z)); gear.rod([x, y, z - .06], [x, y, z + .06], r * .45, METAL, [.3, .8]); };
  wheel(3.35, .27, 0, .27); gear.rod([3.3, 1.2, 0], [3.35, .3, 0], .05, METAL, [.3, .85]);
  for (const s of [1, -1]) { wheel(-.4, .35, 1.4 * s, .35); gear.rod([-.35, 1.05, .82 * s], [-.4, .36, 1.3 * s], .065, METAL, [.3, .85]); }

  const prop = builder(T);
  for (let k = 0; k < 4; k++) { const a = k * Math.PI / 2; prop.box(0, Math.cos(a) * .58, Math.sin(a) * .58, .03, .86, .13, DARK, [.45, .3], 0, a, 0); prop.box(0, Math.cos(a) * .96, Math.sin(a) * .96, .033, .1, .135, '#e8b21c', [.45, .2], 0, a, 0); }

  const root = new T.Group(); root.rotation.order = 'YZX'; root.name = 'plane';
  const paintMat = paint(ctx, uL), propG = prop.geometry();
  const props = HUBS.map((h) => { const m = mesh(T, propG, paintMat); m.position.set(...h); root.add(m); return m; });
  const hull = mesh(T, body.geometry(), paintMat), glaze = mesh(T, glass.geometry(), glazing(T, ctx), false), legs = mesh(T, gear.geometry(), paintMat);
  const disc = mesh(T, discs(T, HUBS.map((h) => ({ at: [h[0] + .02, h[1], h[2]], r: PR, plane: 'yz' }))), discMaterial(T, ctx, uSpin), false);
  glaze.renderOrder = 2; disc.renderOrder = 3; root.add(hull, glaze, legs, disc);
  const meshes = [hull, glaze, legs, disc, ...props];
  return { root, uL, uSpin, props, disc, legs, meshes, tris: meshes.reduce((n, m) => n + m.geometry.attributes.position.count / 3, 0) };
}
