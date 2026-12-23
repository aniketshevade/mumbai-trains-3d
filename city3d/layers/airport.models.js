/* Static airside kit. +x is forward, heights start at the paving. */
import { makeKit, TAU, hash } from './landmarks.kit.js';

const paint = 0, pane = 1, lamp = 2, metal = 3;
const silver = '#9da3a4', white = '#dedcd4', blue = '#37617b', glass = '#344f59', dark = '#383a3b', amber = '#e59320';

export function equipment(name) {
  const k = makeKit(), bus = name === 'bus', cart = name === 'cart', tug = name === 'tug';
  const w = bus ? 2.65 : cart ? 1.65 : 2.1, r = bus ? .48 : cart ? .22 : .34;
  function axle(x) {
    for (const s of [-1, 1]) {
      const z = s*w/2, hub = [x, r, z+s*.02];
      const pt = (i, d, t) => [x+d*Math.cos(i*TAU/8), r+d*Math.sin(i*TAU/8), z+s*t];
      for (let i = 0; i < 8; i++) {
        const j = i+s;
        k.use(paint, '#262524');
        k.quad(pt(i, r, -.23), pt(j, r, -.23), pt(j, r, 0), pt(i, r, 0));
        k.quad(pt(i, r, 0), pt(j, r, 0), pt(j, r*.52, .02), pt(i, r*.52, .02));
        k.use(metal, silver); k.tri(hub, pt(i, r*.52, .02), pt(j, r*.52, .02));
      }
    }
  }
  if (cart) {
    for (const x of [-1.4, 1.4]) {
      axle(x-.86); axle(x+.86);
      k.use(metal, silver); k.cube(x, .35, 0, 2.52, .16, w);
      k.use(paint, amber); k.cube(x, .51, 0, 2.48, .12, w);
      k.use(paint, x < 0 ? blue : '#827964'); k.cube(x, .63, 0, 2.3, 1.26, w-.14);
      for (const a of [-.94, .94]) k.use(metal, white).cube(x+a, .63, 0, .08, 1.29, w-.1);
    }
    k.use(metal, dark).cube(0, .25, 0, 1.2, .09, .1);
    return k;
  }
  const len = bus ? 11.6 : tug ? 3.6 : 4.8, top = bus ? 3.1 : tug ? 1.75 : 2.1;
  axle(-len*.31); axle(len*.31);
  k.use(paint, white); k.cube(0, r*1.22, 0, len, 1.04-r*1.22, w-.08);
  k.use(paint, bus ? blue : amber); k.cube(0, 1.04, 0, len, .21, w-.08);
  const cab = bus ? 0 : tug ? .48 : 1.57, size = bus ? len-.12 : 1.4;
  k.use(pane, glass); k.cube(cab, 1.25, 0, size, top-1.25, w-.16);
  k.use(paint, white); k.cube(cab, top, 0, size+.1, .15, w);
  for (const s of [-1, 1]) {
    k.cube(cab+s*(size/2-.06), 1.25, 0, .12, top-1.25, w-.12);
    k.cube(len/2, .76, s*w*.34, .05, .17, .31);
  }
  if (bus) {
    for (let i = -4; i <= 4; i++) k.use(paint, dark).cube(i*1.18, 1.25, 0, .085, 1.85, w-.12);
    k.use(metal, silver).cube(-1, top+.15, 0, 4, .24, 1.8);
    return k;
  }
  k.use(paint, amber); k.cyl(cab, -.58, top+.15, top+.34, .095, 6);
  if (tug) return k;
  // The loader has a continuous black belt. The stair truck has treads and a landing.
  const stairs = name === 'stairs', rise = stairs ? 2.46 : 1.25;
  const y = (x) => 1.15+(x+3)*rise/4.8;
  function beam(z, h, w, d, color) {
    const end = (x, t) => [x, y(x)+h, z+t];
    k.use(paint, color);
    const a = end(-3, -w), b = end(-3, w), c = end(1.8, w), e = end(1.8, -w);
    const up = ([x, y, z]) => [x, y+d, z];
    k.quad(up(a), up(b), up(c), up(e)); k.quad(a, e, c, b);
    for (const [p, q] of [[a, b], [b, c], [c, e], [e, a]]) k.quad(p, q, up(q), up(p));
  }
  if (stairs) {
    for (let i = 0; i < 13; i++) k.use(metal, silver).cube(-2.82+i*.37, 1.14+i*rise/13, 0, .38, .2, 1.4);
    k.use(paint, white).cube(2.37, 3.46, 0, 1.2, .18, 1.5);
  } else beam(.53, 0, .44, .14, dark);
  for (const side of [-1, 1]) {
    const z = stairs ? side*.74 : .53+side*.46;
    beam(z, -.06, .05, stairs ? .62 : .24, white);
    beam(z, stairs ? 1 : .24, .045, .08, amber);
    if (stairs) for (let i = -3; i <= 2; i++) k.use(metal, silver).cube(i, y(i)+.5, z, .06, .54, .06);
  }
  return k;
}

export function tower(k, h) {
  const y = h-22;
  k.use(paint, '#d5cdbc'); k.lathe(0, 0, [[11, 0], [6.8, 13], [5.7, y-14], [9.6, y], [12, y+3]], 24);
  for (let i = 0; i < 12; i++) k.at(0, 0, i*TAU/12, () => {
    k.use(metal, silver).cube(6.04, 10, 0, .36, y-15, .43);
    k.use(metal, white).cube(12.5, y+8, 0, .3, 6, .35);
  });
  k.use(pane, glass); k.lathe(0, 0, [[12, y+3], [12, y+7], [11.3, y+8], [13.4, y+14]], 24);
  k.use(paint, white);
  for (const a of [3, 7, 14]) k.cyl(0, 0, y+a-.35, y+a+.45, a === 7 ? 14.7 : 13.9, 24);
  k.use(metal, silver); k.cyl(0, 0, y+14.4, y+16, 11, 24, 8);
  for (const x of [-7, 0, 7]) {
    k.use(metal, white).cyl(x, 0, y+16, h, .12, 6);
    k.use(lamp, '#ff3527').cyl(x, 0, h, h+.35, .25, 6);
  }
}

export function mast(k) {
  k.use(paint, '#bbb6a5').cube(0, 0, 0, 1.05, 1.4, 1.05);
  k.use(metal, silver); k.cyl(0, 0, 1.4, 25, .32, 8, .15); k.cyl(0, 0, 24.6, 24.9, 1.9, 12);
  for (let j = 0; j < 8; j++) k.at(0, 0, TAU*j/8, () => {
    k.use(metal, dark).cube(1.72, 24.9, 0, .64, .66, .98);
    k.use(lamp, '#ffedc0').cube(1.97, 24.82, 0, .18, .64, .91);
  });
}

export function sock(k) {
  k.use(metal, silver).cyl(0, 0, 0, 6.5, .08, 8);
  const p = (i, j) => {
    const r = .47-i*.053, t = TAU*j/10;
    return [.45+i*.76, 6.15+r*Math.cos(t)-.057*i*i, r*Math.sin(t)];
  };
  for (let i = 0; i < 5; i++) {
    k.use(paint, i%2 ? white : '#f15620');
    for (let j = 0; j < 10; j++) k.quad(p(i, j), p(i, j+1), p(i+1, j+1), p(i+1, j));
  }
  k.use(metal, silver).cube(.22, 6.13, 0, .48, .05, .05);
}

export function bridges(k, paths, height) {
  const joints = new Set();
  for (const path of paths) for (let i = 1; i < path.length; i++) {
    const [x, z] = path[i-1], dx = path[i][0]-x, dz = path[i][1]-z, arm = i === path.length-1;
    // Retract the last span into its sleeve so the nose can pass.
    const l = Math.hypot(dx, dz)*(arm ? .72 : 1);
    if (l < .1) continue;
    k.at(x, z, Math.atan2(-dz, dx), () => {
      const joint = path[i-1].join();
      if (!joints.has(joint)) {
        joints.add(joint);
        k.use(metal, silver).cyl(0, 0, 0, 4.5, .55, 8);
        k.use(paint, white).cyl(0, 0, 4.14, 7.78, 2.05, 12);
      }
      k.use(paint, '#dad9cf').cube(l/2, 4.22, 0, l, 3.1, 3.14);
      k.use(pane, '#567784').cube(l/2, 5.22, 0, l, 1.44, 3.18);
      k.use(metal, silver).cube(l/2, 7.32, 0, l, .23, 3.36);
      for (let d = 2.5; d < l; d += 3) k.cube(d, 5.2, 0, .12, 1.5, 3.26);
      if (arm) {
        k.use(metal, silver).cube(l*.48, 4.1, 0, 1.1, 3.55, 3.56);
        k.use(paint, dark).cube(l, 4.15, 0, 2.6, 3.28, 3.48);
        k.use(paint, white).cube(l-.57, 4.46, 0, 2.1, 2.82, 3.61);
        k.use(metal, silver).cube(l-1.9, .6, 0, .58, 3.65, 2.3);
        for (const s of [-1, 1]) k.use(paint, dark).cube(l-1.9, 0, s*1.08, 1.42, .87, .52);
      } else for (let d = 16; d < l-6; d += 22) k.cyl(d, 0, 0, 4.23, .45, 8);
    }, height(x, z));
  }
}

export function wall(k, paths, height) {
  for (const path of paths) for (let i = 1; i < path.length; i++) {
    const [x, z] = path[i-1], [a, b] = path[i], dx = a-x, dz = b-z, l = Math.hypot(dx, dz);
    if (l < .05) continue;
    const u = height(x, z), v = height(a, b);
    k.at(x, z, Math.atan2(-dz, dx), () => {
      k.use(paint, hash(x+z) < .3 ? '#a69b86' : '#b4a995');
      for (const s of [-.16, .16]) {
        const [p, h, q, t] = s > 0 ? [0, u, l, v] : [l, v, 0, u];
        k.quad([p,h-.45,s], [q,t-.45,s], [q,t+2.65,s], [p,h+2.65,s]);
      }
      k.use(paint, '#796c5c'); k.quad([0,u+2.65,.16], [l,v+2.65,.16], [l,v+2.65,-.16], [0,u+2.65,-.16]);
      k.cube(0, u-.3, 0, .46, 3.17, .46);
    });
  }
}
