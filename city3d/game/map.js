/* The game's map, drawn on a canvas in the colours of the site's map: sea, city, roads, railway lines, the route and marks.
   Tiles are painted once each (z14, 2.3 km) from the same data the 3D city uses, then only turned and moved. */
import { roadsOf } from '../layers/roads.data.js';

const C = { sea: '#2e91b4', land: '#d3cfe0', road: '#ffffff', main: '#fff3c4', case: '#a8a2bf', rail: '#6d6689', deck: '#f4d06a' };
const MIN = [6.5, 6.5, 6, 5, 4, 3, 3, 2.6, 2.2, 2.4];               // least width in metres a class is drawn at, so it reads when small

export function makeMap(G) {
  const { ctx } = G, geo = ctx.geo, T = geo.TILE, cache = new Map(); let have = null, sea = null, rails = null, busy = 0;
  const ok = Promise.all([
    fetch(ctx.asset('data/3d/roads/index.json')).then((r) => r.json()).then((d) => { have = new Set(d.tiles); }),
    fetch(ctx.asset('data/rails.json')).then((r) => r.json()).then((d) => { rails = lines(d); }),
  ]).catch((e) => console.error('game map:', e));

  function lines(list) {                                           // encoded polylines (precision 5 or 6) to local metres, with their box
    const out = [];
    for (const row of list) {
      const s = row[1]; if (typeof s !== 'string') continue; const pts = []; let i = 0, lat = 0, lon = 0;
      while (i < s.length) for (const k of [0, 1]) { let b, sh = 0, v = 0; do { b = s.charCodeAt(i++) - 63; v |= (b & 31) << sh; sh += 5; } while (b >= 32); v = v & 1 ? ~(v >> 1) : v >> 1; if (k) { lon += v; pts.push([lon, lat]); } else lat += v; }
      const f = Math.abs(pts[0][1]) > 1e7 ? 1e6 : 1e5, P = new Float32Array(pts.length * 2); let x0 = 1e9, z0 = 1e9, x1 = -1e9, z1 = -1e9;
      pts.forEach(([a, b], j) => { const [x, z] = geo.toLocal(a / f, b / f); P[2 * j] = x; P[2 * j + 1] = z; x0 = Math.min(x0, x); x1 = Math.max(x1, x); z0 = Math.min(z0, z); z1 = Math.max(z1, z); });
      out.push({ P, x0, z0, x1, z1 });
    }
    return out;
  }
  async function water(g, tx, ty, px) {                            // the shore mask of the ground layer; no file: open sea
    let bmp = null; try { const r = await fetch(ctx.asset(`data/3d/ground/s/${tx}_${ty}.webp`)); if (r.ok) bmp = await createImageBitmap(await r.blob(), { colorSpaceConversion: 'none' }); } catch { /* sea */ }
    if (!bmp) { g.fillStyle = have.has(`${tx}_${ty}`) ? C.land : C.sea; g.fillRect(0, 0, px, px); return; }
    const c = new OffscreenCanvas(px, px), q = c.getContext('2d', { willReadFrequently: true }); q.imageSmoothingEnabled = true; q.drawImage(bmp, 1, 1, bmp.width - 2, bmp.height - 2, 0, 0, px, px);
    const d = q.getImageData(0, 0, px, px), a = d.data, S = [46, 145, 180], L = [211, 207, 224];
    for (let i = 0; i < a.length; i += 4) { const k = Math.max(0, Math.min(1, (a[i] - 124) / 8)); for (let j = 0; j < 3; j++) a[i + j] = S[j] + (L[j] - S[j]) * k; a[i + 3] = 255; }
    g.putImageData(d, 0, 0);
  }
  async function paint(tx, ty, px) {
    const c = new OffscreenCanvas(px, px), g = c.getContext('2d'), k = px / T, [ox, oz] = geo.cellOrigin(14, tx, ty); await water(g, tx, ty, px);
    g.lineCap = g.lineJoin = 'round';
    const near = []; for (const [a, b] of [[0, 0], [1, 0], [-1, 0], [0, 1], [0, -1]]) near.push([a * T, b * T, have.has(`${tx + a}_${ty + b}`) ? (await roadsOf(ctx.asset, tx + a, ty + b)).pieces : []]);   // roads run a little over the edge
    const small = k < .25, road = (p, dx, dz, w, col) => { g.beginPath(); for (let i = 0; i < p.pts.length; i += 2) g.lineTo((p.pts[i] + dx) * k, (p.pts[i + 1] + dz) * k); g.lineWidth = w * k; g.strokeStyle = col; g.stroke(); };
    for (const pass of small ? [1] : [0, 1]) for (let cls = 9; cls >= 0; cls--) for (const [dx, dz, list] of near) for (const p of list) {
      if (p.cls !== cls || p.flags & 8 || small && cls > 4) continue; const w = Math.max(p.hw * 2, MIN[cls] / Math.max(.25, Math.min(1, k * 2)) * (small ? 1.6 : 1));
      road(p, dx, dz, pass ? w : w + 2.4, pass ? (cls < 4 ? C.main : C.road) : C.case);
    }
    g.strokeStyle = C.rail; g.lineWidth = Math.max(1, 1.6 * k);
    for (const l of rails || []) if (l.x1 > ox && l.x0 < ox + T && l.z1 > oz && l.z0 < oz + T) { g.beginPath(); for (let i = 0; i < l.P.length; i += 2) g.lineTo((l.P[i] - ox) * k, (l.P[i + 1] - oz) * k); g.stroke(); }
    return c;
  }
  function tile(tx, ty, px) {
    const key = `${tx}_${ty}_${px}`; let t = cache.get(key); if (t) { t.used = performance.now(); return t.c; }
    if (busy >= 2) return null; t = { c: null, used: performance.now() }; cache.set(key, t); busy++;
    ok.then(() => paint(tx, ty, px)).then((c) => { t.c = c; }, (e) => { console.error('game map tile:', key, e); cache.delete(key); }).finally(() => { busy--; });
    if (cache.size > 60) { let old = null; for (const [q, v] of cache) if (v.c && (!old || v.used < old[1].used)) old = [q, v]; if (old) cache.delete(old[0]); }
    return null;
  }

  /* draw into g (a 2D context w by h pixels): the middle at x, z; scale in pixels a metre; up = the heading that points up */
  function draw(g, w, h, x, z, scale, up, { route = null, marks = [], me = null, dpr = 1, cy = h / 2 } = {}) {
    const a = -up * Math.PI / 180, R = Math.hypot(w, h + Math.abs(cy - h / 2) * 2) / 2 / scale, px = scale > .3 * dpr ? 1024 : 256;
    g.setTransform(1, 0, 0, 1, 0, 0); g.fillStyle = C.sea; g.fillRect(0, 0, w, h);
    g.setTransform(Math.cos(a) * scale, Math.sin(a) * scale, -Math.sin(a) * scale, Math.cos(a) * scale, w / 2, cy); g.translate(-x, -z); g.imageSmoothingEnabled = true;
    const X = (v) => Math.floor((v / geo.WORLD + geo.MX0) * 16384), Y = (v) => Math.floor((v / geo.WORLD + geo.MY0) * 16384); let whole = true;
    for (let ty = Y(z - R); ty <= Y(z + R); ty++) for (let tx = X(x - R); tx <= X(x + R); tx++) {
      const [ox, oz] = geo.cellOrigin(14, tx, ty), c = tile(tx, ty, px) || (px > 256 ? tile(tx, ty, 256) : null); if (c) g.drawImage(c, ox, oz, T + .6, T + .6); else { whole = false; g.fillStyle = C.land; g.fillRect(ox, oz, T, T); }
    }
    if (route && route.length > 1) for (const [col, wd] of [['#17181a', 7], ['#ffd200', 4.4]]) { g.beginPath(); for (const p of route) g.lineTo(p[0], p[1]); g.lineWidth = wd * dpr / scale; g.strokeStyle = col; g.lineCap = g.lineJoin = 'round'; g.stroke(); }
    g.setTransform(1, 0, 0, 1, 0, 0);
    const at = (px_, pz_) => { const dx = (px_ - x) * scale, dz = (pz_ - z) * scale; return [w / 2 + dx * Math.cos(a) - dz * Math.sin(a), cy + dx * Math.sin(a) + dz * Math.cos(a)]; }, m = 11 * dpr;
    for (const q of marks) {
      let [u, v] = at(q.x, q.z); if (q.edge === false && (u < -m || v < -m || u > w + m || v > h + m)) continue; u = Math.max(m, Math.min(w - m, u)); v = Math.max(m, Math.min(h - m, v));
      g.beginPath(); g.arc(u, v, (q.size || 7) * dpr, 0, 7); g.fillStyle = q.color || '#ffd200'; g.fill(); g.lineWidth = 2 * dpr; g.strokeStyle = '#17181a'; g.stroke();
      if (q.label) { g.font = `800 ${10 * dpr}px "Barlow Condensed", sans-serif`; g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillStyle = '#17181a'; g.fillText(q.label, u, v + .5 * dpr); }
    }
    if (me) { const [u, v] = at(me.x, me.z), t = (me.head - up) * Math.PI / 180, s = 9 * dpr; g.translate(u, v); g.rotate(t); g.beginPath(); g.moveTo(0, -s); g.lineTo(s * .72, s * .8); g.lineTo(0, s * .42); g.lineTo(-s * .72, s * .8); g.closePath(); g.fillStyle = '#17181a'; g.lineWidth = 4 * dpr; g.strokeStyle = '#fff'; g.stroke(); g.fill(); g.setTransform(1, 0, 0, 1, 0, 0); }
    return whole;
  }
  return { draw, ready: ok, dispose() { cache.clear(); } };
}
