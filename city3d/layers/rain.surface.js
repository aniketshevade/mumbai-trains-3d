/* The first thing a drop hits. Half-metre samples, fixed in the street as the eye moves.
   RGBA: height, two slopes (for rings), light under a lamp (negative for sodium). */
import { MARGIN } from './buildings.worker.js';

export const N = 128, SIZE = 64;
const step = SIZE / N, half = SIZE / 2;

export function surface(ctx, data, x, z) {
  const x0 = x - half + step / 2, z0 = z - half + step / 2;
  for (let j = 0, k = 0; j < N; j++) for (let i = 0; i < N; i++, k += 4) {
    data[k] = ctx.groundHeight(x0 + i * step, z0 + j * step);
    data[k + 1] = data[k + 2] = data[k + 3] = 0;
  }
  for (let j = 1; j < N - 1; j++) for (let i = 1, k = (j * N + 1) * 4; i < N - 1; i++, k += 4) {
    data[k + 1] = (data[k + 4] - data[k - 4]) / (2 * step);
    data[k + 2] = (data[k + N * 4] - data[k - N * 4]) / (2 * step);
  }

  const lo = (a) => Math.max(0, Math.ceil(a / step)), hi = (a) => Math.min(N - 1, Math.floor(a / step));
  function tri(ax, ay, az, bx, by, bz, cx, cy, cz) {
    const l = lo(Math.min(ax, bx, cx)), r = hi(Math.max(ax, bx, cx)); if (l > r) return;
    const t = lo(Math.min(az, bz, cz)), b = hi(Math.max(az, bz, cz)); if (t > b) return;
    bx -= ax; bz -= az; by -= ay; cx -= ax; cz -= az; cy -= ay;
    const det = bx * cz - bz * cx; if (Math.abs(det) < .001) return;
    const sx = (by * cz - bz * cy) / det, sz = (bx * cy - by * cx) / det;
    if (sx * sx + sz * sz > 1) return;
    for (let j = t; j <= b; j++) for (let i = l; i <= r; i++) {
      const dx = i * step - ax, dz = j * step - az, u = (dx * cz - dz * cx) / det, v = (dz * bx - dx * bz) / det;
      if (u < 0 || v < 0 || u + v > 1) continue;
      const k = (j * N + i) * 4, h = ay + dx * sx + dz * sz;
      if (h > data[k]) { data[k] = h; data[k + 1] = sx; data[k + 2] = sz; }
    }
  }

  // Meshes are already on the CPU. Only decode triangles reaching this patch.
  function patch(g, ox, oz, roof, unit) {
    const a = g.attributes.position, p = roof ? a.data.array : a.array, ix = g.index?.array;
    const stride = roof ? 4 : 3, sy = roof ? .1 : 1, n = ix ? ix.length : a.count;
    for (let k = 0; k < n; k += 3) {
      const i = (ix ? ix[k] : k) * stride, j = (ix ? ix[k+1] : k+1) * stride, h = (ix ? ix[k+2] : k+2) * stride;
      const ax = ox + p[i] * unit, bx = ox + p[j] * unit, cx = ox + p[h] * unit;
      if (Math.min(ax, bx, cx) > SIZE || Math.max(ax, bx, cx) < 0) continue;
      tri(ax, p[i+1] * sy, oz + p[i+2] * unit, bx, p[j+1] * sy, oz + p[j+2] * unit, cx, p[h+1] * sy, oz + p[h+2] * unit);
    }
  }

  function lamps(o, ox, oz) {
    const m = o.instanceMatrix.array, light = o.geometry.attributes.aLight.array;
    for (let i = 0; i < o.count; i++) {
      const lx = ox + m[i*16+12], lz = oz + m[i*16+14];
      if (lx < -10 || lz < -10 || lx > SIZE + 10 || lz > SIZE + 10) continue;
      const r = hi(lx + 10), b = hi(lz + 10);
      for (let j = lo(lz - 10); j <= b; j++) for (let h = lo(lx - 10); h <= r; h++) {
        const q = 1 - ((h * step - lx) ** 2 + (j * step - lz) ** 2) / 100, k = (j * N + h) * 4 + 3;
        if (q > 0 && q * q > Math.abs(data[k])) data[k] = light[2 * i] ? -q * q : q * q;
      }
    }
  }

  function slab(x, y, z, ux, uz, vx, vz) {
    const ax = ux + vx, az = uz + vz, bx = ux - vx, bz = uz - vz;
    tri(x+ax,y,z+az, x+bx,y,z+bz, x-ax,y,z-az);
    tri(x-ax,y,z-az, x-bx,y,z-bz, x+ax,y,z+az);
  }
  for (const group of ctx.scene.children) {
    if (group.name === 'furniture' && group.isInstancedMesh && group.visible) {
      const m = group.instanceMatrix.array;                // wide, thin roofs of bus shelters
      for (let i = 0; i < group.count * 16; i += 16) {
        if (m[i+5] > .25 || m[i]**2 + m[i+2]**2 < 4 || m[i+8]**2 + m[i+10]**2 < 1) continue;
        slab(m[i+12] - x0, m[i+13] + m[i+5] / 2, m[i+14] - z0, m[i]/2, m[i+2]/2, m[i+8]/2, m[i+10]/2);
      }
    }
    if (!group.isGroup) continue;
    const cell = group.userData.cell, ox = group.position.x - x0, oz = group.position.z - z0;
    if (cell && (ox > SIZE + MARGIN || oz > SIZE + MARGIN || ox + cell.size < -MARGIN || oz + cell.size < -MARGIN)) continue;
    for (const o of group.children) {
      const g = o.geometry, a = g?.attributes; if (!a || !o.visible) continue;
      if (a.aR && a.aK) patch(g, ox, oz, false, 1);
      else if (a.aLight && a.aGlow && o.isInstancedMesh && a.aGlow.array.includes(1)) lamps(o, ox, oz);
      else if (a.aUv && a.aK && g.index) {                 // station roofs and bridge decks
        const s = g.boundingSphere;
        if (Math.abs(ox + s.center.x - half) < s.radius + half && Math.abs(oz + s.center.z - half) < s.radius + half) patch(g, ox, oz, false, 1);
      } else if (group.name === 'buildings') {
        const unit = (cell.size + 2 * MARGIN) / 65535;
        if (o.name === 'roof0') patch(g, ox - MARGIN, oz - MARGIN, true, unit);
        if (o.name !== 'd:panel' && o.name !== 'd:box') continue;
        const p = a.iP.array, d = a.iD.array;
        for (let i = 0; i < g.instanceCount * 4; i += 4) {
          if (d[i+2] < 10 || d[i] < 14) continue;           // shop awnings and balcony slabs
          const px = ox - MARGIN + p[i] * unit, pz = oz - MARGIN + p[i+2] * unit, y = p[i+1] * .1 + d[i+1] * .05;
          if (Math.abs(px - half) > half + 12 || Math.abs(pz - half) > half + 12) continue;
          const yaw = p[i+3] / 65535 * 2 * Math.PI, c = Math.cos(yaw), s = Math.sin(yaw);
          const u = d[i] * .025, v = d[i+2] * .025;
          slab(px, y, pz, c*u, s*u, -s*v, c*v);
        }
      }
    }
  }
}
