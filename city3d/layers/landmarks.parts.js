/* Architecture built from the kit: whole facades round a real footprint, turrets, domes on drums, towers. */
import { S, TAU, box2, outward, centre, offset } from './landmarks.kit.js';

export const RAD = Math.PI / 180;
export const face = (bearing) => Math.PI - bearing * RAD;                    // turn that points a frame's +z that way
export const bearingOf = (dx, dz) => (Math.atan2(dx, -dz) / RAD + 360) % 360;

const wallQuad = (k, x0, x1, y0, y1, z = 0) => k.quad([x0, y0, z], [x1, y0, z], [x1, y1, z], [x0, y1, z]);

/* One storey of one bay. t: blank, arch (framed windows in the wall), rect, arcade (a real gallery with the wall set
   back), col (columns and an entablature). */
function bayWork(k, o, f, x, bw, y) {
  const aw = bw * (f.aw ?? 0.56), h = f.h, pt = f.point ?? 0, n = f.n ?? 1;
  if (f.t === 'arch' || f.t === 'rect') {
    const w = (bw * (f.aw ?? 0.56)) / n;
    for (let i = 0; i < n; i++) k.window(x + (i - (n - 1) / 2) * (w * 1.3), y + (f.sill ?? h * 0.2), w, h * (f.wh ?? 0.66), f.t === 'rect' ? -1 : pt, f.trim ?? o.trim, f.glass ?? '#3a434c');
  }
  if (f.t === 'arcade') {
    const d = f.depth ?? 2.4, spring = y + h - 0.6 - aw / 2 * (1 + pt);
    k.use(o.surf, f.col ?? o.wall); k.archWall(x, y, y + h, bw, aw, spring, pt, 0, 0.55);
    if (!k.lod) {
      k.use(S.ashlar, f.trim ?? o.trim); k.archivolt(x, aw, spring, pt, 0, 0.3, 0.12);
      k.box(x - aw / 2 - 0.3, spring - 0.22, -0.5, x - aw / 2 + 0.08, spring + 0.06, 0.18, true); k.box(x + aw / 2 - 0.08, spring - 0.22, -0.5, x + aw / 2 + 0.3, spring + 0.06, 0.18, true);
      if (f.rail) k.balustrade(x - aw / 2, x + aw / 2, y, 1.05, -0.2);
    }
    k.use(S.glass, f.glass ?? '#2b3239'); k.archFill(x, y + (f.door ? 0 : 0.7), aw * 0.62, spring - 0.2, pt, -d + 0.06);
  }
}

/* floors: [{h, t, ...}] from the ground up, round every side of `poly`. Returns the height reached. */
export function facade(k, poly, o) {
  const ring = outward(poly), y0 = o.y0 ?? 0, bay = o.bay ?? 4;
  const top = y0 + o.floors.reduce((s, f) => s + f.h, 0);
  k.edges(ring, (L, e) => {
    const n = Math.max(1, Math.round(L / bay)), bw = L / n, small = L < bay * 0.7;
    let y = y0;
    for (const f of o.floors) {
      const col = f.col ?? o.wall;
      if (k.lod || small) { k.use(k.lod && f.t !== 'blank' ? S.punched : o.surf, col); wallQuad(k, 0, L, y, y + f.h); }
      else {
        if (f.t === 'arcade') {
          const d = f.depth ?? 2.4;
          k.use(o.surf, col); wallQuad(k, d * 0.5, L - d * 0.5, y, y + f.h, -d);
          k.use(S.plaster, '#8d8478'); k.quad([0, y + f.h - 0.35, -d], [0, y + f.h - 0.35, -0.5], [L, y + f.h - 0.35, -0.5], [L, y + f.h - 0.35, -d]);
          k.quad([0, y + 0.02, 0], [L, y + 0.02, 0], [L, y + 0.02, -d], [0, y + 0.02, -d]);
        } else { k.use(o.surf, col); wallQuad(k, 0, L, y, y + f.h); }
        for (let i = 0; i < n; i++) {
          bayWork(k, o, f, (i + 0.5) * bw, bw, y);
          if (f.balcony && (i + e) % f.balcony === 0) { k.use(S.ashlar, o.trim); k.box(i * bw + bw * 0.12, y + 0.05, 0, (i + 1) * bw - bw * 0.12, y + 0.3, 1.05, true); k.balustrade(i * bw + bw * 0.12, (i + 1) * bw - bw * 0.12, y + 0.3, 0.95, 1.02); for (const x of [i * bw + bw * 0.22, (i + 1) * bw - bw * 0.3]) k.box(x, y - 0.5, 0, x + bw * 0.08, y + 0.05, 0.6, true); }
        }
        if (f.piers) { k.use(S.ashlar, f.piers); for (let i = 1; i < n; i++) k.box(i * bw - 0.28, y, -0.05, i * bw + 0.28, y + f.h, 0.22, false); }
      }
      y += f.h;
      if (f.cornice !== 0 && (!k.lod || f === o.floors[o.floors.length - 1])) {
        const last = f === o.floors[o.floors.length - 1], [ch, cp] = f.cornice ?? (last ? [0.9, 0.8] : [0.35, 0.28]);
        k.use(S.ashlar, f.band ?? o.trim); k.cornice(-0.05, L + 0.05, y - ch, ch, cp, last);
      }
    }
    if (o.top === 'merlon') { k.use(S.ashlar, o.trim); k.box(0, top, -0.4, L, top + 0.4, 0.15, false); k.merlons(0, L, top + 0.4); }
    else if (o.top === 'balustrade') { k.use(S.ashlar, o.trim); k.balustrade(0, L, top, 1.2, 0.25); }
    else if (o.top === 'parapet') { k.use(o.surf, o.wall); k.box(0, top, -0.4, L, top + 1.1, 0.05, false); k.use(S.ashlar, o.trim); k.box(-0.05, top + 1.1, -0.45, L + 0.05, top + 1.3, 0.12, false); }
    // corner piers make the outline crisp
    if (!k.lod && o.quoins && L > 2) { k.use(S.ashlar, o.quoins); k.box(-0.15, y0, -0.3, 0.55, top, 0.25, false); k.box(L - 0.55, y0, -0.3, L + 0.15, top, 0.25, false); }
  });
  return top;
}

// corners of a footprint that stick out (for turrets), thinned so they are at least `gap` apart
export function corners(poly, gap = 6) {
  const p = outward(poly), n = p.length, out = [];
  for (let i = 0; i < n; i++) {
    const a = p[(i + n - 1) % n], b = p[i], c = p[(i + 1) % n], l1 = Math.hypot(b[0] - a[0], b[1] - a[1]), l2 = Math.hypot(c[0] - b[0], c[1] - b[1]);
    const cr = (b[0] - a[0]) * (c[1] - b[1]) - (b[1] - a[1]) * (c[0] - b[0]);
    if (cr < -0.5 * l1 * l2 && Math.max(l1, l2) > 4 && !out.some((q) => Math.hypot(q[0] - b[0], q[1] - b[1]) < gap)) out.push(b);
  }
  return out;
}

// an octagonal turret with banding; roof: 'cone' (Gothic), 'dome', 'onion', 'chhatri'
export function turret(k, x, z, r, y0, y1, o) {
  const stone = o.wall, trim = o.trim, rc = o.roofCol, seg = k.lod ? 6 : 8;
  k.use(S.ashlar, stone); k.lathe(x, z, [[r, y0], [r, y1]], seg, Math.PI / 8);
  k.use(S.ashlar, trim);
  if (!k.lod) for (let y = y0 + (o.band ?? 6.5); y < y1 - 2; y += o.band ?? 6.5) k.lathe(x, z, [[r, y - 0.2], [r * 1.14, y - 0.1], [r * 1.14, y + 0.15], [r, y + 0.25]], seg, Math.PI / 8);
  k.lathe(x, z, [[r, y1 - 0.6], [r * 1.28, y1], [r * 1.28, y1 + 0.5], [0, y1 + 0.5]], seg, Math.PI / 8);
  if (!k.lod && o.lancets !== false) { k.use(S.glass, '#30383f'); for (let i = 0; i < 8; i += 2) k.at(x, z, i * TAU / 8 + Math.PI / 4, () => k.archFill(0, y1 - 3.4, r * 0.36, y1 - 1.8, 0.4, r * 0.93)); }
  const y = y1 + 0.5;
  if (o.roof === 'cone') { k.use(o.roofSurf ?? S.tile, rc); k.cone(x, z, y, r * 1.12, o.rise ?? r * 3.4, seg); k.use(S.gilt, '#b99a58'); k.finial(x, z, y + (o.rise ?? r * 3.4) - 0.5, r * 1.1); }
  else if (o.roof === 'chhatri') k.chhatri(x, z, y, r * 0.95, r * 1.3, stone, rc, o.onion !== false);
  else { k.use(S.smooth, rc); if (o.roof === 'onion') k.onion(x, z, y, r * 1.12, r * 2.3, 14); else k.dome(x, z, y, r * 1.1, r * 1.35, 14, 0.15); k.use(S.gilt, '#c9a24a'); k.finial(x, z, y + r * (o.roof === 'onion' ? 2.25 : 1.3), r * 1.1); }
}

// a drum with windows and a ribbed dome, lantern and finial (and an optional figure)
export function domeOn(k, x, z, y, r, o) {
  const seg = k.lod ? 8 : o.sides ?? 16, dh = o.drum ?? r * 0.7, h = o.rise ?? r * 1.2;
  k.use(S.ashlar, o.wall); k.lathe(x, z, [[r * 1.02, y], [r * 1.02, y + dh]], seg, Math.PI / seg, true);
  k.use(S.ashlar, o.trim); k.lathe(x, z, [[r * 1.02, y + dh - 0.8], [r * 1.16, y + dh - 0.2], [r * 1.16, y + dh + 0.5], [r, y + dh + 0.5]], seg, Math.PI / seg, true);
  if (!k.lod) {
    k.lathe(x, z, [[r * 1.1, y], [r * 1.1, y + 0.5], [r, y + 0.6]], seg, Math.PI / seg, true);
    for (let i = 0; i < seg; i++) {
      const a = i / seg * TAU, apo = r * 1.02 * Math.cos(Math.PI / seg), ww = TAU * r / seg * 0.46;
      k.at(x, z, Math.PI / 2 - a - Math.PI / seg * 0, () => k.window(0, y + dh * 0.2, ww, dh * 0.52, 0.2, o.trim, '#3a434c', apo - 0.02, 0.22));
      k.at(x, z, Math.PI / 2 - a - Math.PI / seg, () => k.box(-0.3, y, r * 0.94, 0.3, y + dh, r * 1.12, false));
    }
  }
  const by = y + dh + 0.5;
  k.use(o.surf ?? S.smooth, o.dome); if (o.onion) k.onion(x, z, by, r, h, k.lod ? 12 : 32); else k.dome(x, z, by, r, h, k.lod ? 12 : 32, o.point ?? 0.12);
  if (o.ribs && !k.lod) { k.use(S.ashlar, o.ribs); k.ribs(x, z, by, r, h, o.nribs ?? seg, r * 0.045, o.point ?? 0.12, o.onion); }
  let ty = by + h * (o.onion ? 0.95 : 0.98);
  if (o.lantern !== false) { k.use(S.ashlar, o.wall); k.cyl(x, z, ty - 0.4, ty + r * 0.22, r * 0.2, 8); k.use(S.smooth, o.dome); k.dome(x, z, ty + r * 0.22, r * 0.22, r * 0.3, 10, 0.3); ty += r * 0.48; }
  k.use(S.gilt, o.gilt ?? '#c9a24a'); k.finial(x, z, ty - 0.2, o.finial ?? r * 0.5);
  return ty + (o.finial ?? r * 0.5);
}

// roof furniture so that flat roofs are not bare: water tanks, lift rooms, plant
export function rooftop(k, poly, y, seed = 1, n = 4) {
  if (k.lod) return;
  const b = box2(poly);
  k.at(b.x, b.z, -b.dir, () => {
    for (let i = 0; i < n; i++) {
      const h = (j) => { const s = Math.sin(seed * 37.1 + i * 91.7 + j * 13.3) * 4375.5; return s - Math.floor(s); };
      const x = (h(1) - 0.5) * b.w * 0.55, z = (h(2) - 0.5) * b.d * 0.4;
      if (i % 3 === 2) { k.use(S.metal, '#9aa0a2'); k.cyl(x, z, y, y + 2.4, 1.4, 10); } else { k.use(S.plaster, i % 3 ? '#b9b2a4' : '#a7a196'); k.cube(x, y, z, 3 + h(3) * 5, 1.4 + h(4) * 2, 2.5 + h(5) * 3); }
    }
  });
}

/* A modern tower on its footprint: glass or banded floors, vertical fins, a crown. */
export function tower(k, poly, o) {
  const y0 = o.y0 ?? 0, y1 = o.h, ring = outward(poly), fh = o.floor ?? 3.4;
  if (o.podium) { k.use(S.punched, o.podiumCol ?? o.col); k.prism(offset(ring, o.podiumGrow ?? 0), y0, o.podium); }
  k.use(o.surf ?? S.curtain, o.col); k.walls(ring, y0, y1); k.use(S.plaster, o.roofCol ?? '#8c877d'); k.cap(ring, y1);
  if (!k.lod) k.edges(ring, (L) => {
    if (o.slabs) { k.use(S.smooth, o.slabs); for (let y = y0 + (o.podium ?? fh); y < y1 - 1; y += fh * (o.every ?? 1)) k.box(-0.1, y, -0.1, L + 0.1, y + (o.slabH ?? 0.45), o.slabOut ?? 0.55, true); }
    if (o.fins) { k.use(o.finSurf ?? S.smooth, o.fins); const n = Math.max(1, Math.round(L / (o.finGap ?? 3))); for (let i = 0; i <= n; i++) k.box(i * L / n - (o.finW ?? 0.18), y0, -0.05, i * L / n + (o.finW ?? 0.18), y1 + 0.2, o.finOut ?? 0.7, false); }
    k.use(S.smooth, o.trim ?? o.slabs ?? '#d8d4cc'); k.box(-0.2, y1, -0.6, L + 0.2, y1 + 1.3, 0.3, true);
  });
  rooftop(k, offset(ring, -2), y1, ring[0][0], 4);
  return y1 + 1.3;
}

export { wallQuad, box2, outward, centre, offset };
