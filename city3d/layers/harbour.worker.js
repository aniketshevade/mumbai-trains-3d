// One template per kind and distance. The bow is +x, starboard +z, sea level y = 0.
const PAINT = -1, GLASS = -2, LAMP = -3, RED = -4, GREEN = -5, WHITE = -6, BOX = -7, NET = -8, FOAM = -9, PLANK = -10;
const cream = 0xdad5be, iron = 0x414346, wood = 0x936440, rust = 0x913d29, gold = 0xe2a634, sides = [-1, 1];
const sub = (a, b) => a.map((x, i) => x - b[i]);
const cross = ([x, y, z], [a, b, c]) => [y*c-z*b, z*a-x*c, x*b-y*a];
const unit = (a) => a.map(x => x / Math.hypot(...a));

function model(kind, lod) {
  const pos = [], nor = [], col = [];
  function tri(t, a, b, c) {
    const n = unit(cross(sub(b, a), sub(c, a)));
    for (const p of [a, b, c]) {
      pos.push(...p); nor.push(...n);
      col.push(t < 0 ? 255 : t >> 16, t < 0 ? 255 : (t >> 8) & 255, t < 0 ? 255 : t & 255, Math.max(0, -t));
    }
  }
  function quad(t, a, b, c, d) { tri(t, a, b, c); tri(t, a, c, d); }
  function tube(t, a, b, w, h, cap = true) {
    const v = sub(b, a), u = unit(cross(v, v[0] || v[2] ? [0, 1, 0] : [0, 0, 1])), r = unit(cross(v, u));
    const ring = p => [[1, 1], [-1, 1], [-1, -1], [1, -1]].map(([i, j]) => p.map((x, k) => x + .5*(w*i*u[k] + h*j*r[k])));
    const A = ring(a), B = ring(b);
    for (let i = 0; i < 4; i++) { const j = (i+1)%4; quad(t, A[i], A[j], B[j], B[i]); }
    if (cap) { quad(t, ...A.reverse()); quad(t, ...B); }
  }
  const box = (t, x, y, z, w, h, d) => tube(t, [x-w/2, y, z], [x+w/2, y, z], d, h);
  const rod = (t, a, b, w) => tube(t, a, b, w, w, false);
  const lamp = (x, y, z, s, t = LAMP) => box(t, x, y, z, s, s, s);
  function lights(x, y, z, w, h) {
    for (const s of sides) lamp(x, y, s*z, w, s > 0 ? GREEN : RED);
    rod(cream, [x, y, 0], [x, y+h, 0], w*.52);
    lamp(x, y+h, 0, w, WHITE);
  }

  function hull(length, beam, height, deck, paint, stripe) {
    // Flare the sides, lift the bow, and carry the boot stripe round the transom.
    const cuts = lod ? [[-.5, .8, 1], [.23, 1, 1], [.5, .06, 1.2]] :
      [[-.5, .69, 1.06], [-.42, .96, 1], [-.26, 1, 1], [.20, 1, 1], [.34, .84, 1.04], [.43, .5, 1.13], [.5, .028, 1.26]];
    const loop = [...cuts, ...cuts.slice().reverse().map(([x, z, y]) => [x, -z, y])];
    const ring = f => loop.map(([x, z, y]) => [x*length*(.94 + .06*f), height*(f + Math.max(0, f)*(y-1)), z*beam*(.405 + .095*f)]);
    const band = (t, a, b) => a.forEach((p, i) => { const j = (i+1)%a.length; quad(t, p, a[j], b[j], b[i]); });
    const rim = ring(1);
    if (lod) band(paint, ring(-.35), rim);
    else {
      band(rust, ring(-.45), ring(.14)); band(paint, ring(.14), ring(.8));
      band(stripe, ring(.8), ring(.91)); band(paint, ring(.91), rim);
      const inner = rim.map(([x, y, z]) => [x*.976, y, z*.91]);
      band(wood, rim, inner);
      const floor = inner.map(([x, , z]) => [x*.98, height*.86, z*.97]);
      band(paint, inner, floor);
      floor.forEach((p, i) => tri(deck, [0, height*.86, 0], p, floor[(i+1)%floor.length]));
      return;
    }
    rim.forEach((p, i) => tri(deck, [0, height, 0], p, rim[(i+1)%rim.length]));
  }

  if (kind === 'fish') {
    hull(15, 4, 1.42, wood, PLANK, cream);
    box(cream, 1.25, 2.05, 0, 3.5, 1.75, 2.95);
    box(PAINT, 1.22, 3.04, 0, 4, .23, 3.42);
    if (!lod) {
      box(GLASS, 1.25, 2.45, 0, 3.54, .66, 3);
      for (const s of sides) {
        for (const x of [-.46, .62, 1.73, 2.96]) box(cream, x, 2.45, 1.51*s, .09, .69, .09);
        box(cream, 3.03, 2.45, .52*s, .09, .69, .09);
        rod(wood, [-5, 1.3, 1.55*s], [-3.4, 5, .7*s], .14);
        rod(iron, [-3.4, 5, .7*s], [.6, 7.4, 0], .045);
        for (const x of [-3, 0, 2.7]) {
          rod(wood, [x, 1.4, s*1.9], [x, .7, s*2.04], .055);
          box(iron, x, .78, s*2, .45, .65, .23);
        }
      }
      rod(iron, [.6, 7.4, 0], [6.7, 1.6, 0], .04);
      box(gold, -3.4, 5, 0, .2, .2, 2.6);
      for (let j = 0; j < 3; j++) box(j === 1 ? 0x286853 : 0x397f77, -4+j*.18, 1.35+j*.23, 0, 3-j*.55, .3, 2.5-j*.37);
      box(0x287cb3, -1.4, 1.64, -.8, 1.2, .86, 1.2);
      lights(.6, 3.3, 1.58, .21, 4.55);
      lamp(-.52, 2.8, 0, .27);
      for (const y of [6.1, 7.1]) {
        const flag = y > 7 ? 0xef631e : PAINT;
        quad(flag, [.6, y, 0], [-.29, y-.06, .21], [-.29, y+.55, .21], [.6, y+.65, 0]);
        tri(flag, [-.29, y-.06, .21], [-1.3, y+.36, .08], [-.29, y+.55, .21]);
      }
    }
  } else if (kind === 'canoe') {
    hull(6, 1.54, .57, wood, PLANK, gold);
    for (const x of [-1.7, -.5, .7, 1.66]) box(cream, x, .56, 0, .27, .07, 1.36);
    rod(wood, [-2, .68, -.52], [1.4, .68, .45], .068);
  } else if (kind === 'launch') {
    hull(24, 5.8, 1.75, 0xb19a78, PAINT, cream);
    box(cream, -.65, 2.24, 0, 18, 1.48, 4.97);
    box(PAINT, -.72, 3.96, 0, 19, .32, 5.54);
    box(cream, 5, 4.99, 0, 4.2, 1.94, 4.15);
    if (!lod) {
      box(GLASS, -.65, 3.26, 0, 18.04, 1.14, 5);
      box(GLASS, 5, 5.36, 0, 4.25, .86, 4.19);
      box(cream, 5, 6.03, 0, 4.76, .26, 4.58);
      box(PAINT, -3.32, 6.22, 0, 12.7, .17, 4.94);
      for (const s of sides) {
        for (let i = 0; i < 13; i++) box(cream, -9.58+i*1.49, 3.21, s*2.51, .12, 1.25, .1);
        for (let x = -9; x < 3; x += 2) {
          box(iron, x, 5.13, s*2.35, .072, 2.08, .072);
          box(0xba6334, x, 4.51, s*1.34, .46, .65, 1.24);
        }
        for (const y of [4.45, 4.96]) box(cream, -3, y, s*2.42, 12.8, .075, .075);
        for (let x = -8; x < 8; x += 3) lamp(x, 3.68, s*2.55, .22);
        for (const x of [-7, -4, -.5, 3]) {
          for (let i = 0; i < 8; i++) {
            const p = j => [x+.4*Math.cos(j*Math.PI/4), 4.65+.4*Math.sin(j*Math.PI/4), s*2.53];
            rod(i%2 ? cream : 0xe95321, p(i), p(i+1), .14);
          }
        }
      }
      lights(5, 6.27, 2.06, .27, 2.4);
    }
  } else if (kind === 'wake') {
    for (const s of sides) {
      const a = [[7, .15, s*2.25], [-11, .15, s*3.2], [-48, .15, s*14], [-16, .15, s*8]];
      const b = [[-11, .14, 0], [-11, .14, s*3], [-41, .14, s*2]];
      quad(FOAM, ...s > 0 ? a : a.reverse());
      tri(FOAM, ...s < 0 ? b : b.reverse());
    }
  } else if (kind === 'supply') {
    hull(70, 17, 4.4, 0x596259, PAINT, gold);
    box(cream, 14, 8, 0, 19, 8.6, 13);
    box(cream, 13, 13.8, 0, 13, 3.1, 16);
    if (!lod) {
      box(GLASS, 13, 14.12, 0, 13.1, 1.65, 16.1);
      for (const s of sides) {
        box(PAINT, 4, 10, 5*s, 4, 12, 3);
        box(iron, 4, 16, 5*s, 4.2, 1, 3.2);
        box(gold, -13, 5, 7.5*s, 38, 1.9, .52);
        for (let i = -28; i < 3; i += 6) box(iron, i, 3.5, 8.4*s, 1.4, 2.2, .55);
        for (let i = -18; i < 1; i += 7) box(0x875244, i, 5.2, 4*s, 5, 2.7, 2.6);
      }
      lights(14, 15.7, 7.5, .58, 8);
      lamp(4, 12, 0, .85);
    }
  } else if (kind === 'bulk' || kind === 'tanker') {
    hull(180, 30, 10, kind === 'bulk' ? 0x856052 : 0x993e2a, PAINT, PAINT);
    box(cream, -63, 17, 0, 22, 17, 19);
    box(cream, -59, 26, 0, 14, 4, 27);
    if (lod < 2) {
      box(rust, -76, 21, 0, 8, 22, 7);
      box(iron, -76, 32, 0, 8.2, 2, 7.2);
      box(GLASS, -59, 26.65, 0, 14.24, 1.68, 27.12);
      lights(-59, 28.4, 13, .85, 11);
      if (!lod) {
        for (let y = 13; y < 25; y += 3.2) {
          box(cream, -63, y, 0, 23, .28, 21);
          for (let i = -8; i <= 8; i += 3.2) box(GLASS, -51.94, y+1.5, i, .18, 1.2, 1.32);
        }
        for (const s of sides) {
          box(cream, 0, 11, s*14.75, 110, .12, .12);
          for (let x = -54; x < 55; x += 6) box(cream, x, 10.41, s*14.75, .12, 1.28, .12);
          for (let x = -48; x < 56; x += 17) lamp(x, 10.5, 13*s, .52);
        }
        rod(cream, [71, 9, 0], [71, 22, 0], .46); lamp(71, 22, 0, .68, WHITE);
      }
      if (kind === 'bulk') {
        for (let i = -40; i < 64; i += 21) {
          box(0x583933, i, 10, 0, 18, 2.4, 22);
          if (!lod) for (let j = -8; j < 9; j += 2) box(0x895449, i+j, 11.3, 0, 1.87, .42, 22);
        }
        for (const x of [-29, 13, 55]) {
          box(cream, x, 16, 0, 3, 13, 3);
          rod(gold, [x, 21, 0], [x-23, 15, 0], 1.5);
          rod(iron, [x-23, 15, 0], [x, 25, 0], .23);
        }
      } else {
        for (const z of [-3, 0, 3]) box(cream, 5, 11, z, 114, .72, .72);
        for (let i = -43; i < 64; i += 12) {
          box(iron, i, 9.7, 0, 1, 2.1, 9);
          if (!lod) for (const s of sides) {
            box(cream, i, 10, s*7, .59, .56, 8);
            box(gold, i, 10.8, s*10, .73, 2, .74);
          }
        }
      }
    }
  } else if (kind === 'crane') {
    // Portal on two rails. The long cantilever faces out over the berth.
    for (const s of sides) {
      const x = 12*s;
      for (const z of [-29, -6]) {
        rod(PAINT, [x, 1, z], [5*s, 48, z], 2.15);
        if (!lod) {
          box(iron, x, 1.18, z, 6, 1.63, 1.9);
          box(gold, x, 2.22, z, 6.2, .56, 2.1);
          for (const dx of [-2, 2]) box(iron, x+dx, .43, z, 1.3, .63, 1.26);
        }
      }
      box(PAINT, 5*s, 48, -5, 1.85, 2.8, 124);
      if (lod < 2) {
        rod(PAINT, [x*.76, 19, -29], [x*.76, 19, -6], 1.5);
        for (const z of [-29, -6]) {
          rod(PAINT, [5*s, 48, z], [5*s, 78, -10], 1.65);
          rod(PAINT, [x*.76, 19, z], [0, 48, z], 1);
        }
        for (const z of [-62, 20, 49]) rod(iron, [5*s, 77, -10], [5*s, 49, z], .36);
        for (const z of [-36, -3, 31, 56]) lamp(s*5, 46.4, z, 1.14);
      }
      if (!lod) {
        for (let z = -66; z < 54; z += 4) rod(cream, [5*s, 48.8, z], [5*s, 51.5, z], .105);
        box(cream, 5*s, 51.5, -5, .14, .14, 123);
        for (const z of [18, 21]) rod(iron, [s*4, 44, z], [s*4, 18, z], .105);
      }
    }
    box(cream, 0, 53, -48, 13, 8, 20);
    if (lod === 2) {
      rod(PAINT, [0, 48, -29], [0, 77, -10], 3);
      rod(PAINT, [0, 48, -6], [0, 77, -10], 3);
    } else {
      box(PAINT, 0, 78, -10, 12, 2, 2); lamp(0, 79.4, -10, 1.1, RED);
      box(iron, 0, 45, 19, 11, 3, 6);
      if (!lod) {
        box(gold, 0, 18, 19.5, 12, 1.3, 3.3);
        box(cream, 4, 42, 17, 3, 3.8, 4);
        box(GLASS, 4, 42.36, 17, 3.1, 2.1, 4.15);
        for (let z = -62; z < 57; z += 7) rod(PAINT, [-5, 48, z], [5, 48, z], .68);
        for (const z of [-29, -6]) box(PAINT, 0, 19, z, 20, 1.8, 1.6);
      }
    }
  } else if (kind === 'stack') {
    box(BOX, 0, 1.3, 0, 12.18, 2.6, 2.44);
  } else if (kind === 'net') {
    for (const s of sides) rod(wood, [s*2.7, 0, 0], [s*2.7, 2.55, 0], .09);
    const p = (i, h) => [i*.54, .24 + h + .026*i*i, .16*Math.cos(i*2 + h)];
    for (let i = -5; i < 5; i++) {
      quad(NET, p(i, 0), p(i+1, 0), p(i+1, 1.56), p(i, 1.56));
      rod(wood, p(i, 1.56), p(i+1, 1.56), .046);
      box(gold, ...p(i, 1.56), .13, .13, .13);
    }
  } else {
    const pier = kind === 'jetty';
    box(0x918a79, 0, pier ? .72 : .12, 0, 1, pier ? .48 : .88, pier ? 6 : 3.5);
    if (kind === 'rail') for (const z of [-29, -6]) box(iron, 0, .24, z, 1, .24, .34);
    if (kind !== 'plain') {
      const y = pier ? .96 : .56;
      for (const s of sides) {
        if (pier) {
          box(iron, s*.33, .04, 2.33, .032, 1.1, .55);
          box(iron, s*.33, .04, -2.33, .032, 1.1, .55);
          box(0x786655, s*.32, 1.48, -2.7, .009, 1.06, .13);
        }
        box(iron, s*.28, y+.26, 1.08, .019, .52, .41);
        box(gold, s*.28, y+.54, 1.08, .03, .14, .54);
        box(iron, s*.32, y-.28, pier ? 3 : 1.78, .057, .86, .43);
      }
      if (pier) box(cream, 0, 2.03, -2.7, 1, .1, .1);
    }
  }
  return { pos: new Float32Array(pos), nor: new Float32Array(nor), col: new Uint8Array(col) };
}

export async function build(url) {
  const { items, routes } = await (await fetch(url)).json(), models = {}, transfer = [];
  for (const kind of [...Object.keys(items), 'wake']) {
    const count = ['crane', 'bulk'].includes(kind) ? 3 : ['fish', 'launch', 'supply'].includes(kind) ? 2 : 1;
    models[kind] = Array.from({ length: count }, (_, lod) => {
      const g = model(kind, lod);
      transfer.push(g.pos.buffer, g.nor.buffer, g.col.buffer);
      return g;
    });
  }
  return { value: { items, routes, models }, transfer };
}
