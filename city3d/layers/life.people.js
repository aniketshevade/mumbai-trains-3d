// The people: bodies lofted from rings, posed in the vertex shader, at three levels of detail. Front +x, ground y = 0, metres.
// life.js says who is where (add, between begin and end); what they look like and how they move is decided here.
import * as THREE from 'three';

const HIP = .92, KNEE = .50, ANKLE = .08, SHO = 1.43, ELB = 1.13;
const KINDS = ['office', 'casual', 'kurta', 'saree', 'salwar', 'burqa', 'school', 'elder'];
const [OFFICE, CASUAL, KURTA, SAREE, SALWAR, BURQA, SCHOOL, ELDER] = KINDS.keys();
const ROBED = [false, false, false, true, false, true, false, false];
const STRIDE = [1.15, 1.15, 1.05, .8, .95, .8, 1.1, .75];          // metres of ground in one full cycle, at full size
// which of the small things are shown: bits of an instance's flags
const SHOULDER = 1, PACK = 2, UMBRELLA = 4, PHONE = 8, CAP = 16, BUN = 32, CARRY = 64, TUNIC = 128, GLASSES = 256, PLAIT = 512, LONG = 1024;
// what a piece of the body is, so the fragment shader knows which folds, seams and features to paint on it
const Z = { shirt: 1, tee: 2, kurta: 3, salwar: 4, blouse: 5, saree: 6, trouser: 7, jeans: 8, churidar: 9, sleeve: 10, tunic: 11, burqa: 12, drape: 13, head: 14, hair: 15, skin: 16, hand: 17, foot: 18, belt: 19, shoe: 20 };

/* ---------- geometry ---------- */
const ONE = [1, 1, 1];
const TOP = { p: 1 }, LOW = { p: 2 }, SKIN = { p: 3 }, HAIR = { p: 4 }, ACC = { p: 5 };
const fix = (hex) => ({ p: 0, c: new THREE.Color(hex).toArray() });
const SHOE = fix('#231c18'), SOLE = fix('#3a2a1e'), DARK = fix('#140e0b'), WHITE = fix('#d8d6ce'), PHONEC = fix('#0d0e10'), STEEL = fix('#55585c');
const FRAME = fix('#201c1a'), STRAP = { p: 5, c: [.55, .55, .55] };

function mesh() {
  const P = [], N = [], C = [], R = [];
  const M = {
    rig: () => [0, 0, 0, 0], stoop: 0, zone: 0,
    vert(p, n, col) {
      const r = M.rig(p[0], p[1], p[2]), lean = r[0] === 1 || r[0] === 2 || r[0] === 5 ? 0 : M.stoop * Math.max(0, p[1] - HIP);   // the old stoop from the hips
      P.push(p[0] + lean, p[1], p[2]); N.push(...n); C.push(...(col.c || ONE), col.p + 8 * M.zone + (M.stoop ? 256 : 0)); R.push(...r);
    },
    tri(a, b, c, na, nb, nc, col) {                       // wound to agree with the normals
      const u = [b[0] - a[0], b[1] - a[1], b[2] - a[2]], v = [c[0] - a[0], c[1] - a[1], c[2] - a[2]];
      const d = (u[1] * v[2] - u[2] * v[1]) * (na[0] + nb[0] + nc[0]) + (u[2] * v[0] - u[0] * v[2]) * (na[1] + nb[1] + nc[1]) + (u[0] * v[1] - u[1] * v[0]) * (na[2] + nb[2] + nc[2]);
      M.vert(a, na, col); if (d < 0) { M.vert(c, nc, col); M.vert(b, nb, col); } else { M.vert(b, nb, col); M.vert(c, nc, col); }
    },
    // smooth skin over rows of points; a row is a ring (closed) or a strip. col: a colour or (row, i) -> colour or null (no face)
    skin(rows, col, closed = true, away = null) {
      const n = rows[0].length, mid = rows.map((r) => r.reduce((s, p) => [s[0] + p[0] / n, s[1] + p[1] / n, s[2] + p[2] / n], [0, 0, 0]));
      const at = (r, i) => rows[Math.max(0, Math.min(rows.length - 1, r))][closed ? (i + n) % n : Math.max(0, Math.min(n - 1, i))];
      const nor = rows.map((row, r) => row.map((p, i) => {
        const a = at(r, i + 1), b = at(r, i - 1), c = at(r + 1, i), d = at(r - 1, i);
        const u = [a[0] - b[0], a[1] - b[1], a[2] - b[2]], v = [c[0] - d[0], c[1] - d[1], c[2] - d[2]];
        let q = [u[1] * v[2] - u[2] * v[1], u[2] * v[0] - u[0] * v[2], u[0] * v[1] - u[1] * v[0]];
        const o = away ? [p[0] - away[0], 0, p[2] - away[2]] : [p[0] - mid[r][0], p[1] - mid[r][1], p[2] - mid[r][2]];
        let l = Math.hypot(...q);
        if (l < 1e-7) { const e = r ? rows.length - 2 : 1; q = [mid[r][0] - mid[e][0], mid[r][1] - mid[e][1], mid[r][2] - mid[e][2]]; l = Math.hypot(...q) || 1; return q.map((k) => k / l); }
        if (q[0] * o[0] + q[1] * o[1] + q[2] * o[2] < 0) l = -l;
        return q.map((k) => k / l);
      }));
      for (let r = 0; r + 1 < rows.length; r++) for (let i = 0; i < (closed ? n : n - 1); i++) {
        const j = (i + 1) % n, c = typeof col === 'function' ? col(r, i) : col; if (!c) continue;
        const A = rows[r][i], B = rows[r][j], D = rows[r + 1][i], E = rows[r + 1][j];
        if (Math.hypot(A[0] - B[0], A[1] - B[1], A[2] - B[2]) > 1e-5) M.tri(A, B, E, nor[r][i], nor[r][j], nor[r + 1][j], c);
        if (Math.hypot(D[0] - E[0], D[1] - E[1], D[2] - E[2]) > 1e-5) M.tri(A, E, D, nor[r][i], nor[r + 1][j], nor[r + 1][i], c);
      }
    },
    // a flat polygon fan, facing `n`
    flat(pts, n, col) { for (let i = 1; i + 1 < pts.length; i++) M.tri(pts[0], pts[i], pts[i + 1], n, n, n, col); },
    geometry() {
      const g = new THREE.BufferGeometry(), f = (a, k) => new THREE.Float32BufferAttribute(a, k);
      g.setAttribute('position', f(P, 3)); g.setAttribute('normal', f(N, 3)); g.setAttribute('aC4', f(C, 4)); g.setAttribute('aRig', f(R, 4));
      g.userData.tris = P.length / 9; return g;
    },
  };
  return M;
}
// a ring across the body: [height, half depth (x), half width (z), centre x, centre z]; square > 0 flattens it; fold ripples it
const ring = ([y, rx, rz, cx = 0, cz = 0], n, square = 0, fold = 0, waves = 7) => Array.from({ length: n }, (_, i) => {
  const a = i / n * 6.28318, c = Math.cos(a), s = Math.sin(a), e = 1 - square, k = 1 + fold * Math.sin(a * waves + 1.3);
  return [cx + rx * k * Math.sign(c) * Math.abs(c) ** e, y, cz + rz * k * Math.sign(s) * Math.abs(s) ** e];
});
// the head has more points across the face than round the back
const FACE = [0, .12, .28, .48, .74, 1.1, 1.57, 2.18, 2.72];
const ANG = [...FACE, Math.PI, ...FACE.slice(1).reverse().map((a) => -a)];
const bump = (d, w) => Math.exp(-(d / w) * (d / w));
const lerpAt = (list, y) => { let k = 0; while (k < list.length - 2 && y > list[k + 1][0]) k++; const a = list[k], b = list[k + 1], u = Math.max(0, Math.min(1, (y - a[0]) / (b[0] - a[0]))); return a.map((v, j) => (j ? v + (b[j] - v) * u : y)); };
const tube = (M, list, n, col, o = {}) => M.skin(list.map((r, k) => ring(r, n, o.square || 0, typeof o.fold === 'function' ? o.fold(k) : o.fold || 0, o.waves)), col);
// a ribbon of cloth through points [x, y, z] with half-widths along `side`
const ribbon = (M, path, half, col, side = [0, 0, 1], edge = null) => {
  const cuts = edge ? [-1, -.62, .62, 1] : [-1, 1];
  M.skin(path.map((p) => cuts.map((k) => [p[0] + side[0] * half * k, p[1] + side[1] * half * k, p[2] + side[2] * half * k])), (r, i) => (edge && i !== 1 ? edge : col), false, [0, 0, 0]);
};

/* one person. lod 0 near, 1 middle, 2 far (where only two shapes are drawn: legs showing or robed) */
function body(kind, lod) {
  const M = mesh(), fine = lod === 0, robed = ROBED[kind];
  const woman = kind === SAREE || kind === SALWAR || kind === BURQA, long = kind === KURTA || kind === SALWAR || kind === ELDER;
  M.stoop = kind === ELDER ? .2 : 0;
  const rig = (bone, lo = null, part = 0, foot = 0) => { M.rig = (x, y, z) => [bone, lo === null ? 0 : Math.max(0, Math.min(1, (lo - y) / .12 + .5)), foot, part]; };
  const side = (bone, z) => bone + (z > 0 ? 1 : 0);
  const mirrored = (fn) => { fn(-1); fn(1); };

  if (lod === 2) {                                              // about 60 triangles
    if (robed) { rig(5); tube(M, [[.04, .17, .2], [1.0, .11, .14]], 5, LOW); }
    else mirrored((s) => { rig(side(1, s), KNEE); tube(M, [[0, .055, .055, .02, s * .1], [KNEE, .065, .065, 0, s * .095], [HIP + .04, .095, .095, 0, s * .085]], 3, LOW); });
    rig(0); tube(M, [[robed ? 1.0 : .9, .1, .19], [1.36, .11, .24], [1.49, .03, .06]], 4, TOP);
    rig(0, null, TUNIC); if (!robed) tube(M, [[.55, .13, .2], [.95, .1, .18]], 4, TOP);
    rig(6); tube(M, [[1.47, .02, .02], [1.6, .095, .085], [1.66, .1, .09], [1.75, .02, .02]], 4, (r) => (r === 2 ? HAIR : SKIN));
    return M;
  }

  const sides = fine ? 9 : 6;
  // ---- legs and feet
  if (!robed) mirrored((s) => {
    rig(side(1, s), KNEE);
    const z = s * .092, loose = kind === SALWAR ? 1.3 : kind === KURTA || kind === ELDER ? 1.08 : kind === CASUAL ? 1.05 : 1;
    const shorts = kind === SCHOOL;
    M.zone = kind === CASUAL ? Z.jeans : long ? Z.churidar : Z.trouser;
    const rows = fine ? [[.085, .037, .035], [.15, .042, .04], [.25, .053, .048], [.33, .057, .051], [.42, .05, .047], [.47, .051, .049], [.5, .056, .053], [.54, .056, .054], [.63, .062, .06], [.73, .071, .069], [.83, .081, .077], [.9, .084, .081], [.98, .07, .075]]
      : [[.085, .042, .042], [.5, .058, .055], [.95, .085, .08]];
    tube(M, rows.map(([y, a, b]) => { const k = shorts ? (y < .5 ? .85 : 1) : long && y > .65 ? .88 : loose; return [y, a * k, b * k, 0, z * (y > .8 ? .95 : 1.02)]; }), sides,
      (r) => (shorts && rows[r + 1][0] <= .56 ? (rows[r][0] < .15 ? WHITE : SKIN) : LOW));
  });
  mirrored((s) => {
    rig(side(1, s), null, 0, 1); const z = s * .095;
    const foot = M.rig; M.rig = (x, y, zz) => { const r = foot(x, y, zz); r[1] = 1; return r; };
    const chappal = woman || kind === ELDER || (kind === KURTA);
    M.zone = Z.shoe;
    // shoe or sandalled foot, lofted heel to toe
    const sec = (x, hw, top, y0) => Array.from({ length: fine ? 8 : 4 }, (_, i) => { const a = i / (fine ? 8 : 4) * 6.28318 + .0001; return [x, y0 + (top - y0) * (.5 + .5 * Math.sign(Math.sin(a)) * Math.abs(Math.sin(a)) ** .7), z + hw * Math.cos(a)]; });
    if (chappal && fine) {
      M.skin([sec(-.066, .02, .02, 0), sec(-.055, .042, .024, 0), sec(.14, .048, .022, 0), sec(.165, .02, .018, 0)], SOLE);
      M.zone = Z.foot; M.skin([sec(-.05, .025, .07, .02), sec(-.02, .036, .098, .02), sec(.04, .036, .075, .02), sec(.11, .043, .05, .019), sec(.146, .036, .038, .019), sec(.158, .012, .03, .02)], SKIN); M.zone = Z.shoe;
      ribbon(M, [[.06, .042, z - .043], [.088, .071, z], [.135, .044, z - s * .012]], .007, SOLE, [1, 0, 0]);
      ribbon(M, [[.06, .042, z + .043], [.088, .071, z]], .007, SOLE, [1, 0, 0]);
      if (woman) ribbon(M, [[-.035, .03, z - .037], [-.052, .085, z], [-.035, .03, z + .037]], .006, SOLE, [0, 1, 0]);
    } else if (!fine) M.skin([sec(-.06, .04, .09, 0), sec(.16, .045, .05, 0)], chappal ? SOLE : SHOE);
    else M.skin([sec(-.075, .012, .06, .01), sec(-.06, .044, .1, 0), sec(.0, .048, .105, 0), sec(.08, .052, .068, 0), sec(.16, .045, .05, 0), sec(.188, .012, .03, .008)], (r, i) => (kind === SCHOOL ? SHOE : chappal ? SOLE : SHOE));
  });

  // ---- what hangs from the hips
  if (kind === SAREE) {
    rig(5); M.zone = Z.saree;
    const rows = fine ? [[.045, .14, .19], [.085, .14, .188], [.3, .13, .175], [.55, .12, .162], [.78, .118, .165], [.93, .112, .168], [1.03, .092, .132]] : [[.045, .14, .19], [.1, .138, .186], [.55, .12, .162], [1.03, .092, .132]];
    tube(M, rows, fine ? 24 : 9, (r) => (r === 0 ? ACC : TOP), { fold: (k) => (fine ? [.09, .09, .08, .065, .04, .015, 0][k] : 0), waves: 8 });
    if (fine) ribbon(M, [[.1, 1.02, .02], [.13, .8, .03], [.15, .5, .035], [.165, .09, .04]], .045, TOP, [0, 0, 1], ACC);     // the pleats in front
  } else if (kind === BURQA) {
    rig(5); M.zone = Z.burqa; tube(M, fine ? [[.045, .17, .23], [.35, .15, .205], [.7, .13, .18], [1.0, .11, .16], [1.2, .11, .17], [1.36, .11, .2], [1.46, .075, .15], [1.5, .05, .08]] : [[.045, .17, .23], [.7, .13, .18], [1.2, .11, .17], [1.46, .075, .15]],
      fine ? 24 : 10, TOP, { fold: (k) => (fine ? [.08, .075, .05, .02, 0, 0, 0, 0][k] : 0), waves: 6 });
  }
  if (long || (lod === 1 && !robed)) {                          // kurta or kameez down to the knee (at the middle level a band switched per person)
    rig(5, 9, lod === 1 ? TUNIC : 0); M.zone = Z.tunic;
    const hem = kind === ELDER ? .58 : .55;
    tube(M, fine ? [[hem, .125, .19], [hem + .04, .123, .188], [.75, .112, .172], [.93, .108, .172], [1.04, .09, .138]] : [[hem, .125, .19], [1.02, .095, .145]], fine ? 18 : 7,
      (r) => (fine && r === 0 && kind === SALWAR ? ACC : TOP), { fold: (k) => (fine ? [.045, .04, .02, 0, 0][k] : 0), waves: 6 });
  }

  // ---- trunk
  rig(0);
  M.zone = kind === OFFICE || kind === SCHOOL ? Z.shirt : kind === CASUAL ? Z.tee : kind === SALWAR ? Z.salwar : kind === SAREE ? Z.blouse : Z.kurta;
  if (kind !== BURQA) {
    const w = woman ? .9 : 1, bust = woman ? .12 : .114;
    const rows = fine ? [[.8, .012, .004], [.858, .068, .056], [.89, .09, .142], [.93, .098, .154], [.965, .095, .149], [1.0, .087, .137], [1.03, .083, .129], [1.1, .085, .131], [1.2, .101, .15 * w], [1.31, bust, .163 * w], [1.36, .104, .17 * w], [1.4, .09, .164 * w], [1.432, .075, .14 * w], [1.458, .061, .106 * w], [1.478, .048, .074], [1.492, .033, .046]]
      : [[.89, .09, .145], [1.05, .085, .13], [1.32, .113, .165 * w], [1.425, .078, .148 * w], [1.49, .035, .05]];
    if (!fine && !robed) rows.unshift([.805, .012, .006]);
    if (kind === SAREE && fine) rows.splice(0, 2);
    tube(M, rows, fine ? 16 : 8, (r) => {
      const y = rows[r][0];
      if (y < .89) return LOW;
      if (y >= 1.47) return kind === OFFICE || kind === SCHOOL ? TOP : SKIN;
      if (kind === SAREE) return y < 1.03 ? TOP : y < 1.1 && fine ? SKIN : LOW;                  // blouse in the second colour
      if (!long && y < 1.03) return LOW;                                                         // seat
      return TOP;
    }, { square: .18 });
    if (fine && !long && !woman && kind !== CASUAL) { M.zone = Z.belt; tube(M, [[.962, .0975, .1515], [1.002, .089, .1395]], 16, DARK, { square: .18 }); }
  }
  if (fine && (kind === OFFICE || kind === SCHOOL)) {           // the collar, standing a little off the shirt, and a school tie
    M.zone = Z.drape;
    mirrored((s) => { M.flat([[.046, 1.497, s * .012], [.07, 1.47, s * .058], [.098, 1.44, s * .03]], [.8, .6, s * .2], TOP); });
    if (kind === SCHOOL) ribbon(M, [[.108, 1.445, 0], [.122, 1.31, 0], [.111, 1.2, 0], [.093, 1.08, 0]], .022, ACC);
  }
  M.zone = Z.drape;
  if (kind === SAREE) {                                        // the pallu: hip to left shoulder and down the back
    ribbon(M, [[.105, .99, .09], [.135, 1.15, .035], [.137, 1.29, -.05], [.108, 1.39, -.108], [.02, 1.466, -.108], [-.09, 1.405, -.115], [-.135, 1.2, -.11], [-.15, .9, -.1], [-.165, .66, -.1]], fine ? .06 : .065, TOP, [0, .25, 1], fine ? ACC : null);
  }
  if (kind === SALWAR) {                                       // the dupatta, folded long over the left shoulder
    ribbon(M, [[.135, .74, -.095], [.128, 1.0, -.1], [.132, 1.25, -.1], [.108, 1.39, -.11], [.01, 1.466, -.108], [-.092, 1.405, -.114], [-.132, 1.22, -.105], [-.15, .98, -.1], [-.145, .76, -.095]], .062, ACC);
  }

  // ---- arms and hands
  mirrored((s) => {
    rig(side(3, s), ELB); M.zone = Z.sleeve;
    const w = woman && kind !== BURQA ? .163 : kind === BURQA ? .172 : .188, z = (y) => s * (w + (y > 1.42 ? -.048 : y > 1.38 ? -.026 : y > 1.33 ? -.01 : y > 1.2 ? .006 : .026 + (1.13 - y) * .03));
    const rows = fine ? [[.865, .022, .025], [.93, .026, .028], [1.0, .031, .032], [1.07, .034, .035], [1.13, .034, .035], [1.18, .035, .036], [1.25, .036, .037], [1.31, .038, .039], [1.36, .038, .038], [1.4, .032, .032], [1.428, .019, .019], [1.438, .003, .003]]
      : [[.865, .028, .03], [1.13, .036, .036], [1.37, .039, .039], [1.43, .01, .01]];
    const wide = kind === BURQA ? 1.35 : 1;
    tube(M, rows.map(([y, a, b]) => [y, a * wide, b * wide, 0, z(y)]), fine ? 8 : 4, (r) => {
      const y = rows[r][0];
      if (kind === CASUAL || kind === SCHOOL || kind === SAREE) return y < 1.2 ? SKIN : kind === SAREE ? LOW : TOP;
      if (kind === SALWAR) return y < .99 ? SKIN : TOP;
      return TOP;
    });
    rig(side(3, s)); const bend = M.rig; M.rig = (x, y, zz) => { const r = bend(x, y, zz); r[1] = 1; return r; };
    const hz = z(.85);
    if (fine) {
      M.zone = Z.hand;
      tube(M, [[.756, .004, .012, .014, hz], [.772, .009, .023, .012, hz], [.8, .013, .03, .007, hz], [.828, .018, .033, .002, hz], [.852, .019, .027, 0, hz], [.878, .021, .023, 0, hz]], 8, SKIN);
      tube(M, [[.785, .003, .003, .038, hz - s * .014], [.8, .008, .008, .035, hz - s * .014], [.828, .01, .01, .026, hz - s * .013], [.858, .012, .012, .01, hz - s * .009]], 5, SKIN);
    }
  });

  // ---- neck and head
  rig(6); M.zone = Z.skin;
  tube(M, [[1.455, .047, .049, -.004], [1.49, .042, .044, -.002], [1.545, .04, .042, .004]], fine ? 10 : 4, SKIN);
  const skull = [[1.502, .012, .012, .052], [1.515, .045, .038, .035], [1.545, .072, .058, .016], [1.585, .087, .07, .006], [1.622, .092, .076, 0], [1.648, .092, .077, 0], [1.672, .089, .076, -.004], [1.7, .076, .066, -.008], [1.727, .05, .044, -.008], [1.738, .002, .002, -.008]];
  const hood = kind === BURQA, jaw = woman ? .93 : 1.02;
  const angles = fine ? ANG : Array.from({ length: 7 }, (_, i) => i / 7 * 6.28318);
  const loop = (y, rx, rz, cx) => angles.map((a) => [cx + rx * Math.cos(a), y, rz * Math.sin(a)]);
  // brow out, eyes set in, nose, lips and chin brought forward
  const face = ([x, y, z], a) => {
    const c = Math.cos(a); if (!fine || c < .2) return [x, y, z];
    const az = Math.abs(z), nose = y < 1.574 || y > 1.645 ? 0 : lerpAt([[1.574, 0], [1.583, .019], [1.591, .022], [1.605, .015], [1.625, .007], [1.645, 0]], y)[1];
    const push = .006 * bump(y - 1.648, .011) - .008 * bump(y - 1.624, .01) * bump(az - .032, .017) + nose * bump(z, .011 + (1.6 - Math.min(y, 1.6)) * .2)
      + .0045 * bump(y - 1.561, .0045) * bump(z, .019) + .0035 * bump(y - 1.546, .0045) * bump(z, .017) - .002 * bump(y - 1.553, .003) * bump(z, .02) + .006 * bump(y - 1.515, .01) * bump(z, .028);
    return [x + push * Math.min(1, (c - .2) * 2), y, z];
  };
  M.zone = Z.head;
  const ys = fine ? [1.502, 1.513, 1.526, 1.538, 1.546, 1.553, 1.561, 1.569, 1.577, 1.584, 1.592, 1.604, 1.615, 1.625, 1.636, 1.648, 1.66, 1.677, 1.698, 1.716, 1.73, 1.738] : [1.505, 1.585, 1.69, 1.737];
  M.skin(ys.map((y) => { const [, rx, rz, cx] = lerpAt(skull, y); return loop(y, rx, rz * (y < 1.57 ? jaw : 1), cx).map((p, i) => face(p, angles[i])); }), SKIN);
  M.zone = Z.skin; if (fine) mirrored((s) => M.skin([[[-.008, 1.645, s * .074], [-.022, 1.626, s * .08]], [[.006, 1.628, s * .086], [-.014, 1.626, s * .092]], [[.006, 1.6, s * .083], [-.014, 1.601, s * .089]], [[.002, 1.584, s * .072], [-.012, 1.589, s * .076]]], SKIN, false, [0, 0, 0]));
  if (fine) mirrored((s) => M.flat([[-.008, 1.645, s * .074], [.006, 1.628, s * .086], [.006, 1.6, s * .083], [.002, 1.584, s * .072]], [1, 0, s * .4], SKIN));   // close the ear to the head
  // hair (or the burqa's hood): a slightly larger shell, left off the face
  const shell = skull.map(([y, rx, rz, cx]) => [y > 1.7 ? y + .012 : y, rx * 1.085 + .004, rz * 1.095 + .004, cx - .006]);
  if (hood) M.zone = Z.burqa, M.skin(shell.map(([y, rx, rz, cx]) => loop(y, rx, rz, cx)), (r, i) => { const front = Math.cos(angles[i]) + Math.cos(angles[(i + 1) % angles.length]), y = (skull[r][0] + skull[r + 1][0]) / 2; return front > 1.1 && y > 1.52 && y < 1.68 ? null : TOP; });
  else {
    M.zone = Z.hair;
    // the lowest the hair comes, all the way round: off the forehead, down at the temples, lowest at the nape
    const line = woman ? [[1, 1.69], [.75, 1.682], [.45, 1.662], [.1, 1.575], [-.4, 1.52], [-1, 1.505]] : [[1, 1.699], [.75, 1.694], [.45, 1.67], [.1, 1.645], [-.4, 1.578], [-1, 1.562]];
    const low = (c) => { let k = 0; while (k < line.length - 2 && c < line[k + 1][0]) k++; const [c0, y0] = line[k], [c1, y1] = line[k + 1]; return y0 + (y1 - y0) * (c0 - c) / (c0 - c1); };
    const steps = fine ? 6 : 2, rows = [];
    for (let j = 0; j <= steps; j++) rows.push(angles.map((t) => {
      const c = Math.cos(t), from = low(c), y = from + (1.752 - from) * Math.sin(j / steps * 1.5708);
      // flush with the skin at the hairline, so the edge is not a shelf; full above it
      const [, rx, rz, cx] = lerpAt(j ? shell : skull, y), lift = j === 0 ? 1 : j === 1 ? 1.0 : j < steps ? 1.04 : 1, out = j ? 0 : .0012;
      return [cx + (rx * lift + out) * c, y, (rz * lift + out) * Math.sin(t)];
    }));
    M.skin(rows, HAIR);
  }
  if (hood) M.zone = Z.burqa, tube(M, [[1.27, .115, .2], [1.4, .11, .19], [1.49, .075, .12, -.01], [1.56, .08, .08, -.03]], fine ? 18 : 7, TOP, { fold: (k) => (k === 0 && fine ? .05 : 0) });
  if (!hood && (kind !== OFFICE || !fine)) {                    // at the middle level one body serves everybody, so it carries all three
    M.zone = Z.hair;
    rig(6, null, BUN); tube(M, fine ? [[1.5, .012, .012, -.09], [1.525, .037, .044, -.096], [1.565, .052, .06, -.1], [1.61, .047, .054, -.094], [1.648, .012, .012, -.076]] : [[1.5, .02, .02, -.09], [1.57, .05, .058, -.097], [1.65, .012, .012, -.075]], fine ? 9 : 3, HAIR);
    rig(6, null, PLAIT); tube(M, fine ? [[1.1, .003, .004, -.142], [1.13, .012, .016, -.142], [1.19, .011, .014, -.142], [1.23, .019, .025, -.144], [1.28, .015, .02, -.142], [1.33, .023, .03, -.14], [1.39, .018, .025, -.136], [1.45, .028, .035, -.118], [1.52, .033, .044, -.095], [1.6, .026, .04, -.078]]
      : [[1.12, .006, .008, -.15], [1.3, .028, .036, -.148], [1.48, .036, .048, -.11], [1.6, .028, .042, -.08]], fine ? 7 : 3, HAIR);
    rig(6, null, LONG); M.skin((fine ? [[1.25, -.138, .085], [1.36, -.142, .105], [1.46, -.108, .098], [1.54, -.09, .092], [1.64, -.082, .09]] : [[1.25, -.15, .09], [1.45, -.125, .11], [1.64, -.082, .09]])
      .map(([y, x, hw]) => (fine ? [-1, -.7, 0, .7, 1] : [-1, 0, 1]).map((k) => [x + (k ? (Math.abs(k) === 1 ? .05 : .012) : -.004), y, hw * k])), HAIR, false, [0, 0, 0]);
  }
  if (fine && !hood) {                                          // spectacles, for those who wear them
    rig(6, null, GLASSES); M.zone = 0;
    mirrored((s) => {
      const eye = (k) => Array.from({ length: 8 }, (_, i) => { const a = i / 8 * 6.28318 + .39; return [.101 - .012 * Math.abs(Math.cos(a)) * k, 1.623 + .0125 * k * Math.sin(a), s * .033 + .019 * k * Math.cos(a)]; });
      M.skin([eye(.84), eye(1)], FRAME, true, [0, 0, 0]);
      ribbon(M, [[.092, 1.628, s * .052], [.07, 1.63, s * .074], [-.012, 1.628, s * .092]], .0018, FRAME, [0, 1, 0]);
    });
    ribbon(M, [[.103, 1.629, -.014], [.11, 1.633, 0], [.103, 1.629, .014]], .0016, FRAME, [0, 1, 0]);
  }
  if (fine && !hood && !woman) { M.zone = 0; rig(6, null, CAP); tube(M, [[1.684, .097, .083], [1.722, .09, .075, -.005], [1.757, .05, .042, -.008], [1.764, .002, .002, -.008]], 10, ACC); M.flat([[.085, 1.686, -.055], [.15, 1.678, -.03], [.15, 1.678, .03], [.085, 1.686, .055]], [0, 1, 0], ACC); }
  M.zone = 0;

  // ---- what they carry
  rig(0, null, PACK);
  tube(M, [[1.02, .02, .08, -.15], [1.06, .07, .13, -.165], [1.3, .075, .13, -.17], [1.41, .045, .1, -.14], [1.43, .01, .04, -.12]], fine ? 10 : 4, ACC, { square: .4 });
  if (fine) mirrored((s) => ribbon(M, [[-.116, 1.4, s * .098], [-.03, 1.47, s * .096], [.06, 1.45, s * .1], [.107, 1.39, s * .106], [.134, 1.3, s * .116], [.106, 1.15, s * .146]], .015, STRAP));
  rig(0, null, SHOULDER);
  tube(M, [[.82, .03, .08, -.01, -.255], [.85, .058, .11, -.01, -.262], [1.0, .055, .11, -.01, -.255], [1.05, .02, .09, -.01, -.242]], fine ? 8 : 4, ACC, { square: .4 });
  if (fine) ribbon(M, [[-.02, 1.04, -.25], [-.03, 1.3, -.235], [0, 1.47, -.16], [.03, 1.3, -.235], [.02, 1.04, -.25]], .012, DARK, [0, 0, 1]);
  if (fine) { rig(3, ELB, CARRY); const cb = M.rig; M.rig = (x, y, z) => { const r = cb(x, y, z); r[1] = 1; return r; };
  tube(M, [[.5, .05, .08, 0, -.27], [.53, .075, .11, 0, -.275], [.68, .055, .09, 0, -.265], [.72, .02, .06, 0, -.25]], fine ? 8 : 4, ACC, { square: .5 });
  ribbon(M, [[0, .71, -.3], [0, .8, -.245], [0, .71, -.21]], .006, DARK, [1, 0, 0]); }
  rig(0, null, UMBRELLA);
  const um = fine ? 10 : 5, dome = (y, r) => ring([y, r, r, .24, .12], um);
  M.skin([dome(1.9, .52), dome(2.02, .34), dome(2.09, .002)], (r, i) => ACC);
  tube(M, [[1.18, .008, .008, .32, .205], [2.1, .008, .008, .235, .115]], 4, STEEL);
  if (!fine) return M;
  rig(4, null, PHONE); const ph = M.rig; M.rig = (x, y, z) => { const r = ph(x, y, z); r[1] = 1; return r; };
  const pz = (woman ? .163 : .188) + .02;
  // the phone is tipped back in the resting hand, so that it stands upright once the forearm is raised
  const held = ([x, y, z]) => { const c = Math.cos(-1.6), t = Math.sin(-1.6); return [(x * c - (y - .8) * t), .8 + x * t + (y - .8) * c, z]; };
  const slab = (y) => [[.024, y, pz - .034], [.038, y, pz - .034], [.038, y, pz + .034], [.024, y, pz + .034]].map(held);
  M.skin([slab(.73), slab(.865)], PHONEC);
  const back = held([0, 1.8, 0]), o = held([0, .8, 0]);
  M.flat(slab(.865), [back[0] - o[0], back[1] - o[1], 0], PHONEC);
  return M;
}

export const personGeo = (T, kind = 0, lod = 0) => body(kind, lod).geometry();

/* ---------- the pose ---------- */
const HEAD_V = `
attribute vec4 aC4, aRig, aAcc, aAnim, aTint, aTint2, aSkin, aHair;   // the spare w: a seed, the paunch, face bits, the build
varying vec3 vCol, vAlt, vRest; varying float vFade, vPaint, vZone; varying vec2 vLook;
void bend(inout vec3 p, inout vec3 n, vec2 o, float a) {          // turn in the plane the walk is in; a > 0 swings the low end forward
  float c = cos(a), s = sin(a); vec2 q = p.xy - o;
  p.xy = o + vec2(q.x * c - q.y * s, q.x * s + q.y * c); n.xy = vec2(n.x * c - n.y * s, n.x * s + n.y * c);
}
void turn(inout vec3 p, inout vec3 n, float a) { float c = cos(a), s = sin(a); p.xz = vec2(c * p.x + s * p.z, c * p.z - s * p.x); n.xz = vec2(c * n.x + s * n.z, c * n.z - s * n.x); }
// where a foot is (x ahead of the hip, y lifted): planted while the body passes over it, then swung through
vec2 footAt(float ph, float D) {
  float p = fract(ph);
  if (p < .6) return vec2(D * (.3 - p), 0.0);
  float u = (p - .6) / .4; return vec2(D * .3 * (2.0 * u * u * (3.0 - 2.0 * u) - 1.0), sin(3.14159 * u) * .085);
}
float thigh(vec2 foot, float drop) { float dy = ${ANKLE} + foot.y - (${HIP} - drop); return atan(foot.x, -dy) + acos(min(length(vec2(foot.x, dy)), .839) / .84); }`;
const POSE = `
float bone = aRig.x, low = aRig.y, mode = aAnim.y, D = aAnim.z, seed = aAnim.x;
float walk = step(.5, mode) * step(mode, 1.5), flr = step(4.5, mode), sit = max(step(1.5, mode) * step(mode, 2.5), flr), talk = step(2.5, mode) * step(mode, 3.5), phone = step(3.5, mode) * (1.0 - flr);
float flags = aAnim.w, hasPhone = mod(floor(flags / 8.0), 2.0), hasUmbrella = mod(floor(flags / 4.0), 2.0), hasCarry = mod(floor(flags / 64.0), 2.0);
if (aRig.w > 0.0 && mod(floor(flags / aRig.w), 2.0) < .5) transformed = vec3(0.0, 1.0, 0.0);
else {
  float h = aTint.w, h2 = fract(h * 7.31), h3 = fract(h * 17.77), h4 = fract(h * 41.3);
  // ---- this person's build: fuller or thinner all over, and a paunch on some
  float zone = floor(mod(aC4.a + .5, 256.0) / 8.0), side_ = sign(transformed.z), build = aHair.w;
  if (aRig.w == 1.0 || aRig.w == 64.0) transformed.z += side_ * max(build, 0.0) * 1.6;            // bags clear of the body
  else if (aRig.w == 2.0) transformed.x += sign(transformed.x) * max(build, 0.0) * 1.4;   // the rucksack behind, its straps in front
  else if (bone != 6.0) {
    float k = zone == 17.0 ? .4 : zone == 18.0 || zone == 20.0 ? .15 : bone == 3.0 || bone == 4.0 ? .5 : 1.0;
    transformed.xz += objectNormal.xz * build * k;
    if (bone == 3.0 || bone == 4.0) transformed.z += side_ * build * .9;
  } else transformed.xz += objectNormal.xz * build * .22;
  if (bone == 0.0 || bone == 5.0) {
    float belly = (transformed.y - 1.08) / .11;
    transformed.x += aTint2.w * exp(-belly * belly) * smoothstep(-.02, .08, transformed.x);
  }
  if (aRig.w == 512.0 || aRig.w == 1024.0) transformed.x -= max(build, 0.0) * 1.3;    // hair down the back stays outside a broad back
  if (bone == 6.0 && transformed.y > 1.495) {                    // no two heads alike: width, jaw, length of the face, nose
    float f1 = fract(h * 53.7), f2 = fract(h * 97.1), f3 = fract(h * 131.3), f4 = fract(h * 173.9);
    float low_ = 1.0 - smoothstep(1.53, 1.625, transformed.y);
    transformed.z *= (.93 + .15 * f1) * (1.0 + (f2 - .5) * .3 * low_);
    float lean = step(256.0, aC4.a + .5) * .2 * max(0.0, position.y - ${HIP});          // the old lean forward: shape about their own middle
    transformed.x = (transformed.x - lean) * (1.0 + (f4 - .5) * .07);
    if (zone == 14.0 || zone == 15.0) transformed.y -= (f3 - .45) * .022 * low_;
    if (zone == 14.0 && transformed.x > .09 && abs(position.z) < .017 && position.y > 1.572 && position.y < 1.635) {
      transformed.x += (transformed.x - .09) * (f2 * 1.0 - .4); transformed.z *= .8 + .65 * f4;
    }
    transformed.x += lean;
  }
  if (zone == 14.0 && floor(mod((aSkin.w + .5) / 2.0, 4.0)) == 3.0) transformed += objectNormal * .007 * (1.0 - smoothstep(1.545, 1.565, transformed.y)) * step(0.0, transformed.x);   // a full beard has some body
  float still = (1.0 - walk) * (1.0 - sit);
  vec2 fl = vec2(.035 + (h2 - .5) * .06, 0.0), fr = vec2(-.035 + (h3 - .5) * .05, 0.0); float ph = seed / 6.28318, drop = 0.0;
  if (bone == 1.0 || bone == 2.0) transformed.z += side_ * still * (h4 - .3) * .07 * clamp((.66 - transformed.y) / .66, 0.0, 1.0);   // feet together or apart
  if (bone == 1.0 || bone == 2.0) transformed.z -= side_ * (.012 + max(-build, 0.0)) * smoothstep(.55, .8, transformed.y);   // the thighs meet, thin or not
  if (walk > .5) {
    fl = footAt(ph, D); fr = footAt(ph + .5, D);
    drop = max(0.0, ${HIP} - min(${ANKLE} + fl.y + sqrt(.7056 - fl.x * fl.x), ${ANKLE} + fr.y + sqrt(.7056 - fr.x * fr.x)));
  }
  drop = mix(drop, mix(${HIP} - .56, ${HIP} - .13, flr), sit);
  float right = step(0.0, transformed.z);
  vec2 foot = bone == 1.0 ? fl : bone == 2.0 ? fr : right > .5 ? fr : fl;
  bool leg = bone == 1.0 || bone == 2.0 || (bone == 5.0 && sit > .5 && transformed.y < ${HIP});
  if (leg) {
    float dy = ${ANKLE} + foot.y - (${HIP} - drop), a0 = atan(foot.x, -dy), b = acos(min(length(vec2(foot.x, dy)), .839) / .84);
    float th = mix(a0 + b, 1.5, sit), kn = mix(-2.0 * b, mix(-1.45, -2.85, flr), sit);
    if (flr > .5) turn(transformed, objectNormal, (right - .5) * -1.9);            // knees apart, feet tucked under
    if (bone == 5.0) low = clamp((${KNEE} - transformed.y) / .2 + .5, 0.0, 1.0);
    if (aRig.z > .5) bend(transformed, objectNormal, vec2(0.0, ${ANKLE}), -(th + kn));
    bend(transformed, objectNormal, vec2(0.0, ${KNEE}), kn * low);
    bend(transformed, objectNormal, vec2(0.0, ${HIP}), th);
  } else if (bone == 5.0 && low > .5) {                          // a tunic: its front goes with the leading thigh, its back with the other
    if (walk > .5 && transformed.y < ${HIP}) {
      float thl = thigh(fl, drop), thr = thigh(fr, drop), front = smoothstep(-.06, .06, transformed.x);
      bend(transformed, objectNormal, vec2(0.0, ${HIP}), mix(min(min(thl, thr), 0.0), max(max(thl, thr), 0.0), front));
    }
  } else if (bone == 5.0) {                                      // a long skirt carried along by the foot under it
    float k = clamp((${HIP} - transformed.y) / ${HIP}, 0.0, 1.0);
    transformed.x += mix(fl.x, fr.x, smoothstep(-.11, .11, transformed.z)) * k * .8 * walk;
  }
  if (bone == 3.0 || bone == 4.0) {
    float r = bone - 3.0, swing = mix(fl.x, fr.x, r);
    float sa = (h2 - .5) * .12 * still - walk * swing / max(D, .1) * (.6 + h3 * .7), el = .06 + h4 * .32 + max(sa, 0.0) * .7;
    float hang = clamp((${SHO} - transformed.y) / .55, 0.0, 1.0), away = (h2 - .35) * .06 * (1.0 - sit);
    // some stand with their hands behind them, some with them together in front
    float behind = step(.86, h3) * still * (1.0 - talk) * (1.0 - hasCarry) * (1.0 - hasPhone) * (1.0 - hasUmbrella);
    float front = step(h3, .1) * still * (1.0 - talk) * (1.0 - hasCarry) * (1.0 - hasPhone) * (1.0 - hasUmbrella);
    sa = mix(mix(sa, -.34, behind), .2, front); el = mix(mix(el, .3, behind), .55, front);
    away = mix(away, -.1, max(behind, front));
    transformed.z += side_ * hang * away;
    sa = mix(sa, .42, sit); el = mix(el, .75, sit);
    if (r > .5) {
      if (talk > .5) { sa = .3 + .12 * sin(uTime * 1.7 + seed); el = 1.25 + .4 * sin(uTime * 2.3 + seed * 3.0); }
      if (hasPhone > .5) { sa = walk > .5 ? .3 : .28; el = walk > .5 ? 2.45 : phone > .5 ? 1.45 : 2.45; }
      if (hasUmbrella > .5) { sa = .28; el = 1.75; }
    } else { if (talk > .5 && fract(seed) > .5) { el = .9; sa = .15; } if (hasCarry > .5) { sa *= .4; el = .06; } }
    bend(transformed, objectNormal, vec2(0.0, ${ELB}), el * low);
    bend(transformed, objectNormal, vec2(.0, ${SHO}), sa);
  }
  if (bone == 6.0) {
    float yaw = (talk + (1.0 - walk) * (1.0 - phone) * .6) * .32 * sin(uTime * .55 + seed * 2.0) + (h4 - .5) * (walk > .5 ? .3 : .7);
    bend(transformed, objectNormal, vec2(0.0, 1.49), (h2 - .5) * .14);                // chin up or down
    float tilt = (h3 - .5) * .13, c_ = cos(tilt), s_ = sin(tilt); vec2 q_ = vec2(transformed.z, transformed.y - 1.49);
    transformed.z = q_.x * c_ + q_.y * s_; transformed.y = 1.49 + q_.y * c_ - q_.x * s_;
    if (hasPhone > .5 && phone > .5) bend(transformed, objectNormal, vec2(0.0, 1.5), -.32);
    turn(transformed, objectNormal, yaw);
  }
  if (bone == 0.0 || bone == 3.0 || bone == 4.0 || bone == 6.0) {
    float t = walk * (fr.x - fl.x) / max(D, .1) * mix(-.11, .14, smoothstep(${HIP}, ${SHO}, transformed.y)) * (bone == 6.0 ? .2 : 1.0);
    turn(transformed, objectNormal, t);                          // hips one way, shoulders the other
    transformed.y -= drop;
    transformed.z += (1.0 - walk) * (1.0 - sit) * sin(uTime * .5 + seed) * .012 * smoothstep(${HIP}, 1.6, transformed.y);
  } else transformed.y -= drop;
}
float paint = mod(aC4.a + .5, 8.0) - .5;
vZone = floor(mod(aC4.a + .5, 256.0) / 8.0);
vRest = position; vRest.x -= step(256.0, aC4.a + .5) * (aRig.x == 1.0 || aRig.x == 2.0 || aRig.x == 5.0 ? 0.0 : .2 * max(0.0, position.y - ${HIP}));
vLook = vec2(aTint.w, aSkin.w);
vAlt = vZone == 14.0 || vZone == 15.0 ? aHair.rgb : aAcc.rgb;
vCol = paint < .5 ? aC4.rgb : aC4.rgb * (paint < 1.5 ? aTint.rgb : paint < 2.5 ? aTint2.rgb : paint < 3.5 ? aSkin.rgb : paint < 4.5 ? aHair.rgb : aAcc.rgb);
vCol *= .84 + .16 * smoothstep(0.0, 1.25, position.y);
vFade = aAcc.a; vPaint = paint;`;

/* ---------- cloth, skin and hair, painted on the rest pose so they move with the body ---------- */
const FRAG_HEAD = `
varying vec3 vCol, vAlt, vRest; varying float vFade, vPaint, vZone; varying vec2 vLook;
float pHeight = 0.0;                                             // metres the folds stand out, for the light
float px_;                                                       // metres of body under one pixel
float see(float w) { return 1.0 - smoothstep(w * .3, w * .9, px_); }        // may a mark this wide be drawn
float line_(float d, float w) { return (1.0 - smoothstep(w - px_ * .7, w + px_ * .7, abs(d))) * see(w * 3.0); }
float disc_(float d, float r) { return (1.0 - smoothstep(r - px_ * .7, r + px_ * .7, d)) * see(r * 1.6); }
float win(float d, float w) { d /= w; return exp(-d * d); }
// a repeating stripe of period T, part k of it; far off it settles to its mean
float stripe(float u, float T, float k) {
  float t = fract(u / T), a = px_ / T;
  return mix(smoothstep(.5 * k - a, .5 * k + a, .5 - abs(t - .5)) * -1.0 + 1.0, k, smoothstep(.15, .4, a));
}`;

const FRAG = `
vec3 col = vCol, p = vRest; int zone = int(vZone + .5); float paint = floor(vPaint + .5);
float h = vLook.x, feat = floor(vLook.y + .5), woman = mod(feat, 2.0);
px_ = max(length(dFdx(p)), length(dFdy(p))) + 1e-5;
float zc = zone == 7 || zone == 8 || zone == 9 ? .092 : zone == 10 ? .2 : 0.0;          // the middle of this limb
float lz = p.z - sign(p.z) * zc, ang = atan(lz, p.x), az = abs(p.z), y = p.y, x = p.x;
float u = ang * .14;                                             // round the body, in metres near enough
float rough = .9, fold = see(.02), up = 1.0;
bool isTop = paint == 1.0, isLow = paint == 2.0, cloth = isTop || isLow || paint == 5.0 || (paint == 0.0 && zone > 0);

// ---- prints and weaves
if (cloth) {
  float top = mod(floor(feat / 64.0), 4.0), low = mod(floor(feat / 256.0), 4.0);
  float pat = isTop && zone != 7 && zone != 8 && zone != 9 && zone != 12 ? top : isLow && (zone == 9 || zone == 6) ? low : 0.0;
  float lum = dot(col, vec3(.3, .6, .1));
  vec3 other = lum < .2 ? mix(col, vec3(.62, .58, .48), .6) : col * .38;
  if (pat == 1.0) {                                              // checks
    float T = h > .5 ? .0367 : .055;
    float a = stripe(u, T, .42), b = stripe(y, T, .42);
    col = mix(col, other, (a + b) * .34);
    col = mix(col, vAlt, (stripe(u + T * .5, T, .08) + stripe(y + T * .5, T, .08)) * .4);
  } else if (pat == 2.0) {                                       // stripes, up and down on shirts and kurtas, across on tees
    float w = zone == 2 ? y : u;
    col = mix(col, other, zone == 2 ? stripe(w, .065, .45) * .8 : stripe(w, h > .5 ? .022 : .0352, .3) * .75);
  } else if (pat == 3.0) {                                       // small flowers or butis
    vec2 g = vec2(u, y) / (h > .5 ? .044 : .055); g.x += .5 * mod(floor(g.y), 2.0);
    vec2 c = fract(g) - .5 + (h22(floor(g)) - .5) * .22; float d = length(c), a_ = px_ / .05, turn_ = h21(floor(g)) * 6.28;
    float m = 1.0 - smoothstep(.17 - a_, .17 + a_, length(mat2(cos(turn_), -sin(turn_), sin(turn_), cos(turn_)) * c * vec2(1.3, .85)));      // a little leaf, each turned its own way
    m = mix(m, .09, smoothstep(.12, .3, a_));
    col = mix(col, mix(other, vAlt, step(.45, h)), m * .85);
    col = mix(col, vec3(.7, .55, .2), disc_(d * .05, .0022) * .6);
  }
  // the grain of the cloth
  col *= 1.0 + (vnoise(vec2(u, y) * 260.0) - .5) * .16 * see(.008) + (vnoise(vec2(u * 3.0, y) * 22.0) - .5) * .1 * see(.05);
}
float wob = vnoise(vec2(u * 22.0 + h * 31.0, y * 9.0)) * 6.0;     // so no two creases run level
fold *= .25 + .75 * smoothstep(.3, .75, vnoise(vec2(u * 17.0 - h * 13.0, y * 23.0)));    // and they come in patches
if (zone >= 1 && zone <= 5) {                                    // ---- the body of a garment
  float waist = win(y - 1.065, .045) * sin(y * 150.0 + wob * 1.3);
  float pit = win(az - .13, .04) * win(y - 1.29, .07) * sin((y - az * .9) * 170.0 + wob * .5);
  pHeight += (waist * .0045 + pit * .003 + (vnoise(vec2(u * 16.0, y * 30.0) + h * 9.0) - .5) * .006) * fold;
  col *= 1.0 - .24 * win(az - .165, .028) * smoothstep(1.0, 1.1, y) * (1.0 - smoothstep(1.3, 1.4, y));      // under the arm
  col *= 1.0 - .18 * line_(y - 1.418 + az * .12, .0022) * step(.05, az);                  // shoulder seam
  col *= 1.0 - .14 * line_(x, .002) * step(.1, az) * step(y, 1.32);                       // side seam
}
if (zone == 1 && x > 0.0 && isTop) {                             // shirt: placket, buttons, pocket
  col *= 1.0 - .28 * line_(az - .013, .0014) * step(y, 1.46);
  float b = length(vec2(p.z, mod(y - 1.03, .075) - .0375));
  col = mix(col, dot(col, vec3(.33)) > .3 ? col * .35 : vec3(.6), disc_(b, .0052) * step(y, 1.43) * step(1.04, y));
  vec2 q = abs(vec2(p.z - .075, y - 1.29)) - vec2(.034, .036);
  col *= 1.0 - .25 * line_(max(q.x, q.y), .0014) * step(.3, fract(h * 5.0));
}
if (zone == 2 && isTop) {                                        // tee: the rib round the neck and a print on some
  float d = length(vec2(p.z * .9, (y - 1.51) * 1.25));
  col *= 1.0 - .3 * line_(d - .072, .007) - .15 * line_(y - 1.035, .003);
  if (fract(h * 11.0) < .3 && x > 0.0) {
    float band = line_(y - 1.285, .03) * (1.0 - .8 * line_(y - 1.285, .008)) * step(az, .13);
    col = mix(col, mix(vec3(.7, .66, .55), vAlt, step(.15, fract(h * 29.0))), band * .75);
  }
}
if ((zone == 3 || zone == 4) && x > 0.0 && isTop) {
  if (zone == 3) {                                               // kurta: a short placket with buttons
    col *= 1.0 - .3 * line_(az - .014, .0016) * step(1.27, y) - .3 * line_(y - 1.27, .002) * step(az, .015);
    col = mix(col, col * .35 + .04, disc_(length(vec2(p.z, mod(y - 1.29, .055) - .0275)), .005) * step(1.29, y) * step(y, 1.46));
    col *= 1.0 - .25 * line_(y - 1.462, .0022);
  } else {                                                       // salwar kameez: work round the neckline
    float d = length(vec2(p.z, (y - 1.5) * .85)) - .074;
    float work = win(d, .012) * (.55 + .45 * mix(.5, step(.5, fract(atan(y - 1.5, p.z) * 14.0)), see(.01)));
    col = mix(col, mix(vAlt, vec3(.65, .48, .16), step(.5, fract(h * 13.0))), work * .85);
    col *= 1.0 - .12 * line_(x - .06 - (az - .04) * .4, .0025) * step(y, 1.3);
  }
}
if (zone == 6) {                                                 // ---- saree: pleats, the fall of the cloth, a zari border
  float a = atan(p.z, p.x), front = smoothstep(.09, .03, abs(p.z - .02)) * step(0.0, x);
  float pleat = abs(fract((p.z + .2 * p.z * (1.0 - y)) * 34.0 + .3) - .5) * 2.0;
  float hang = sin(a * 17.0 + wob * .7) * (1.0 - front);
  pHeight += (hang * .006 * smoothstep(1.02, .5, y) + (pleat - .5) * .009 * front + sin((y + a * .12) * 75.0 + wob) * win(y - .93, .09) * .004) * fold;
  col *= 1.0 - (.2 * (1.0 - pleat) * front + .1 * max(-hang, 0.0) * (1.0 - front)) * smoothstep(1.02, .7, y);
  col *= 1.0 - .2 * line_(y - 1.025, .006);
}
if (zone == 6 || zone == 13) {
  if (zone == 6 && y < .175) col = mix(col, vAlt, smoothstep(.175, .165, y));
  if (zone == 6) {
    float zari = max(max(line_(y - .175, .006), line_(y - .062, .004)),
      win(y - .118, .022) * mix(.4, step(.55, abs(fract((u + y) * 26.0) - .5) + abs(fract((u - y) * 26.0) - .5)), see(.012)));
    zari *= step(.3, fract(h * 3.1) + .2);
    col = mix(col, vec3(.6, .42, .1), zari * .85); rough = mix(rough, .45, zari);
  }
}
if (zone == 7 || zone == 8 || zone == 9) {                       // ---- legs
  float knee = win(y - .5, .06) * sin(y * 165.0 + wob) * (x < 0.0 ? 1.0 : .35);
  float ankle = win(y - .14, .055) * sin(y * 210.0 + wob * 1.4);
  float lap = win(y - .86, .05) * step(0.0, x) * sin((y - abs(lz) * .7 - az * .5) * 190.0);
  pHeight += (knee * .004 + ankle * (zone == 9 ? .0045 : .0028) + lap * .0025 + (vnoise(vec2(u * 18.0, y * 14.0) + h * 5.0) - .5) * .005) * fold;
  if (isLow) {
    col *= 1.0 - .2 * line_(x, .002) * step(.03, sign(p.z) * lz);                               // outer seam
    col *= 1.0 - .22 * win(sign(p.z) * lz + .06, .035) * step(.5, y);                              // between the legs
    if (zone == 7) { float press = line_(lz, .0022) * step(0.0, x) * step(y, .84); col *= 1.0 + .3 * press; pHeight += .0015 * press * fold; }
    if (zone == 8 && col.b > col.r * 1.25) {                     // denim: twill, worn pale on the thighs and knees, stitched
      float wear = (win(y - .7, .13) + win(y - .5, .05) * .7) * smoothstep(.0, .06, x);
      col = mix(col, vec3(.22, .27, .34), wear * .4);
      col *= 1.0 + (vnoise(vec2((u + y) * 420.0, (u - y) * 90.0)) - .5) * .35 * see(.006);
      col = mix(col, vec3(.45, .3, .1), line_(x - .006, .0012) * step(.03, sign(p.z) * lz) * .6);
      col *= 1.0 - .18 * line_(y - .115, .002);
    }
  }
}
if (zone == 9) col *= 1.0 - .38 * smoothstep(.3, .6, y) * (1.0 - step(.62, y));       // in the shade of the kameez
if (zone == 10) {                                                // ---- sleeves
  float el = win(y - 1.13, .05) * sin(y * 200.0 + ang * 2.0 + wob) * (x > 0.0 ? 1.0 : .45);
  float sh = win(y - 1.35, .05) * sin((y + x * .5) * 150.0 + wob) * .5;
  pHeight += (el * .0035 + sh * .002 + (vnoise(vec2(u * 24.0, y * 35.0) + h * 3.0) - .5) * .004) * fold * (paint == 3.0 ? 0.0 : 1.0);
  col *= 1.0 - .16 * step(sign(p.z) * lz, -.01) * smoothstep(1.4, 1.3, y);             // the side against the body
  if (isTop) col *= 1.0 - .25 * line_(y - .9, .0022) - .15 * line_(y - 1.405, .002);
  if (isTop) col *= 1.0 - .22 * line_(y - 1.212, .003);
  if (paint == 2.0) col = mix(col, vec3(.55, .38, .1), line_(y - 1.212, .006) * step(.4, fract(h * 3.1)));   // blouse sleeve edging
}
if (zone == 11) {                                                // ---- the kurta below the waist
  float a = atan(p.z, p.x), hang = sin(a * 13.0 + wob * .8 + h * 6.0);
  pHeight += (hang * .0055 * smoothstep(1.02, .65, y) + sin((y + abs(p.z) * .25) * 130.0 + wob) * win(y - .96, .06) * .0035) * fold;
  col *= 1.0 - .09 * max(-hang, 0.0) * smoothstep(1.0, .65, y);
  float slit = line_(x, .0035) * step(.1, az) * step(y, .8);
  col *= 1.0 - .55 * slit - .22 * line_(y - .61, .002) - .2 * smoothstep(.62, .55, y) * step(x, 0.0);
  if (paint == 5.0 && zone == 11) col = mix(col, vec3(.6, .42, .1), line_(y - .57, .004));
}
if (zone == 12) {                                                // ---- burqa: long soft folds and the seam down the front
  float a = atan(p.z, p.x), hang = sin(a * 11.0 + wob * .6 + h * 4.0);
  pHeight += hang * .006 * smoothstep(1.2, .6, y) * fold;
  col *= 1.0 + .35 * hang * smoothstep(1.2, .6, y);
  col += vec3(.014) * line_(p.z, .0025) * step(0.0, x) * step(y, 1.42) + vec3(.012) * line_(y - 1.2 - az * .25, .0025);
}
if (zone == 19) {                                                // the buckle
  float buckle = step(0.0, x) * step(az, .024);
  col = mix(col + vec3(.01) * line_(y - .982, .013), vec3(.32, .28, .2), buckle * see(.015) * (1.0 - step(az, .014) * step(abs(y - .982), .009)));
  rough = .5;
}
if (zone == 20) { col *= 1.0 + .5 * line_(y - .016, .004); col *= 1.0 - .4 * line_(x - .06, .0015) * step(.05, y); rough = .55; }

// ---- skin
if (paint == 3.0) {
  rough = .62;
  col *= 1.0 + (vnoise(p.xy * 45.0 + p.z * 31.0) - .5) * .07 * see(.02);
  col *= mix(vec3(1.0), vec3(1.1, .9, .85), win(y - 1.13, .03) * .7 + win(y - .5, .03) * .5);
  if (zone == 16 || zone == 1 || zone == 5) col *= 1.0 - .34 * smoothstep(1.47, 1.515, y);           // under the chin
  if (zone == 5) col *= 1.0 - .2 * smoothstep(1.06, 1.1, y);                                         // under the blouse
  if (zone == 10) col *= 1.0 - .2 * smoothstep(1.16, 1.2, y);                                        // under the sleeve
  if (zone == 17) {
    col *= mix(vec3(1.0), vec3(1.05, .93, .9), win(y - .81, .014) + .6 * win(y - .765, .012));        // knuckles and tips
    col *= 1.0 - .3 * line_(fract((x + .001) / .011) - .5, .08) * step(y, .8);                        // between the fingers
    if (woman > .5 && h > .55) { float bangle = line_(y - .872, .005) + line_(y - .858, .0022); col = mix(col, vAlt * .6 + vec3(.25, .14, .02), min(bangle, 1.0)); rough = mix(rough, .35, min(bangle, 1.0)); }
    else if (h < .4 && p.z < 0.0) { float band = line_(y - .868, .009); col = mix(col, vec3(.025), band); }  // a watch
  }
  if (zone == 18) col *= 1.0 - .4 * line_(fract(p.z / .016) - .5, .07) * step(.12, x);                  // toes
}
if (zone == 14) {                                                // ---- the face
  float f = step(.02, x), a = atan(p.z / .077, (p.x + .004) / .092), c = cos(a);
  float beard = mod(floor(feat / 2.0), 4.0), bindi = mod(floor(feat / 8.0), 2.0), old = mod(floor(feat / 1024.0), 2.0);
  float f1 = fract(h * 61.3), f2 = fract(h * 89.9), f3 = fract(h * 113.7), f4 = fract(h * 149.3), f5 = fract(h * 191.1);
  col *= mix(vec3(1.0), vec3(1.08, .91, .89), (win(az - .046, .018) * win(y - 1.588, .018) + .5 * win(y - 1.59, .012) * win(az, .012)) * f);   // cheeks, nose
  col *= 1.0 - .2 * win(az - .03, .017) * win(y - 1.63, .011) * f;                 // round the eyes
  col *= 1.0 - .28 * win(y - 1.576, .0035) * win(az - .008, .008) * f * see(.008);   // nostrils
  col *= 1.0 - .34 * (1.0 - smoothstep(1.502, 1.53, y));                            // the underside of the jaw
  // eyes
  float apart = .0285 + .0065 * f1;
  vec2 e = vec2(az - apart, y - 1.6245 - (az - apart) * (.2 * f2 - .04));
  float almond = length(e / vec2(.0112 + .0026 * f3, .0046 + .0018 * f4));
  float white = (1.0 - smoothstep(1.0 - px_ / .006, 1.0 + px_ / .006, almond)) * f * see(.007);
  col = mix(col, vec3(.4, .34, .31), white);
  col = mix(col, vec3(.022, .01, .006), white * disc_(length(e - vec2(-.0006, .0003)), .0052));
  col = mix(col, vec3(.02, .01, .008), line_(almond - 1.0, .2) * step(-.001, e.y) * f * .8);
  col *= 1.0 - .3 * (1.0 - see(.007)) * win(e.x, .01) * win(e.y, .007) * f;       // far off: just a soft dark
  // brows
  float bz = (az - apart) / .022, by = y - 1.6465 - .0036 * (f5 - .5) + (.0022 + .0028 * f2) * bz * bz - .0012 * bz;
  float brow = (1.0 - smoothstep(.001 + .0012 * f4, .0032 + .0014 * f4 + px_, abs(by))) * (1.0 - smoothstep(.7, 1.05, abs(bz))) * f * (.65 + .35 * f3);
  col = mix(col, vAlt * .9, brow * (woman > .5 ? .75 : .88) * (.8 + .2 * vnoise(p.zy * 900.0)));
  // lips: the corners level or turned a little up, never down
  float wide = .0195 + .0065 * f3, smile = 1.5 + 8.0 * f5 * f5, my = y - smile * az * az;
  float lw = 1.0 - smoothstep(.55, 1.0, az / wide), full = .8 + .45 * f1;
  float upper = lw * win(my - 1.5574 + .0012 * win(az, .004), .0032 * full), lower = lw * win(my - 1.5478, .0042 * full);
  vec3 lip = col * (woman > .5 ? vec3(1.02, .56, .58) : vec3(.93, .69, .68));
  col = mix(col, lip, clamp((upper + lower) * 1.1, 0.0, 1.0) * f);
  col = mix(col, col * .46, line_(my - 1.5529, .0009) * step(az, wide * .95) * f);
  col *= 1.0 - .2 * win(az - wide - .002, .0028) * win(my - 1.5535, .003) * f * see(.005);          // the dimple at each corner
  col *= mix(vec3(1.0), vec3(1.06), win(az - .042, .013) * win(y - 1.578 - smile * .0004, .008) * f);   // the cheek lifted
  // the lines age leaves
  float age = max(old, step(.78, f2) * .5);
  if (age > 0.0) {
    float fore = (line_(y - 1.668 - .0015 * sin(p.z * 140.0), .0009) + line_(y - 1.678 - .001 * sin(p.z * 110.0 + 2.0), .0009)) * (1.0 - smoothstep(.028, .045, az));
    float fold_ = line_(az - .015 - (1.578 - y) * .55, .0011) * win(y - 1.563, .012);
    float crow = (line_(y - 1.625 - (az - .048) * .35, .0007) + line_(y - 1.619 + (az - .048) * .3, .0007)) * win(az - .052, .006);
    float bag = line_(y - 1.6145 + .0035 * win(az - apart, .01), .0008) * win(az - apart, .009);
    col *= 1.0 - age * f * clamp(fore * .24 + fold_ * .3 + crow * .28 + bag * .2, 0.0, .34);
  }
  // beard, moustache, stubble
  float chin = (1.0 - smoothstep(1.56 + 22.0 * max(az - .035, 0.0) * step(0.0, x) * .045, 1.578 + max(az - .03, 0.0) * .9, y)) * smoothstep(-.02, .01, x);
  float tash = win(y - 1.5655 + az * az * 7.0, .0042) * (1.0 - smoothstep(.022, .033, az)) * f;
  float mouth = clamp((upper + lower) * 1.5, 0.0, 1.0);
  float grain = .75 + .25 * vnoise(vec2(p.z * 600.0, y * 600.0)) * see(.005);
  if (beard == 1.0) col = mix(col, vAlt, max(chin, tash) * (1.0 - mouth) * .38 * grain);
  if (beard >= 2.0) col = mix(col, vAlt, tash * grain);
  if (beard == 3.0) col = mix(col, vAlt, chin * (1.0 - mouth * f) * grain);
  if (bindi > .5) col = mix(col, vec3(.28, .008, .012), disc_(length(vec2(p.z, y - 1.6585)), .0048) * f);
  // the hairline, broken up, so the hair grows out of the skin
  float ln = woman > .5 ? (c > .45 ? mix(1.662, 1.69, (c - .45) / .55) : c > .1 ? mix(1.575, 1.662, (c - .1) / .35) : c > -.4 ? mix(1.52, 1.575, (c + .4) / .5) : 1.505)
    : (c > .45 ? mix(1.67, 1.699, (c - .45) / .55) : c > .1 ? mix(1.645, 1.67, (c - .1) / .35) : c > -.4 ? mix(1.578, 1.645, (c + .4) / .5) : 1.562);
  float n = vnoise(vec2(a * 70.0, y * 260.0)) - .5;
  float hair = smoothstep(-.009, .004, y - ln + n * .012);
  if (woman < .5) hair = max(hair, win(c - .22, .09) * smoothstep(1.595, 1.61, y) * step(y, 1.66) * .9);      // sideburns
  float bald = mod(floor(feat / 16.0), 2.0) * smoothstep(1.665, 1.69, y + n * .012) * smoothstep(-.075, -.04, p.x);
  col = mix(col, vAlt, hair * (1.0 - bald) * (.85 + .15 * n));
  rough = mix(rough, .5, bald);
}
if (zone == 15) {                                                // ---- hair: strands, a parting, a bald crown
  rough = .72;
  float a = atan(p.z, p.x + .006);
  float strand = vnoise(vec2(a * 45.0 + sin(y * 30.0 + h * 9.0) * 2.0, y * 11.0 + h * 20.0)) - .5;
  col *= 1.0 + strand * .7 * see(.008) + .2 * win(y - 1.715, .02);
  pHeight += strand * .001 * see(.008);
  float parted = mod(floor(feat / 32.0), 2.0), at = woman > .5 ? 0.0 : (h > .5 ? .028 : -.028);
  if (woman > .5 || parted > .5) col = mix(col, vec3(.13, .07, .045), line_(p.z - at, .0016) * smoothstep(1.69, 1.71, y) * step(-.04, x) * .8);
  if (mod(floor(feat / 16.0), 2.0) > .5 && y + (vnoise(vec2(a * 70.0, y * 260.0)) - .5) * .012 > 1.677 && x > -.058) discard;
}
if (pHeight != 0.0) col *= 1.0 + clamp(pHeight * 26.0, -.16, .1);
diffuseColor.rgb = col; roughnessFactor = rough;`;

// the folds catch the light: tip the normal down the slope of pHeight
const BUMP = `
vec3 sx = dFdx(-vViewPosition), sy = dFdy(-vViewPosition), r1 = cross(sy, normal), r2 = cross(normal, sx);
float det = dot(sx, r1);
vec3 grad = sign(det) * (dFdx(pHeight) * r1 + dFdy(pHeight) * r2);
if (abs(det) > 1e-12) normal = normalize(abs(det) * normal - grad);`;

const hash = (s) => { let k = 2166136261; for (let i = 0; i < s.length; i++) k = Math.imul(k ^ s.charCodeAt(i), 16777619); return (k >>> 0).toString(36); };
const material = (ctx) => ctx.material({
  key: `life-people-${hash(HEAD_V + POSE + FRAG_HEAD + FRAG + BUMP)}`, params: { roughness: .85, side: THREE.DoubleSide },
  vertexHead: HEAD_V, vertex: POSE, fragmentHead: FRAG_HEAD, normal: BUMP,
  color: `
float n_ = fract(52.9829189 * fract(dot(gl_FragCoord.xy, vec2(.06711056, .00583715))));
if (vFade >= 0.0 ? n_ >= vFade : n_ < -vFade) discard;                 // one level dithers into the next
${FRAG}`,
});

/* ---------- who they are ---------- */
const lin = (s) => s.split(' ').map((h) => new THREE.Color('#' + h).toArray());
const SKINS = lin('cb9d7c bd8d6b b07d5a a16e4c 926143 83553a 6e432f 5d3b29 b4825c 9b6a49 c29472 8a5d40');
const HAIRS = lin('0e0b0a 14100d 1c140f 0e0b0a 2a1c14'), GREYS = lin('8d8a86 b5b2ad 5f5b57');
const ACCS = lin('1d1f24 3b2a20 26405e 6e2a26 2f4a38 5a5248 8a6a3a');
const WEAR = [
  [lin('e2dfd6 aec3da 7f9cc0 d4ccbb 4f627e c2d0cc dccbc6 8d9298 34415a e2dfd6'), lin('262a34 353539 544a3c 1f222b 676154 18191c')],
  [lin('7e2c29 2a536f 396247 cfcbbf 1f2023 b37b2a 6c425e 525d66 9c4f34'), lin('31486d 273854 45607e 1b212e 343434 5a5142')],
  [lin('e2ddd0 cbbd98 8fa294 72859f a67b50 62352f 3a4452 d8d4c8'), lin('ddd8ca cbc4b0 bdb6a6 e2ddd0 31363f')],
  [lin('84222f a34e1c 1d605a 54275c 284378 a67c19 356033 964064 651c1f bfae83 2d2f55'), lin('4d1420 123c38 2c1b45 6a3410 17244a 3a1618')],
  [lin('983f62 2a716b 604480 b15f28 2b537e c3b490 6f2934 436e3e d8d3c6'), lin('d9d4c6 27272e 6b2a3f 2a465f c9bfa4')],
  [lin('141416 191b27 262120 1f1f26'), lin('141416 191b27')],
  [lin('dedbd2 dedbd2 b9cbe0'), lin('222e4c 4e2626 2c4436 3a3d44')],
  [lin('dcd8cc c4bba3 aeb2ab 9b917f 7b8794'), lin('d6d1c3 bfb8a6 55514a 2f333b')],
];
// the blouse: maroon, bottle green, purple, rust, navy, mustard, rani pink, cream, teal, red; and which suit each saree above
const BLOUSE = lin('6b1626 174a32 4a2466 9a4018 1c2c5c b07d18 a32660 cdbf96 126068 9c1c1c');
const MATCH = [[5, 1, 7], [1, 0, 4], [5, 6, 9], [5, 8, 6], [7, 9, 6], [0, 1, 9], [6, 5, 0], [8, 7, 4], [5, 7, 3], [0, 9, 1], [9, 5, 8]];
const DUPATTA = lin('d7b450 c9c2b0 8e2436 1f5c52 33406e c2617e e2ded2 c4682c');
const mix = (a, b) => { let h = Math.imul(a ^ 0x9e3779b9, 374761393) ^ Math.imul(b + 1, 668265263); h = Math.imul(h ^ h >>> 13, 1274126177); return (h ^ h >>> 16) >>> 0; };

const SKIN_ = [0, 0, 0];
const BANDS = [[22, 28], [80, 98]], FAR = 300;
const CAPS = { near: 70, mid: [700, 350], far: [2200, 900], shade: 900 };

export class People {
  constructor(ctx, group) {
    this.ctx = ctx; this.looks = Array.from({ length: 6 }, () => new Map());
    const mat = material(ctx);
    const inst = (geo, cap) => {
      const m = new THREE.InstancedMesh(geo, mat, cap);
      const add = (name, k) => { const a = new THREE.InstancedBufferAttribute(new Float32Array(cap * k), k); a.setUsage(THREE.DynamicDrawUsage); geo.setAttribute(name, a); };
      add('aTint', 4); add('aTint2', 4); add('aSkin', 4); add('aHair', 4); add('aAcc', 4); add('aAnim', 4);
      geo.userData.shared = true; m.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
      m.count = 0; m.visible = false; m.frustumCulled = false; m.receiveShadow = true; m.userData.cap = cap; group.add(m); return m;
    };
    this.near = KINDS.map((_, k) => inst(personGeo(THREE, k, 0), CAPS.near));
    this.mid = [inst(personGeo(THREE, OFFICE, 1), CAPS.mid[0]), inst(personGeo(THREE, SAREE, 1), CAPS.mid[1])];
    this.far = [inst(personGeo(THREE, OFFICE, 2), CAPS.far[0]), inst(personGeo(THREE, SAREE, 2), CAPS.far[1])];
    // a soft patch of shade under whoever is close: moving things do not redraw the shadow map
    const px = new Uint8Array(32 * 32 * 4);
    for (let y = 0; y < 32; y++) for (let x = 0; x < 32; x++) { const d = Math.hypot(x - 15.5, y - 15.5) / 15.5; px[(y * 32 + x) * 4 + 3] = Math.max(0, 1 - d) ** 1.3 * 255; }
    const tex = new THREE.DataTexture(px, 32, 32); tex.magFilter = tex.minFilter = THREE.LinearFilter; tex.needsUpdate = true;
    this.shade = new THREE.InstancedMesh(new THREE.PlaneGeometry(.9, .8).rotateX(-Math.PI / 2), new THREE.MeshBasicMaterial({ map: tex, color: 0, transparent: true, opacity: .5, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -8 }), CAPS.shade);
    this.shade.geometry.userData.shared = true; this.shade.instanceMatrix.setUsage(THREE.DynamicDrawUsage); this.shade.count = 0; this.shade.visible = false; this.shade.frustumCulled = false; group.add(this.shade);
  }

  begin() {
    const T = this.ctx.time, d = new Date(T.ms + 19800000), m = d.getUTCMonth(), h = T.sec / 3600;
    this.rainy = m >= 5 && m <= 8; this.school = (h > 6.5 && h < 8.5) || (h > 12 && h < 14.5) || (h > 16 && h < 18.5);
    const key = `${this.rainy}${this.school}${this.ctx.reduceMotion}`; if (key !== this.lookKey) { this.lookKey = key; for (const c of this.looks) c.clear(); }
    for (const mesh of [...this.near, ...this.mid, ...this.far, this.shade]) mesh.count = 0;
  }

  // how somebody looks never changes: worked out once from the seed, then kept
  look(seed, mode, as) {
    const cache = this.looks[mode], key = seed * 16 + as + 1, had = cache.get(key); if (had) return had;
    const r = (k) => mix(seed, k), pick = (list, k) => list[r(k) % list.length];
    const roll = r(1) % 100;
    let kind = roll < 24 ? OFFICE : roll < 45 ? CASUAL : roll < 56 ? KURTA : roll < 72 ? SAREE : roll < 85 ? SALWAR : roll < 89 ? BURQA : roll < 95 ? SCHOOL : ELDER;
    if (kind === SCHOOL && !this.school) kind = CASUAL;
    if (as >= 0) kind = as;                                        // a named kind: for looking them over side by side
    const girl = (kind === CASUAL && r(2) % 100 < 35) || (kind === SCHOOL && r(2) % 2);
    const woman = girl || kind === SAREE || kind === SALWAR || kind === BURQA;
    const scale = (kind === SCHOOL ? .66 + (r(3) % 100) / 600 : woman ? .9 : .975) * (kind === ELDER ? .97 : 1) + ((r(4) % 101) - 50) / 800;
    const old = kind === ELDER || (kind !== SCHOOL && r(5) % 100 < 8);
    if (mode === 1 && this.ctx.reduceMotion) mode = 0;
    if ((mode === 2 || mode === 5) && (kind === BURQA || kind === ELDER)) mode = 0;
    const stride = STRIDE[kind];
    let flags = 0; const f = r(6) % 100, g = r(7) % 100;
    if (kind === SCHOOL) flags |= PACK;
    else if (kind !== BURQA && (kind === OFFICE || kind === CASUAL) && f < 26) flags |= PACK;
    else if (f < (woman ? 62 : 38) && kind !== SAREE || (kind === SAREE && f < 25)) flags |= SHOULDER;
    else if (g < 20) flags |= CARRY;
    if (kind !== SCHOOL && kind !== ELDER && r(8) % 100 < (mode === 1 ? 13 : mode === 3 ? 6 : 30) && mode !== 2 && mode !== 5) { flags |= PHONE; if (mode === 0) mode = 4; }
    if (this.rainy && r(9) % 100 < 55) flags = (flags | UMBRELLA) & ~PHONE;
    if (!woman && r(10) % 100 < 7) flags |= CAP;
    // how the hair is worn, and the face
    const child = kind === SCHOOL, man = !woman && !child, hs = r(11) % 100;
    if (woman && kind !== BURQA) {
      const [bun, plait] = old ? [85, 95] : kind === SAREE ? [58, 90] : girl ? [25, 70] : [28, 68];
      flags |= hs < bun ? BUN : hs < plait ? PLAIT : LONG;
    }
    if (kind !== BURQA && !child && r(19) % 100 < (old ? 45 : 17)) flags |= GLASSES;
    const q = r(20) % 100, beard = !man ? 0 : q < (old ? 30 : 46) ? 0 : q < 62 ? 1 : q < (old ? 88 : 84) ? 2 : 3;
    const bindi = woman && !girl && kind !== BURQA && r(21) % 100 < (kind === SAREE ? 65 : 30);
    const bald = man && r(22) % 100 < (old ? 38 : 7), parted = man && r(23) % 100 < 35;
    const pt = r(24) % 100, topPat = kind === OFFICE ? (pt < 20 ? 1 : pt < 38 ? 2 : 0) : kind === CASUAL ? (pt < 20 ? 1 : pt < 38 ? 2 : 0)
      : kind === KURTA ? (pt < 14 ? 2 : pt < 38 ? 3 : 0) : kind === SAREE ? (pt < 46 ? 3 : pt < 54 ? 1 : 0) : kind === SALWAR ? (pt < 46 ? 3 : pt < 56 ? 2 : pt < 64 ? 1 : 0) : kind === ELDER && !woman ? (pt < 15 ? 2 : 0) : 0;
    const feat = (old ? 1024 : 0) + (woman ? 1 : 0) + beard * 2 + (bindi ? 8 : 0) + (bald ? 16 : 0) + (parted ? 32 : 0) + topPat * 64 + (kind === SALWAR && r(25) % 100 < 18 ? 3 : 0) * 256;
    const seed01 = (r(18) % 9973) / 9973;
    // metres added all round (thin to stout), and how far a belly stands out
    const w01 = (r(26) % 1000) / 1000, build = child ? (w01 - .5) * .012 : (w01 * w01 - .22) * (w01 > .5 ? .034 : .055);
    const paunch = !child && r(27) % 100 < (woman ? 12 : old ? 40 : 22) ? .012 + (r(28) % 100) / 3200 : 0;
    if (kind === KURTA || kind === SALWAR || kind === ELDER) flags |= TUNIC;
    const ti = r(13) % WEAR[kind][0].length, top = WEAR[kind][0][ti], low = kind === BURQA ? top : kind === SAREE ? BLOUSE[MATCH[ti][r(14) % 3]] : pick(WEAR[kind][1], 14);
    // a skin tone between two of the list, warmer or cooler by a little
    const s0 = pick(SKINS, 15), s1 = pick(SKINS, 29), t = (r(30) % 100) / 100, warm = ((r(31) % 100) - 50) / 800;
    for (let k = 0; k < 3; k++) SKIN_[k] = (s0[k] + (s1[k] - s0[k]) * t * .5) * (1 + warm * (1 - k));
    const hair = old ? pick(GREYS, 16) : pick(HAIRS, 16), acc = kind === SAREE || kind === SALWAR ? pick(DUPATTA, 17) : pick(ACCS, 17);
    const L = { kind, robed: ROBED[kind] ? 1 : 0, scale, mode, stride, flags, phase: (r(12) % 628) / 100, wear: new Float32Array([...top, seed01, ...low, paunch, ...SKIN_, feat, ...hair, build, ...acc, 0]) };
    if (cache.size > 6000) cache.clear();
    cache.set(key, L); return L;
  }

  // mode 0 standing, 1 walking, 2 sitting, 3 talking; s is metres walked, so the feet keep pace with the ground
  add(seed, x, y, z, fx, fz, mode = 0, s = 0, as = -1) {
    const ctx = this.ctx, cam = ctx.camera.position, fl = Math.hypot(fx, fz) || 1; fx /= fl; fz /= fl;
    let dx = x - cam.x, dz = z - cam.z, flat = Math.hypot(dx, dz);
    if (flat < 2.6 && Math.abs(cam.y - y - 1.3) < 2) {            // somebody in the way steps round the viewer
      const along = dx * fx + dz * fz, lat = dz * fx - dx * fz, way = lat >= 0 ? 1 : -1, room = 1.3 * Math.min(1, (2.6 - Math.abs(along)) / 1.4);
      if (Math.abs(lat) < room) { x += -fz * way * (room - Math.abs(lat)); z += fx * way * (room - Math.abs(lat)); dx = x - cam.x; dz = z - cam.z; flat = Math.hypot(dx, dz); }
      if (flat < 1.2) return;
    }
    const d = Math.hypot(dx, y + 1 - cam.y, dz); if (d > FAR) return;
    const L = this.look(seed, mode, as), phase = L.mode === 1 ? (s / (L.stride * L.scale) % 1) * 6.28318 : L.phase, kind = L.kind, robed = L.robed;
    const put = (mesh, fade) => {
      const i = mesh.count; if (i >= mesh.userData.cap) return false; mesh.count++;
      const a = mesh.geometry.attributes, M = mesh.instanceMatrix.array, o = i * 16, q = i * 4, W = L.wear, k = L.scale;
      M[o] = fx * k; M[o + 1] = 0; M[o + 2] = fz * k; M[o + 3] = 0; M[o + 4] = 0; M[o + 5] = k; M[o + 6] = 0; M[o + 7] = 0;
      M[o + 8] = -fz * k; M[o + 9] = 0; M[o + 10] = fx * k; M[o + 11] = 0; M[o + 12] = x; M[o + 13] = y; M[o + 14] = z; M[o + 15] = 1;
      const A = a.aTint.array, B = a.aTint2.array, C = a.aSkin.array, D = a.aHair.array, E = a.aAcc.array, F = a.aAnim.array;
      for (let n = 0; n < 4; n++) { A[q + n] = W[n]; B[q + n] = W[4 + n]; C[q + n] = W[8 + n]; D[q + n] = W[12 + n]; E[q + n] = W[16 + n]; }
      E[q + 3] = fade; F[q] = phase; F[q + 1] = L.mode; F[q + 2] = L.stride; F[q + 3] = L.flags;
      return true;
    };
    const [[a0, a1], [b0, b1]] = BANDS;
    if (d < a1) { const t = d < a0 ? 0 : (d - a0) / (a1 - a0); if (!put(this.near[kind], 1 - t)) put(this.mid[robed], 1); else if (t > 0) put(this.mid[robed], -(1 - t)); }
    else if (d < b1) { const t = d < b0 ? 0 : (d - b0) / (b1 - b0); put(this.mid[robed], 1 - t); if (t > 0) put(this.far[robed], -(1 - t)); }
    else put(this.far[robed], 1);
    if (d < 60 && this.shade.count < CAPS.shade) {
      const i = this.shade.count++, M = this.shade.instanceMatrix.array, o = i * 16, w = L.scale * (L.mode === 2 ? 1.2 : 1);
      M.fill(0, o, o + 16); M[o] = w; M[o + 5] = 1; M[o + 10] = w; M[o + 12] = x; M[o + 13] = y + .012; M[o + 14] = z; M[o + 15] = 1;
    }
  }

  end() {
    for (const mesh of [...this.near, ...this.mid, ...this.far]) {
      const n = mesh.count; mesh.visible = n > 0; if (!n) continue;
      const a = mesh.geometry.attributes;
      for (const [attr, size] of [[mesh.instanceMatrix, 16], [a.aTint, 4], [a.aTint2, 4], [a.aSkin, 4], [a.aHair, 4], [a.aAcc, 4], [a.aAnim, 4]]) { attr.clearUpdateRanges(); attr.addUpdateRange(0, n * size); attr.needsUpdate = true; }
    }
    const n = this.shade.count; this.shade.visible = n > 0;
    if (n) { const a = this.shade.instanceMatrix; a.clearUpdateRanges(); a.addUpdateRange(0, n * 16); a.needsUpdate = true; }
  }
}
