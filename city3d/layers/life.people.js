// The people: bodies lofted from rings, posed in the vertex shader, at three levels of detail. Front +x, ground y = 0, metres.
// life.js says who is where (add, between begin and end); what they look like and how they move is decided here.
import * as THREE from 'three';

const HIP = .92, KNEE = .50, ANKLE = .08, SHO = 1.43, ELB = 1.13;
const KINDS = ['office', 'casual', 'kurta', 'saree', 'salwar', 'burqa', 'school', 'elder'];
const [OFFICE, CASUAL, KURTA, SAREE, SALWAR, BURQA, SCHOOL, ELDER] = KINDS.keys();
const ROBED = [false, false, false, true, false, true, false, false];
const STRIDE = [1.15, 1.15, 1.05, .8, .95, .8, 1.1, .75];          // metres of ground in one full cycle, at full size
// which of the small things are shown: bits of an instance's flags
const SHOULDER = 1, PACK = 2, UMBRELLA = 4, PHONE = 8, CAP = 16, BUN = 32, CARRY = 64, TUNIC = 128;

/* ---------- geometry ---------- */
const ONE = [1, 1, 1];
const TOP = { p: 1 }, LOW = { p: 2 }, SKIN = { p: 3 }, HAIR = { p: 4 }, ACC = { p: 5 };
const fix = (hex) => ({ p: 0, c: new THREE.Color(hex).toArray() });
const SHOE = fix('#231c18'), SOLE = fix('#3a2a1e'), DARK = fix('#140e0b'), WHITE = fix('#d8d6ce'), PHONEC = fix('#0d0e10'), STEEL = fix('#55585c');
const EYE = fix('#1a100c'), LIP = { p: 3, c: [.85, .55, .55] }, SHADE = { p: 3, c: [.72, .68, .66] };

function mesh() {
  const P = [], N = [], C = [], R = [];
  const M = {
    rig: () => [0, 0, 0, 0], stoop: 0,
    vert(p, n, col) {
      const r = M.rig(p[0], p[1], p[2]), lean = r[0] === 1 || r[0] === 2 || r[0] === 5 ? 0 : M.stoop * Math.max(0, p[1] - HIP);   // the old stoop from the hips
      P.push(p[0] + lean, p[1], p[2]); N.push(...n); C.push(...(col.c || ONE), col.p); R.push(...r);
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

  const sides = fine ? 7 : 4;
  // ---- legs and feet
  if (!robed) mirrored((s) => {
    rig(side(1, s), KNEE);
    const z = s * .092, loose = kind === SALWAR ? 1.3 : kind === KURTA || kind === ELDER ? 1.08 : kind === CASUAL ? 1.05 : 1;
    const shorts = kind === SCHOOL;
    const rows = fine ? [[.085, .038, .036], [.33, .056, .05], [.44, .05, .048], [.5, .056, .052], [.56, .058, .056], [.72, .07, .068], [.88, .083, .08], [.98, .07, .075]]
      : [[.085, .042, .042], [.5, .058, .055], [.95, .085, .08]];
    tube(M, rows.map(([y, a, b]) => { const k = shorts ? (y < .5 ? .85 : 1) : long && y > .65 ? .88 : loose; return [y, a * k, b * k, 0, z * (y > .8 ? .95 : 1.02)]; }), sides,
      (r) => (shorts && rows[r + 1][0] <= .56 ? (rows[r][0] < .17 ? WHITE : SKIN) : LOW));
  });
  mirrored((s) => {
    rig(side(1, s), null, 0, 1); const z = s * .095;
    const foot = M.rig; M.rig = (x, y, zz) => { const r = foot(x, y, zz); r[1] = 1; return r; };
    const chappal = woman || kind === ELDER || (kind === KURTA);
    // shoe or sandalled foot, lofted heel to toe
    const sec = (x, hw, top, y0) => Array.from({ length: fine ? 8 : 4 }, (_, i) => { const a = i / (fine ? 8 : 4) * 6.28318 + .0001; return [x, y0 + (top - y0) * (.5 + .5 * Math.sign(Math.sin(a)) * Math.abs(Math.sin(a)) ** .7), z + hw * Math.cos(a)]; });
    if (chappal && fine) {
      M.skin([sec(-.066, .02, .02, 0), sec(-.055, .042, .024, 0), sec(.14, .048, .022, 0), sec(.165, .02, .018, 0)], SOLE);
      M.skin([sec(-.05, .025, .07, .02), sec(-.02, .036, .098, .02), sec(.04, .036, .075, .02), sec(.11, .042, .05, .02), sec(.15, .022, .036, .02)], SKIN);
      ribbon(M, [[.07, .045, z - .04], [.085, .072, z], [.07, .045, z + .04]], .01, SOLE, [1, 0, 0]);
    } else if (!fine) M.skin([sec(-.06, .04, .09, 0), sec(.16, .045, .05, 0)], chappal ? SOLE : SHOE);
    else M.skin([sec(-.075, .012, .06, .01), sec(-.06, .044, .1, 0), sec(.0, .048, .105, 0), sec(.08, .052, .068, 0), sec(.16, .045, .05, 0), sec(.188, .012, .03, .008)], (r, i) => (kind === SCHOOL ? SHOE : chappal ? SOLE : SHOE));
  });

  // ---- what hangs from the hips
  if (kind === SAREE) {
    rig(5);
    const rows = fine ? [[.045, .14, .19], [.085, .14, .188], [.3, .13, .175], [.55, .12, .162], [.78, .118, .165], [.93, .112, .168], [1.03, .092, .132]] : [[.045, .14, .19], [.1, .138, .186], [.55, .12, .162], [1.03, .092, .132]];
    tube(M, rows, fine ? 18 : 7, (r) => (r === 0 ? ACC : TOP), { fold: (k) => (fine ? [.09, .09, .08, .065, .04, .015, 0][k] : 0), waves: 8 });
    if (fine) ribbon(M, [[.1, 1.02, .02], [.13, .8, .03], [.15, .5, .035], [.165, .09, .04]], .045, TOP, [0, 0, 1], ACC);     // the pleats in front
  } else if (kind === BURQA) {
    rig(5); tube(M, fine ? [[.045, .17, .23], [.35, .15, .205], [.7, .13, .18], [1.0, .11, .16], [1.2, .11, .17], [1.36, .11, .2], [1.46, .075, .15], [1.5, .05, .08]] : [[.045, .17, .23], [.7, .13, .18], [1.2, .11, .17], [1.46, .075, .15]],
      fine ? 16 : 8, TOP, { fold: (k) => (fine ? [.08, .075, .05, .02, 0, 0, 0, 0][k] : 0), waves: 6 });
  }
  if (long || (lod === 1 && !robed)) {                          // kurta or kameez down to the knee (at the middle level a band switched per person)
    rig(5, 9, lod === 1 ? TUNIC : 0);
    const hem = kind === ELDER ? .58 : .55;
    tube(M, fine ? [[hem, .125, .19], [hem + .04, .123, .188], [.75, .112, .172], [.93, .108, .172], [1.04, .09, .138]] : [[hem, .125, .19], [1.02, .095, .145]], fine ? 12 : 5,
      (r) => (fine && r === 0 && kind === SALWAR ? ACC : TOP), { fold: (k) => (fine ? [.045, .04, .02, 0, 0][k] : 0), waves: 6 });
  }

  // ---- trunk
  rig(0);
  if (kind !== BURQA) {
    const w = woman ? .9 : 1;
    const rows = fine ? [[.89, .09, .14], [.95, .098, .155], [1.03, .082, .128], [1.1, .084, .128], [1.2, .1, .15 * w], [1.31, woman ? .122 : .112, .17 * w], [1.39, .098, .19 * w], [1.44, .072, .17 * w], [1.475, .048, .1], [1.49, .034, .046]]
      : [[.89, .09, .145], [1.05, .085, .13], [1.33, .11, .17 * w], [1.49, .035, .05]];
    tube(M, rows, fine ? 12 : 6, (r) => {
      const y = rows[r][0];
      if (y >= 1.47) return kind === OFFICE || kind === SCHOOL ? TOP : SKIN;
      if (kind === SAREE) return y < 1.03 ? TOP : y < 1.1 && fine ? SKIN : LOW;                  // blouse in the second colour
      if (!long && y < 1.03) return fine && y >= .96 && kind !== CASUAL ? DARK : LOW;           // belt and seat
      return TOP;
    }, { square: .22 });
  }
  if (fine && (kind === OFFICE || kind === SCHOOL)) {           // collar, placket and, for school, a tie
    mirrored((s) => M.flat([[.052, 1.49, s * .006], [.083, 1.45, s * .06], [.098, 1.435, s * .012]], [.9, .4, 0], WHITE));
    ribbon(M, [[.108, 1.43, 0], [.121, 1.31, 0], [.108, 1.2, 0], [.09, 1.08, 0]], kind === SCHOOL ? .022 : .006, kind === SCHOOL ? ACC : WHITE);
  }
  if (kind === SAREE) {                                        // the pallu: hip to left shoulder and down the back
    ribbon(M, [[.105, .99, .09], [.135, 1.15, .035], [.137, 1.29, -.05], [.108, 1.4, -.11], [.02, 1.485, -.125], [-.09, 1.42, -.12], [-.135, 1.2, -.11], [-.15, .9, -.1], [-.165, .66, -.1]], fine ? .06 : .065, TOP, [0, .25, 1], fine ? ACC : null);
  }
  if (kind === SALWAR) {                                       // the dupatta, folded long over the left shoulder
    ribbon(M, [[.135, .74, -.095], [.128, 1.0, -.1], [.132, 1.25, -.1], [.108, 1.405, -.118], [.01, 1.485, -.122], [-.092, 1.42, -.118], [-.132, 1.22, -.105], [-.15, .98, -.1], [-.145, .76, -.095]], .062, ACC);
  }

  // ---- arms and hands
  mirrored((s) => {
    rig(side(3, s), ELB);
    const w = woman && kind !== BURQA ? .172 : kind === BURQA ? .18 : .202, z = (y) => s * (w + (y > 1.4 ? -.035 : y > 1.33 ? -.008 : y > 1.2 ? .008 : .026 + (1.13 - y) * .03));
    const rows = fine ? [[.865, .024, .026], [1.0, .03, .032], [1.09, .034, .035], [1.13, .036, .036], [1.17, .038, .038], [1.3, .041, .042], [1.375, .043, .044], [1.425, .034, .034], [1.445, .006, .006]]
      : [[.865, .028, .03], [1.13, .038, .038], [1.42, .042, .042]];
    const wide = kind === BURQA ? 1.35 : 1;
    tube(M, rows.map(([y, a, b]) => [y, a * wide, b * wide, 0, z(y)]), fine ? 6 : 3, (r) => {
      const y = rows[r][0];
      if (kind === CASUAL || kind === SCHOOL || kind === SAREE) return y < 1.22 ? SKIN : kind === SAREE ? LOW : TOP;
      if (kind === SALWAR) return y < 1.0 ? SKIN : TOP;
      return TOP;
    });
    rig(side(3, s)); const bend = M.rig; M.rig = (x, y, zz) => { const r = bend(x, y, zz); r[1] = 1; return r; };
    const hz = z(.85);
    if (fine) {
      tube(M, [[.758, .006, .012, .006, hz], [.78, .013, .026, .006, hz], [.825, .018, .033, .003, hz], [.875, .022, .024, 0, hz]], 6, SKIN);
      tube(M, [[.79, .004, .004, .035, hz - s * .012], [.815, .01, .01, .03, hz - s * .012], [.855, .012, .012, .012, hz - s * .008]], 4, SKIN);
    }
  });

  // ---- neck and head
  rig(6);
  tube(M, [[1.455, .046, .047, -.004], [1.54, .04, .042, .004]], fine ? 6 : 3, SKIN);
  const skull = fine ? [[1.502, .012, .012, .052], [1.515, .045, .038, .035], [1.545, .072, .058, .016], [1.585, .087, .07, .006], [1.622, .092, .076], [1.648, .092, .077], [1.672, .089, .076, -.004], [1.7, .076, .066, -.008], [1.727, .05, .044, -.008], [1.738, .002, .002, -.008]]
    : [[1.505, .02, .02, .04], [1.58, .085, .07, .006], [1.69, .08, .068, -.006], [1.735, .02, .02, -.008]];
  const hn = fine ? 12 : 5;
  M.skin(skull.map((r) => ring(r, hn).map(([x, y, z], i) => {
    const c = Math.cos(i / hn * 6.28318); if (!fine || c < .4) return [x, y, z];
    const push = y > 1.64 && y < 1.66 ? .007 : y > 1.61 && y < 1.63 ? -.006 : y > 1.51 && y < 1.52 ? .006 : 0;      // brow out, eyes set in, chin forward
    return [x + push * c, y, z];
  })), SKIN);
  const hood = kind === BURQA;
  // hair (or the burqa's hood): a slightly larger shell, left off the face
  const shell = skull.map(([y, rx, rz, cx = 0]) => [y > 1.7 ? y + .012 : y, rx * 1.09 + .004, rz * 1.1 + .004, cx - .006]);
  if (hood) M.skin(shell.map((r) => ring(r, hn)), (r, i) => { const front = Math.cos((i + .5) / hn * 6.28318), y = (skull[r][0] + skull[r + 1][0]) / 2; return front > .55 && y > 1.52 && y < 1.68 ? null : TOP; });
  else {
    const across = (y) => { let k = 0; while (k < shell.length - 2 && y > shell[k + 1][0]) k++; const a = shell[k], b = shell[k + 1], u = Math.max(0, Math.min(1, (y - a[0]) / (b[0] - a[0]))); return [1, 2, 3].map((j) => (a[j] || 0) + ((b[j] || 0) - (a[j] || 0)) * u); };
    // the lowest the hair comes, all the way round: off the forehead, down at the temples, lowest at the nape
    const line = woman ? [[1, 1.69], [.75, 1.682], [.45, 1.66], [.1, 1.57], [-.4, 1.515], [-1, 1.5]] : [[1, 1.697], [.75, 1.692], [.45, 1.668], [.1, 1.64], [-.4, 1.575], [-1, 1.56]];
    const low = (c) => { let k = 0; while (k < line.length - 2 && c < line[k + 1][0]) k++; const [c0, y0] = line[k], [c1, y1] = line[k + 1]; return y0 + (y1 - y0) * (c0 - c) / (c0 - c1); };
    const steps = fine ? 5 : 2, rows = [];
    for (let j = 0; j <= steps; j++) rows.push(Array.from({ length: hn }, (_, i) => {
      const t = i / hn * 6.28318, c = Math.cos(t), from = low(c), y = from + (1.75 - from) * Math.sin(j / steps * 1.5708), [rx, rz, cx] = across(y), lift = 1 + (j && j < steps ? .035 : 0);
      return [cx + rx * lift * c, y, rz * lift * Math.sin(t)];
    }));
    M.skin(rows, HAIR);
  }
  if (hood) tube(M, [[1.27, .115, .2], [1.4, .11, .19], [1.49, .075, .12, -.01], [1.56, .08, .08, -.03]], fine ? 14 : 7, TOP, { fold: (k) => (k === 0 && fine ? .05 : 0) });
  if (fine) {
    // face: brows, eyes, nose, mouth, ears
    mirrored((s) => {
      const on = (y, z, out = .0025) => [.093 - .3 * Math.abs(z) + out, y, s * Math.abs(z)], n = [1, 0, s * .3];      // just proud of the face
      M.flat([on(1.64, .01, .0005), on(1.646, .045, .0005), on(1.616, .045, .0005), on(1.608, .014, .0005)], n, { p: 3, c: [.74, .66, .62] });   // the socket
      M.flat([on(1.645, .012, .008), on(1.654, .028, .008), on(1.647, .05, .004), on(1.641, .029, .008)], n, DARK);
      M.flat([on(1.624, .018, .0035), on(1.63, .029, .0035), on(1.623, .043, .0035), on(1.618, .029, .0035)], n, WHITE);
      M.flat([on(1.624, .025, .0045), on(1.629, .03, .0045), on(1.624, .035, .0045), on(1.619, .03, .0045)], n, EYE);
      if (!hood) M.skin([[[-.006, 1.64, s * .074], [-.02, 1.625, s * .078]], [[.008, 1.62, s * .087], [-.012, 1.62, s * .09]], [[.002, 1.585, s * .074], [-.012, 1.59, s * .076]]], SHADE, false, [0, 0, 0]);
    });
    const tip = [.112, 1.588, 0], root = [.093, 1.632, 0], l = [.09, 1.582, -.018], r = [.09, 1.582, .018], under = [.092, 1.577, 0];
    for (const [a, b, c, n] of [[root, l, tip, [.7, .1, -.7]], [root, tip, r, [.7, .1, .7]], [tip, l, under, [.6, -.7, -.3]], [tip, under, r, [.6, -.7, .3]]]) M.flat([a, b, c], n, SKIN);
    M.flat([[.087, 1.556, -.023], [.0925, 1.564, -.006], [.0915, 1.561, 0], [.0925, 1.564, .006], [.087, 1.556, .023], [.0915, 1.5555, 0]], [1, -.2, 0], { p: 3, c: [.72, .42, .42] });
    M.flat([[.087, 1.556, -.023], [.0915, 1.5555, 0], [.087, 1.556, .023], [.09, 1.546, 0]], [1, .1, 0], LIP);
    if (kind === ELDER) M.flat([[.092, 1.572, -.024], [.096, 1.576, 0], [.092, 1.572, .024], [.094, 1.563, 0]], [1, 0, 0], HAIR);
  }
  if (!hood && kind !== OFFICE) { rig(6, null, BUN); tube(M, fine ? [[1.5, .012, .012, -.09], [1.54, .045, .05, -.095], [1.6, .048, .055, -.09], [1.65, .012, .012, -.075]] : [[1.5, .02, .02, -.09], [1.57, .048, .055, -.095], [1.65, .012, .012, -.075]], fine ? 7 : 3, HAIR); if (fine && woman) tube(M, [[1.14, .006, .006, -.135], [1.3, .022, .026, -.14], [1.5, .025, .03, -.105]], 6, HAIR); }
  if (fine && !hood && !woman) { rig(6, null, CAP); tube(M, [[1.678, .097, .083], [1.72, .09, .075, -.005], [1.755, .05, .042, -.008], [1.762, .002, .002, -.008]], fine ? 10 : 5, ACC); if (fine) M.flat([[.085, 1.68, -.055], [.15, 1.672, -.03], [.15, 1.672, .03], [.085, 1.68, .055]], [0, 1, 0], ACC); }

  // ---- what they carry
  rig(0, null, PACK);
  tube(M, [[1.02, .02, .08, -.15], [1.06, .07, .13, -.165], [1.3, .075, .13, -.17], [1.41, .045, .1, -.14], [1.43, .01, .04, -.12]], fine ? 10 : 4, ACC, { square: .4 });
  if (fine) mirrored((s) => ribbon(M, [[-.105, 1.41, s * .1], [-.01, 1.466, s * .105], [.085, 1.42, s * .105], [.116, 1.3, s * .115], [.08, 1.15, s * .14]], .012, DARK));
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
  const pz = (woman ? .172 : .202) + .02;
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
attribute vec4 aC4, aRig, aAcc, aAnim; attribute vec3 aTint, aTint2, aSkin, aHair;
varying vec3 vCol; varying float vFade, vPaint;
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
  vec2 fl = vec2(.035, 0.0), fr = vec2(-.035, 0.0); float ph = seed / 6.28318, drop = 0.0;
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
    float sa = .03 - walk * swing / max(D, .1) * 1.0, el = .16 + max(sa, 0.0) * .7;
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
    float yaw = (talk + (1.0 - walk) * (1.0 - phone) * .6) * .32 * sin(uTime * .55 + seed * 2.0);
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
float paint = aC4.a;
vCol = paint < .5 ? aC4.rgb : aC4.rgb * (paint < 1.5 ? aTint : paint < 2.5 ? aTint2 : paint < 3.5 ? aSkin : paint < 4.5 ? aHair : aAcc.rgb);
vCol *= .84 + .16 * smoothstep(0.0, 1.25, position.y);
vFade = aAcc.a; vPaint = paint;`;

const material = (ctx) => ctx.material({
  key: 'life-people', params: { roughness: .85, side: THREE.DoubleSide },
  vertexHead: HEAD_V, vertex: POSE,
  fragmentHead: 'varying vec3 vCol; varying float vFade, vPaint;',
  color: `
float n_ = fract(52.9829189 * fract(dot(gl_FragCoord.xy, vec2(.06711056, .00583715))));
if (vFade >= 0.0 ? n_ >= vFade : n_ < -vFade) discard;                 // one level dithers into the next
diffuseColor.rgb = vCol; roughnessFactor = abs(vPaint - 3.0) < .5 ? .62 : .88;`,
});

/* ---------- who they are ---------- */
const lin = (s) => s.split(' ').map((h) => new THREE.Color('#' + h).toArray());
const SKINS = lin('cf9f7e c08f6c b17f5c a2704f 946346 85573d 764a33 653f2c ba8763 9c6b4b');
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
const DUPATTA = lin('d7b450 c9c2b0 8e2436 1f5c52 33406e c2617e e2ded2 c4682c');
const mix = (a, b) => { let h = Math.imul(a ^ 0x9e3779b9, 374761393) ^ Math.imul(b + 1, 668265263); h = Math.imul(h ^ h >>> 13, 1274126177); return (h ^ h >>> 16) >>> 0; };

const BANDS = [[22, 28], [80, 98]], FAR = 300;
const CAPS = { near: 70, mid: [700, 350], far: [2200, 900], shade: 900 };

export class People {
  constructor(ctx, group) {
    this.ctx = ctx;
    const mat = material(ctx);
    const inst = (geo, cap) => {
      const m = new THREE.InstancedMesh(geo, mat, cap);
      const add = (name, k) => { const a = new THREE.InstancedBufferAttribute(new Float32Array(cap * k), k); a.setUsage(THREE.DynamicDrawUsage); geo.setAttribute(name, a); };
      add('aTint', 3); add('aTint2', 3); add('aSkin', 3); add('aHair', 3); add('aAcc', 4); add('aAnim', 4);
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
    for (const mesh of [...this.near, ...this.mid, ...this.far, this.shade]) mesh.count = 0;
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
    const r = (k) => mix(seed, k), pick = (list, k) => list[r(k) % list.length];
    const roll = r(1) % 100;
    let kind = roll < 24 ? OFFICE : roll < 45 ? CASUAL : roll < 56 ? KURTA : roll < 72 ? SAREE : roll < 85 ? SALWAR : roll < 89 ? BURQA : roll < 95 ? SCHOOL : ELDER;
    if (kind === SCHOOL && !this.school) kind = CASUAL;
    if (as >= 0) kind = as;                                        // a named kind: for looking them over side by side
    const girl = (kind === CASUAL && r(2) % 100 < 35) || (kind === SCHOOL && r(2) % 2);
    const woman = girl || kind === SAREE || kind === SALWAR || kind === BURQA;
    const scale = (kind === SCHOOL ? .66 + (r(3) % 100) / 600 : woman ? .9 : .975) * (kind === ELDER ? .97 : 1) + ((r(4) % 101) - 50) / 1100;
    const old = kind === ELDER || (kind !== SCHOOL && r(5) % 100 < 8);
    if (mode === 1 && ctx.reduceMotion) mode = 0;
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
    if (girl || (woman && kind !== BURQA && r(11) % 100 < 70)) flags |= BUN;
    if (kind === KURTA || kind === SALWAR || kind === ELDER) flags |= TUNIC;
    const phase = mode === 1 ? (s / (stride * scale) % 1) * 6.28318 : (r(12) % 628) / 100;

    const robed = ROBED[kind] ? 1 : 0;
    const put = (mesh, fade) => {
      const i = mesh.count; if (i >= mesh.userData.cap) return false; mesh.count++;
      const a = mesh.geometry.attributes, M = mesh.instanceMatrix.array, o = i * 16;
      M[o] = fx * scale; M[o + 1] = 0; M[o + 2] = fz * scale; M[o + 3] = 0; M[o + 4] = 0; M[o + 5] = scale; M[o + 6] = 0; M[o + 7] = 0;
      M[o + 8] = -fz * scale; M[o + 9] = 0; M[o + 10] = fx * scale; M[o + 11] = 0; M[o + 12] = x; M[o + 13] = y; M[o + 14] = z; M[o + 15] = 1;
      const top = pick(WEAR[kind][0], 13), low = kind === BURQA ? top : pick(WEAR[kind][1], 14);
      a.aTint.array.set(top, i * 3); a.aTint2.array.set(low, i * 3); a.aSkin.array.set(pick(SKINS, 15), i * 3); a.aHair.array.set(old ? pick(GREYS, 16) : pick(HAIRS, 16), i * 3);
      a.aAcc.array.set(kind === SAREE || kind === SALWAR ? pick(DUPATTA, 17) : pick(ACCS, 17), i * 4); a.aAcc.array[i * 4 + 3] = fade;
      a.aAnim.array.set([phase, mode, stride, flags], i * 4);
      return true;
    };
    const [[a0, a1], [b0, b1]] = BANDS;
    if (d < a1) { const t = d < a0 ? 0 : (d - a0) / (a1 - a0); if (!put(this.near[kind], 1 - t)) put(this.mid[robed], 1); else if (t > 0) put(this.mid[robed], -(1 - t)); }
    else if (d < b1) { const t = d < b0 ? 0 : (d - b0) / (b1 - b0); put(this.mid[robed], 1 - t); if (t > 0) put(this.far[robed], -(1 - t)); }
    else put(this.far[robed], 1);
    if (d < 60 && this.shade.count < CAPS.shade) {
      const i = this.shade.count++, M = this.shade.instanceMatrix.array, o = i * 16, w = scale * (mode === 2 ? 1.2 : 1);
      M.fill(0, o, o + 16); M[o] = w; M[o + 5] = 1; M[o + 10] = w; M[o + 12] = x; M[o + 13] = y + .012; M[o + 14] = z; M[o + 15] = 1;
    }
  }

  end() {
    for (const mesh of [...this.near, ...this.mid, ...this.far]) {
      const n = mesh.count; mesh.visible = n > 0; if (!n) continue;
      const a = mesh.geometry.attributes;
      for (const [attr, size] of [[mesh.instanceMatrix, 16], [a.aTint, 3], [a.aTint2, 3], [a.aSkin, 3], [a.aHair, 3], [a.aAcc, 4], [a.aAnim, 4]]) { attr.clearUpdateRanges(); attr.addUpdateRange(0, n * size); attr.needsUpdate = true; }
    }
    const n = this.shade.count; this.shade.visible = n > 0;
    if (n) { const a = this.shade.instanceMatrix; a.clearUpdateRanges(); a.addUpdateRange(0, n * 16); a.needsUpdate = true; }
  }
}
