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
  let grid = null, segs = [], meshList = null;
  // from MESH_Z the bridges near the view are drawn by the three.js layer (vehicles.js) as built: a smooth sloped deck,
  // parapet walls, a girder under an overhanging slab and round columns with a pier cap. Further out, map extrusions.
  const MESH_Z = 14.4, RADIUS = 2800, MSTEP = 4, LIFT = 2.6, TOP = 0.45, LIP = 0.7, WALL = [1.05, 0.9], WALL_T = 0.3;
  const MCOL = { top: ['#d7d5de', '#a69e8f'], wall: ['#efeef3', '#c9c6cf'], girder: ['#b6b4bf', '#8f8c99'], pier: '#c3c5ca',
    pave: '#d4d0dc', asphalt: '#7c7f88', paint: '#f4f4f6', ballast: '#b3aa98', rail: '#454a52' };
  // the deck carries what runs on it, as app.js draws it on the ground: a road's asphalt (its width from the data) with a
  // PAVE m pavement each side and white edge lines; a track's ballast bed and two rails at broad gauge (1.676 m)
  const PAVE = 1.7, BALLAST = 2.2, GAUGE = 1.676 / 2;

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
  function resample(pts, peak, cross = [], slab = 1.4, step = STEP) {
    const out = [], len = [0];
    for (let i = 1; i < pts.length; i++) len.push(len[i - 1] + Math.hypot((pts[i][0] - pts[i - 1][0]) * KX, (pts[i][1] - pts[i - 1][1]) * KY));
    const L = len[len.length - 1], n = Math.max(1, Math.round(L / step)), ramp = Math.max(1, peak / GRADE);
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
    meshList = [];
    list.forEach(([kind, w, peak, enc, cross]) => {
      const line = decode(enc), { pts, L } = resample(line, peak, cross || [], SLAB[kind]), hw = kind ? w / 2 : w / 2 + PAVE, aw = w / 2;
      if (peak > 0.3) {
        const all = resample(line, peak, cross || [], SLAB[kind], MSTEP).pts, fine = [all[0]];
        // keep a point only where the deck turns, changes slope or a pier stands: straight level spans need few
        for (let i = 1; i < all.length - 1; i++) {
          const a = fine[fine.length - 1], p = all[i], q = all[i + 1];
          const ax = (p.at[0] - a.at[0]) * KX, ay = (p.at[1] - a.at[1]) * KY, bx = (q.at[0] - p.at[0]) * KX, by = (q.at[1] - p.at[1]) * KY;
          const turn = Math.abs(ax * by - ay * bx) / ((Math.hypot(ax, ay) * Math.hypot(bx, by)) || 1);
          const bend = Math.abs((p.h - a.h) / ((p.s - a.s) || 1) - (q.h - p.h) / ((q.s - p.s) || 1));
          if (turn > 0.004 || bend > 0.002 || p.s - a.s > 40 || Math.floor(p.s / PIER) !== Math.floor(q.s / PIER)) fine.push(p);
        }
        fine.push(all[all.length - 1]);
        let x0 = 1e9, y0 = 1e9, x1 = -1e9, y1 = -1e9;
        for (const p of fine) { x0 = Math.min(x0, p.at[0]); x1 = Math.max(x1, p.at[0]); y0 = Math.min(y0, p.at[1]); y1 = Math.max(y1, p.at[1]); }
        meshList.push({ pts: fine, hw, aw, kind, box: [x0, y0, x1, y1] });
      }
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
  /* ---------- bridges as built, for the three.js layer ---------- */
  function meshes(c, kx, gnd) {
    if (!meshList || !window.THREE) return null;
    const pos = [], nor = [], col = [], idx = [];
    const rgb = {}; for (const [k, v] of Object.entries(MCOL)) rgb[k] = (Array.isArray(v) ? v : [v, v]).map((h) => new THREE.Color(h).toArray());
    let nv = 0;
    const quad = (a, b, d, e, n, cl) => {                  // four corners in order round the face
      const ux = b[0] - a[0], uy = b[1] - a[1], uz = b[2] - a[2], vx = d[0] - a[0], vy = d[1] - a[1], vz = d[2] - a[2];
      if ((uy * vz - uz * vy) * n[0] + (uz * vx - ux * vz) * n[1] + (ux * vy - uy * vx) * n[2] < 0) { const t = b; b = e; e = t; }   // face the normal's way
      pos.push(...a, ...b, ...d, ...e);
      for (let k = 0; k < 4; k++) { nor.push(...n); col.push(...cl); }
      idx.push(nv, nv + 1, nv + 2, nv, nv + 2, nv + 3); nv += 4;
    };
    const rx = RADIUS / kx, ry = RADIUS / KY;
    for (const br of meshList) {
      const [x0, y0, x1, y1] = br.box;
      if (x1 < c.lng - rx || x0 > c.lng + rx || y1 < c.lat - ry || y0 > c.lat + ry) continue;
      const P = br.pts, n = P.length, hw = br.hw, aw = br.aw, k = br.kind;
      // per point: scene x/z, sideways unit normal (averaged at joints so curves stay smooth), deck top height
      const X = [], Z = [], NX = [], NZ = [], T = [], G = [];
      for (let i = 0; i < n; i++) {
        X.push((P[i].at[0] - c.lng) * kx); Z.push(-(P[i].at[1] - c.lat) * KY);
        const g = gnd(P[i].at[0], P[i].at[1]); G.push(g); T.push(g + P[i].h);
      }
      for (let i = 0; i < n; i++) {
        const a = Math.max(0, i - 1), b = Math.min(n - 1, i + 1), dx = X[b] - X[a], dz = Z[b] - Z[a], d = Math.hypot(dx, dz) || 1;
        NX.push(-dz / d); NZ.push(dx / d);
      }
      const at = (i, o, y) => [X[i] + NX[i] * o, y, Z[i] + NZ[i] * o];
      const wall = WALL[k], up = [0, 1, 0], down = [0, -1, 0];
      for (let i = 0; i < n - 1; i++) {
        const j = i + 1, ha = P[i].h, hb = P[j].h;
        if (ha < 0.2 && hb < 0.2) continue;
        const ta = T[i], tb = T[j];
        // deck surface in strips across, inner ones a little higher so they never flicker against the slab
        const strip = (o1, o2, e, cl) => quad(at(i, o1, ta + e), at(j, o1, tb + e), at(j, o2, tb + e), at(i, o2, ta + e), up, cl);
        if (k === 0) {
          strip(-hw, -aw, 0, rgb.pave[0]); strip(aw, hw, 0, rgb.pave[0]); strip(-aw, aw, 0, rgb.asphalt[0]);
          if (aw > 2.5) for (const sd of [1, -1]) strip(sd * (aw - 0.53), sd * (aw - 0.38), 0.02, rgb.paint[0]);
        } else {
          strip(-hw, hw, 0, rgb.top[k]); strip(-BALLAST, BALLAST, 0.02, rgb.ballast[0]);
          for (const sd of [1, -1]) strip(sd * (GAUGE - 0.04), sd * (GAUGE + 0.04), 0.18, rgb.rail[0]);
        }
        for (const sd of [1, -1]) {
          const sn = [NX[i] * sd, 0, NZ[i] * sd], o = sd * hw, oi = sd * (hw - WALL_T), og = sd * Math.max(0.6, hw - LIP);
          const wa = ha > 0.6 ? wall : 0, wb = hb > 0.6 ? wall : 0;
          // outer face: slab edge and parapet in one
          quad(at(i, o, ta - TOP), at(j, o, tb - TOP), at(j, o, tb + wb), at(i, o, ta + wa), sn, rgb.wall[k]);
          if (wa || wb) {
            quad(at(i, o, ta + wa), at(j, o, tb + wb), at(j, oi, tb + wb), at(i, oi, ta + wa), up, rgb.wall[k]);
            quad(at(i, oi, ta), at(j, oi, tb), at(j, oi, tb + wb), at(i, oi, ta + wa), [-sn[0], 0, -sn[2]], rgb.wall[k]);
          }
          // underside of the overhang, then the girder side down to its soffit (never below the ground)
          quad(at(i, o, ta - TOP), at(j, o, tb - TOP), at(j, og, tb - TOP), at(i, og, ta - TOP), down, rgb.girder[k]);
          const sa = Math.max(G[i], ta - SLAB[k]), sb = Math.max(G[j], tb - SLAB[k]);
          quad(at(i, og, sa), at(j, og, sb), at(j, og, tb - TOP), at(i, og, ta - TOP), sn, rgb.girder[k]);
        }
        const og = Math.max(0.6, hw - LIP);
        quad(at(i, -og, Math.max(G[i], ta - SLAB[k])), at(j, -og, Math.max(G[j], tb - SLAB[k])), at(j, og, Math.max(G[j], tb - SLAB[k])), at(i, og, Math.max(G[i], ta - SLAB[k])), down, rgb.girder[k]);
        // a pier every PIER metres where the deck stands clear: octagonal column(s) and a cap under the girder
        if (ha > LIFT && Math.floor(P[i].s / PIER) !== Math.floor(P[j].s / PIER)) {
          const soff = ta - SLAB[k], capH = Math.min(1.2, (soff - G[i]) * 0.3), r = Math.min(0.9, hw * 0.3);
          const cols = hw > 5 ? [hw * 0.5, -hw * 0.5] : [0];
          for (const off of cols) {
            const cx = X[i] + NX[i] * off, cz = Z[i] + NZ[i] * off;
            for (let q = 0; q < 8; q++) {
              const t0 = q * Math.PI / 4, t1 = t0 + Math.PI / 4, tm = t0 + Math.PI / 8;
              const p0 = [cx + Math.cos(t0) * r, cz + Math.sin(t0) * r], p1 = [cx + Math.cos(t1) * r, cz + Math.sin(t1) * r];
              quad([p0[0], G[i], p0[1]], [p1[0], G[i], p1[1]], [p1[0], soff - capH, p1[1]], [p0[0], soff - capH, p0[1]], [Math.cos(tm), 0, Math.sin(tm)], rgb.pier[k]);
            }
          }
          // cap: a box across the deck under the girder
          const ux = NZ[i], uz = -NX[i], cw = Math.max(1, hw - LIP), cl = 0.8, y0 = soff - capH, y1 = soff;
          const cpt = (a, b, y) => [X[i] + NX[i] * a + ux * b, y, Z[i] + NZ[i] * a + uz * b];
          for (const sd of [1, -1]) {
            quad(cpt(sd * cw, -cl, y0), cpt(sd * cw, cl, y0), cpt(sd * cw, cl, y1), cpt(sd * cw, -cl, y1), [NX[i] * sd, 0, NZ[i] * sd], rgb.girder[k]);
            quad(cpt(-cw, sd * cl, y0), cpt(cw, sd * cl, y0), cpt(cw, sd * cl, y1), cpt(-cw, sd * cl, y1), [ux * sd, 0, uz * sd], rgb.girder[k]);
          }
          quad(cpt(-cw, -cl, y0), cpt(cw, -cl, y0), cpt(cw, cl, y0), cpt(-cw, cl, y0), down, rgb.girder[k]);
        }
      }
    }
    if (!nv) return null;
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    geo.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3));
    geo.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
    geo.setIndex(nv > 65535 ? new THREE.Uint32BufferAttribute(idx, 1) : new THREE.Uint16BufferAttribute(idx, 1));
    const mesh = new THREE.Mesh(geo, new THREE.MeshLambertMaterial({ vertexColors: true, side: THREE.DoubleSide }));
    mesh.frustumCulled = false;
    MTL.bridgeVerts = nv;
    return mesh;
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
  let ready; MTL.bridgesReady = new Promise((r) => { ready = r; });   // app.js waits for it to cut rails under decks
  async function init(map) {
    let list;
    try { list = await fetch(MTL.asset ? MTL.asset('data/bridges.json') : 'data/bridges.json').then((r) => r.json()); } catch (e) { ready(); return; }
    const data = build(list);
    ready();
    map.addSource('bridges', { type: 'geojson', data });
    const meshOn = !!(MTL.v3d && !MTL.v3d.failed && window.THREE);
    if (meshOn) MTL.v3d.addStatic(meshes, (z) => z >= MESH_Z);
    map.addLayer({ id: 'bridges', type: 'fill-extrusion', source: 'bridges', minzoom: MINZ, ...(meshOn ? { maxzoom: MESH_Z } : {}),
      paint: { 'fill-extrusion-color': ['get', 'c'], 'fill-extrusion-base': ['get', 'b'], 'fill-extrusion-height': ['get', 'h'],
        'fill-extrusion-opacity': ['interpolate', ['linear'], ['zoom'], MINZ, 0, MINZ + 1, 1], 'fill-extrusion-vertical-gradient': true } });
    // the base map's motorway bridge line would run on the ground under the deck: keep it only where the deck is not drawn
    for (const id of ['highway_motorway_bridge_casing', 'highway_motorway_bridge_inner']) if (map.getLayer(id)) map.setLayerZoomRange(id, 6, MINZ);
    // the same for every other road the base map draws: from zoom 13 its bridges are left to the decks
    for (const id of ['highway_minor', 'highway_major_casing', 'highway_major_inner', 'highway_major_subtle', 'highway_motorway_subtle'])
      if (map.getLayer(id)) map.setFilter(id, ['all', map.getFilter(id), ['any', ['<', ['zoom'], 13], ['!=', ['get', 'brunnel'], 'bridge']]]);
    MTL.bridgeCount = list.length;
  }
  MTL.layers.push({ id: 'bridges', init });
})();
