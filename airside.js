/* Life at the two airports: jet bridges that dock, vehicles that serve parked aircraft, tugs at pushback, airside traffic,
   windsocks, aircraft and airfield lights, tyre smoke. The aircraft come from air.js (MTL.air); nothing here invents one.
   Vehicle movements are illustrative: no source publishes them. Registers with app.js via window.MTL. */
(() => {
  'use strict';
  const MTL = window.MTL, A = MTL && MTL.air, V = MTL && MTL.v3d;
  if (!A || !V) return;
  const { KX, KY, distM, brg, wrap, ringDist } = A, RAD = Math.PI / 180;
  const Z_LIFE = 14.8, Z_LIGHT = 12.5;                // vehicles and bridges; lights and smoke
  const clamp = (x, a = 0, b = 1) => Math.min(b, Math.max(a, x)), lerp = (a, b, k) => a + (b - a) * k;
  const ease = (k) => { k = clamp(k); return k * k * (3 - 2 * k); };
  const yawOf = (h) => Math.PI / 2 - h * RAD;
  const off = (p, h, x, z) => { const s = Math.sin(h * RAD), c = Math.cos(h * RAD); return [p[0] + (s * x + c * z) / KX, p[1] + (c * x - s * z) / KY]; };   // x m ahead, z m to the right
  const hash = (s) => { let h = 7; for (const c of String(s)) h = (h * 31 + c.charCodeAt(0)) % 99991; return h / 99991; };
  let map = null, sites = null, still = false;

  /* ---------- models ---------- */
  const YELLOW = '#f2b51d', WHITE = '#eef0f2', BAGS = { bag0: '#2f4f8f', bag1: '#8c2f39', bag2: '#3b3f45' };
  function defineAll() {
    const m = { lamp: '#ff9d1e', panel: '#e3e6ea', tank: '#dfe3e7', sock: '#f26a1b', ...BAGS };
    const paint = { tug: YELLOW, loader: YELLOW, belt: YELLOW, tractor: WHITE, cart: '#c9ced4', fuel: '#d2392f', cater: WHITE, cater_box: '#2f6fb5', gpu: YELLOW, stairs: WHITE, apron_bus: WHITE, ops: YELLOW };
    for (const k of ['tug', 'loader', 'belt', 'tractor', 'cart', 'bag0', 'bag1', 'bag2', 'fuel', 'cater', 'cater_box', 'lift', 'gpu', 'stairs', 'apron_bus', 'ops',
      'bridge_tube', 'bridge_tube_in', 'bridge_round', 'bridge_cab', 'bridge_leg', 'bridge_drive', 'sock_pole', 'sock']) V.define(`apt:${k}`, k, { ...m, paint: paint[k] || WHITE });
  }
  const item = (k, p, h, o = {}) => ({ v: `apt:${k}`, lon: p[0], lat: p[1], yaw: yawOf(h), ref: null, ...o });

  /* ---------- places ---------- */
  // Where things touch each kind of aircraft: metres ahead of the main wheels (x), out to the side (z), sill height
  const FIT = {
    narrow: { nose: 13.3, door: [13.2, 2.0, 3.4], hold: [9, 1.9, 2.1], galley: [-13.3, 1.7, 3.3], tank: [-7, 11] },
    wide: { nose: 23.5, door: [23.5, 3.0, 4.9], hold: [16, 3.0, 2.9], galley: [-21, 2.7, 4.8], tank: [-9, 17] },
    small: { nose: 11.7, door: null, hold: null, galley: null, tank: [-3, 9] },
  };
  const fitOf = (p) => { const m = A.modelOf(p); return m[0] === 'widebody' ? FIT.wide : m[0] === 'atr72' || m[1] < 1 ? FIT.small : FIT.narrow; };
  function build(data) {
    sites = A.AIRPORTS.map((P) => {
      const F = data.features.filter((f) => f.properties.a === P.id), of = (k) => F.filter((f) => f.properties.k === k).map((f) => f.geometry.coordinates);
      const site = { id: P.id, icao: P.icao, center: P.center, stands: new Map(), arms: [], fixed: [], socks: of('windsock'), cars: [], tugs: new Map() };
      const walls = of('terminal').map((c) => c[0]);
      // equipment waits at terminal stands with room for it (a wide stand is often mapped as three overlapping ones)
      const kit = [];
      for (const s of [...A.taxi[P.id].stands].sort((a, b) => a.wall - b.wall)) {
        const stop = off(s.p, s.hdg, -s.short, 0), st = { ...s, stop, main: off(stop, s.hdg, -FIT.narrow.nose, 0), arm: null, kit: false };
        site.stands.set(s.key, st);
        if (s.wall < 80 && kit.every((o) => distM(o.stop, stop) > 38)) { st.kit = true; kit.push(st); }
      }
      bridges(site, of('jet_bridge'), walls, kit);
      roads(site, of('service_road'));
      return site;
    });
    addLights(data);
  }
  const FLOOR = 4.6;
  function tube(a, b, ya, yb, k = 'bridge_tube') {
    const m = distM(a, b);
    return item(k, a, brg(a, b), { y: ya, sx: Math.hypot(m, yb - ya), pitch: Math.atan2(yb - ya, m) });
  }
  // BOM's bridges are mapped: a fixed walkway from the terminal, then an arm. Navi Mumbai's are not, so stands beside its
  // terminal get an arm from the nearest wall on the aircraft's left, where the front door is.
  function bridges(site, lines, walls, kit) {
    const wall = (p) => Math.min(...walls.map((r) => ringDist(p, r).d)), joints = lines.filter((l) => l.length > 2).flat();
    for (const l of lines) {
      let c = l;
      if (l.length === 2) { const n = (p) => Math.min(...joints.map((q) => distM(p, q)), 99); if (n(l[1]) < Math.min(n(l[0]), 6) || (n(l[0]) > 6 && wall(l[1]) < wall(l[0]))) c = [l[1], l[0]]; }
      else if (wall(l.at(-1)) < wall(l[0])) c = [...l].reverse();
      const R = c.at(-2);
      for (let i = 1; i < c.length - 1; i++) {
        site.fixed.push(tube(c[i - 1], c[i], FLOOR, FLOOR));
        for (let m = 14, L = distM(c[i - 1], c[i]); m < L - 6; m += 24) site.fixed.push(item('bridge_leg', [lerp(c[i - 1][0], c[i][0], m / L), lerp(c[i - 1][1], c[i][1], m / L)], 0, { sy: FLOOR }));
      }
      site.arms.push({ R, end: c.at(-1), len: distM(R, c.at(-1)) });
    }
    if (!lines.length) for (const s of kit) {
      const want = off(s.stop, s.hdg, 2, -17);
      let best = null;
      for (const r of walls) { const w = ringDist(want, r); if (!best || w.d < best.d) best = w; }
      const h = brg(best.q, want), R = off(best.q, h, 2.4, 0), door = off(s.main, s.hdg, FIT.narrow.door[0], -4), len = distM(R, door);
      if (best.d < 40 && len > 9 && len < 45) site.arms.push({ R, end: door, len });
    }
    const legs = new Set();
    for (const a of site.arms) {
      const k = a.R.join(); if (legs.has(k)) continue; legs.add(k);
      site.fixed.push(item('bridge_round', a.R, 0, { y: FLOOR }), item('bridge_leg', a.R, 0, { sy: FLOOR }));
    }
    // which stand each arm serves, and where it rests: drawn in, clear of an aircraft coming in
    for (const a of site.arms) {
      let bd = 26;
      for (const s of site.stands.values()) {
        const d = distM(a.end, off(s.main, s.hdg, FIT.narrow.door[0], -3));
        if (d < bd) { bd = d; a.stand = s; }
      }
      const h = brg(a.R, a.end), len = Math.max(8.5, a.len * 0.72), clear = (g) => {
        if (!a.stand) return true;
        const e = off(a.R, g, len, 0), dx = (e[0] - a.stand.stop[0]) * KX, dy = (e[1] - a.stand.stop[1]) * KY, r = a.stand.hdg * RAD;
        return dx * Math.sin(r) + dy * Math.cos(r) > 9 || Math.abs(dx * Math.cos(r) - dy * Math.sin(r)) > 8.5;
      };
      a.rest = { h, len };
      for (let t = 0; t <= 80; t += 5) { if (clear(h + t)) { a.rest.h = h + t; break; } if (clear(h - t)) { a.rest.h = h - t; break; } }
      if (a.stand && (!a.stand.arm || bd < a.stand.armD)) { a.stand.arm = a; a.stand.armD = bd; }
    }
    for (const s of A.taxi[site.id].stands) s.bridge = !!site.stands.get(s.key).arm;
  }
  function drawArm(out, a, door, sill, k) {            // k: 0 at rest, 1 docked
    let h = a.rest.h, len = a.rest.len, y = 3.6;
    if (door && k > 0) { h += wrap(brg(a.R, door.p) - h) * k; len = lerp(len, distM(a.R, door.p), k); y = lerp(y, sill, k); }
    const end = off(a.R, h, len, 0), mid = off(a.R, h, len * 0.55, 0), ym = lerp(FLOOR, y, 0.55), q = off(a.R, h, len * 0.8, 0), yq = lerp(FLOOR, y, 0.8);
    const cab = door ? h + wrap(door.h + 90 - h) * Math.max(0.35, k) : h;
    out.push(tube(a.R, mid, FLOOR, ym), tube(off(a.R, h, Math.min(3, len * 0.3), 0), end, FLOOR, y, 'bridge_tube_in'), item('bridge_cab', end, cab, { y }),
      item('bridge_leg', q, h, { sy: yq, sx: 0.8, sz: 0.8 }), item('bridge_drive', q, h));
  }

  /* ---------- turnaround ---------- */
  // Each piece: where it waits and where it works (x ahead of the nose wheel or main wheels, z to the right), when it goes in
  // (s after the aircraft stops), how long the drive takes, when it leaves, and how long before pushback it must be gone.
  function serve(out, site, s, p, T) {
    const E = p && p.est, fit = p ? fitOf(p) : FIT.narrow, h = s.hdg;
    let since = -1, rem = Infinity;                    // seconds since it stopped, seconds until it is pushed back
    if (p) { if (E.kind === 'arr') { since = A.tw(p, T) - E.tOn; rem = E.tOn + A.EST_PARK - T; } else { since = 9e3; rem = E.H - (E.tLU - E.tPush) - T; } }
    const main = p ? [p.it.lon, p.it.lat] : s.main;
    const go = (t0, d, before, t1 = Infinity) => (since < 0 ? 0 : Math.min(ease((since - t0) / d), ease((rem - before) / d), 1 - ease((since - t1) / d)));
    const at = (x, z) => off(main, h, x, z), wait = (x, z) => off(s.main, h, x, z);
    const mix = (a, b, k) => [lerp(a[0], b[0], k), lerp(a[1], b[1], k)];
    const near = (k) => ({ sh: k ? 0.25 : 0.2 });

    const arm = s.arm;
    if (arm && (!arm.used || arm.used === s)) {
      const k = fit.door ? go(12, 20, 8) : 0;
      if (p) { arm.used = s; drawArm(out, arm, fit.door && { p: at(fit.door[0], -(fit.door[1] + 2)), h }, fit.door ? fit.door[2] : 3.4, k); }
    }
    if (!s.kit && !p) return;
    if (fit.hold) {
      const [hx, hz, sill] = fit.hold, k = go(25, 9, 12), b = mix(wait(9.5, 17), at(hx, hz + 4.9), k), up = clamp((k - 0.8) * 5), tilt = lerp(0.04, Math.asin((sill - 1.1) / 8), up);
      out.push(item('loader', b, h - 90, near(1)), item('belt', off(b, h - 90, -3.2, 0), h - 90, { y: 1.12, pitch: tilt }));
      if (up === 1) for (let i = 0; i < 3; i++) {      // bags ride up before a departure, down after a landing
        let f = (T / 11 + i / 3) % 1; if (since < 600) f = 1 - f;
        out.push(item(`bag${i}`, off(b, h - 90, -3.2 + f * 7.6, 0), h - 90, { y: 1.3 + f * 7.6 * Math.sin(tilt), pitch: tilt }));
      }
      const kt = go(18, 8, 16);
      for (let i = 0; i < 3; i++) out.push(item(i ? 'cart' : 'tractor', mix(wait(13, 11.5 + i * 3.7), at(hx + 3, hz + 5.2 + i * 3.7), kt), h - 90, near(1)));
    }
    if (s.kit) out.push(item('gpu', mix(wait(20.5, 8), at(fit.nose + 2.4, 3.6), go(10, 7, 6)), h - 90, near(1)));
    if (!p) { if (s.kit) out.push(item('tug', wait(24, 12), h - 90, near())); return; }
    // the fuel and catering trucks drive up from behind the wing, then go
    const drive = (path, k) => {                       // k along a path of local points, growing in at its start
      const w = path.map(([x, z]) => at(x, z)), cum = [0]; for (let i = 1; i < w.length; i++) cum.push(cum[i - 1] + distM(w[i - 1], w[i]));
      const g = (m) => { m = clamp(m, 0, cum.at(-1)); let i = 1; while (i < w.length - 1 && cum[i] < m) i++; return mix(w[i - 1], w[i], (m - cum[i - 1]) / (cum[i] - cum[i - 1])); };
      const m = cum.at(-1) * k, end = k > 0.97, a = g(m - (end ? 0.5 : 4)), b = g(m + (end ? 0 : 4));
      return { p: g(m), h: brg(a, b), grow: clamp(k * 12) };
    };
    const kf = go(80, 16, 40, 560), wide = fit === FIT.wide, tail = wide ? -66 : -44;
    if (kf > 0) { const f = drive([[tail, fit.tank[1]], fit.tank], kf); out.push(item('fuel', f.p, f.h, { ...near(1), sx: f.grow, sy: f.grow, sz: f.grow })); }
    if (fit.galley && !(E.kind === 'dep')) {
      const kc = go(55, 18, 60, 480), [gx, gz, sill] = fit.galley;
      if (kc > 0) {
        const f = drive([[tail, gz + 13], [gx - 7, gz + 13], [gx - 1.5, gz + 11.5], [gx, gz + 9], [gx, gz + 4]], kc), up = 1.0 + (sill - 1.0) * Math.min(ease((since - 75) / 10), 1 - ease((since - 466) / 10)) * (kc === 1 ? 1 : 0);
        const g = { sx: f.grow, sy: f.grow, sz: f.grow };
        out.push(item('cater', f.p, f.h, { ...near(1), ...g }), item('cater_box', f.p, f.h, { ...g, y: up }));
        if (up > 1.05) out.push(item('lift', f.p, f.h, { y: 0.95, sy: up - 0.95 }));
      }
    }
    if (!arm && fit.door) {                            // no bridge: stairs and a bus
      const [dx, dz, sill] = fit.door, k = go(14, 10, 14);
      out.push(item('stairs', mix(at(dx + 2, -20), at(dx, -(dz + 3.9)), k), h + 90, { ...near(1), sy: sill / 3.4 }));
      const kb = go(20, 14, 45, 260);
      if (kb > 0) { const f = drive([[tail, -14.5], [dx - 3, -14.5]], kb); out.push(item('apron_bus', f.p, f.h, { ...near(1), sx: f.grow, sy: f.grow, sz: f.grow })); }
    }
    // the tug swings round to the nose before a pushback and stays with it until it is let go
    if (E.kind === 'dep' && rem > -1) { const k = ease((38 - rem) / 22), a = wait(24, 12), b = at(fit.nose + 4.4, 0); out.push(item('tug', mix(a, b, k), h - 90 * (1 - k), near(1))); }
    else if (s.kit) out.push(item('tug', wait(24, 12), h - 90, near()));
  }
  // a tug on the move: with the nose wheel while pushing, then back to its stand
  function tugs(out, site, T) {
    for (const p of A.planes.values()) {
      const E = p.est, s = E && E.kind === 'dep' && E.tPush != null && E.apt === site.id && p.it && p.itT > T - 1 ? T : null;
      if (s == null) continue;
      const own = A.tw(p, T), fit = fitOf(p), h = 90 - p.it.yaw / RAD, tip = off([p.it.lon, p.it.lat], h, fit.nose + 4.4, 0);
      if (own < E.tPush) continue;
      const g = site.tugs.get(p.hex) || site.tugs.set(p.hex, { path: [] }).get(p.hex);
      if (A.at(p, T).ph === 'push') { out.push(item('tug', tip, h, { sh: 0.25 })); if (!g.path.length || distM(g.path.at(-1), tip) > 4) g.path.push(tip); g.off = T; g.h = h; }
      else if (g.off) {                                // back along the way it came, tail first, after a moment
        const m = Math.max(0, T - g.off - 6) * 5; let left = m, i = g.path.length - 1;
        while (i > 0 && left > distM(g.path[i], g.path[i - 1])) { left -= distM(g.path[i], g.path[i - 1]); i--; }
        if (i > 0) { const k = left / distM(g.path[i], g.path[i - 1]), q = [lerp(g.path[i][0], g.path[i - 1][0], k), lerp(g.path[i][1], g.path[i - 1][1], k)]; g.h += wrap(brg(g.path[i], g.path[i - 1]) - g.h) * (m ? 0.12 : 0); out.push(item('tug', q, g.h, { sh: 0.25 })); }
      }
    }
    for (const k of site.tugs.keys()) if (!A.planes.has(k)) site.tugs.delete(k);
  }

  /* ---------- airside traffic ---------- */
  function roads(site, lines) {
    const adj = new Map(), key = (p) => p.join();
    for (const l of lines) for (let i = 1; i < l.length; i++) for (const [a, b] of [[l[i - 1], l[i]], [l[i], l[i - 1]]]) { if (!adj.has(key(a))) adj.set(key(a), []); adj.get(key(a)).push(b); }
    const seen = new Set(), nets = [];
    for (const k of adj.keys()) {
      if (seen.has(k)) continue;
      const q = [k], net = []; seen.add(k);
      while (q.length) { const x = q.pop(); net.push(x); for (const b of adj.get(x)) if (!seen.has(key(b))) { seen.add(key(b)); q.push(key(b)); } }
      if (net.length > 12) nets.push(net);
    }
    if (!nets.length) return;
    const all = nets.flat(), kinds = ['ops', 'tractor', 'apron_bus', 'tractor', 'fuel', 'ops', 'cater'], n = Math.min(26, Math.round(all.length / 14) + 5);
    for (let i = 0; i < n; i++) {
      const c = { kind: kinds[i % kinds.length], seed: i * 977 + 13, s: 0, v: 0, path: [all[Math.floor(hash('v' + i + site.id) * all.length)].split(',').map(Number)] };
      c.next = () => { c.seed = (c.seed * 16807) % 2147483647; return c.seed / 2147483647; };
      site.cars.push(c);
    }
    site.adj = adj;
  }
  const lenOfPath = (P) => { let m = 0; for (let i = 1; i < P.length; i++) m += distM(P[i - 1], P[i]); return m; };
  const onPath = (P, m) => { for (let i = 1; i < P.length; i++) { const d = distM(P[i - 1], P[i]); if (m <= d || i === P.length - 1) { const k = clamp(d ? m / d : 0); return [lerp(P[i - 1][0], P[i][0], k), lerp(P[i - 1][1], P[i][1], k)]; } m -= d; } return P[0]; };
  function traffic(out, site, dt) {
    const taxiing = [...A.planes.values()].filter((p) => p.it && !p.it.abs && p.itT > A.now() - 1);
    for (const c of site.cars) {
      while (lenOfPath(c.path) < c.s + 60) {           // choose the way ahead: on, not back, unless the road ends
        const at = c.path.at(-1), from = c.path.at(-2), N = site.adj.get(at.join()), on = N.filter((b) => !from || b.join() !== from.join());
        c.path.push(on.length ? on[Math.floor(c.next() * on.length)] : N[0]);
      }
      while (c.path.length > 3 && c.s - distM(c.path[0], c.path[1]) > 30) { c.s -= distM(c.path[0], c.path[1]); c.path.shift(); }
      const spot = (back) => { const a = onPath(c.path, Math.max(0, c.s - back - 2.5)), b = onPath(c.path, c.s - back + 2.5), h = distM(a, b) > 0.2 ? brg(a, b) : c.h || 0; return { p: off([(a[0] + b[0]) / 2, (a[1] + b[1]) / 2], h, 0, -1.9), h }; };
      const me = spot(0); c.h = me.h; c.p = me.p;
      const ahead = off(me.p, me.h, 24, 0);            // give way to aircraft, keep behind the vehicle in front
      const stop = taxiing.some((p) => distM([p.it.lon, p.it.lat], ahead) < 42 && distM([p.it.lon, p.it.lat], me.p) > 26)
        || site.cars.some((o) => o !== c && o.p && distM(o.p, off(me.p, me.h, 11, 0)) < 8 && Math.abs(wrap(o.h - me.h)) < 60);
      c.v += clamp((stop ? 0 : c.kind === 'ops' ? 9 : 6.5) - c.v, -4 * dt, 1.5 * dt);
      c.s += Math.max(0, c.v) * dt;
      out.push(item(c.kind, me.p, me.h, { sh: 0.25 }));
      if (c.kind === 'cater') out.push(item('cater_box', me.p, me.h, { y: 1 }));
      if (c.kind === 'tractor') for (const b of [3.7, 7.4]) { const q = spot(b); out.push(item('cart', q.p, q.h, { sh: 0.25 })); }
    }
  }
  function windsocks(out, site, T) {
    const m = A.metar[site.icao], w = m ? m.wspd || 0 : 0, to = m && typeof m.wdir === 'number' ? m.wdir + 180 : 90;
    const flap = still ? 0 : Math.sin(T * 5) * 0.05 + Math.sin(T * 2.3) * 0.06;
    for (const [i, c] of site.socks.entries()) {
      out.push(item('sock_pole', c, 0), item('sock', c, to + flap * 60 * clamp(w / 12, 0.2) + i, { y: 5.8, pitch: -1.35 * (1 - clamp(w / 15)) + flap }));   // full at 15 knots
    }
  }

  /* ---------- airfield lights (map layers) ---------- */
  const COL = { white: '#fff6dc', green: '#37e07a', red: '#ff4a3d', amber: '#ffc14d', blue: '#5b8cff' };
  const dir = (d, a, c = 0) => [d.thr[0] + (d.ux * a + d.uy * c) / KX, d.thr[1] + (d.uy * a - d.ux * c) / KY];
  function addLights(data) {
    const F = [], put = (p, c, k) => F.push({ type: 'Feature', properties: { c: COL[c], k }, geometry: { type: 'Point', coordinates: p } });
    for (const d of A.DIRS) {
      const w = 25;
      for (let a = 0; a <= d.len / 2; a += 60) for (const s of [-w, w]) put(dir(d, a, s), 'white', 'rwy');
      for (let c = -w; c <= w; c += 5) put(dir(d, -4, c), 'green', 'rwy');                      // threshold
      for (let c = -w + 2.5; c <= w; c += 10) put(dir(d, 0, c), 'red', 'rwy');                 // the far end, for the other direction
      for (let a = 30; a <= 720; a += 30) { put(dir(d, -a), 'white', 'rwy'); if (a === 300) for (const c of [-15, -10, -5, 5, 10, 15]) put(dir(d, -a, c), 'white', 'rwy'); }
      for (let i = 0; i < 4; i++) put(dir(d, 330, -(w + 15 + i * 9)), i < 2 ? 'white' : 'red', 'rwy');    // glide path lights
    }
    for (const f of data.features) if (f.properties.k === 'taxiway') {
      const c = f.geometry.coordinates;
      for (let i = 1, left = 0; i < c.length; i++) { const m = distM(c[i - 1], c[i]); for (; left < m; left += 30) put([lerp(c[i - 1][0], c[i][0], left / m), lerp(c[i - 1][1], c[i][1], left / m)], 'green', 'taxi'); left -= m; }
    }
    for (const site of sites) for (const s of site.stands.values()) if (s.kit) put(off(s.main, s.hdg, 6, 0), 'amber', 'pool');
    // the airports are drawn above the map's own night tint, so they get theirs
    map.addLayer({ id: 'apt-shade', type: 'fill', source: 'apt', filter: ['==', ['get', 'k'], 'aerodrome'], paint: { 'fill-color': '#000000', 'fill-opacity': 0, 'fill-antialias': false } }, map.getLayer('apt-buildings') ? 'apt-buildings' : undefined);
    map.addSource('apt-lights', { type: 'geojson', data: { type: 'FeatureCollection', features: F } });
    map.addSource('apt-rabbit', { type: 'geojson', data: { type: 'FeatureCollection', features: [] } });
    const before = map.getLayer('air-shadow') ? 'air-shadow' : undefined, z = (...s) => ['interpolate', ['linear'], ['zoom'], ...s];
    const base = { type: 'circle', layout: { visibility: 'none' } }, on = (id, src, o) => map.addLayer({ ...base, id, source: src, ...o }, before);
    on('apt-pool', 'apt-lights', { minzoom: 13.5, filter: ['==', ['get', 'k'], 'pool'], paint: { 'circle-color': '#ffd9a0', 'circle-blur': 1, 'circle-opacity': 0, 'circle-pitch-alignment': 'map', 'circle-radius': ['interpolate', ['exponential', 2], ['zoom'], 14, 6, 18, 96] } });
    on('apt-glow', 'apt-lights', { minzoom: Z_LIGHT, filter: ['==', ['get', 'k'], 'rwy'], paint: { 'circle-color': ['get', 'c'], 'circle-blur': 1, 'circle-opacity': 0.4, 'circle-radius': z(12.5, 2.5, 15, 5, 18, 12) } });
    on('apt-dots', 'apt-lights', { minzoom: Z_LIGHT, filter: ['==', ['get', 'k'], 'rwy'], paint: { 'circle-color': ['get', 'c'], 'circle-radius': z(12.5, 0.7, 15, 1.4, 18, 3) } });
    on('apt-taxi-dots', 'apt-lights', { minzoom: 14.6, filter: ['==', ['get', 'k'], 'taxi'], paint: { 'circle-color': ['get', 'c'], 'circle-blur': 0.3, 'circle-radius': z(14.6, 0.7, 18, 2.2) } });
    on('apt-rabbit', 'apt-rabbit', { minzoom: Z_LIGHT, paint: { 'circle-color': '#ffffff', 'circle-blur': 0.6, 'circle-radius': z(12.5, 3, 15, 6, 18, 14) } });
  }
  let lit = null;
  function airfield(z) {
    const dark = Math.max(MTL.dark || 0, 0), night = MTL.sunNow ? MTL.sunNow().el < 1 : false, on = dark > 0.35 || night;
    const [tint, much] = MTL.shade || ['#000000', 0], state = `${on}|${dark.toFixed(1)}|${tint}|${much.toFixed(2)}`;
    if (state !== lit) {
      lit = state;
      for (const id of ['apt-pool', 'apt-glow', 'apt-dots', 'apt-taxi-dots', 'apt-rabbit']) map.setLayoutProperty(id, 'visibility', on ? 'visible' : 'none');
      map.setPaintProperty('apt-shade', 'fill-color', tint); map.setPaintProperty('apt-shade', 'fill-opacity', much);
      map.setPaintProperty('apt-pool', 'circle-opacity', 0.55 * dark);
      map.setPaintProperty('apt-glow', 'circle-opacity', 0.25 + 0.35 * dark);
    }
    if (!on || z < Z_LIGHT) return;
    // the approach lights that run towards the runway in use, twice a second
    const step = still ? 0 : Math.floor(performance.now() / 500 * 24) % 24, F = [];
    if (step !== airfield.step) {
      airfield.step = step;
      for (const d of landing()) F.push({ type: 'Feature', properties: {}, geometry: { type: 'Point', coordinates: dir(d, -(720 - step * 30)) } });
      map.getSource('apt-rabbit').setData({ type: 'FeatureCollection', features: F });
    }
  }
  // the runway direction landings use: an aircraft on its way in, else the one facing the wind
  let useAt = 0, using = [];
  function landing() {
    if (performance.now() - useAt < 5000) return using;
    useAt = performance.now(); using = [];
    for (const P of A.AIRPORTS) {
      const all = A.DIRS.filter((d) => d.apt === P.id), p = [...A.planes.values()].find((q) => q.est && q.est.apt === P.id && q.est.kind === 'arr' && q.est.tThr > A.tw(q, A.now())) || [...A.planes.values()].find((q) => q.est && q.est.apt === P.id);
      const m = A.metar[P.icao], w = m && typeof m.wdir === 'number' ? m.wdir : 270;
      using.push((p && all.find((d) => d.name === p.est.rwy)) || all.sort((a, b) => Math.abs(wrap(a.hdg - w)) - Math.abs(wrap(b.hdg - w)))[0]);
    }
    return using;
  }

  /* ---------- aircraft lights and tyre smoke (points in the 3D layer) ---------- */
  const MAX = 700, dots = { n: 0, c: null, kx: 0, obj: null }, puffs = [];
  const TIPS = { a320: [-4.6, 5.6, 18.1, -18.9, 5.6, 6.1], a321: [-2.5, 5.6, 18.1, -22.3, 5.6, 6.1], b738: [-4.4, 4.9, 18.2, -20.1, 5, 5.8], widebody: [-11.6, 9.4, 31.2, -31.7, 8.7, 9.2], atr72: [0, 3.5, 13.6, -13.7, 3.6, 4.2], heli: [0, 1.6, 1.3, -8.1, 3.2, 3.4] };
  function makePoints(c, kx) {
    const g = new THREE.BufferGeometry();
    for (const [n, k] of [['position', 3], ['color', 4], ['size', 1]]) g.setAttribute(n, new THREE.BufferAttribute(new Float32Array(MAX * k), k).setUsage(THREE.DynamicDrawUsage));
    const m = new THREE.ShaderMaterial({ transparent: true, depthWrite: false,
      vertexShader: 'attribute vec4 color; attribute float size; varying vec4 c; void main(){ c = color; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); gl_PointSize = size; }',
      fragmentShader: 'varying vec4 c; void main(){ float r = length(gl_PointCoord - 0.5) * 2.0; if (r > 1.0) discard; float a = c.a > 1.0 ? (c.a - 1.0) * (1.0 - r * r) : c.a * (smoothstep(0.42, 0.24, r) + 0.45 * (1.0 - r) * (1.0 - r)); gl_FragColor = vec4(mix(c.rgb, vec3(1.0), c.a > 1.0 ? 0.0 : smoothstep(0.3, 0.0, r) * 0.6), min(a, 1.0)); }' });   // alpha over 1 marks smoke: a soft disc
    const o = new THREE.Points(g, m); o.frustumCulled = false; o.renderOrder = 5; g.setDrawRange(0, 0);
    Object.assign(dots, { obj: o, c, kx }); fill(map.getZoom());
    return o;
  }
  function fill(z) {
    const o = dots.obj; if (!o) return;
    const pos = o.geometry.attributes.position.array, col = o.geometry.attributes.color.array, siz = o.geometry.attributes.size.array, ratio = window.devicePixelRatio || 1;
    const T = A.now(), ce = V.centre(), c = dots.c; let n = 0;
    const add = (lon, lat, y, r, g, b, a, px) => { if (n >= MAX) return; pos.set([(lon - c.lng) * dots.kx, y, c.z(lat)], n * 3); col.set([r, g, b, a], n * 4); siz[n++] = Math.min(160, px * ratio); };
    const night = lit && lit.startsWith('true'), f = clamp((z - 11) / 6, 0.35, 1.15) * (night ? 1.25 : 0.8);
    if (z >= Z_LIGHT) for (const p of A.planes.values()) {
      const it = p.it; if (!it || p.itT < T - 1) continue;
      const E = p.est, s = A.at(p, T), ground = !it.abs;
      if (ground && ((E && E.kind === 'arr' && A.tw(p, T) > E.tOn + 25) || (s.ph === 'stand' && E.H - (E.tLU - E.tPush) - T > 25))) continue;      // engines off
      const [k] = A.modelOf(p), L = TIPS[k], q = it.sx, h = 90 - it.yaw / RAD, base = it.abs ? Math.max(it.y - ce, V.ground(it.lon, it.lat)) : V.ground(it.lon, it.lat);
      const lamp = (x, y, zz, r, g, b, a, px) => {    // a place on the aircraft, with its pitch and bank
        const y1 = y * Math.cos(it.roll || 0) - zz * Math.sin(it.roll || 0), z1 = zz * Math.cos(it.roll || 0) + y * Math.sin(it.roll || 0), P = it.pitch || 0;
        const w = off([it.lon, it.lat], h, (x * Math.cos(P) - y1 * Math.sin(P)) * q, z1 * q); add(w[0], w[1], base + (y1 * Math.cos(P) + x * Math.sin(P)) * q, r, g, b, a, px * f);
      };
      lamp(L[0], L[1], -L[2], 1, 0.2, 0.15, 1, 9); lamp(L[0], L[1], L[2], 0.1, 0.9, 0.35, 1, 9); lamp(L[3], L[4], 0, 1, 1, 0.95, 0.9, 8);
      const beat = still ? 0.5 : (performance.now() / 1000 + hash(p.hex)) % 1.1;
      if (still || beat < 0.13) { lamp(2, L[5], 0, 1, 0.12, 0.08, 1, 20); lamp(2, 0.9, 0, 1, 0.12, 0.08, 1, 16); }
      if (!ground || !s.ph) { if (still || (beat > 0.55 && beat < 0.6) || (beat > 0.7 && beat < 0.75)) for (const zz of [-L[2], L[2]]) lamp(L[0] - 0.5, L[1], zz, 1, 1, 1, 1, 24); }
      if (night && (s.alt ?? 0) < 6000 && (!ground || (s.gs || 0) > 1)) for (const zz of [-2.4, 2.4]) lamp(L[5] > 8 ? 14 : 7, 2.4, zz, 1, 0.97, 0.85, 1, 15);
    }
    const mpp = 78271.517 * Math.cos(19.05 * RAD) / 2 ** z, now = performance.now() / 1000;
    for (let i = puffs.length - 1; i >= 0; i--) {
      const u = puffs[i], age = now - u.t; if (age > 3.2) { puffs.splice(i, 1); continue; } if (age < 0) continue;
      const k = age / 3.2; add(u.lon + u.wx * age / KX, u.lat + u.wy * age / KY, u.y + 0.8 + k * 3, 0.93, 0.94, 0.95, 1 + 0.62 * (1 - k) ** 1.5, (2.5 + 11 * Math.sqrt(k)) * u.k / mpp);
    }
    o.geometry.setDrawRange(0, n); for (const a of Object.values(o.geometry.attributes)) a.needsUpdate = true;
  }
  function touchdowns() {
    for (const p of A.planes.values()) {
      const it = p.it; if (!it) continue;
      if (p.flew && !it.abs && !still) {
        const h = 90 - it.yaw / RAD, y = V.ground(it.lon, it.lat), g = it.v.includes('wide') ? 5.6 : 3.8, m = A.metar[p.apt === 'NMI' ? 'VANM' : 'VABB'], w = m && typeof m.wdir === 'number' ? (m.wspd || 0) * 0.5144 : 0;
        for (let i = 0; i < 9; i++) for (const s of [-g, g]) { const q = off([it.lon, it.lat], h, i * 5, s * it.sx); puffs.push({ t: performance.now() / 1000 + i * 0.07, lon: q[0], lat: q[1], y, k: 1, wx: -w * Math.sin((m?.wdir || 0) * RAD), wy: -w * Math.cos((m?.wdir || 0) * RAD) }); }
      }
      p.flew = it.abs;
    }
  }

  /* ---------- frame ---------- */
  let last = 0, lastT = 0;
  function draw(z) {
    if (!map || !A.data || V.failed) return;
    const now = performance.now(); if (now - last < (MTL.following() ? 0 : 50)) return;   // following: lights and tug keep up with the aircraft
    const dt = Math.min(0.25, (now - lastT) / 1000); last = lastT = now;
    if (!sites) build(A.data);
    airfield(z);
    if (!V.ready) return;
    const out = [];
    if (z >= Z_LIGHT) { touchdowns(); fill(z); }
    if (z >= Z_LIFE) {
      const c = map.getCenter(), here = [c.lng, c.lat], T = A.now(), reach = z >= 16.4 ? 1100 : 2600;
      for (const site of sites) {
        if (distM(here, site.center) > 7000) continue;
        const seen = (q) => distM(q, here) < reach, parked = new Map();
        for (const p of A.planes.values()) {
          const E = p.est;
          if (E && p.it && E.apt === site.id && ((E.kind === 'arr' && E.tOn && A.tw(p, T) >= E.tOn) || (E.kind === 'dep' && E.standKey && A.tw(p, T) < E.tPush))) parked.set(E.standKey, p);
        }
        for (const a of site.arms) a.used = null;
        for (const s of site.stands.values()) if (seen(s.stop) && parked.has(s.key)) serve(out, site, s, parked.get(s.key), T);
        const busy = [...parked.keys()].map((k) => site.stands.get(k)).filter(Boolean);
        for (const s of site.stands.values()) if (s.kit && !parked.has(s.key) && seen(s.stop) && busy.every((b) => distM(b.stop, s.stop) > 30)) serve(out, site, s, null, T);
        for (const a of site.arms) if (!a.used && seen(a.R)) drawArm(out, a, a.stand && { p: a.end, h: a.stand.hdg }, 0, 0);
        for (const f of site.fixed) if (seen([f.lon, f.lat])) out.push(f);
        tugs(out, site, T); traffic(out, site, still ? 0 : dt); windsocks(out, site, now / 1000);
      }
    }
    V.put('airside', out);
  }
  function init(m) {
    map = m; still = !!MTL.reduceMotion;
    if (V.failed) return;
    defineAll();
    V.addStatic((c, kx) => makePoints(c, kx), (z) => z >= Z_LIGHT);
  }
  MTL.layers.push({ id: 'airside', init, draw });
  if (new URLSearchParams(location.search).has('debug')) window.__airside = { get sites() { return sites; }, puffs, dots };
})();
