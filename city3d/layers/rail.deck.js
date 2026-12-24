/* Bridge and tunnel heights, the same maths as ../../bridges.js (the live map); road decks bring their own
   heights here (scripts/build_3d_bridges.mjs), so that every end meets its road. Used on the main thread (deckHeight) and in the rail worker (the deck models and the tracks on them). */
import { decode } from '../geo.js';

export const KX = 111320 * Math.cos(19.1 * Math.PI / 180), KY = 110540;
const GRADE = 0.05, STEP = 6, CLEAR = 6.2, CLEAR_GRADE = 0.08;
export const SLAB = [1.4, 2.0], PAVE = 1.7;
export const WALLED = 2.6;                                    // metres: a ramp lower than this stands on solid walls; higher, roads pass under it
export const SEALINK = { axis: [[72.815285, 19.028998], [72.817057, 19.0357455]], bandra: [72.817057, 19.0357455],
  worli: [[72.815624, 19.030297], [72.815285, 19.028998]], deckOff: 10.5, deckHW: 10, asphaltHW: 8 };

const segDist = (p, a, b) => {
  const dx = (b[0] - a[0]) * KX, dy = (b[1] - a[1]) * KY, L2 = dx * dx + dy * dy || 1e-9;
  const t = Math.max(0, Math.min(1, ((p[0] - a[0]) * KX * dx + (p[1] - a[1]) * KY * dy) / L2));
  return Math.hypot((a[0] + (b[0] - a[0]) * t - p[0]) * KX, (a[1] + (b[1] - a[1]) * t - p[1]) * KY);
};
export const onSeaLink = (line) => [SEALINK.bandra, ...SEALINK.worli].some((p) => line.some((q, i) => i && segDist(p, line[i - 1], q) < 15));

const ease = (t) => t * t * (3 - 2 * t);
export function resample(pts, peak, cross = [], slab = 1.4, step = STEP, joined = 0, heights = null) {   // heights: cm, evenly spaced (data/3d/bridges.json)
  const out = [], len = [0];
  for (let i = 1; i < pts.length; i++) len.push(len[i - 1] + Math.hypot((pts[i][0] - pts[i - 1][0]) * KX, (pts[i][1] - pts[i - 1][1]) * KY));
  const L = len[len.length - 1], n = Math.max(1, Math.round(L / step)), ramp = Math.max(1, peak / GRADE);
  for (let k = 0, j = 0; k <= n; k++) {
    const s = L * k / n;
    while (j < pts.length - 2 && len[j + 1] < s) j++;
    const f = (s - len[j]) / ((len[j + 1] - len[j]) || 1);
    let h = peak * ease(Math.min(1, Math.min(joined & 1 ? 1e9 : s, joined & 2 ? 1e9 : L - s) / ramp));
    for (const c of cross) h = Math.max(h, CLEAR + slab - CLEAR_GRADE * Math.abs(s - c));
    if (heights) { const q = s / L * (heights.length - 1), i = Math.min(heights.length - 2, Math.floor(q)); h = (heights[i] + (heights[i + 1] - heights[i]) * (q - i)) / 100; }
    out.push({ at: [pts[j][0] + (pts[j + 1][0] - pts[j][0]) * f, pts[j][1] + (pts[j + 1][1] - pts[j][1]) * f], h, s });
  }
  return { pts: out, L };
}

/* list: data/3d/bridges.json, tunnels: data/tunnels.json -> { lookup(lon, lat, yaw, kind) } (kind 0 road, 1 rail, +2 tunnel) */
export function deckIndex(list, tunnels = []) {
  const grid = new Map(), segs = [];
  const add = (a, b, ha, hb, hw, kind) => {
    const dx = (b[0] - a[0]) * KX, dy = (b[1] - a[1]) * KY;
    if (!dx && !dy) return;
    const si = segs.push({ a, dx, dy, ha, hb, hw, brg: Math.atan2(dx, dy), kind }) - 1;
    for (let x = Math.floor((Math.min(a[0], b[0]) - hw / KX) * 2000); x <= Math.floor((Math.max(a[0], b[0]) + hw / KX) * 2000); x++)
      for (let y = Math.floor((Math.min(a[1], b[1]) - hw / KY) * 2000); y <= Math.floor((Math.max(a[1], b[1]) + hw / KY) * 2000); y++) {
        const key = x * 100000 + y;
        let g = grid.get(key); if (!g) grid.set(key, g = []);
        g.push(si);
      }
  };
  for (const [kind, enc] of tunnels) {
    const line = decode(enc, 1e5);
    for (let i = 1; i < line.length; i++) add(line[i - 1], line[i], 1, 1, kind ? 1.7 : 2.6, kind + 2);
  }
  for (const [kind, w, peak, enc, cross, , joined, heights] of list) {
    const line = decode(enc, 1e5), { pts } = resample(line, peak, cross || [], SLAB[kind], STEP, joined, heights);
    const hw = !kind && onSeaLink(line) ? SEALINK.deckHW : kind ? w / 2 : w / 2 + PAVE;
    for (let i = 0; i < pts.length - 1; i++) add(pts[i].at, pts[i + 1].at, pts[i].h, pts[i + 1].h, hw + 1, kind);
  }
  return {
    // yaw: angle from east, counter-clockwise (= three.js rotation.y of a model whose front is +x)
    lookup(lon, lat, yaw, kind) {
      const g = grid.get(Math.floor(lon * 2000) * 100000 + Math.floor(lat * 2000));
      if (!g) return 0;
      const brg = Math.PI / 2 - yaw;
      let best = 0, bd = 1e9;
      for (const si of g) {
        const s = segs[si];
        if (s.kind !== kind) continue;
        const ax = (s.a[0] - lon) * KX, ay = (s.a[1] - lat) * KY, { dx, dy } = s;
        const L2 = dx * dx + dy * dy, t = L2 ? Math.max(0, Math.min(1, -(ax * dx + ay * dy) / L2)) : 0, d = Math.hypot(ax + dx * t, ay + dy * t);
        if (d > s.hw || d >= bd) continue;
        if (Math.abs(Math.sin(brg - s.brg)) > 0.26) continue;           // crossing underneath, not running along it
        bd = d; best = s.ha + (s.hb - s.ha) * t;
      }
      return best;
    },
  };
}
