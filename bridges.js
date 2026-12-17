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
  // joined: bit 1/2 = the start/end meets another piece of the same bridge (stays at deck height, no ramp)
  function resample(pts, peak, cross = [], slab = 1.4, step = STEP, joined = 0) {
    const out = [], len = [0];
    for (let i = 1; i < pts.length; i++) len.push(len[i - 1] + Math.hypot((pts[i][0] - pts[i - 1][0]) * KX, (pts[i][1] - pts[i - 1][1]) * KY));
    const L = len[len.length - 1], n = Math.max(1, Math.round(L / step)), ramp = Math.max(1, peak / GRADE);
    for (let k = 0, j = 0; k <= n; k++) {
      const s = L * k / n;
      while (j < pts.length - 2 && len[j + 1] < s) j++;
      const f = (s - len[j]) / ((len[j + 1] - len[j]) || 1);
      let h = peak * ease(Math.min(1, Math.min(joined & 1 ? 1e9 : s, joined & 2 ? 1e9 : L - s) / ramp));
      for (const c of cross) h = Math.max(h, CLEAR + slab - CLEAR_GRADE * Math.abs(s - c));
      out.push({ at: [pts[j][0] + (pts[j + 1][0] - pts[j][0]) * f, pts[j][1] + (pts[j + 1][1] - pts[j][1]) * f], h, s });
    }
    return { pts: out, L };
  }
  // Include lateral clearance so the lane and parallel tracks can fall in a neighbouring cell.
  function indexSegment(a, b, ha, hb, hw, kind) {
    const dx = (b[0] - a[0]) * KX, dy = (b[1] - a[1]) * KY;
    if (!dx && !dy) return;
    const si = segs.push({ a, dx, dy, ha, hb, hw, brg: Math.atan2(dx, dy), kind }) - 1;
    for (let x = Math.floor((Math.min(a[0], b[0]) - hw / KX) * 2000); x <= Math.floor((Math.max(a[0], b[0]) + hw / KX) * 2000); x++)
      for (let y = Math.floor((Math.min(a[1], b[1]) - hw / KY) * 2000); y <= Math.floor((Math.max(a[1], b[1]) + hw / KY) * 2000); y++) {
        const key = x * 100000 + y;
        let g = grid.get(key); if (!g) grid.set(key, g = []);
        g.push(si);
      }
  }
  function build(list, tunnels = []) {
    const feats = [];
    grid = new Map(); segs = [];
    meshList = [];
    // Tunnel entries occupy separate slots in the spatial index. Limit their
    // reach to the centreline plus one lane so parallel surface roads remain visible.
    for (const [kind, enc] of tunnels) {
      const line = decode(enc);
      for (let i = 1; i < line.length; i++) indexSegment(line[i - 1], line[i], 1, 1, kind ? 1.7 : 2.6, kind + 2);
    }
    list.forEach(([kind, w, peak, enc, cross, tracks, joined]) => {
      const line = decode(enc), { pts, L } = resample(line, peak, cross || [], SLAB[kind], STEP, joined), sl = !kind && onSeaLink(line);
      const hw = sl ? SEALINK.deckHW : kind ? w / 2 : w / 2 + PAVE, aw = sl ? SEALINK.asphaltHW : w / 2;   // the Sea Link's decks are 20 m
      if (peak > 0.3) {
        const all = resample(line, peak, cross || [], SLAB[kind], MSTEP, joined).pts, fine = [all[0]];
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
        // a deck of several tracks (OSM draws one bridge per track) carries each track where it really runs
        meshList.push({ pts: fine, hw, aw, kind, box: [x0, y0, x1, y1], tracks: tracks && tracks.length ? tracks.map(decode) : null });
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
        indexSegment(a.at, b.at, a.h, b.h, hw + 1, kind);
        if (top < 0.25) { flush(); continue; }
        if (run && Math.abs(top - run.top) < 0.12) { run.L.push(P(b, nx + ex, ny + ey)); run.R.push(P(b, -nx + ex, -ny + ey)); run.n++; run.top += (top - run.top) / run.n; }
        else { flush(); run = { top, n: 1, L: [P(a, nx - ex, ny - ey), P(b, nx + ex, ny + ey)], R: [P(a, -nx - ex, -ny - ey), P(b, -nx + ex, -ny + ey)] }; }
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
  /* ---------- named structures ---------- */
  // Bandra-Worli Sea Link (Wikipedia: twin 20 m box-girder decks, piers every 50 m; Bandra channel 50-250-250-50 m on one
  // diamond tower 128 m above pile cap, inverted Y with its legs along the bridge, four planes of semi-harp stays, 264
  // stays; Worli channel 150 m main span, 55 m towers, 160 stays). Positions read off Esri World Imagery (z17-z19):
  // the Bandra tower stands between the decks, the Worli channel has a tower line at each end of its 150 m span with an
  // I-frame tower on each deck. The coastal road's two connectors meet it at Worli under blue bowstring arches (~140 m).
  // Deck heights come from the bridge data (estimates: OSM has no clearance); arch rise is an estimate.
  const SEALINK = { axis: [[72.815285, 19.028998], [72.817057, 19.0357455]], bandra: [72.817057, 19.0357455],
    worli: [[72.815624, 19.030297], [72.815285, 19.028998]], deckOff: 10.5, deckHW: 10, asphaltHW: 8 };
  const ARCHES = [[[72.811407, 19.014635], [72.81121, 19.013375]], [[72.811696, 19.014643], [72.81146, 19.013375]]];
  const LCOL = { tower: '#d9d6cf', cable: '#f2f2f4', arch: '#3f8fd2' };
  const onSeaLink = (line) => [SEALINK.bandra, ...SEALINK.worli].some((p) => line.some((q, i) => i && segDist(p, line[i - 1], q) < 15));
  function segDist(p, a, b) {
    const dx = (b[0] - a[0]) * KX, dy = (b[1] - a[1]) * KY, L2 = dx * dx + dy * dy || 1e-9;
    const t = Math.max(0, Math.min(1, ((p[0] - a[0]) * KX * dx + (p[1] - a[1]) * KY * dy) / L2));
    return Math.hypot((a[0] + (b[0] - a[0]) * t - p[0]) * KX, (a[1] + (b[1] - a[1]) * t - p[1]) * KY);
  }
  function landmarks(quad, c, kx, gnd, rgb) {
    const col = {}; for (const [k, v] of Object.entries(LCOL)) col[k] = new THREE.Color(v).toArray();
    const S = (lon, lat, y) => [(lon - c.lng) * kx, y, c.z(lat)];
    // a square prism from a to b (scene points), half-width r: legs, beams, stays, arch ribs
    const prism = (a, b, r, cl) => {
      const d = [b[0] - a[0], b[1] - a[1], b[2] - a[2]], L = Math.hypot(...d) || 1, w = d.map((v) => v / L);
      let u = Math.abs(w[1]) < 0.9 ? [w[2], 0, -w[0]] : [1, 0, 0]; const ul = Math.hypot(...u); u = u.map((v) => v / ul);
      const v = [w[1] * u[2] - w[2] * u[1], w[2] * u[0] - w[0] * u[2], w[0] * u[1] - w[1] * u[0]];
      const P = (p, s, t) => [p[0] + (u[0] * s + v[0] * t) * r, p[1] + (u[1] * s + v[1] * t) * r, p[2] + (u[2] * s + v[2] * t) * r];
      for (const [s0, t0, s1, t1, n] of [[1, -1, 1, 1, u], [-1, 1, -1, -1, u.map((x) => -x)], [-1, 1, 1, 1, v], [1, -1, -1, -1, v.map((x) => -x)]])
        quad(P(a, s0, t0), P(b, s0, t0), P(b, s1, t1), P(a, s1, t1), n, cl);
    };
    const near = (p) => Math.abs(p[0] - c.lng) * kx < RADIUS && Math.abs(p[1] - c.lat) * KY < RADIUS;
    // the Sea Link: axis direction (north), sideways unit (east), a point `along` m up the axis and `side` m east of it
    const [A0, A1] = SEALINK.axis, ae = (A1[0] - A0[0]) * KX, an = (A1[1] - A0[1]) * KY, al = Math.hypot(ae, an), dir = [ae / al, an / al], nrm = [dir[1], -dir[0]];
    const yaw = Math.atan2(dir[1], dir[0]);
    const at = (p, along, side) => [p[0] + (dir[0] * along + nrm[0] * side) / KX, p[1] + (dir[1] * along + nrm[1] * side) / KY];
    const deckTop = (q) => gnd(q[0], q[1]) + (MTL.deckH(q[0], q[1], yaw, 0) || 0);
    const base = (q) => gnd(q[0], q[1]) - 1;
    if (near(SEALINK.bandra)) {
      // Bandra channel tower: legs flare from the pile cap to deck level, converge to a head at 74 m, shaft to 128 m
      const B = SEALINK.bandra, top = 128, head = 74, g = base(B), dk = deckTop(at(B, 0, SEALINK.deckOff));
      const foot = (s) => S(...at(B, s * 9, 0), g), knee = (s) => S(...at(B, s * 21, 0), g + dk + 2), crown = S(...B, g + head);
      for (const s of [1, -1]) { prism(foot(s), knee(s), 2.4, col.tower); prism(knee(s), crown, 2.1, col.tower); }
      prism(knee(1), knee(-1), 1.6, col.tower);                                          // strut under the decks
      prism(crown, S(...B, g + top), 2.6, col.tower); prism(S(...B, g + top), S(...B, g + top + 4), 1.2, col.tower);
      // four planes of stays (two per deck, at its inner edge and 4 m in), 33 a side, semi-harp: anchors spread over the head
      for (const side of [1, -1]) for (const lane of [1.5, 5.5]) for (const sd of [1, -1]) for (let k = 0; k < 33; k++) {
        const along = sd * (20 + k * 7), q = at(B, along, side * lane), hT = head + 4 + (top - head - 8) * (k / 32);
        prism(S(...at(B, sd * 1.5, side * 1.2), g + hT), S(...q, deckTop(at(B, along, side * SEALINK.deckOff)) + 0.4), 0.13, col.cable);
      }
    }
    for (const W of SEALINK.worli) {
      if (!near(W)) continue;
      // Worli channel: an I-frame tower on each deck (a leg at each edge, leaning in a little), stays to its own edge,
      // 10 each way per leg, towards the 150 m span and back over the 50 m spans
      const g = base(W), toSpan = W === SEALINK.worli[0] ? -1 : 1;
      for (const side of [1, -1]) {
        const dc = side * SEALINK.deckOff, dk = deckTop(at(W, 0, dc));
        for (const e of [1, -1]) {
          const off = dc + e * (SEALINK.deckHW - 0.8), leg0 = S(...at(W, 0, off), g), leg1 = S(...at(W, 0, dc + e * (SEALINK.deckHW - 2.2)), g + 55);
          prism(leg0, leg1, 1.3, col.tower);
          for (const sd of [toSpan, -toSpan]) for (let k = 0; k < 10; k++) {
            const along = sd * (10 + k * (sd === toSpan ? 6.5 : 4.5)), hT = 36 + 18 * (k / 9);
            prism(S(...at(W, 0, dc + e * (SEALINK.deckHW - 2.2 + 1.4 * (55 - hT) / 55)), g + hT), S(...at(W, along, off), dk + 0.4), 0.11, col.cable);
          }
        }
        prism(S(...at(W, 0, dc + SEALINK.deckHW - 1.5), g + 53), S(...at(W, 0, dc - SEALINK.deckHW + 1.5), g + 53), 0.9, col.tower);   // top beam
        prism(S(...at(W, 0, dc + SEALINK.deckHW - 1), dk - 2.5), S(...at(W, 0, dc - SEALINK.deckHW + 1), dk - 2.5), 1.1, col.tower);    // beam under the deck
      }
    }
    // the bowstring arches: two ribs over each connector's edges, hangers every 10 m, cross beams every ~14 m
    // each arch sits on the deck line nearest to where the imagery shows it, its ribs on that deck's edges
    const snap = (p) => { let best = [1e9, p, null]; for (const br of meshList) { if (br.kind) continue; const P = br.pts;
      for (let i = 1; i < P.length; i++) { const a = P[i - 1].at, b = P[i].at, dx = (b[0] - a[0]) * KX, dy = (b[1] - a[1]) * KY, L2 = dx * dx + dy * dy || 1e-9;
        const t = Math.max(0, Math.min(1, ((p[0] - a[0]) * KX * dx + (p[1] - a[1]) * KY * dy) / L2)), q = [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t];
        const d = Math.hypot((q[0] - p[0]) * KX, (q[1] - p[1]) * KY); if (d < best[0]) best = [d, q, br]; } } return best; };
    for (const [a0, b0] of ARCHES) {
      if (!near(a0)) continue;
      const [, a, br] = snap(a0), [, b] = snap(b0), ro = br ? br.hw - 0.4 : 7.5;
      const e = (b[0] - a[0]) * KX, n = (b[1] - a[1]) * KY, L = Math.hypot(e, n), u = [e / L, n / L], sn = [u[1], -u[0]], ay = Math.atan2(u[1], u[0]);
      const pt = (s, o) => [a[0] + (u[0] * s + sn[0] * o) / KX, a[1] + (u[1] * s + sn[1] * o) / KY];
      // one deck height for the whole arch, the highest found along its centre line (the deck is near level over 140 m)
      let dz = 0; for (let k = 0; k <= 10; k++) { const q = pt(L * k / 10, 0); dz = Math.max(dz, gnd(q[0], q[1]) + (MTL.deckH(q[0], q[1], ay, 0) || 0)); }
      const rise = 24, N = 20, rib = (s, o) => [pt(s, o), dz, dz + 0.8 + rise * 4 * (s / L) * (1 - s / L)];
      for (const o of [-ro, ro]) for (let k = 0; k < N; k++) {
        const [q0, , h0] = rib(L * k / N, o), [q1, , h1] = rib(L * (k + 1) / N, o);
        prism(S(...q0, h0), S(...q1, h1), 0.75, col.arch);
        const [qq, d, hh] = rib(L * k / N, o);
        if (k) prism(S(...qq, d), S(...qq, hh), 0.09, col.cable);
      }
      for (let k = 2; k < N - 1; k += 2) { const [q0, , h0] = rib(L * k / N, -ro), [q1, , h1] = rib(L * k / N, ro); prism(S(...q0, h0), S(...q1, h1), 0.45, col.arch); }
    }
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
        X.push((P[i].at[0] - c.lng) * kx); Z.push(c.z(P[i].at[1]));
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
        const ta = T[i], tb = T[j];
        // deck surface in strips across, inner ones a little higher so they never flicker against the slab
        const strip = (o1, o2, e, cl) => quad(at(i, o1, ta + e), at(j, o1, tb + e), at(j, o2, tb + e), at(i, o2, ta + e), up, cl);
        if (k === 0) {
          strip(-hw, -aw, 0, rgb.pave[0]); strip(aw, hw, 0, rgb.pave[0]); strip(-aw, aw, 0, rgb.asphalt[0]);
          if (aw > 2.5) for (const sd of [1, -1]) strip(sd * (aw - 0.53), sd * (aw - 0.38), 0.02, rgb.paint[0]);
        } else {
          strip(-hw, hw, 0, rgb.top[k]);
          if (!br.tracks) { strip(-BALLAST, BALLAST, 0.02, rgb.ballast[0]); for (const sd of [1, -1]) strip(sd * (GAUGE - 0.04), sd * (GAUGE + 0.04), 0.18, rgb.rail[0]); }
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
      // tracks on a multi-track deck: ballast bed and two rails along each track's own line, at the deck's height there
      if (br.tracks) {
        for (const track of br.tracks) {
          // Long straight tracks may have only two vertices, both at ground level.
          // Sample the same ramp as the vehicles instead of stretching a chord between them.
          const tr = resample(track, 0, [], 0, MSTEP).pts.map((p) => p.at);
          const m = tr.length, tx = [], tz = [], ty = [];
          for (let q = 0; q < m; q++) {
            const a = tr[Math.max(0, q - 1)], b = tr[Math.min(m - 1, q + 1)];
            const yaw = Math.atan2((b[1] - a[1]) * KY, (b[0] - a[0]) * kx);
            const [lon, lat] = tr[q], h = MTL.deckH(lon, lat, yaw, 1);
            tx.push((lon - c.lng) * kx); tz.push(c.z(lat)); ty.push(gnd(lon, lat) + h);
          }
          for (let q = 0; q < m - 1; q++) {
            const dx = tx[q + 1] - tx[q], dz = tz[q + 1] - tz[q], d = Math.hypot(dx, dz) || 1, nx = -dz / d, nz = dx / d;
            const pt = (qq, o, e) => [tx[qq] + nx * o, ty[qq] + e, tz[qq] + nz * o];
            const band = (o1, o2, e, cl) => quad(pt(q, o1, e), pt(q + 1, o1, e), pt(q + 1, o2, e), pt(q, o2, e), up, cl);
            band(-BALLAST, BALLAST, 0.02, rgb.ballast[0]);
            for (const sd of [1, -1]) band(sd * (GAUGE - 0.04), sd * (GAUGE + 0.04), 0.18, rgb.rail[0]);
          }
        }
      }
    }
    try { landmarks(quad, c, kx, gnd, rgb); } catch (err) { console.warn('landmarks:', err); }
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
  MTL.deckH = (lon, lat, yaw, kind) => lookup(lon, lat, yaw, kind);
  MTL.inTunnel = (lon, lat, yaw, kind) => lookup(lon, lat, yaw, kind + 2) > 0;
  function lookup(lon, lat, yaw, kind) {
    if (!grid) return 0;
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
      if (Math.abs(Math.sin(brg - s.brg)) > 0.26) continue;                 // not heading along this bridge (within 15°): underneath, crossing
      bd = d; best = s.ha + (s.hb - s.ha) * t;
    }
    return best;
  }
  let ready; MTL.bridgesReady = new Promise((r) => { ready = r; });   // app.js waits for it to cut rails under decks
  async function init(map) {
    const read = (name) => fetch(MTL.asset('data/' + name + '.json')).then((r) => r.json()).catch(() => []);
    const [list, tunnels] = await Promise.all([read('bridges'), read('tunnels')]);
    const data = build(list, tunnels);
    ready();
    if (!list.length) return;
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
