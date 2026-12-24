/* The helicopter: a light single-engine one with skids, our own shape. Front +x, right +z, skids on y = 0. */
import { builder, loft, lettering, paint, glazing, discMaterial, discs, mesh } from './air.kit.js';

const WHITE = '#d8d5cc', BAND = '#c23a17', DARK = '#26282b', METAL = '#8c9096', SEAT = '#3a3f47', TRIM = '#1d1f22';
export const HUB = [-.05, 3.1, 0], R = 5.1, TAIL = [-6.35, 2.08, .27];
// hip, front right; feet on the floor, left hand on the collective, right on the cyclic (model coordinates)
export const SEATPOS = { x: .72, y: 1.04, z: .38, pose: 'car', show: true, feet: [[1.36, .8, .26], [1.36, .8, .5]], grips: [[1.0, 1.09, .1], [1.04, 1.21, .38]] };
export const EYE = [.82, 1.74, .38];

export function heliModel(T, ctx) {
  const uL = { value: new T.Vector4() }, uSpin = { value: new T.Vector3(0, 0, 3) }, uDroop = { value: 1 };
  const body = builder(T), glass = builder(T);

  /* ---------- cabin ---------- */
  const ctl = [[-1.55, 1.8, .36, .3], [-1.1, 1.66, .62, .62], [-.5, 1.56, .82, .82], [.4, 1.52, .86, .9], [1.2, 1.49, .84, .87], [1.8, 1.4, .72, .73], [2.22, 1.29, .5, .52], [2.48, 1.21, .2, .24]];
  const xs = [-1.55, -1.38, -1.2, -1.0, -.86, -.62, -.36, -.1, .04, .14, .22, .5, .8, 1.1, 1.38, 1.45, 1.53, 1.6, 1.75, 1.9, 2.05, 2.2, 2.34, 2.43, 2.48];
  const vs = [-1, -.94, -.8, -.62, -.56, -.36, -.3, -.08, -.02, .2, .4, .62, .68, .72, .8, .9, .965, .999];
  const skin = (x, v, z) => {
    if (x > 1.53) {                                   // the bubble: windscreen, and chin windows by the feet
      if (v > -.3) return Math.abs(z) < .03 && x > 1.75 ? TRIM : 'glass';
      if (x > 1.75 && v > -.94 && v < -.62 && Math.abs(z) > .1) return 'glass';
    }
    if (x > .14 && x < 1.45 && v > -.02 && v < .68) return 'glass';          // front door
    if (x > -.86 && x < .04 && v > -.02 && v < .62) return 'glass';          // back seat
    if (v > -.56 && v < -.3) return BAND;
    if (v > -.3 && v < -.08 && x < -.36) return BAND;                         // the band climbs into the boom
    return v < -.8 ? '#b9b6ae' : WHITE;
  };
  const hull = loft(T, body, glass, ctl, xs, vs, skin);
  // frames round the glass and the door seams, lying on the skin
  const ang = (v) => Math.asin(Math.sign(v) * Math.abs(v) ** 1.25), side = (x, v, s, out = -.008) => { const p = hull.at(x, ang(v), out); return [p[0], p[1], p[2] * s]; };
  for (const s of [1, -1]) {
    const along = (x0, x1, v, r, c) => body.tube([0, 1, 2, 3, 4].map((i) => side(x0 + (x1 - x0) * i / 4, v, s)), r, c, [.5, .2], 5);
    const round = (x, v0, v1, r, c) => body.tube([0, 1, 2, 3, 4, 5].map((i) => side(x, v0 + (v1 - v0) * i / 5, s)), r, c, [.5, .2], 5);
    along(.14, 1.45, .68, .018, TRIM); along(.14, 1.45, -.02, .014, TRIM); round(.14, -.02, .68, .016, TRIM); round(1.45, -.02, .68, .02, TRIM);
    along(-.86, .04, .62, .016, TRIM); along(-.86, .04, -.02, .012, TRIM); round(-.86, -.02, .62, .014, TRIM); round(.04, -.02, .62, .014, TRIM);
    round(1.53, -.3, .999, .022, TRIM); along(1.53, 2.34, -.3, .016, TRIM);
    round(.12, -.82, -.02, .006, '#4a4a48'); round(1.47, -.82, -.02, .006, '#4a4a48'); along(.12, 1.47, -.82, .006, '#4a4a48');   // door
    body.box(...side(.32, -.16, s, -.02), .17, .035, .03, DARK, [.3, .7]);
    body.box(...side(.6, -.94, s, -.03), .34, .03, .16, DARK, [.7, .3]);       // step
  }
  /* ---------- inside ---------- */
  body.box(.45, .76, 0, 2.1, .04, 1.42, '#2e3034', [.9, 0]);
  for (const z of [.38, -.38]) {
    body.pad(.74, .93, z, .5, .15, .46, SEAT, [.85, 0]); body.pad(.45, 1.3, z, .15, .72, .46, SEAT, [.85, 0], .13); body.pad(.37, 1.76, z, .11, .2, .26, SEAT, [.85, 0], .1);
    body.rod([.74, .77, z], [.74, .88, z], .05, METAL, [.4, .8]);
    body.box(.55, 1.36, z + .1 * Math.sign(z), .02, .52, .045, '#8a2f18', [.8, 0], .13);   // harness
  }
  body.pad(-.5, .98, 0, .45, .16, 1.3, SEAT, [.85, 0]); body.pad(-.75, 1.34, 0, .14, .62, 1.3, SEAT, [.85, 0], .12);
  const panel = body.count;
  // panel: a hood, a face with dials, the pedestal under it
  body.pad(1.6, 1.34, .02, .16, .3, .92, TRIM, [.8, 0], -.16); body.pad(1.57, 1.5, .02, .26, .07, .98, TRIM, [.9, 0]);
  body.box(1.54, .99, 0, .14, .46, .26, TRIM, [.8, 0], -.25);
  for (const [z, y, r] of [[.5, 1.39, .062], [.36, 1.39, .062], [.22, 1.39, .062], [.43, 1.26, .05], [.29, 1.26, .05], [-.24, 1.37, .045], [-.36, 1.37, .045]]) {
    const x = 1.512 + (y - 1.34) * .16;
    body.rod([x, y, z], [x - .012, y, z], r + .009, METAL, [.3, .8], r + .009, 14); body.rod([x - .008, y, z], [x - .017, y, z], r, '#10161c', [.2, 0, 0], r, 14);
    body.box(x - .019, y + r * .3, z, .004, r * .75, .008, '#e8f0d8', [.5, 0, 6], 0, .7 - z * 3);
    for (let i = 0; i < 8; i++) body.box(x - .019, y + Math.cos(i * .785) * r * .8, z + Math.sin(i * .785) * r * .8, .003, .009, .009, '#bfe6c8', [.5, 0, 6]);
  }
  body.box(1.5, 1.33, -.02, .012, .17, .24, '#1c4a55', [.1, 0, 6]);                          // moving map
  body.lower(panel, .17);
  // cyclic between the pilot's knees, collective by the left hip, pedals
  body.tube([[1.18, .78, .38], [1.14, 1.0, .38], [1.06, 1.16, .38]], .018, METAL, [.3, .8]); body.rod([1.06, 1.14, .38], [1.02, 1.24, .38], .032, TRIM, [.8, 0]);
  body.tube([[.35, .82, .1], [.75, 1.0, .1], [1.0, 1.08, .1]], .02, METAL, [.3, .8]); body.rod([.96, 1.07, .1], [1.06, 1.1, .1], .03, TRIM, [.8, 0]);
  for (const z of [.22, .52, -.22, -.52]) body.box(1.66, .85, z, .08, .13, .1, DARK, [.6, .5], -.5);

  /* ---------- engine cowl, mast ---------- */
  loft(T, body, glass, [[-1.6, 2.05, .08, .1], [-1.2, 2.22, .27, .34], [-.5, 2.39, .3, .46], [.2, 2.4, .2, .38], [.7, 2.33, .05, .14]], [-1.6, -1.45, -1.2, -.85, -.5, -.15, .2, .45, .7], [-1, -.7, -.3, 0, .3, .55, .8, .95, .999], (x, v) => (v > .0 && v < .3 ? BAND : WHITE));
  for (const s of [1, -1]) { for (let i = 0; i < 5; i++) body.box(-.95 + i * .13, 2.34, s * .455, .06, .17, .02, DARK, [.7, .3], -.35); }
  body.rod([-1.3, 2.34, -.2], [-1.75, 2.44, -.2], .085, DARK, [.45, .7], .07, 12);                 // exhaust
  body.rod([HUB[0], 2.5, 0], [HUB[0], 3.08, 0], .085, METAL, [.3, .85], .065, 12); body.rod([HUB[0], 2.55, 0], [HUB[0], 2.7, 0], .2, DARK, [.5, .5], .12, 14);
  for (const s of [1, -1]) body.rod([HUB[0] + .11 * s, 2.62, .11 * s], [HUB[0] + .14 * s, 3.04, .08 * s], .016, METAL, [.3, .8]);   // pitch links

  /* ---------- tail ---------- */
  const boomR = (x) => .3 - (-1.35 - x) / 4.95 * .19, boomY = (x) => 1.86 + (-1.35 - x) / 4.95 * .22;
  body.rod([-1.35, 1.86, 0], [-6.3, 2.08, 0], .3, WHITE, [.34, .12], .11, 20);
  for (const x of [-2.1, -3.5, -4.9]) body.rod([x, boomY(x), 0], [x - .05, boomY(x - .05), 0], boomR(x) + .006, '#aaa79f', [.4, .3], boomR(x) + .004, 20);
  body.rod([-5.55, boomY(-5.55), 0], [-5.95, boomY(-5.95), 0], boomR(-5.55) + .004, BAND, [.34, .12], boomR(-5.95) + .004, 20);
  lettering(body, 'VT-MUM', -3.05, boomY(-3.05), .2, (x, y) => Math.sqrt(Math.max(0, boomR(x) ** 2 - (y - boomY(x)) ** 2)) + .012, TRIM);
  body.plate([[-4.45, -.9], [-4.95, -.9], [-5.02, 0], [-4.95, .9], [-4.6, .9], [-4.4, 0]], boomY(-4.7), .045, WHITE, [.34, .12], true);
  for (const s of [1, -1]) body.plate([[-4.55, 1.76], [-5.0, 1.76], [-5.14, 2.28], [-4.85, 2.28]], .9 * s, .035, BAND);   // end plates
  body.plate([[-5.55, 2.1], [-6.45, 3.12], [-6.82, 3.12], [-6.5, 2.1], [-6.36, 2.0]], 0, .07, BAND);
  body.plate([[-5.6, 2.0], [-6.02, 1.35], [-6.28, 1.35], [-6.34, 2.0]], 0, .06, WHITE);
  body.tube([[-5.95, 1.45, 0], [-6.25, 1.22, 0], [-6.5, 1.2, 0]], .022, METAL, [.3, .8]);      // tail skid
  body.rod([TAIL[0], TAIL[1], 0], [TAIL[0], TAIL[1], TAIL[2]], .06, METAL, [.3, .85], .045);

  /* ---------- skids ---------- */
  for (const s of [1, -1]) {
    body.tube([[-1.35, .06, 1.06 * s], [-.8, .05, 1.06 * s], [.6, .05, 1.06 * s], [1.6, .05, 1.06 * s], [1.95, .12, 1.06 * s], [2.15, .3, 1.06 * s]], .048, DARK, [.35, .7], 8);
    for (const x of [1.15, -.55]) body.tube([[x, .06, 1.06 * s], [x, .42, .9 * s], [x, .66, .62 * s], [x, .74, .25 * s], [x, .75, 0]], .04, METAL, [.3, .85], 8);
  }
  /* ---------- lamps ---------- */
  body.ball(.1, 1.02, -.88, .045, '#ff1808', [.2, 0, 1]); body.ball(.1, 1.02, .88, .045, '#10ff50', [.2, 0, 2]);
  body.ball(-4.72, 2.31, -.9, .035, '#ff1808', [.2, 0, 1]); body.ball(-4.72, 2.31, .9, .035, '#10ff50', [.2, 0, 2]);
  body.ball(-6.66, 2.4, 0, .045, '#fff6e0', [.2, 0, 3]); body.ball(-6.64, 3.17, 0, .065, '#ff1808', [.2, 0, 4]); body.ball(-.55, .71, 0, .06, '#ff1808', [.2, 0, 4]);
  body.rod([1.82, .7, 0], [1.93, .69, 0], .06, METAL, [.2, .8], .06, 14); body.ball(1.93, .69, 0, .045, '#fff2d0', [.1, 0, 5]);
  body.rod([.9, 2.3, 0], [.9, 2.55, 0], .008, DARK);                                            // aerial

  /* ---------- rotor: three blades that hang when still ---------- */
  const rotor = builder(T);
  rotor.rod([0, -.07, 0], [0, .09, 0], .15, METAL, [.3, .85], .12, 16); rotor.ball(0, .09, 0, .09, DARK, [.4, .6]);
  for (let k = 0; k < 3; k++) {
    const a = k * Math.PI * 2 / 3, c = Math.cos(a), s = Math.sin(a), P = (r, w, y) => [c * r - s * w, y, s * r + c * w];
    rotor.rod(P(.1, 0, 0), P(.62, 0, 0), .045, METAL, [.3, .85]);
    const rs = [.55, .9, 1.4, 1.9, 2.4, 2.9, 3.4, 3.9, 4.4, 4.75, R];
    for (let i = 0; i + 1 < rs.length; i++) {
      const col = i === rs.length - 2 ? BAND : DARK, A = [P(rs[i], -.11, 0), P(rs[i], .02, .028), P(rs[i], .11, .004), P(rs[i], .02, -.012)], B = [P(rs[i + 1], -.11, 0), P(rs[i + 1], .02, .028), P(rs[i + 1], .11, .004), P(rs[i + 1], .02, -.012)];
      for (let j = 0; j < 4; j++) { const l = (j + 1) % 4, n = [0, j < 2 ? 1 : -1, 0]; for (const p of [A[j], A[l], B[l], A[j], B[l], B[j]]) rotor.vert(p, n, col, [.45, .3]); }
    }
  }
  const tail = builder(T);
  tail.rod([0, 0, -.04], [0, 0, .08], .07, METAL, [.3, .85], .05);
  for (const s of [1, -1]) { tail.box(0, s * .42, .05, .12, .72, .018, DARK, [.45, .3], 0, 0, .25 * s); tail.box(0, s * .82, .05, .122, .1, .02, BAND, [.45, .3], 0, 0, .25 * s); }

  const root = new T.Group(); root.rotation.order = 'YZX'; root.name = 'heli';
  const paintMat = paint(ctx, uL), glassMat = glazing(T, ctx), discMat = discMaterial(T, ctx, uSpin);
  const rotorMat = ctx.material({ params: { vertexColors: true, side: T.DoubleSide }, uniforms: { uDroop }, vertexHead: 'uniform float uDroop;', vertex: `float dr = length(transformed.xz) / ${R}; transformed.y -= uDroop * dr * dr * .6;`, color: 'roughnessFactor = .45; metalnessFactor = .3;' });
  const main = mesh(T, rotor.geometry(), rotorMat); main.position.set(...HUB); main.frustumCulled = false;
  const back = mesh(T, tail.geometry(), paintMat); back.position.set(...TAIL);
  const disc = mesh(T, discs(T, [{ at: [HUB[0], HUB[1] + .03, 0], r: R, plane: 'xz' }, { at: [TAIL[0], TAIL[1], TAIL[2] + .06], r: .9, plane: 'xy' }]), discMat, false);
  const hullMesh = mesh(T, body.geometry(), paintMat), glassMesh = mesh(T, glass.geometry(), glassMat, false); glassMesh.renderOrder = 2; disc.renderOrder = 3;
  root.add(hullMesh, glassMesh, main, back, disc);
  const meshes = [hullMesh, glassMesh, main, back, disc];
  return { root, uL, uSpin, uDroop, main, back, disc, meshes, tris: meshes.reduce((n, m) => n + m.geometry.attributes.position.count / 3, 0) };
}

/* ---------- what it does to the ground: a ring of dust or ripples, and the landing light's pool ---------- */
export function washModel(T, ctx) {
  const uWash = { value: new T.Vector3() }, pos = [], uv = [], rows = 6, N = 56;
  const at = (i, j) => [i / N * Math.PI * 2, j / rows];
  for (let i = 0; i < N; i++) for (let j = 0; j < rows; j++) for (const [a, t] of [at(i, j), at(i + 1, j + 1), at(i + 1, j), at(i, j), at(i, j + 1), at(i + 1, j + 1)]) { pos.push(Math.cos(a) * (2 + 9 * t), 0, Math.sin(a) * (2 + 9 * t)); uv.push(a, t); }
  const g = new T.BufferGeometry(); g.setAttribute('position', new T.Float32BufferAttribute(pos, 3)); g.setAttribute('normal', new T.Float32BufferAttribute(pos.map((_, i) => (i % 3 === 1 ? 1 : 0)), 3)); g.setAttribute('aRing', new T.Float32BufferAttribute(uv, 2));
  const mat = ctx.material({
    params: { transparent: true, depthWrite: false, side: T.DoubleSide, roughness: 1 }, uniforms: { uWash },
    vertexHead: 'uniform vec3 uWash; attribute vec2 aRing; varying vec2 vRing;', vertex: 'vRing = aRing; transformed.y += sin(aRing.y * 3.14159) * mix(.9, .05, uWash.y) + .12;',
    fragmentHead: 'uniform vec3 uWash; varying vec2 vRing;',
    color: `float a = vRing.x, t = vRing.y, r = 2. + 9. * t; vec2 ring = vec2(cos(a), sin(a));
      float n = fbm(ring * 5. + vec2(r * .55 - uWash.z * 3.2, r * .3)); float fade = smoothstep(0., .25, t) * (1. - smoothstep(.55, 1., t));
      float dust = smoothstep(.34, .72, n) * .55; float ripple = smoothstep(.55, 1., sin(r * 4. - uWash.z * 11. + n * 5.)) * .6 + dust * .25;
      diffuseColor = vec4(mix(vec3(.42, .34, .24), vec3(.75, .8, .82), uWash.y), uWash.x * fade * mix(dust, ripple, uWash.y));`,
  });
  const ring = new T.Mesh(g, mat); ring.renderOrder = 4; ring.frustumCulled = false; ring.visible = false;
  const uPool = { value: 0 };
  const pool = new T.Mesh(new T.CircleGeometry(1, 40).rotateX(-Math.PI / 2), new T.ShaderMaterial({
    transparent: true, depthWrite: false, blending: T.AdditiveBlending, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -6, uniforms: { uPool },
    vertexShader: 'varying vec2 vP; void main() { vP = position.xz; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.); }',
    fragmentShader: 'uniform float uPool; varying vec2 vP; void main() { float d = length(vP); gl_FragColor = vec4(vec3(1., .9, .68) * uPool * pow(max(0., 1. - d), 1.6), 1.); }',
  }));
  pool.renderOrder = 4; pool.visible = false;
  return { ring, pool, uWash, uPool };
}
