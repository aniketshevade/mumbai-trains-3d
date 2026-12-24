/* Shared by the two aircraft: a small builder that merges coloured parts into one mesh, the lofted hull, and materials. */

// pos/nor/col/surf soup. surf = (roughness, metalness, light code: 1 red, 2 green, 3 white, 4 beacon, 5 landing lamp, 6 dial)
export function builder(T) {
  const pos = [], nor = [], col = [], surf = [], c = new T.Color(), v = new T.Vector3(), m = new T.Matrix4(), q = new T.Quaternion(), e = new T.Euler(), one = new T.Vector3(1, 1, 1), up = new T.Vector3(0, 1, 0);
  const vert = (p, n, color, s) => { pos.push(p[0], p[1], p[2]); nor.push(n[0], n[1], n[2]); c.set(color); col.push(c.r, c.g, c.b); surf.push(s[0], s[1], s[2] || 0); };
  const PAINT = [.38, .1];
  const B = {
    vert,
    add(g, color, s = PAINT, matrix) {
      const h = g.index ? g.toNonIndexed() : g.clone(); if (matrix) h.applyMatrix4(matrix);
      const P = h.attributes.position, N = h.attributes.normal;
      for (let i = 0; i < P.count; i++) vert([P.getX(i), P.getY(i), P.getZ(i)], [N.getX(i), N.getY(i), N.getZ(i)], color, s);
      h.dispose(); g.dispose();
    },
    box(x, y, z, w, h, d, color, s, rz = 0, rx = 0, ry = 0) { B.add(new T.BoxGeometry(w, h, d), color, s, m.compose(v.set(x, y, z), q.setFromEuler(e.set(rx, ry, rz)), one)); },
    // a rounded box: what a seat or a nacelle wants
    pad(x, y, z, w, h, d, color, s, rz = 0) { const g = new T.SphereGeometry(1, 14, 10), P = g.attributes.position; for (let i = 0; i < P.count; i++) P.setXYZ(i, Math.sign(P.getX(i)) * Math.abs(P.getX(i)) ** .45 * w / 2, Math.sign(P.getY(i)) * Math.abs(P.getY(i)) ** .45 * h / 2, Math.sign(P.getZ(i)) * Math.abs(P.getZ(i)) ** .45 * d / 2); g.computeVertexNormals(); B.add(g, color, s, m.compose(v.set(x, y, z), q.setFromEuler(e.set(0, 0, rz)), one)); },
    ball(x, y, z, r, color, s) { B.add(new T.SphereGeometry(r, 10, 7), color, s, m.makeTranslation(x, y, z)); },
    rod(a, b, r0, color, s, r1 = r0, sides = 8) {
      const d = new T.Vector3(b[0] - a[0], b[1] - a[1], b[2] - a[2]), len = d.length(); if (len < 1e-4) return;
      B.add(new T.CylinderGeometry(r1, r0, len, sides, 1), color, s, m.compose(v.set((a[0] + b[0]) / 2, (a[1] + b[1]) / 2, (a[2] + b[2]) / 2), q.setFromUnitVectors(up, d.normalize()), one));
    },
    tube(points, r, color, s, sides = 6) { B.add(new T.TubeGeometry(new T.CatmullRomCurve3(points.map((p) => new T.Vector3(...p)), false, 'centripetal'), points.length * 6, r, sides), color, s); },
    // a flat shape [[x, y], ...] pushed out to a thickness, standing in the x-y plane at z (flat: laid in x-z at height z)
    plate(shape, z, thick, color, s, flat = false) {
      const g = new T.ExtrudeGeometry(new T.Shape(shape.map((p) => new T.Vector2(p[0], p[1]))), { depth: thick, bevelEnabled: true, bevelSize: thick * .3, bevelThickness: thick * .3, bevelSegments: 1 });
      g.translate(0, 0, -thick / 2); if (flat) g.rotateX(Math.PI / 2); g.translate(0, flat ? z : 0, flat ? 0 : z); B.add(g, color, s);
    },
    get count() { return pos.length / 3; },
    lower(from, by) { for (let i = from; i < pos.length / 3; i++) pos[i * 3 + 1] -= by; },
    geometry() {
      const g = new T.BufferGeometry();
      for (const [n, a] of [['position', pos], ['normal', nor], ['color', col], ['aSurf', surf]]) g.setAttribute(n, new T.Float32BufferAttribute(a, 3));
      g.computeBoundingSphere(); return g;
    },
  };
  return B;
}

/* A hull lofted through sections [x, centre y, half height, half width]. Windows are cut on grid lines, so their edges are
   clean: xs are the stations, vs the heights (-1 keel .. 1 roof). skin(x, v, z) says 'glass' or a colour; solid quads
   also get a lining facing in, so the cabin has walls when seen from inside. */
export function loft(T, body, glass, ctl, xs, vs, skin, { n = 2.5, lining = '#3d4045', lined = 1e9 } = {}) {
  const spline = (x, k) => {
    let i = 0; while (i < ctl.length - 2 && x > ctl[i + 1][0]) i++;
    const a = ctl[Math.max(0, i - 1)], b = ctl[i], c = ctl[i + 1], d = ctl[Math.min(ctl.length - 1, i + 2)], h = c[0] - b[0], t = Math.max(0, Math.min(1, (x - b[0]) / h)), t2 = t * t, t3 = t2 * t;
    const m1 = (c[k] - a[k]) / (c[0] - a[0] || 1) * h, m2 = (d[k] - b[k]) / (d[0] - b[0] || 1) * h;
    return (2 * t3 - 3 * t2 + 1) * b[k] + (t3 - 2 * t2 + t) * m1 + (-2 * t3 + 3 * t2) * c[k] + (t3 - t2) * m2;
  };
  // angles round the section: right side up from the keel, over the roof, down the left
  const half = vs.map((v) => Math.asin(Math.sign(v) * Math.abs(v) ** (n / 2))), ang = [...half, ...half.slice(0, -1).reverse().slice(0, -1).map((a) => Math.PI - a)];
  ang.push(ang[0] + Math.PI * 2);
  const pow = (s) => Math.sign(s) * Math.abs(s) ** (2 / n);
  const at = (x, a, shrink = 0) => [x, spline(x, 1) + Math.max(.005, spline(x, 2) - shrink) * pow(Math.sin(a)), Math.max(.005, spline(x, 3) - shrink) * pow(Math.cos(a))];
  const normal = (x, a) => {
    const e = 1e-3, p = at(x + e, a), q = at(x - e, a), r = at(x, a + e), s = at(x, a - e), u = [p[0] - q[0], p[1] - q[1], p[2] - q[2]], w = [r[0] - s[0], r[1] - s[1], r[2] - s[2]];
    const k = [u[1] * w[2] - u[2] * w[1], u[2] * w[0] - u[0] * w[2], u[0] * w[1] - u[1] * w[0]], o = at(x, a), sg = k[1] * (o[1] - spline(x, 1)) + k[2] * o[2] < 0 ? -1 : 1, l = Math.hypot(...k) * sg || 1;
    return [k[0] / l, k[1] / l, k[2] / l];
  };
  const quad = (B, P, N, color, s, flip) => { for (const i of flip ? [0, 2, 1, 0, 3, 2] : [0, 1, 2, 0, 2, 3]) B.vert(P[i], N[i], color, s); };
  for (let i = 0; i + 1 < xs.length; i++) for (let j = 0; j + 1 < ang.length; j++) {
    const x0 = xs[i], x1 = xs[i + 1], a0 = ang[j], a1 = ang[j + 1], mid = at((x0 + x1) / 2, (a0 + a1) / 2), what = skin(mid[0], pow(Math.sin((a0 + a1) / 2)), mid[2]);
    const P = [at(x0, a0), at(x1, a0), at(x1, a1), at(x0, a1)], N = [normal(x0, a0), normal(x1, a0), normal(x1, a1), normal(x0, a1)];
    // which way round faces outwards
    const u = [P[1][0] - P[0][0], P[1][1] - P[0][1], P[1][2] - P[0][2]], w = [P[2][0] - P[0][0], P[2][1] - P[0][1], P[2][2] - P[0][2]];
    const flip = (u[1] * w[2] - u[2] * w[1]) * N[0][0] + (u[2] * w[0] - u[0] * w[2]) * N[0][1] + (u[0] * w[1] - u[1] * w[0]) * N[0][2] < 0;
    if (what === 'glass') quad(glass, P, N, '#9fc0cc', [.04, 0], flip);
    else {
      quad(body, P, N, what, [.34, .12], flip);
      if (x0 < lined) quad(body, [at(x0, a0, .025), at(x1, a0, .025), at(x1, a1, .025), at(x0, a1, .025)], N.map((k) => [-k[0], -k[1], -k[2]]), lining, [.85, 0], !flip);
    }
  }
  // the ends are closed with a fan
  for (const [x, dir] of [[xs[0], -1], [xs[xs.length - 1], 1]]) for (let j = 0; j + 1 < ang.length; j++) {
    const c = [x, spline(x, 1), 0], a = at(x, ang[j]), b = at(x, ang[j + 1]);
    for (const p of dir > 0 ? [c, b, a] : [c, a, b]) body.vert(p, [dir, 0, 0], skin(x + dir * .001, 0, 0) === 'glass' ? '#d9d5cb' : skin(x, 0, 0), [.34, .12]);
  }
  return { at, spline };
}

// 5 x 7 letters, only those the registrations need
const FONT = { V: '10001,10001,10001,10001,01010,01010,00100', T: '11111,00100,00100,00100,00100,00100,00100', '-': '00000,00000,00000,11111,00000,00000,00000', M: '10001,11011,10101,10101,10001,10001,10001', U: '10001,10001,10001,10001,10001,10001,01110', B: '11110,10001,10001,11110,10001,10001,11110', A: '01110,10001,10001,11111,10001,10001,10001', I: '11111,00100,00100,00100,00100,00100,11111' };
// written on both sides of a round body: side(x, y, sgn) -> the z of the skin there
export function lettering(body, text, x, y, size, side, color) {
  const u = size / 7;
  for (const sgn of [1, -1]) {
    let cur = 0;
    for (const ch of text) {
      FONT[ch].split(',').forEach((row, j) => [...row].forEach((bit, i) => {
        if (bit !== '1') return;
        const X = x + sgn * ((cur + i) - (text.length * 6 - 1) / 2) * u, Y = y + (3 - j) * u, h = u * .52;    // each side reads left to right
        const P = [[X - h, Y - h], [X + h, Y - h], [X + h, Y + h], [X - h, Y + h]].map(([a, b]) => [a, b, sgn * side(a, b)]);
        for (const k of sgn > 0 ? [0, 1, 2, 0, 2, 3] : [0, 2, 1, 0, 3, 2]) body.vert(P[k], [0, 0, sgn], color, [.5, 0]);
      }));
      cur += 6;
    }
  }
}

/* one material for everything painted: colours per vertex, roughness and lamps from aSurf. uL = (navigation, beacon, landing, dials) */
export function paint(ctx, uL) {
  return ctx.material({
    params: { vertexColors: true }, uniforms: { uL },
    vertexHead: 'attribute vec3 aSurf; varying vec3 vSurf;', vertex: 'vSurf = aSurf;',
    fragmentHead: 'uniform vec4 uL; varying vec3 vSurf;',
    color: `roughnessFactor = vSurf.x; metalnessFactor = vSurf.y; float k = floor(vSurf.z + .5);
      if (k > 0.) emis = diffuseColor.rgb * (k < 3.5 ? uL.x * 5. : k < 4.5 ? uL.y * 9. : k < 5.5 ? uL.z * 7. : uL.w * .9);`,
  });
}
export function glazing(T, ctx) {
  return ctx.material({
    params: { vertexColors: true, transparent: true, depthWrite: false, side: T.DoubleSide, roughness: .05, metalness: .0 },
    color: 'roughnessFactor = .04; diffuseColor.rgb *= .35; float f = pow(1. - abs(dot(normalize(vViewPosition), normal)), 3.); diffuseColor.a = gl_FrontFacing ? mix(.22, .75, f) : .06;',
  });
}
// propeller and rotor discs: aDisc = (radius 0..1, angle); uSpin = (how much of a blur, phase, blades)
export function discMaterial(T, ctx, uSpin) {
  return ctx.material({
    params: { transparent: true, depthWrite: false, side: T.DoubleSide, roughness: 1 }, uniforms: { uSpin },
    vertexHead: 'attribute vec2 aDisc; varying vec2 vDisc;', vertex: 'vDisc = aDisc;',
    fragmentHead: 'uniform vec3 uSpin; varying vec2 vDisc;',
    color: `float a = atan(vDisc.y, vDisc.x) / 6.2831853 * uSpin.z - uSpin.y; float s = pow(fract(a), 3.), r = length(vDisc);
      float tip = smoothstep(.93, .95, r) * (1. - smoothstep(.985, 1., r));
      diffuseColor = vec4(mix(vec3(.04), vec3(.45, .32, .22), tip), uSpin.x * (.2 + .34 * s + .04 * tip) * (1. - smoothstep(.98, 1., r)) * step(.07, r));`,
  });
}
// discs of radius r at points; plane 'xz' (a rotor) or 'yz' (a propeller) or 'xy' (a tail rotor)
export function discs(T, list) {
  const pos = [], uv = [], nor = [];
  for (const { at, r, plane } of list) for (let i = 0; i < 48; i++) {
    const a = i / 48 * Math.PI * 2, b = (i + 1) / 48 * Math.PI * 2;
    for (const [c, s] of [[0, 0], [Math.cos(a), Math.sin(a)], [Math.cos(b), Math.sin(b)]]) {
      const p = [...at]; if (plane === 'xz') { p[0] += c * r; p[2] += s * r; } else if (plane === 'yz') { p[2] += c * r; p[1] += s * r; } else { p[0] += c * r; p[1] += s * r; }
      pos.push(...p); uv.push(c, s); nor.push(plane === 'yz' ? 1 : 0, plane === 'xz' ? 1 : 0, plane === 'xy' ? 1 : 0);
    }
  }
  const g = new T.BufferGeometry(); g.setAttribute('position', new T.Float32BufferAttribute(pos, 3)); g.setAttribute('normal', new T.Float32BufferAttribute(nor, 3)); g.setAttribute('aDisc', new T.Float32BufferAttribute(uv, 2)); g.computeBoundingSphere(); return g;
}

// a mesh that casts and takes shadow, with the matching shadow material when the vertex shader moves things
export function mesh(T, g, mat, shadow = true) {
  const m = new T.Mesh(g, mat); if (shadow) { m.castShadow = m.receiveShadow = true; if (mat.depth) m.customDepthMaterial = mat.depth; } return m;
}
