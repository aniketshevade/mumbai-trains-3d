/* Bridges in 3D: road and rail bridges from data/bridges.json (scripts/build_bridges.py, OSM bridge ways) as a deck slab
   on piers, rising from the ground at both ends to its peak height at a 5% grade. Vehicles on a bridge ride on the deck:
   vehicles.js asks MTL.deckH(lon, lat, yaw) for the deck height under a vehicle heading the same way as the bridge.
   Registers with app.js via window.MTL. */
(() => {
  'use strict';
  const MTL = window.MTL = window.MTL || { layers: [] };
  const KX = 111320 * Math.cos(19.1 * Math.PI / 180), KY = 110540;
  const GRADE = 0.05, STEP = 6, PIER = 36, MINZ = 12.5;
  // over a railway a road deck's underside clears an electrified line (6.2 m) and slopes away at 8% from the crossing
  const CLEAR = 6.2, CLEAR_GRADE = 0.08;
  const DECK = ['#e6e4ec', '#a29fae'], SLAB = [1.4, 2.0], PIER_C = '#bcbec3';    // road, rail
  let grid = null, segs = [];

  function decode(s) {
    const pts = []; let i = 0, lat = 0, lon = 0;
    while (i < s.length) {
      for (let k = 0; k < 2; k++) {
        let r = 0, sh = 0, b;
        do { b = s.charCodeAt(i++) - 63; r |= (b & 0x1f) << sh; sh += 5; } while (b >= 0x20);
        const d = r & 1 ? ~(r >> 1) : r >> 1;
        if (k === 0) lat += d; else lon += d;
      }
      pts.push([lon / 1e5, lat / 1e5]);
    }
    return pts;
  }
  // the polyline resampled every STEP metres, with the deck height at each point: an S-curve up from each end to the
  // peak (no kink where the ramp meets the level), raised where it crosses a railway
  const ease = (t) => t * t * (3 - 2 * t);
  function resample(pts, peak, cross = [], slab = 1.4) {
    const out = [], len = [0];
    for (let i = 1; i < pts.length; i++) len.push(len[i - 1] + Math.hypot((pts[i][0] - pts[i - 1][0]) * KX, (pts[i][1] - pts[i - 1][1]) * KY));
    const L = len[len.length - 1], n = Math.max(1, Math.round(L / STEP)), ramp = Math.max(1, peak / GRADE);
    for (let k = 0, j = 0; k <= n; k++) {
      const s = L * k / n;
      while (j < pts.length - 2 && len[j + 1] < s) j++;
      const f = (s - len[j]) / ((len[j + 1] - len[j]) || 1);
      let h = peak * ease(Math.min(1, Math.min(s, L - s) / ramp));
      for (const c of cross) h = Math.max(h, CLEAR + slab - CLEAR_GRADE * Math.abs(s - c));
      out.push({ at: [pts[j][0] + (pts[j + 1][0] - pts[j][0]) * f, pts[j][1] + (pts[j + 1][1] - pts[j][1]) * f], h, s });
    }
    return { pts: out, L };
  }
  function build(list) {
    const feats = [];
    grid = new Map(); segs = [];
    list.forEach(([kind, w, peak, enc, cross]) => {
      const { pts, L } = resample(decode(enc), peak, cross || [], SLAB[kind]), hw = w / 2;
      // consecutive 6 m pieces at (nearly) one height become one curved slab: smooth ramps, few polygons on the level
      let run = null;
      const flush = () => {
        if (run) feats.push({ type: 'Feature', properties: { c: DECK[kind], b: Math.max(0, run.top - SLAB[kind]), h: run.top },
          geometry: { type: 'Polygon', coordinates: [[...run.L, ...run.R.reverse(), run.L[0]]] } });
        run = null;
      };
      for (let i = 0; i < pts.length - 1; i++) {
        const a = pts[i], b = pts[i + 1];
        const dx = (b.at[0] - a.at[0]) * KX, dy = (b.at[1] - a.at[1]) * KY, d = Math.hypot(dx, dy) || 1, ux = dx / d, uy = dy / d;
        const nx = -uy * hw, ny = ux * hw, ex = ux * 0.3, ey = uy * 0.3;             // sideways half-width, small overlap along
        const P = (p, sx, sy) => [(p.at[0] * KX + sx) / KX, (p.at[1] * KY + sy) / KY];
        const top = (a.h + b.h) / 2;
        if (top < 0.25) { flush(); continue; }
        if (run && Math.abs(top - run.top) < 0.12) { run.L.push(P(b, nx + ex, ny + ey)); run.R.push(P(b, -nx + ex, -ny + ey)); run.n++; run.top += (top - run.top) / run.n; }
        else { flush(); run = { top, n: 1, L: [P(a, nx - ex, ny - ey), P(b, nx + ex, ny + ey)], R: [P(a, -nx - ex, -ny - ey), P(b, -nx + ex, -ny + ey)] }; }
        segs.push({ a: a.at, b: b.at, ha: a.h, hb: b.h, hw: hw + 1, brg: Math.atan2(dx, dy), kind });
        const si = segs.length - 1;
        for (let cx = Math.floor(Math.min(a.at[0], b.at[0]) * 2000); cx <= Math.floor(Math.max(a.at[0], b.at[0]) * 2000); cx++)
          for (let cy = Math.floor(Math.min(a.at[1], b.at[1]) * 2000); cy <= Math.floor(Math.max(a.at[1], b.at[1]) * 2000); cy++) {
            const key = cx * 100000 + cy; let g = grid.get(key); if (!g) grid.set(key, g = []); g.push(si);
          }
        // a pier every PIER metres under the slab, where the deck stands clear of the ground
        if (top > 2.6 && Math.floor(a.s / PIER) !== Math.floor(b.s / PIER)) {
          const mid = { at: [(a.at[0] + b.at[0]) / 2, (a.at[1] + b.at[1]) / 2] }, pw = Math.min(hw * 0.7, 4), pl = 1.2, qx = -uy * pw, qy = ux * pw;
          feats.push({ type: 'Feature', properties: { c: PIER_C, b: 0, h: Math.max(0.1, top - SLAB[kind]) },
            geometry: { type: 'Polygon', coordinates: [[P(mid, qx - ux * pl, qy - uy * pl), P(mid, qx + ux * pl, qy + uy * pl), P(mid, -qx + ux * pl, -qy + uy * pl), P(mid, -qx - ux * pl, -qy - uy * pl), P(mid, qx - ux * pl, qy - uy * pl)]] } });
        }
      }
      flush();
    });
    return { type: 'FeatureCollection', features: feats };
  }
  // deck height under a point for a vehicle with yaw (three.js: angle from east, counter-clockwise) on a bridge of its own
  // kind (0 road, 1 rail), or 0. A train never rides a road flyover crossing its tracks at a slant, nor a bus a rail bridge.
  MTL.deckH = (lon, lat, yaw, kind) => {
    if (!grid) return 0;
    const g = grid.get(Math.floor(lon * 2000) * 100000 + Math.floor(lat * 2000));
    if (!g) return 0;
    const brg = Math.PI / 2 - yaw;
    let best = 0, bd = 1e9;
    for (const si of g) {
      const s = segs[si], ax = (s.a[0] - lon) * KX, ay = (s.a[1] - lat) * KY, dx = (s.b[0] - s.a[0]) * KX, dy = (s.b[1] - s.a[1]) * KY;
      const L2 = dx * dx + dy * dy, t = L2 ? Math.max(0, Math.min(1, -(ax * dx + ay * dy) / L2)) : 0, d = Math.hypot(ax + dx * t, ay + dy * t);
      if (d > s.hw || d >= bd || s.kind !== kind) continue;
      if (Math.abs(Math.sin(brg - s.brg)) > 0.26) continue;                 // not heading along this bridge (within 15°): underneath, crossing
      bd = d; best = s.ha + (s.hb - s.ha) * t;
    }
    return best;
  };
  async function init(map) {
    let list;
    try { list = await fetch(MTL.asset ? MTL.asset('data/bridges.json') : 'data/bridges.json').then((r) => r.json()); } catch (e) { return; }
    const data = build(list);
    map.addSource('bridges', { type: 'geojson', data });
    map.addLayer({ id: 'bridges', type: 'fill-extrusion', source: 'bridges', minzoom: MINZ,
      paint: { 'fill-extrusion-color': ['get', 'c'], 'fill-extrusion-base': ['get', 'b'], 'fill-extrusion-height': ['get', 'h'],
        'fill-extrusion-opacity': ['interpolate', ['linear'], ['zoom'], MINZ, 0, MINZ + 1, 1], 'fill-extrusion-vertical-gradient': true } });
    // the base map's motorway bridge line would run on the ground under the deck: keep it only where the deck is not drawn
    for (const id of ['highway_motorway_bridge_casing', 'highway_motorway_bridge_inner']) if (map.getLayer(id)) map.setLayerZoomRange(id, 6, MINZ);
    MTL.bridgeCount = list.length;
  }
  MTL.layers.push({ id: 'bridges', init });
})();
