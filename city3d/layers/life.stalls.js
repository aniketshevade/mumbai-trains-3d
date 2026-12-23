// Market stalls and hawkers, built in code. x along the kerb, -z towards the road (the buyer's right is -x), y = 0 the road.
// `STALLS` are the kinds, `pick` chooses one, `Stalls` draws whatever life.js finds: one material, two batched meshes.
import * as THREE from 'three';
import { builder } from './life.models.js';

const { sin, cos, PI } = Math, TAU = PI * 2;
const rgb = (c) => [16, 8, 0].map((s) => ((c >> s & 255) / 255) ** 2.2);
const shade = (c, f) => c.map((v) => v * f);
const INK = rgb(0x24242a), WOOD = rgb(0x805037), CANE = rgb(0xbd9054), ROPE = rgb(0x826137), LEAF = rgb(0x466323);
const STEEL = rgb(0xa7b4b8), RIM = rgb(0xd7dad2), IRON = rgb(0x47494a), PAPER = rgb(0xe0d9bf), GOLD = rgb(0xe4ab37);
const CHILLI = rgb(0xb52b20), BLUE = rgb(0x245999), TEAL = rgb(0x168076), SUN = rgb(0xf68a13), PINK = rgb(0xba2855);
const CLOTH = [PINK, TEAL, rgb(0x752765), GOLD, BLUE, CHILLI, rgb(0x71943a), rgb(0xe05620)];
const CANVAS = rgb(0xb3a88c);                                 // the pale panels of a cover, long out in the sun
const signs = {
  0: '4,0 1,1 0,5 1,9 4,10 6,8 6,3 4,0', 1: '1,7 4,10 3,0', 2: '0,8 2,10 5,10 6,8 5,6 0,0 6,0',
  3: '0,9 4,10 6,8 5,6 2,5 5,5 6,2 4,0 0,1', 4: '5,0 5,10 0,3 7,3', 5: '6,10 1,10 0,5 4,6 6,4 5,1 3,0 0,1',
  6: '5,10 2,9 0,5 0,2 2,0 5,1 6,4 4,6 0,5', 7: '0,10 6,10 2,0', 9: '6,6 3,4 0,6 1,9 4,10 6,8 5,3 2,0', 8: '3,5 0,7 1,10 5,10 6,8 3,5 0,3 1,0 5,0 6,3 3,5',
};

function kit(far) {
  const B = builder(), add = B.tri, rounds = [];
  let verts = 0;
  B.tri = (...a) => { verts += 3; add(...a); };
  const { tri, quad } = B;
  let seed = 71;
  const rnd = () => (seed = seed * 16807 % 2147483647) / 2147483647;
  const box = (x, y, z, w, h, d, col, paint = 0, lamp = 0) => B.box(x - w / 2, x + w / 2, y - h / 2, y + h / 2, z - d / 2, z + d / 2, col, paint, lamp);
  const face = (x, y, z, w, h, c, p = 0, l = 0) => quad([x - w / 2, y - h / 2, z], [x - w / 2, y + h / 2, z], [x + w / 2, y + h / 2, z], [x + w / 2, y - h / 2, z], c, p, l);
  // Two rings normal to the shaft. No end caps on wires or spokes.
  function rod(a, b, r, c, n = 4, R = r, caps = false, lamp = 0) {
    const dx = b[0] - a[0], dy = b[1] - a[1], dz = b[2] - a[2], h = Math.hypot(dx, dz), l = Math.hypot(h, dy);
    const u = h ? [dz / h, 0, -dx / h] : [1, 0, 0], v = [dy * u[2] / l, h / l, -dy * u[0] / l];
    const at = (p, s, t) => p.map((q, j) => q + s * (u[j] * cos(t) + v[j] * sin(t)));
    let A = at(a, r, 0), D = at(b, R, 0);
    for (let i = 1; i <= n; i++) {
      const t = i * TAU / n, E = at(a, r, t), F = at(b, R, t);
      quad(A, E, F, D, c, 0, lamp);
      if (caps) { tri(a, E, A, c, 0, lamp); tri(b, D, F, c, 0, lamp); }
      A = E; D = F;
    }
  }
  const pot = (x, y, z, r, h, c, R = r, n = 10, lamp = 0) => rod([x, y, z], [x, y + h, z], r, c, n, R, true, lamp);
  const path = (pts, r, c, n = 4) => { for (let i = 1; i < pts.length; i++) rod(pts[i - 1], pts[i], r, c, n); };
  // Staggered pentagons make an icosahedron. Slightly different skins even on the same bunch.
  function fruit(x, y, z, r, col, ry = r, rz = r, n = 5, lamp = 0) {
    const a = rnd() * TAU, c = shade(col, .77 + .32 * rnd()), top = [x, y + ry, z], base = [x, y - ry, z];
    const at = (i, s) => [x + .9 * r * cos(a + i * TAU / n), y + s * .45 * ry, z + .9 * rz * sin(a + i * TAU / n)];
    const big = !far && r > .07, start = verts;
    if (big) {                                                 // coconuts and melons need a third ring to lose their corners
      const ring = (i, k, h) => [x + k * r * cos(a + i * TAU / 7), y + h * ry, z + k * rz * sin(a + i * TAU / 7)];
      for (let i = 0; i < 7; i++) {
        tri(base, ring(i, .72, -.68), ring(i + 1, .72, -.68), c, 0, lamp); tri(top, ring(i + 1, .72, .68), ring(i, .72, .68), c, 0, lamp);
        for (const [k, h, K, H] of [[.72, -.68, 1, 0], [1, 0, .72, .68]]) quad(ring(i, k, h), ring(i, K, H), ring(i + 1, K, H), ring(i + 1, k, h), c, 0, lamp);
      }
    }
    rounds.push([start, big ? verts : start + n * 12, x, y, z, r, ry, rz]);   // for make() to round off
    if (big) return;
    let b = at(0, -1), t = at(.5, 1);
    for (let i = 1; i <= n; i++) {
      const q = at(i, -1), p = at(i + .5, 1);
      tri(base, b, q, c, 0, lamp); tri(b, t, q, c, 0, lamp); tri(t, p, q, c, 0, lamp); tri(top, p, t, c, 0, lamp);
      b = q; t = p;
    }
  }
  function basket(x, y, z, r) {
    pot(x, y, z, r * .76, .086, CANE, r, 14);
    for (const [h, k, c] of [[.042, .93, ROPE], [.08, 1.01, GOLD]]) rod([x, y + h, z], [x, y + h + .012, z], r * k, c, 12, r * (k + .04));
  }
  function price(x, y, z, value) {
    const str = String(value);
    box(x, y, z, .095 * str.length + .05, .155, .016, INK);
    [...str].forEach((d, i) => {
      const pts = signs[d].split(' ').map((p) => {
        const [u, v] = p.split(',').map(Number);
        return [x + (str.length / 2 - i - .5) * .095 - (u - 3 + .09 * (v - 5)) * .011, y + (v - 5) * .011 + .004 * sin(i * 4), z - .011];
      });
      for (let j = 1; j < pts.length; j++) {
        const [a, b, Z] = pts[j - 1], [u, v] = pts[j], t = Math.atan2(v - b, u - a), f = .006 + rnd() * .002;
        const end = (X, Y, s, k) => [X + f * (s * cos(t) - k * sin(t)), Y + f * (s * sin(t) + k * cos(t)), Z];
        quad(end(a, b, -1, -1), end(a, b, -1, 1), end(u, v, 1, 1), end(u, v, 1, -1), PAPER);
      }
    });
  }
  function wheel(x, y, z, r, tyre = INK) {
    const at = (i, R, q) => [x + R * cos(i * PI / 8), y + R * sin(i * PI / 8), z + q];
    for (let i = 0; i < 16; i++) {
      const a = at(i, r, -.022), b = at(i + 1, r, -.022);
      quad(a, b, at(i + 1, r, .022), at(i, r, .022), tyre);
      for (const s of [-1, 1]) {
        const j = s < 0 ? i + 1 : i, k = s < 0 ? i : i + 1;
        quad(at(j, r, s * .022), at(k, r, s * .022), at(k, r - .029, s * .022), at(j, r - .029, s * .022), tyre);
      }
      if (!(i % 2)) rod([x, y, z], at(i, r - .014, 0), .008, STEEL, 3);
    }
    rod([x, y, z - .055], [x, y, z + .055], .042, IRON, 8, .042, true);
  }
  function table(h, cart = false, c = WOOD) {
    box(0, h - .048, 0, 1.98, .096, .94, c);
    for (const x of [-.71, .71]) {
      if (cart) rod([x, .315, -.42], [x, .315, .42], .03, IRON);
      for (const z of [-.38, .38]) {
        if (cart) wheel(x, .315, z, .315);
        box(x, (h + (cart ? .3 : 0)) / 2 - .05, cart ? z * .68 : z, .078, h - (cart ? .39 : .09), .078, cart ? TEAL : WOOD);
      }
      if (cart) box(x, .32, 0, .07, .065, .66, IRON);
      else box(x, h * .32, 0, .05, .05, .81, WOOD);
    }
    box(0, h - .13, -.335, 1.76, .088, .052, TEAL, 1);
    if (cart) for (const z of [-.31, .31]) rod([.58, h - .12, z], [1.22, h - .04, z], .029, WOOD, 6);
  }
  function cover(style) {
    let hook;
    if (style === 'umbrella') {
      const at = (i, r, h) => [r * cos(i * PI / 5), h, .12 + r * sin(i * PI / 5)];
      const peak = [0, 2.58, .12];
      rod([0, 0, .12], peak, .025, IRON, far ? 3 : 7);
      for (let i = 0; i < 10; i++) {
        const a = at(i, 1.21, 2.09), b = at(i + 1, 1.21, 2.09), p = i % 2 ? 1 : 0;
        if (far) { tri(peak, b, a, CANVAS, p); continue; }
        const u = at(i, .72, 2.4), v = at(i + 1, .72, 2.4), m = at(i + .5, 1.14, 2.05);
        tri(peak, v, u, CANVAS, p); quad(u, v, b, a, CANVAS, p); tri(a, b, m, CANVAS, p);
        const hem = (q, h) => [q[0], q[1] - h, q[2]];
        quad(a, m, hem(m, .115), hem(a, .057), CANVAS, p); quad(m, b, hem(b, .057), hem(m, .115), CANVAS, p);
        path([peak, hem(u, .014), a], .009, IRON, 3); rod([0, 2.14, .12], hem(u, .014), .007, STEEL, 3);
      }
      hook = at(7, .72, 2.4);
    } else if (style) {
      const n = far ? 4 : 10, m = far ? 1 : 4;
      const at = (i, j) => {
        const u = 2 * i / n - 1, v = j / m;
        return [1.15 * u, 2.16 + .25 * v - .115 * (1 - u * u) - .26 * v * (1 - v) + .023 * sin(i * 3 + j), -.81 + 1.57 * v];
      };
      for (let i = 0; i < n; i++) for (let j = 0; j < m; j++) {
        const patch = !far && (i === 2 && j === 1 || i === 7 && j === 3);
        const p = patch || style === 'stripe' && i % 2 ? 0 : 1, c = patch ? rgb(0x506878) : CANVAS;
        const a = at(i, j), b = at(i + 1, j);
        quad(a, at(i, j + 1), at(i + 1, j + 1), b, c, p);
        if (!far && !j) quad(a, b, [b[0], b[1] - .09, b[2]], [a[0], a[1] - .09, a[2]], c, p);
      }
      for (const s of [-1, 1]) for (const d of [-1, 1]) {
        const corner = at(s < 0 ? 0 : n, d < 0 ? 0 : m), foot = [s * .988, 0, d * .46];
        rod(foot, corner, .024, CANE, far ? 3 : 6);
        if (!far) {
          rod(corner, [s * .9, .69, d * .4], .006, ROPE, 3);
          for (let j = 1; j < 6; j++) {
            const knot = (f) => foot.map((v, k) => v + (corner[k] - v) * f);
            rod(knot(j / 6), knot(j / 6 + .008), .027, ROPE, 5);
          }
        }
      }
      hook = at(n / 2, 1);
    } else {
      hook = [.49, 2.1, -.19];
      path([[.94, 0, .28], [.94, 2.16, .28], hook], .018, IRON, 4);
    }
    const [x, y, z] = hook, h = Math.min(y - .16, 1.92);
    if (!far) rod(hook, [x, h, z], .006, INK, 3);
    if (!far) pot(x, h - .03, z, .028, .06, INK, .018, 6);
    fruit(x, h - .064, z, .046, PAPER, .057, .046, far ? 3 : 6, 5);
  }
  return { B, rounds, rnd, box, face, rod, path, pot, fruit, basket, price, wheel, table, cover };
}

/* ---------- what is sold ---------- */
const GREEN = rgb(0x6f9a2c), DARKG = rgb(0x3c6b22), RED = rgb(0xc22f1d), ONION = rgb(0x9c4a62), SPUD = rgb(0xb8935a), BRINJAL = rgb(0x4b2359);
const ORANGE = rgb(0xee8a12), APPLE = rgb(0xab1f24), BANANA = rgb(0xe5c23a), MARIGOLD = rgb(0xf29a0c), YELLOW = rgb(0xf3cf16), JASMINE = rgb(0xf1eedd);
const JUTE = rgb(0x8a7650), WET = rgb(0x59503a), ICE = rgb(0xd5e6e8), FISH = rgb(0x9aa9ad), PLASTIC = [BLUE, CHILLI, rgb(0x2f9a57), SUN, PINK, TEAL];
const LIT = 6, SHINY = 7;                                     // aLamp: 5 the bulb, 6 goods under it, 7 steel

// shapes shared by the kinds; far ones are a handful of triangles
function shop(far) {
  const K = kit(far), { B, rnd, box, rod, fruit, basket } = K, { tri, quad } = B;
  const cone = (x, y, z, r, h, c, n = 5) => { for (let i = 0; i < n; i++) { const a = i * TAU / n, b = a + TAU / n; tri([x, y + h, z], [x + r * cos(b), y, z + r * sin(b)], [x + r * cos(a), y, z + r * sin(a)], c); } };
  // a dome of round things: only the skin of the heap is built, over a darker core that fills the gaps
  function heap(x, y, z, R, H, r, c, n, ry = r, rz = r) {
    if (far) return cone(x, y, z, R + r * .6, H + ry * 1.6, c);
    cone(x, y, z, R, H + ry * .4, shade(c, .55), 8);
    for (let i = 0; i < n; i++) {
      const t = Math.sqrt((i + .4) / n), a = i * 2.39996;
      fruit(x + R * t * cos(a), y + ry * .8 + H * (1 - t * t), z + R * t * sin(a), r * (.9 + .2 * rnd()), c, ry, rz, r < .038 ? 3 : 5);   // three sides read as round when small
    }
  }
  const tray = (x, y, z, r) => { if (!far) basket(x, y, z, r); return y + .085; };
  const sheet = (x0, x1, z0, z1, y, c) => quad([x0, y, z0], [x0, y, z1], [x1, y, z1], [x1, y, z0], c);
  const board = (x, y, z, v) => { if (far) return; rod([x, y - .22, z], [x, y - .07, z], .007, CANE, 3); K.price(x, y, z, v); };
  // an open crate or tub: four walls and a floor
  function crate(x, y, z, w, h, d, c) {
    const p = (s, t, up) => [x + s * w / 2 * (up ? 1 : .88), y + (up ? h : 0), z + t * d / 2 * (up ? 1 : .88)];
    for (const [a, b] of [[[-1, -1], [1, -1]], [[1, -1], [1, 1]], [[1, 1], [-1, 1]], [[-1, 1], [-1, -1]]]) {
      quad(p(...a), p(...a, 1), p(...b, 1), p(...b), c);
      if (!far) rod(p(...a, 1), p(...b, 1), .014, shade(c, 1.25), 4);
    }
    sheet(x - w * .44, x + w * .44, z - d * .44, z + d * .44, y + .012, shade(c, .6));
  }
  return { ...K, far, tri, quad, cone, heap, tray, sheet, board, crate };
}

const vegetables = (S) => {
  const { far, sheet, tray, heap, board, rod, fruit, pot, path, rnd, cover } = S;
  sheet(-1.08, 1.08, -.52, .34, .012, WET); if (!far) sheet(-.3, 1.0, -.56, -.05, .016, JUTE);
  [[-.74, -.27, RED, .043, 22], [-.25, -.3, ONION, .048, 19], [.25, -.27, SPUD, .05, 17], [.74, -.3, BRINJAL, .032, 16], [-.56, .18, GREEN, .024, 24]].forEach(([x, z, c, r, n], i) => {
    const y = tray(x, .02, z, .245);
    heap(x, y, z, .17, i === 3 ? .09 : .15, r * 1.1, c, n, i === 3 ? r * 2 : i === 4 ? r * 1.7 : r * .92, r);
  });
  // bundles of greens: tied stalks, leaves fanned at one end
  for (let i = 0; i < (far ? 3 : 5); i++) {
    const x = -.1 + i % 3 * .2 + (i > 2 ? .1 : 0), y = .06 + (i > 2 ? .07 : 0), z = .12;
    if (far) { S.cone(x, .02, z + .04, .1, .12, DARKG, 4); continue; }
    rod([x, y, z - .08], [x, y, z + .06], .022, GREEN, 5, .034);
    rod([x, y, z - .03], [x, y, z - .008], .032, ROPE, 5);
    for (let j = 0; j < 4; j++) fruit(x + (rnd() - .5) * .1, y + rnd() * .045, z + .09 + rnd() * .09, .045, DARKG, .022, .065);
  }
  if (!far) {                                                  // the pan balance, held up on a stick
    rod([.8, 0, .12], [.8, .66, .12], .012, WOOD, 4); rod([.6, .65, .09], [1, .67, .09], .008, IRON, 4);
    for (const x of [.62, .98]) { pot(x, .34, .09, .06, .025, STEEL, .11, 10, SHINY); for (const d of [-.08, .08]) path([[x + d, .365, .09], [x, .66, .09]], .003, INK, 3); }
    fruit(.62, .39, .09, .035, IRON, .025);
  }
  board(-.5, .5, -.02, 40); board(.5, .46, -.06, 30);
  cover('umbrella');
};

const fruitCart = (S) => {
  const { far, table, box, heap, fruit, rod, path, board, cover, tri } = S;
  if (far) { box(0, .72, 0, 1.98, .1, .94, WOOD); box(0, .34, 0, 1.6, .6, .5, shade(TEAL, .5)); } else table(.78, true);
  // square pyramids, only the outer fruit of every layer
  const pyramid = (x, z, n, r, c) => {
    if (far) return S.cone(x, .77, z, n * r * 1.25, n * r * 1.7, c, 4);
    for (let l = 0; l < n; l++) { const m = n - l; for (let i = 0; i < m; i++) for (let j = 0; j < m; j++) if (!i || !j || i === m - 1 || j === m - 1) fruit(x + (i - (m - 1) / 2) * r * 1.9, .78 + r + l * r * 1.5, z + (j - (m - 1) / 2) * r * 1.9, r, c, r * .95); }
  };
  pyramid(-.7, -.2, 4, .054, ORANGE); pyramid(-.22, -.22, 3, .056, APPLE); pyramid(.18, -.24, 3, .05, rgb(0x93ae2e));
  for (const [x, z] of [[.55, .12], [.82, .2], [.7, -.02]]) fruit(x, .93, z, .14, rgb(0x2c5a24), .145, .14, far ? 4 : 8);
  if (!far) {                                                   // one watermelon cut open
    const at = (i, R) => [.66 + R * cos(i * PI / 6), .92 + R * .9 * sin(i * PI / 6), -.3];
    for (let i = 0; i < 12; i++) {
      tri([.66, .92, -.3], at(i + 1, .115), at(i, .115), RED);
      S.quad(at(i, .115), at(i + 1, .115), at(i + 1, .14), at(i, .14), rgb(0xcfdc9a));
      S.quad(at(i, .14), at(i + 1, .14), [.66 + .09 * cos((i + 1) * PI / 6), .92 + .08 * sin((i + 1) * PI / 6), -.19], [.66 + .09 * cos(i * PI / 6), .92 + .08 * sin(i * PI / 6), -.19], DARKG);
      if (i % 3 === 1) fruit(...at(i, .06).map((v, k) => v - (k === 2 ? .006 : 0)), .009, INK, .012, .006, 3);
    }
  }
  // bananas hung in hands from a rail
  for (const x of [-.95, .95]) rod([x, .78, .36], [x, 1.78, .36], .018, CANE, far ? 3 : 5);
  rod([-.95, 1.76, .36], [.95, 1.76, .36], .012, CANE, 3);
  for (const x of [-.55, -.18, .2, .58]) {
    if (far) { S.cone(x, 1.4, .34, .11, .34, BANANA, 4); continue; }
    rod([x, 1.76, .36], [x, 1.62, .34], .009, ROPE, 3);
    for (let j = 0; j < 12; j++) {                             // two hands of fingers round the stalk, tips turned up
      const t = (j % 6) * TAU / 6 + (j > 5 ? .5 : 0) + x * 3, y = j > 5 ? 1.48 : 1.59, c = shade(BANANA, .8 + j % 4 * .11);
      const out = (r, up) => [x + r * cos(t), y + up, .34 + r * sin(t)];
      rod(out(.012, .02), out(.075, -.015), .012, c, 4, .019); rod(out(.075, -.015), out(.098, .07), .019, c, 4, .005);
    }
    rod([x, 1.62, .34], [x, 1.45, .34], .012, rgb(0x6d7a28), 4);
  }
  board(-.45, 1.12, -.02, 60); board(.3, 1.06, -.1, 120);
  cover('umbrella');
};

const flowers = (S) => {
  const { far, sheet, tray, heap, rod, fruit, rnd, cover, quad, board } = S;
  sheet(-1.05, 1.05, -.52, .2, .012, JUTE);
  [[-.66, MARIGOLD, .037], [-.17, JASMINE, .024], [.32, YELLOW, .036], [.78, PINK, .032]].forEach(([x, c, r], i) => {
    const y = tray(x, .02, -.3 + i % 2 * .05, .23); heap(x, y, -.3 + i % 2 * .05, .16, .09, r * 1.15, c, r < .03 ? 20 : 14, r * .85);
  });
  for (const x of [-.96, .96]) rod([x, 0, -.02], [x, 1.66, -.02], .02, CANE, far ? 3 : 6);
  rod([-.98, 1.64, -.02], [.98, 1.64, -.02], .015, CANE, far ? 3 : 5);
  for (let g = 0; g < 8; g++) {                                // garlands, marigold and jasmine by turns
    const x = -.84 + g * .24, c = [MARIGOLD, JASMINE, YELLOW, MARIGOLD][g % 4], len = .5 + .28 * rnd(), r = c === JASMINE ? .028 : .036;
    if (far) { quad([x - .035, 1.63, -.03], [x - .035, 1.63 - len, -.03], [x + .035, 1.63 - len, -.03], [x + .035, 1.63, -.03], c); continue; }
    for (let j = 0, n = Math.round(len / (r * 1.4)); j < n; j++) fruit(x + .008 * sin(j * 2 + g), 1.62 - j * r * 1.4, -.02 + .008 * cos(j * 3), r, j === n - 1 ? PINK : c, r * .95, r, 3);
  }
  board(.55, .42, -.52, 20);
  cover('tarp');
};

const vadaPav = (S) => {
  const { far, box, rod, pot, fruit, path, sheet, cover, board, heap } = S;
  if (far) { box(0, .44, 0, 1.8, .88, .8, shade(STEEL, .7)); box(.45, 1.05, 0, .6, .34, .4, STEEL); S.cone(-.45, .9, -.05, .28, .12, IRON); cover('stripe'); return; }
  box(0, .85, 0, 1.8, .06, .78, STEEL, 0, SHINY); box(0, .42, -.36, 1.76, .72, .03, rgb(0x9c2a1d)); box(0, .71, -.38, 1.76, .1, .012, GOLD);
  for (const x of [-.84, .84]) for (const z of [-.33, .33]) rod([x, 0, z], [x, .83, z], .028, IRON, 6);
  box(0, .3, 0, 1.7, .03, .66, shade(STEEL, .6), 0, SHINY);
  // stove, wide pan of oil with vadas in it
  pot(-.46, .88, -.04, .14, .08, IRON); pot(-.46, .96, -.04, .17, .11, INK, .3, 16);
  pot(-.46, 1.06, -.04, .285, .012, rgb(0x6b4410), .285, 16);
  for (const [r, c] of [[.3, STEEL]]) for (let i = 0; i < 16; i++) { const a = i * TAU / 16, b = a + TAU / 16; rod([-.46 + r * cos(a), 1.075, -.04 + r * sin(a)], [-.46 + r * cos(b), 1.075, -.04 + r * sin(b)], .012, c, 4); }
  for (let i = 0; i < 9; i++) fruit(-.46 + .17 * cos(i * 2.4) * (i / 9 + .2), 1.085, -.04 + .17 * sin(i * 2.4) * (i / 9 + .2), .048, rgb(0xc9861f), .03);
  // the glass box: a frame, a shelf, vadas and pav inside
  for (const x of [.16, .82]) for (const z of [-.3, .14]) rod([x, .88, z], [x, 1.34, z], .012, RIM, 4);
  for (const y of [.9, 1.34]) { path([[.16, y, -.3], [.82, y, -.3], [.82, y, .14], [.16, y, .14], [.16, y, -.3]], .012, RIM, 4); }
  sheet(.16, .82, -.3, .14, 1.35, shade(STEEL, 1.1));
  heap(.34, .9, -.1, .12, .11, .044, rgb(0xc58422), 13); 
  for (let i = 0; i < 8; i++) fruit(.58 + i % 3 * .09, .93 + (i / 3 | 0) * .055, -.14 + (i / 3 | 0) * .02, .05, rgb(0xe0b66a), .032, .045);
  // kettle and glasses of chai
  pot(.0, .88, .18, .1, .13, STEEL, .085, 12, SHINY); fruit(0, 1.02, .18, .085, STEEL, .04, .085, 6, SHINY); fruit(0, 1.07, .18, .018, INK);
  path([[.08, .93, .18], [.17, 1.02, .18], [.19, 1.06, .18]], .018, STEEL, 5); path([[-.08, 1.0, .18], [-.04, 1.13, .18], [.06, 1.0, .18]], .009, INK, 4);
  for (let i = 0; i < 5; i++) { const x = -.1 + i * .065, z = -.3 + i % 2 * .05; pot(x, .88, z, .022, .05, rgb(0x9a5f2c), .028, 8); pot(x, .93, z, .028, .025, ICE, .031, 8); }
  pot(1.0, .42, .5, .13, .05, rgb(0x2b63a8), .14, 10); for (let i = 0; i < 4; i++) { const a = i * PI / 2 + .6; rod([1 + .12 * cos(a), 0, .5 + .12 * sin(a)], [1 + .08 * cos(a), .42, .5 + .08 * sin(a)], .016, IRON, 4); }
  board(.55, 1.5, -.3, 15); board(-.1, .55, -.39, 10);
  cover('stripe');
};

const clothes = (S) => {
  const { far, box, rod, quad, tri, sheet, cover, board, rnd } = S;
  // folded saris and shirts in piles on a low cot
  box(0, .55, -.22, 1.9, .06, .56, WOOD);
  if (!far) for (const x of [-.88, .88]) for (const z of [-.44, 0]) rod([x, 0, z], [x, .55, z], .028, WOOD, 5);
  for (let i = 0; i < 10; i++) {
    const x = -.76 + i % 5 * .38, z = -.34 + (i / 5 | 0) * .26, n = 3 + (i * 7) % 4;
    if (far) { if (i < 5) box(x, .66, -.22, .32, .15, .44, CLOTH[i % 8]); continue; }
    for (let j = 0; j < n; j++) {
      const y = .605 + j * .042, c = CLOTH[(i * 3 + j) % 8], dx = (rnd() - .5) * .04;
      box(x + dx, y, z, .3, .036, .22, c); box(x + dx, y, z - .113, .3, .009, .004, j % 2 ? GOLD : PAPER);
    }
  }
  // the rail of ready-made clothes behind
  for (const x of [-.98, .98]) rod([x, 0, .27], [x, 1.86, .27], .02, IRON, far ? 3 : 6);
  rod([-.98, 1.84, .27], [.98, 1.84, .27], .014, IRON, far ? 3 : 5);
  for (let i = 0, n = far ? 5 : 13; i < n; i++) {
    const x = -.86 + i * 1.72 / (n - 1), c = CLOTH[(i * 5 + 2) % 8], w = far ? .17 : .085, low = .86 + .24 * rnd(), z = .27 + (rnd() - .5) * .08;
    quad([x - w * .6, 1.74, z - .09], [x - w, low, z - .11], [x + w, low, z - .11], [x + w * .6, 1.74, z - .09], c);
    if (far) continue;
    quad([x - w * .6, 1.74, z + .09], [x - w, low, z + .11], [x + w, low, z + .11], [x + w * .6, 1.74, z + .09], shade(c, .8));
    for (const s of [-1, 1]) { quad([x + s * w * .6, 1.74, z - .09], [x + s * w * .6, 1.74, z + .09], [x + s * w, low, z + .11], [x + s * w, low, z - .11], shade(c, .9)); quad([x + s * w * .6, 1.72, z - .09], [x + s * w * 1.35, 1.48, z - .1], [x + s * w * .95, 1.45, z - .1], [x + s * w * .7, 1.6, z - .1], c); }
    rod([x, 1.73, z - .1], [x, 1.84, .27], .005, STEEL, 3); box(x, low + .08, z - .112, w * 1.7, .03, .004, i % 3 ? GOLD : PAPER);
  }
  board(.55, .98, -.44, 150);
  cover('stripe');
};

const bags = (S) => {
  const { far, box, rod, path, fruit, sheet, board, cover, quad } = S;
  // a welded mesh stood on a low table
  box(0, .48, -.05, 1.9, .05, .74, WOOD);
  for (const x of [-.86, .86]) for (const z of [-.36, .28]) rod([x, 0, z], [x, .48, z], .024, IRON, far ? 3 : 5);
  if (far) { quad([-.95, .5, .22], [-.95, 1.82, .22], [.95, 1.82, .22], [.95, .5, .22], shade(IRON, .8)); }
  else { for (let i = 0; i <= 12; i++) rod([-.95 + i * .158, .5, .24], [-.95 + i * .158, 1.86, .24], .006, STEEL, 3); for (let j = 0; j <= 7; j++) rod([-.95, .62 + j * .177, .24], [.95, .62 + j * .177, .24], .006, STEEL, 3); }
  const bag = (x, y, z, r, c) => {
    // a flat-bottomed bag with soft top corners, pushed out in the middle
    const O = [[-.82, -.75], [.82, -.75], [1, -.5], [.82, .4], [.55, .62], [-.55, .62], [-.82, .4], [-1, -.5]];
    const at = (i, s) => [x + O[i % 8][0] * r, y + O[i % 8][1] * r, z + s * r * .28], mid = (s) => [x, y - r * .15, z + s * r * .46];
    for (let i = 0; i < 8; i++) { S.tri(mid(-1), at(i + 1, -1), at(i, -1), c); if (far) continue; S.tri(mid(1), at(i, 1), at(i + 1, 1), c); quad(at(i, -1), at(i + 1, -1), at(i + 1, 1), at(i, 1), shade(c, .8)); }
    if (far) return;
    path([[x - r * .55, y + r * .55, z], [x - r * .3, y + r * 1.25, z], [x + r * .3, y + r * 1.25, z], [x + r * .55, y + r * .55, z]], .009, shade(c, .5), 4);
    box(x, y + r * .15, z - r * .45, r * 1.1, .012, .008, GOLD);
  };
  const HIDE = [INK, rgb(0x6b3a22), CHILLI, rgb(0x1f3457), TEAL, rgb(0x8c6a42), PINK];
  for (let i = 0; i < (far ? 3 : 5); i++) bag(-.72 + i * .36, 1.55, .15, .15, HIDE[i % 7]);
  for (let i = 0; i < (far ? 3 : 4); i++) bag(-.66 + i * .42, .66, -.18, .17, HIDE[(i + 3) % 7]);
  if (!far) {
    for (let i = 0; i < 9; i++) { const x = -.88 + i * .085, c = HIDE[i % 3]; box(x, .98, .21, .038, .62, .012, c); box(x, 1.29, .202, .056, .05, .012, STEEL, 0, SHINY); }
    for (let i = 0; i < 24; i++) { const x = .03 + i % 6 * .155, y = .78 + (i / 6 | 0) * .17; box(x, y, .215, .095, .145, .02, CLOTH[(i * 5) % 8]); box(x - .02, y + .045, .202, .028, .028, .006, INK); }
  }
  board(-.55, .36, -.42, 99);
  cover('');
};

const caneJuice = (S) => {
  const { far, box, rod, pot, fruit, wheel, cover, board, path, rnd } = S;
  const PAINT = rgb(0x2f7d4a);
  box(-.3, .45, 0, .9, .9, .66, PAINT); box(.5, .83, -.05, .72, .06, .62, STEEL, 0, SHINY);
  for (const z of [-.26, .2]) rod([.82, 0, z], [.82, .81, z], .03, IRON, far ? 3 : 5);
  for (const x of [-.62, .02]) box(x, 1.14, 0, .1, .5, .34, shade(PAINT, .8));
  for (const y of [1.02, 1.2]) rod([-.58, y, 0], [-.02, y, 0], .08, STEEL, far ? 4 : 10, .08, !far, SHINY);
  box(-.3, 1.42, 0, .78, .07, .38, CHILLI);
  if (!far) {
    wheel(-.3, 1.0, -.37, .34, rgb(0xb02a20));
    for (let i = 0; i < 7; i++) { const x = .28 + i % 4 * .11, z = -.2 + (i / 4 | 0) * .14; pot(x, .86, z, .03, .11, rgb(0xc3cf74), .04, 8); pot(x, .97, z, .04, .01, rgb(0xdfe6b0), .043, 8); }
    pot(.72, .86, .14, .09, .16, STEEL, .11, 12, SHINY);
    for (const [x, z] of [[.55, -.3], [.64, -.3], [.6, -.24]]) fruit(x, .9, z, .038, rgb(0xd9d23a));
  } else wheelFar(S, -.3, 1.0, -.37);
  // bundles of cane leaning against the side
  for (let i = 0, n = far ? 5 : 17; i < n; i++) {
    const x = -1.02 + rnd() * .16, z = -.22 + i % 6 * .085, top = [x + .16 + rnd() * .06, 1.75 + rnd() * .35, z + rnd() * .05], c = shade(rgb(i % 3 ? 0x9a9a3a : 0x71803a), .85 + .3 * rnd());
    rod([x - .05, 0, z], top, far ? .03 : .019, c, far ? 3 : 5);
    if (!far) for (const f of [.3, .55, .8]) { const p = (g) => [x - .05 + (top[0] - x + .05) * g, top[1] * g, z + (top[2] - z) * g]; rod(p(f), p(f + .012), .023, ROPE, 5); }
  }
  board(.5, .6, -.38, 20);
  cover('umbrella');
};
function wheelFar(S, x, y, z) { S.cone(x, y - .3, z, .3, .6, rgb(0xb02a20), 4); }

const coconuts = (S) => {
  const { far, table, box, fruit, rod, path, heap, board, cover } = S;
  const HUSK = rgb(0x6c8f2c);
  if (far) { box(0, .64, 0, 1.98, .1, .94, WOOD); box(0, .3, 0, 1.6, .5, .5, shade(TEAL, .5)); } else table(.7, true);
  heap(-.42, .7, .02, .34, .3, .105, HUSK, 24, .125);
  heap(.3, .7, .12, .2, .14, .1, rgb(0x93a233), 9, .12);
  if (!far) {
    for (const [x, z] of [[.34, -.3], [.6, -.24], [.86, -.3]]) {   // trimmed ones, straw in the top
      fruit(x, .81, z, .095, rgb(0xcbbd83), .11); S.cone(x, .87, z, .05, .075, rgb(0xe8dfbc), 6);
      rod([x, .9, z], [x + .04, 1.08, z - .05], .006, x < .5 ? PINK : ICE, 4);
    }
    box(.66, .72, .1, .3, .03, .2, WOOD); box(.7, .75, .08, .22, .008, .05, STEEL, 0, SHINY); box(.55, .755, .08, .09, .018, .03, INK);
    for (let i = 0; i < 9; i++) fruit(.55 + i % 3 * .14, .03 + i % 2 * .02, .5 - (i % 4) * .05, .08, rgb(0x8c8a45), .045, .1);
  }
  board(.55, 1.05, -.02, 50);
  cover('umbrella');
};

const newspapers = (S) => {
  const { far, box, rod, sheet, fruit, board } = S;
  box(0, .14, -.14, 1.9, .05, .7, WOOD);
  for (const x of [-.82, 0, .82]) box(x, .06, -.14, .14, .11, .6, shade(CHILLI, .6));
  for (let i = 0; i < 6; i++) {                                 // stacks of the day's papers
    const x = -.75 + i * .3, h = .04 + (i * 5 % 4) * .022;
    box(x, .165 + h / 2, -.33, .27, h, .28, PAPER);
    if (far) continue;
    const y = .167 + h;
    sheet(x - .11, x + .11, -.245, -.205, y, INK); sheet(x - .11, x - .01, -.37, -.265, y, shade(CLOTH[i], .9));
    for (let j = 0; j < 6; j++) sheet(x + .01, x + .11, -.45 + j * .032, -.437 + j * .032, y, IRON);
    for (let j = 1; j < h / .012; j++) box(x, .165 + j * .012, -.471, .27, .002, .002, IRON);
  }
  // magazines overlapping, and a slanted row behind
  for (let i = 0; i < 16; i++) {
    const x = -.81 + i % 8 * .232, row = i / 8 | 0, z = -.05 + row * .19, y = .172 + row * .02, c = CLOTH[(i * 3) % 8];
    if (far && i % 2) continue;
    S.quad([x - .1, y, z - .09], [x - .1, y + .1, z + .09], [x + .1, y + .1, z + .09], [x + .1, y, z - .09], c);
    if (far) continue;
    S.quad([x - .08, y + .06, z + .02], [x - .08, y + .087, z + .068], [x + .08, y + .087, z + .068], [x + .08, y + .06, z + .02], PAPER);
    fruit(x + (i % 3 - 1) * .02, y + .035, z - .03, .038, i % 2 ? SPUD : PINK, .012, .045);
  }
  if (!far) { for (const [x, z] of [[-.75, -.33], [.15, -.33]]) fruit(x, .28, z, .05, IRON, .028, .04); pot_(S, .98, .12); }
  board(-.98, .36, -.4, 5);
  S.cover('');
};
const pot_ = (S, x, z) => { S.pot(x, 0, z, .09, .26, rgb(0x2b63a8), .11, 10); };   // a water can beside the seller

const household = (S) => {
  const { far, box, rod, pot, fruit, sheet, cone, board, cover, path } = S;
  sheet(-1.08, 1.08, -.54, .1, .012, JUTE);
  box(0, .56, .14, 1.9, .05, .4, WOOD);
  if (!far) for (const x of [-.86, .86]) for (const z of [-.02, .3]) rod([x, 0, z], [x, .55, z], .024, IRON, 4);
  if (far) {
    for (let i = 0; i < 5; i++) { cone(-.76 + i * .38, .01, -.3, .15, .28, PLASTIC[i], 5); cone(-.76 + i * .38, .59, .14, .13, .2, STEEL, 4); }
    cover('tarp'); return;
  }
  const bucket = (x, y, z, r, c) => { pot(x, y, z, r * .74, .012, shade(c, .6), r * .74, 12); rod([x, y, z], [x, y + r * 1.7, z], r * .76, c, 12, r); path([[x - r, y + r * 1.7, z], [x - r * .5, y + r * 2.3, z], [x + r * .5, y + r * 2.3, z], [x + r, y + r * 1.7, z]], .006, STEEL, 3); };
  for (let i = 0; i < 4; i++) bucket(-.82 + i * .25, .02, -.3 + i % 2 * .09, .125, PLASTIC[i]);
  // nests of plastic tubs
  for (let i = 0; i < 4; i++) rod([.3, .02 + i * .055, -.3], [.3, .09 + i * .055, -.3], .14, PLASTIC[(i + 2) % 6], 14, .19);
  for (let i = 0; i < 7; i++) rod([.76, .03 + i * .028, -.28], [.76, .05 + i * .028, -.28], .12, STEEL, 14, .17, false, SHINY);
  // steel pots, lids and tumblers on the bench
  for (let i = 0; i < 4; i++) { const x = -.76 + i * .3, r = .115 - i % 2 * .02; fruit(x, .585 + r * .8, .14, r, STEEL, r * .8, r, 8, SHINY); pot(x, .585 + r * 1.45, .14, r * .5, .05, STEEL, r * .65, 10, SHINY); }
  for (let j = 0; j < 3; j++) for (let i = 0; i < 4 - j; i++) pot(.46 + i * .08 + j * .04, .585 + j * .1, .08, .03, .095, STEEL, .037, 8, SHINY);
  for (let i = 0; i < 4; i++) pot(.44 + i * .13, .585, .25, .04, .2 + i % 2 * .05, PLASTIC[(i + 1) % 6], .05, 8);
  board(-.2, .45, -.52, 80);
  cover('tarp');
};

const fish = (S) => {
  const { far, crate, heap, fruit, tri, sheet, rnd, cover, board, box, cone } = S;
  sheet(-1.05, 1.05, -.55, .25, .012, WET);
  for (const [x, i] of [[-.66, 0], [0, 1], [.66, 2]]) {
    crate(x, .02, .0, .58, .18, .4, i === 1 ? WOOD : BLUE);       // the spare crates underneath, the display on top
    crate(x, .2, -.22, .6, .12, .5, BLUE);
    if (far) { cone(x, .22, -.22, .28, .16, ICE, 4); cone(x, .27, -.22, .2, .15, FISH, 4); continue; }
    for (let j = 0; j < 22; j++) fruit(x + (rnd() - .5) * .46, .25 + rnd() * .025, -.22 + (rnd() - .5) * .36, .035, ICE, .028, .035, 3, SHINY);
    for (let j = 0; j < 6; j++) {                                 // fish laid head to tail
      const fx = x - .19 + j * .076, fz = -.22 + (j % 2 ? .03 : -.03), d = j % 2 ? 1 : -1, c = i === 2 ? rgb(0xd8847a) : FISH, L = i === 1 ? .1 : .14;
      fruit(fx, .31, fz, .032, c, .024, L, 6, SHINY);
      tri([fx, .31, fz + d * L * .8], [fx - .035, .325, fz + d * (L + .06)], [fx + .035, .3, fz + d * (L + .06)], shade(c, .7), 0, SHINY);
      fruit(fx, .328, fz - d * L * .65, .008, INK, .008, .008, 3);
    }
  }
  board(.95, .55, -.35, 200);
  cover('umbrella');
};

const cobbler = (S) => {
  const { far, box, rod, fruit, pot, sheet, path, cover, board, cone } = S;
  sheet(-.95, .95, -.52, .2, .012, JUTE);
  box(-.05, .17, -.08, .56, .3, .34, WOOD); box(-.05, .33, -.08, .6, .025, .38, shade(WOOD, 1.3));
  const LEATHER = [INK, rgb(0x5b3420), rgb(0x8c5a30), INK];
  for (let i = 0; i < 10; i++) {                                 // shoes in a row, waiting
    const x = -.78 + i * .175, z = -.42 + i % 2 * .03, c = LEATHER[i % 4];
    if (far) { if (i % 2) cone(x, .01, z, .09, .1, c, 4); continue; }
    fruit(x, .052, z - .035, .052, c, .04, .1, 6); fruit(x, .075, z + .04, .048, c, .06, .065, 6); box(x, .014, z, .085, .02, .24, shade(c, .5));
  }
  if (!far) {
    for (let i = 0; i < 6; i++) pot(-.26 + i % 3 * .09, .345, -.18 + (i / 3 | 0) * .09, .035, .03, [INK, rgb(0x70401f), RIM][i % 3], .035, 10);
    for (const x of [.08, .17]) { box(x, .37, -.08, .05, .028, .13, CANE); box(x, .35, -.08, .045, .018, .12, INK); }
    rod([.48, 0, -.1], [.48, .2, -.1], .022, IRON, 6); fruit(.48, .22, -.1, .05, IRON, .02, .12);
    for (let i = 0; i < 4; i++) path([[-.82 + i * .03, .02, .02], [-.7 + i * .03, .06, .18]], .008, LEATHER[i], 4);
    pot(.75, .02, .05, .09, .14, CHILLI, .11, 10);
  }
  board(.3, .5, .08, 30);
  cover('umbrella');
};

/* ---------- the kinds ---------- */
// seller: [x, z, facing], facing in radians from the road, turning towards +x. weight: how common in a market.
const GEOS = new Map();
function make(three, i, level) {
  const key = i * 2 + level; if (GEOS.has(key)) return GEOS.get(key);
  const S = shop(level > 0); STALLS[i].draw(S);
  const g = S.B.geometry(three), P = g.attributes.position.array, L = g.attributes.aLamp.array;
  const N = g.attributes.normal.array;                         // smooth round goods: faceted ones read as cut stones
  for (const [a, b, x, y, z, rx, ry, rz] of S.rounds) for (let k = a; k < b; k++) {
    const n = [(P[k * 3] - x) / rx ** 2, (P[k * 3 + 1] - y) / ry ** 2, (P[k * 3 + 2] - z) / rz ** 2], l = Math.hypot(...n) || 1;
    for (let j = 0; j < 3; j++) N[k * 3 + j] = n[j] / l;
  }
  for (let k = 0; k < L.length; k += 3)                        // whatever is under the bulb catches its light; a whole triangle
    if (!L[k] && P[k * 3 + 1] + P[k * 3 + 4] + P[k * 3 + 7] < 5.85) L.fill(LIT, k, k + 3);   // at a time, or it blends through 5, the bulb
  g.deleteAttribute('aLimb'); g.deleteAttribute('aPivot'); GEOS.set(key, g); return g;
}
export const STALLS = [
  ['vegetables', 20, [0, .58, 0], true, vegetables], ['fruit', 14, [.15, .8, 0], false, fruitCart], ['flowers', 10, [0, .42, 0], true, flowers],
  ['vadapav', 10, [-.25, .72, 0], false, vadaPav], ['clothes', 11, [-.3, .72, 0], false, clothes], ['bags', 8, [.3, .72, 0], false, bags],
  ['canejuice', 6, [.3, .66, 0], false, caneJuice], ['coconut', 7, [.1, .8, 0], false, coconuts], ['newspapers', 4, [.2, .55, 0], true, newspapers],
  ['household', 7, [0, .66, 0], true, household], ['fish', 2, [0, .55, 0], true, fish], ['cobbler', 3, [0, .36, 0], true, cobbler],
].map(([id, weight, seller, seated, draw], i) => ({ id, weight, seller, seated, draw, geo: (three, level) => make(three, i, level) }));

const mix = (a, b) => { let h = Math.imul(a ^ 0x2545f491, 374761393) ^ Math.imul(b + 1, 668265263); h = Math.imul(h ^ h >>> 13, 1274126177); return (h ^ h >>> 16) >>> 0; };
/* The kind for a seed. place 'koli' (a fishing village) makes it mostly fish; anything else, or nothing, the usual market. */
export function pick(seed, place) {
  const w = STALLS.map((s) => (place === 'koli' && s.id === 'fish' ? 100 : s.weight));
  let r = mix(seed, 5) % w.reduce((a, b) => a + b, 0), i = 0;
  while (r >= w[i]) r -= w[i++];
  return i;
}

/* ---------- drawing them ---------- */
const NEAR = 60, NEAR_CAP = 60, FAR_CAP = 900, LIFT = .11;       // LIFT: roads and paving are drawn a little above the ground
const VENDORS = [2, 3, 4];                                     // life.people.js kinds: kurta, saree, salwar (none with a backpack)

const material = (ctx) => {
  const m = ctx.material({
    key: 'life-stalls', params: { roughness: .75, side: THREE.DoubleSide },
    vertexHead: 'attribute vec3 aCol; attribute float aPaint, aLamp; varying vec3 vCol; varying float vLamp;',
    // the tarpaulin or umbrella colour comes from where the stall stands, so neighbours differ
    vertex: `
vCol = aCol; vLamp = aLamp;
#ifdef USE_BATCHING
if (aPaint > .5) {
  float t = h21(floor(batchingMatrix[3].xz * 3.0));
  vCol = t < .45 ? vec3(.045, .14, .34) : t < .63 ? vec3(.55, .22, .06) : t < .76 ? vec3(.07, .2, .17) : t < .86 ? vec3(.3, .075, .055) : vec3(.25, .27, .28);
}
#endif`,
    fragmentHead: 'varying vec3 vCol; varying float vLamp;',
    color: `
diffuseColor.rgb = vCol * (.86 + .28 * vnoise(vWorld.xz * 11.0 + vWorld.y * 9.0)); roughnessFactor = .75; metalnessFactor = 0.0;
int k = int(vLamp + .5);
if (k == 7) { roughnessFactor = .32; metalnessFactor = .6; emis = vCol * uDark * .14; }
else if (k == 6) emis = vCol * vec3(1.0, .78, .5) * uDark * .55;
else if (k == 5) emis = vec3(1.0, .83, .52) * uDark * 5.0;`,
  });
  // ctx.material places instanced things in the world; batched ones need the same for haze and rain
  const base = m.onBeforeCompile;
  m.onBeforeCompile = (sh, renderer) => {
    base(sh, renderer);
    sh.vertexShader = sh.vertexShader
      .replace('vec4 wp_ = vec4(transformed, 1.0);', 'vec4 wp_ = vec4(transformed, 1.0);\n#ifdef USE_BATCHING\n wp_ = batchingMatrix * wp_;\n#endif')
      .replace('vec3 wn_ = objectNormal;', 'vec3 wn_ = objectNormal;\n#ifdef USE_BATCHING\n wn_ = mat3(batchingMatrix) * wn_;\n#endif');
  };
  return m;
};

// life.js calls begin(), add() for every stall in reach, then end(). The stalls stand still, so the meshes change only
// when the set of them does.
export class Stalls {
  constructor(ctx, group) {
    this.ctx = ctx; this.list = []; this.M = new THREE.Matrix4();
    const mat = material(ctx);
    const batch = (level, cap, name) => {
      const geos = STALLS.map((s) => s.geo(THREE, level)), verts = geos.reduce((n, g) => n + g.attributes.position.count, 0);
      const mesh = new THREE.BatchedMesh(cap, verts, 0, mat);
      const ids = geos.map((g) => mesh.addGeometry(g));
      for (let i = 0; i < cap; i++) mesh.setVisibleAt(mesh.addInstance(ids[0]), false);
      mesh.name = name; mesh.frustumCulled = false; mesh.sortObjects = false; mesh.receiveShadow = true; mesh.castShadow = !level; mesh.visible = false;
      group.add(mesh); return { mesh, ids, cap, key: '' };
    };
    this.near = batch(0, NEAR_CAP, 'stalls'); this.far = batch(1, FAR_CAP, 'stalls-far');
  }

  begin() { this.list.length = 0; }

  // (fx, fz) towards the road; d metres from the camera; folk: where to put the seller and buyers, or null
  add(x, y, z, fx, fz, seed, d, folk, stock = true) {
    const l = Math.hypot(fx, fz) || 1; fx /= l; fz /= l;
    const kind = pick(seed), S = STALLS[kind];
    if (stock) this.list.push({ x, y: y + LIFT, z, fx, fz, kind, d });
    if (!folk) return;
    const at = (lx, lz) => [x - fz * lx - fx * lz, y + LIFT, z + fx * lx - fz * lz];
    const [sx, sz, f] = S.seller, c = Math.cos(f), s = Math.sin(f), r = mix(seed, 1);
    folk.add(r, x - fz * sx - fx * sz, y + LIFT + .1, z + fx * sx - fz * sz, fx * c - fz * s, fz * c + fx * s, S.seated ? 5 : 0, 0, VENDORS[r % VENDORS.length]);
    if (seed % 3) folk.add(mix(seed, 2), ...at((seed % 7 - 3) * .18, -.95), -fx, -fz, 0);
    if (seed % 7 === 1) folk.add(mix(seed, 3), ...at((seed % 7 - 3) * .18 + .7, -1.05), -fx - fz * .5, -fz + fx * .5, 3);
  }

  end() {
    const L = this.list.sort((a, b) => a.d - b.d);
    let n = 0; while (n < L.length && n < NEAR_CAP && L[n].d < NEAR) n++;
    const near = this.fill(this.near, L, 0, n);
    this.fill(this.far, L, n, Math.min(L.length, n + FAR_CAP));
    if (near) this.ctx.shadowsChanged();                        // only the near ones cast
  }

  fill(B, L, from, to) {
    let sum = 0; for (let i = from; i < to; i++) sum = (sum + mix(L[i].x * 8 | 0, L[i].z * 8 | 0)) >>> 0;
    const key = `${to - from}:${sum}`; if (key === B.key) return false; B.key = key;
    for (let i = 0; i < B.cap; i++) {
      const s = L[from + i], on = from + i < to; B.mesh.setVisibleAt(i, on); if (!on) continue;
      B.mesh.setGeometryIdAt(i, B.ids[s.kind]);
      B.mesh.setMatrixAt(i, this.M.set(-s.fz, 0, -s.fx, s.x, 0, 1, 0, s.y, s.fx, 0, -s.fz, s.z, 0, 0, 0, 1));
    }
    B.mesh.visible = to > from; return true;
  }
}
