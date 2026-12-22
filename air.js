/* Aircraft at Mumbai (BOM) and Navi Mumbai (NMI) airports, live from open ADS-B networks through the relay in proxy/.
   Positions are drawn LAG seconds behind, moving only between places an aircraft was heard. Registers with app.js via window.MTL. */
(() => {
  'use strict';
  const MTL = window.MTL = window.MTL || { layers: [] };
  const API = new URLSearchParams(location.search).get('airapi') || 'https://mumbai-trains-live-api.vercel.app/api';
  const LAG = 45, POLL = 30000, KEEP_AIR = 150, KEEP_GROUND = 20 * 60, MAX_DR = 150;   // MAX_DR: at least until a silent one is dropped
  const KX = 111320 * Math.cos(19.05 * Math.PI / 180), KY = 110540;
  const AIRPORTS = [
    { id: 'BOM', icao: 'VABB', name: 'Chhatrapati Shivaji Maharaj International', short: 'Mumbai', center: [72.8656, 19.0896],
      runways: [['09', [72.8477, 19.08841], '27', [72.88067, 19.08888]], ['14', [72.85721, 19.09851], '32', [72.87544, 19.08169]]] },
    { id: 'NMI', icao: 'VANM', name: 'Navi Mumbai International', short: 'Navi Mumbai', center: [73.0653, 18.9905],
      runways: [['08', [73.04792, 18.9824], '26', [73.08275, 18.98685]]] },
  ];
  const deg = (r) => r * 180 / Math.PI;
  const wrap = (d) => ((d % 360) + 540) % 360 - 180;
  // each runway direction: threshold, unit vector along the runway, length, true heading
  const DIRS = [];
  for (const A of AIRPORTS) for (const [n1, p1, n2, p2] of A.runways) {
    for (const [name, thr, end] of [[n1, p1, p2], [n2, p2, p1]]) {
      const dx = (end[0] - thr[0]) * KX, dy = (end[1] - thr[1]) * KY, len = Math.hypot(dx, dy);
      DIRS.push({ apt: A.id, name, thr, ux: dx / len, uy: dy / len, len, hdg: (deg(Math.atan2(dx, dy)) + 360) % 360 });
    }
  }
  const aptById = Object.fromEntries(AIRPORTS.map((A) => [A.id, A]));
  if (window.MTL) window.MTL.airports = AIRPORTS;     // gta.js draws airport icons at their centres

  const planes = new Map();            // hex -> { hex, cs, reg, type, cat, fixes: [[t, lon, lat, alt, gs, trk, vr]], apt, route, rwy }
  const gone = new Map();              // hex -> when an aircraft lost in the air was last heard: back again, it is not a new take-off
  const seen = {};                     // airport id -> { land: {name, t, cs}, dep: {name, t, cs} }
  let map = null, status = {}, feedOk = null, metar = {}, sel = null, selApt = null, lastDraw = 0, timer = null;
  const $ = (id) => document.getElementById(id);
  const esc = (x) => String(x ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const fmt = (n) => Math.round(n).toLocaleString('en-IN');
  const hhmmT = (t) => MTL.hhmm(((t + 19800) % 86400 + 86400) % 86400);

  /* ---------- data ---------- */
  const isVehicle = (cs, cat) => /^C/.test(cat || '') || /^(FOLL?OW|FLW|OPS|TUG|RESCUE|FIRE)/.test(cs || '');
  function ingest(row) {
    const [hex, cs, reg, type, lat, lon, alt, gs, trk, vr, t, cat] = row;
    if (isVehicle(cs, cat) || lat == null) return;
    let p = planes.get(hex);
    if (!p) planes.set(hex, p = { hex, cs: '', reg: '', type: '', cat: '', fixes: [], fresh: pollN > 0 && !(t - gone.get(hex) < 1800) });   // fresh: first heard after the page opened
    if (cs) p.cs = cs; if (reg) p.reg = reg; if (type) p.type = type; if (cat) p.cat = cat;
    const last = p.fixes[p.fixes.length - 1];
    if (last && t <= last[0]) return;
    p.heard = t;
    // A lone report from the ground while its landing is being drawn there: they are too rare and too far apart to draw a
    // taxi from, and following one would drag it across the airport
    if (alt === -1 && p.est && p.est.kind === 'arr' && last[3] !== -1 && assoc([t, lon, lat, -1]) === p.est.apt) return;
    const f = [t, lon, lat, alt, gs, trk ?? (last ? last[5] : null), vr];
    // Keep receiver fixes intact. Cache intermediate taxi positions only for this pair.
    if (last && last[3] === -1 && alt === -1) f[8] = groundPath(last, f);
    const E = p.est;                                 // climbing out after it parked here: a new flight from that stand
    if (E && E.kind === 'arr' && E.tOn && t - LAG > E.tOn && alt !== -1 && (vr ?? 0) > 300) {
      Object.assign(p, { fixes: [], est: null, depChecked: false, fresh: true, from: E.standKey, route: undefined, rwy: null }); freeKey(E.apt, E.standKey);
    }
    // two reports a few seconds apart, timed to the second: their speed and direction are mostly rounding
    if (last && last[3] !== -1 && alt !== -1 && t - last[0] < 8) { runwayCheck(p, f); return; }
    p.fixes.push(f);
    if (p.fixes.length > (p.est ? 40 : 14)) p.fixes.shift();          // a replayed take-off still needs the fixes it will reach
    runwayCheck(p, f);
  }
  async function poll() {
    if (document.hidden) return;
    let drawn = new Map(), T0 = 0;
    const now0 = () => (T0 = Date.now() / 1000 - LAG);
    try {
      const r = await fetch(`${API}/air`);
      if (!r.ok) throw new Error(r.status);
      const j = await r.json();
      status = j.status || {}; feedOk = true;
      drawn = new Map([...planes].map(([hex, p]) => [hex, { p, s: drawnAt(p, now0()) }]));
      for (const row of j.ac) ingest(row);
    } catch (e) { feedOk = false; }
    const now = Date.now() / 1000;
    for (const [hex, p] of planes) {
      const f = p.fixes[p.fixes.length - 1];
      const E = p.est, late = E && E.kind === 'dep' && tw(p, now - LAG) < f[0] + 20;      // a replayed take-off still under way
      const estEnd = late ? Infinity : E && E.kind === 'arr' ? (E.fixes.at(-1)?.[0] ?? 0) + (E.stand != null ? EST_PARK : 60) : 0;
      if (now - f[0] > (f[3] === -1 ? KEEP_GROUND : KEEP_AIR) && now - LAG > estEnd) { freeStand(p); planes.delete(hex); if (f[3] !== -1) gone.set(hex, f[0]); }
      else {
        p.apt = assoc(f);
        if (p.apt && p.cs) lookupRoute(p);             // first: a route already on hand decides the airport below
        // in the air, the runway it was seen lined up with decides which airport it belongs to (a listed route can be
        // out of date), else a known route to or from one of the two
        const r = p.route, mine = p.rwy ? p.rwy.apt : r && [r.d, r.o].find((x) => aptById[x]);
        if (p.apt && f[3] !== -1 && mine) p.apt = mine;
        if (E && E.kind === 'dep' && E.apt) p.apt = E.apt;       // drawn at the airport though already heard far away
      }
    }
    estimate();
    for (const [hex, d] of drawn) if (planes.get(hex) === d.p) rejoin(d.p, d.s, T0);
    if (selApt) renderAirport();
  }
  async function pollMetar() {
    try { const r = await fetch(`${API}/metar`); if (r.ok) for (const m of await r.json()) metar[m.id] = m; } catch (e) { /* keep the last report */ }
  }

  // which airport an aircraft belongs to: on the ground at it, or low and near it
  function assoc(f) {
    let best = null, bd = Infinity;
    for (const A of AIRPORTS) {
      const d = Math.hypot((f[1] - A.center[0]) * KX, (f[2] - A.center[1]) * KY);
      const ok = f[3] === -1 ? d < 4500 : f[3] != null && f[3] < 9000 && d < 40000;
      if (ok && d < bd) { bd = d; best = A.id; }
    }
    return best;
  }

  // runway in use: a low aircraft lined up with a runway, descending before its threshold or climbing past its far end
  function runwayCheck(p, f) {
    const [t, lon, lat, alt, , trk, vr] = f;
    if (alt == null || alt === -1 || alt > 3500 || trk == null) return;
    for (const d of DIRS) {
      if (Math.abs(wrap(trk - d.hdg)) > 25) continue;
      const ex = (lon - d.thr[0]) * KX, ey = (lat - d.thr[1]) * KY;
      const along = ex * d.ux + ey * d.uy, cross = Math.abs(ex * d.uy - ey * d.ux);
      let kind = null;
      if (along > -16000 && along < 400 && cross < 500 + Math.abs(along) * 0.07 && (vr ?? 0) <= 300) kind = 'land';
      else if (along > d.len * 0.3 && along < d.len + 10000 && cross < 400 + Math.max(0, along - d.len) * 0.12 && (vr ?? 0) >= 300) kind = 'dep';
      if (!kind) continue;
      const s = seen[d.apt] = seen[d.apt] || {};
      if (!s[kind] || s[kind].t <= t) s[kind] = { name: d.name, t, cs: p.cs };
      p.rwy = { apt: d.apt, kind, name: d.name, t };
    }
  }

  // routes by callsign: Navi Mumbai's flights from our own table (scripts/build_air_routes.py), as adsbdb.com lists none
  // of them; the rest from adsbdb.com (allows browser calls), cached in this browser for 12 hours
  const routeQueue = [], routeBusy = { on: false };
  let nmiRoutes = {};
  const loadRoutes = () => fetch(MTL.asset('data/air_routes.json')).then((r) => r.json()).then((d) => { nmiRoutes = d; }).catch(() => { /* adsbdb only */ });
  function lookupRoute(p) {
    if (p.route !== undefined || !/^[A-Z]{3}\d/.test(p.cs)) return;
    if (nmiRoutes[p.cs]) { p.route = nmiRoutes[p.cs]; return; }
    const c = JSON.parse(localStorage.getItem('acr:' + p.cs) || 'null');
    if (c && Date.now() - c.at < 12 * 3600e3) { p.route = c.r; return; }
    if (!routeQueue.includes(p)) routeQueue.push(p);
    if (!routeBusy.on) nextRoute();
  }
  async function nextRoute() {
    const p = routeQueue.shift();
    if (!p) { routeBusy.on = false; return; }
    routeBusy.on = true;
    let r = null;
    try {
      const res = await fetch(`https://api.adsbdb.com/v0/callsign/${encodeURIComponent(p.cs)}`);
      if (res.ok) {
        const fr = (await res.json()).response?.flightroute;
        if (fr) r = { o: fr.origin?.iata_code, on: fr.origin?.municipality, d: fr.destination?.iata_code, dn: fr.destination?.municipality,
          al: fr.airline?.name || '', no: fr.callsign_iata || '' };
      }
      localStorage.setItem('acr:' + p.cs, JSON.stringify({ at: Date.now(), r }));
    } catch (e) { /* try again next time it is seen */ }
    p.route = r;
    if (sel === p.hex) renderPlane(); else if (selApt) renderAirport();
    setTimeout(nextRoute, 700);
  }
  // a route only counts when it fits what we see: an aircraft at an airport must be flying to or from it
  const routeFits = (p) => p.route && (!p.apt || p.route.o === p.apt || p.route.d === p.apt);

  /* ---------- estimated paths where no receiver hears ---------- */
  // Free receivers do not hear the low part of flights at NMI (nor often at BOM). An aircraft first heard
  // climbing near an airport gets an estimated take-off run and climb from the runway in use, played EST_DEP times faster
  // than real time until it catches up. One last heard descending towards an airport gets an estimated approach, landing
  // roll and taxi along the OSM taxiways to the nearest free stand. Estimated fixes carry a 1 in slot 7; the panel says
  // so, and they never feed the runway-in-use board. No receiver hears aircraft on the ground here, so a take-off also
  // gets an estimated stand, pushback and taxi, shown before the run: it is drawn some minutes late until it catches up.
  const EST_DEP = 1.5, EST_PARK = 45 * 60, PRE = 45, MAX_WAIT = 780;   // PRE: at the stand before pushback, s
  const taxi = {};                     // airport id -> { nodes: Map(key -> { p, adj: [[key, m]] }), stands: [{ ref, key, p, hdg, wall }], used: Map(key -> span) }
  let pollN = 0;
  const distM = (a, b) => Math.hypot((b[0] - a[0]) * KX, (b[1] - a[1]) * KY);
  const brg = (a, b) => (deg(Math.atan2((b[0] - a[0]) * KX, (b[1] - a[1]) * KY)) + 360) % 360;
  const onRwy = (d, along, cross = 0) => [d.thr[0] + (d.ux * along + d.uy * cross) / KX, d.thr[1] + (d.uy * along - d.ux * cross) / KY];
  function buildTaxi(apt) {
    const key = (c) => `${Math.round(c[0] * 1e6)},${Math.round(c[1] * 1e6)}`;
    for (const A of AIRPORTS) {
      const nodes = new Map(), stands = [];
      const node = (c) => { const k = key(c); if (!nodes.has(k)) nodes.set(k, { p: c, adj: [] }); return k; };
      for (const f of apt.features) {
        const P = f.properties;
        if (P.a !== A.id || f.geometry.type !== 'LineString' || (P.k !== 'taxiway' && P.k !== 'stand')) continue;
        const c = f.geometry.coordinates;
        for (let i = 1; i < c.length; i++) {
          const a = node(c[i - 1]), b = node(c[i]), w = distM(c[i - 1], c[i]);
          nodes.get(a).adj.push([b, w]); nodes.get(b).adj.push([a, w]);
        }
        if (P.k === 'stand') stands.push({ ref: P.ref || '', ends: [key(c[0]), key(c[c.length - 1])] });
      }
      // a stand line runs from a taxiway to the parking spot: the spot is its end that joins nothing else
      for (const s of stands) { const [a, b] = s.ends; s.key = nodes.get(a).adj.length === 1 && nodes.get(b).adj.length > 1 ? a : b; }
      // BOM maps most stands as a bare point at the end of a taxiway line that leads into it
      const taken = new Set(stands.map((s) => s.key)), dead = [...nodes].filter(([k, n]) => n.adj.length === 1 && !taken.has(k));
      for (const f of apt.features) {
        if (f.properties.a !== A.id || f.properties.k !== 'stand' || f.geometry.type !== 'Point') continue;
        let best = null, bd = 15;
        for (const [k, n] of dead) { const d = distM(n.p, f.geometry.coordinates); if (d < bd && !taken.has(k)) { bd = d; best = k; } }
        if (best) { taken.add(best); stands.push({ ref: (f.properties.ref || '').replace(/^Bay /, ''), key: best }); }
      }
      const walls = apt.features.filter((f) => f.properties.a === A.id && f.properties.k === 'terminal').map((f) => f.geometry.coordinates[0]);
      for (const s of stands) {
        const n = nodes.get(s.key);
        s.p = n.p; s.hdg = n.adj.length ? brg(nodes.get(n.adj[0][0]).p, n.p) : 0;
        s.wall = Math.min(...walls.map((r) => ringDist(s.p, r).d));
        // some lead-in lines run right up to the terminal: stop short, leaving 16 m for the nose and a tug
        const a = s.hdg * Math.PI / 180;
        let clear = 2;
        while (clear < 16 && walls.every((r) => ringDist([s.p[0] + clear * Math.sin(a) / KX, s.p[1] + clear * Math.cos(a) / KY], r).d > 1.5)) clear += 2;
        s.short = 16 - clear;
      }
      taxi[A.id] = { nodes, stands: stands.filter((s) => nodes.get(s.key).adj.length), used: new Map() };
    }
  }
  // nearest point of a ring or line to p: { d (m), q }
  function ringDist(p, r) {
    let best = { d: Infinity, q: null };
    for (let i = 1; i < r.length; i++) {
      const [a, b] = [r[i - 1], r[i]], ux = (b[0] - a[0]) * KX, uy = (b[1] - a[1]) * KY;
      const k = Math.max(0, Math.min(1, ((p[0] - a[0]) * KX * ux + (p[1] - a[1]) * KY * uy) / (ux * ux + uy * uy || 1)));
      const q = [a[0] + (b[0] - a[0]) * k, a[1] + (b[1] - a[1]) * k], d = distM(p, q);
      if (d < best.d) best = { d, q };
    }
    return best;
  }
  // Stands this aircraft could use, best first: wings clear of its neighbours, at a jet bridge for airliners, a different
  // choice for each aircraft (hash of its transponder code), not always the stand nearest the runway.
  function standsFor(g, p) {
    const span = SPAN[modelOf(p)[0]] * modelOf(p)[1];
    const mix = (s) => { let h = 7; for (const c of p.hex + s.key) h = (h * 31 + c.charCodeAt(0)) % 9973; return h; };
    const free = g.stands.filter((s) => ![...g.used].some(([k, w]) => distM(g.nodes.get(k).p, s.p) < (w + span) / 2 + 3));
    const near = free.filter((s) => (s.wall < 80) === (span > 25));
    return (near.length ? near : free).sort((a, b) => (b.key === p.from) - (a.key === p.from) || (span > 25) * (!!b.bridge - !!a.bridge) || mix(a) - mix(b));
  }
  function freeKey(id, k) { if (k) taxi[id]?.used.delete(k); }
  // Shortest taxi route from one node to the nearest goal, as node keys.
  // `came`, when given, is the node it arrives from, so the first turn is limited like the others.
  function taxiRoute(g, from, goals, came) {
    const dist = new Map([[from, 0]]), prev = new Map(came ? [[from, came]] : []), done = new Set(), q = [[0, from]];
    while (q.length) {
      let bi = 0;
      for (let i = 1; i < q.length; i++) if (q[i][0] < q[bi][0]) bi = i;
      const [d, k] = q.splice(bi, 1)[0];
      if (done.has(k)) continue;
      done.add(k);
      if (goals.has(k)) { const out = []; for (let x = k; x !== undefined; x = x === from ? undefined : prev.get(x)) out.push(x); return out.reverse(); }
      for (const [n, w] of g.nodes.get(k).adj) {
        if (d + w >= (dist.get(n) ?? Infinity)) continue;
        const at = g.nodes.get(k).p, before = prev.get(k);
        if (before && Math.abs(wrap(brg(g.nodes.get(before).p, at) - brg(at, g.nodes.get(n).p))) > 105) continue;
        dist.set(n, d + w); prev.set(n, k); q.push([d + w, n]);
      }
    }
    return null;
  }
  // Sparse ground reports: fit the intervening taxiway path to the observed elapsed time.
  function groundPath(a, b) {
    const g = taxi[assoc(a)], A = a.slice(1, 3), B = b.slice(1, 3), direct = distM(A, B);
    if (!g || direct < 40 || Math.max(a[4], b[4]) > 40) return null;
    function nearest(p) {
      let key, best = 35;
      for (const [k, n] of g.nodes) {
        const d = distM(p, n.p);
        if (d < best) { key = k; best = d; }
      }
      return key;
    }
    const from = nearest(A), to = nearest(B);
    if (!from || !to || from === to) return null;
    const path = taxiRoute(g, from, new Set([to]));
    if (!path || path.length < 3) return null;
    const line = smoothLine([A, ...path.slice(1, -1).map((k) => g.nodes.get(k).p), B]);
    const length = pathLen(A, line), dt = b[0] - a[0];
    if (length > direct * 2 || length > 18 * dt) return null;
    let run = 0;
    return line.slice(1, -1).map((p, i) => {
      run += distM(line[i], p);
      return [a[0] + dt * run / length, ...p, -1, length / dt / 0.5144, brg(line[i], p), 0, 1];
    });
  }
  // legs along a runway from a0 to a1 metres, speed changing evenly from k0 to k1 knots
  const runLegs = (d, a0, a1, k0, k1) => { const n = Math.ceil((a1 - a0) / 60); return Array.from({ length: n }, (_, i) => [onRwy(d, a0 + (a1 - a0) * (i + 1) / n), -1, Math.sqrt(k0 ** 2 + (k1 ** 2 - k0 ** 2) * (i + 1) / n)]); };
  // fixes along legs [[lon, lat], alt ft (-1 on the ground), knots], timed from the mean speed of each leg
  function timed(t, from, legs) {
    const out = [];
    let [px, py, pa, pk] = from, trk = 0;
    for (const [[x, y], a, k] of legs) {
      const m = Math.hypot((x - px) * KX, (y - py) * KY);
      if (m < 0.5) continue;
      const dt = m / Math.max(3, (pk + k) / 2 * 0.5144);
      t += dt; trk = brg([px, py], [x, y]);
      out.push([t, x, y, a, k, trk, a === -1 || pa === -1 ? 0 : (a - pa) / dt * 60, 1]);
      [px, py, pa, pk] = [x, y, a, k];
    }
    return out;
  }
  // a turn of about 2.5 km radius from heading h towards F, then straight on to it: the [lon, lat] points after P
  function flyTo(P, h, F, R = 2500) {
    const pts = [], fx = (F[0] - P[0]) * KX, fy = (F[1] - P[1]) * KY;
    let x = 0, y = 0;
    for (let i = 0; i < 36; i++) {
      const dh = wrap(deg(Math.atan2(fx - x, fy - y)) - h);
      if (Math.abs(dh) < 10 || Math.hypot(fx - x, fy - y) < R * 0.6) break;
      const step = Math.sign(dh) * 10, mid = (h + step / 2) * Math.PI / 180, arc = R * 10 * Math.PI / 180;
      x += arc * Math.sin(mid); y += arc * Math.cos(mid); h += step;
      pts.push([P[0] + x / KX, P[1] + y / KY]);
    }
    pts.push(F);
    return pts;
  }
  // a taxi route as curves an aircraft can follow: points every 8 m, each the mean of its neighbours within 32 m
  function smoothLine(pts) {
    const r = [pts[0]];
    for (let i = 1; i < pts.length; i++) {
      const a = pts[i - 1], b = pts[i], n = Math.ceil(distM(a, b) / 8);
      for (let j = 1; j <= n; j++) r.push([a[0] + (b[0] - a[0]) * j / n, a[1] + (b[1] - a[1]) * j / n]);
    }
    return r.map((p, i) => {
      if (i === 0 || i === r.length - 1) return p;
      const w = Math.min(4, i, r.length - 1 - i);
      let x = 0, y = 0;
      for (let j = i - w; j <= i + w; j++) { x += r[j][0]; y += r[j][1]; }
      return [x / (2 * w + 1), y / (2 * w + 1)];
    });
  }
  // An aircraft along a line of points, as fixes every 4 m with their own heading (slot 9): the nose wheel follows the line
  // and the main wheels trail it, or, pushed back, the main wheels lead. Speed gathers and falls at `acc` m/s2 and drops in
  // bends. `from` and `to` are metres along the line of the leading wheels. Fixes sit on the main wheels, near the middle.
  const WB = { a320: 13.3, a321: 13.3, b738: 13.3, widebody: 23.5, atr72: 11.7, heli: 3 };
  function roll(t, line, { wb, from = 0, to = Infinity, v0 = 0, v1 = 0, vmax = 14, acc = 0.6, back = false, short = 0, phase }) {
    const cum = [0];
    for (let i = 1; i < line.length; i++) cum.push(cum[i - 1] + distM(line[i - 1], line[i]));
    to = Math.min(to, cum.at(-1) - short);
    const pt = (s) => {
      let i = 1;
      while (i < line.length - 1 && cum[i] < s) i++;
      const k = (s - cum[i - 1]) / (cum[i] - cum[i - 1] || 1);
      return [line[i - 1][0] + (line[i][0] - line[i - 1][0]) * k, line[i - 1][1] + (line[i][1] - line[i - 1][1]) * k];
    };
    const n = Math.max(1, Math.ceil((to - from) / 4)), ds = (to - from) / n, S = [];
    for (let i = 0; i <= n; i++) {
      const s = from + ds * i, bend = Math.abs(wrap(brg(pt(s), pt(s + 8)) - brg(pt(s - 8), pt(s))));
      S.push({ s, v: Math.min(vmax, 62 / Math.max(1, bend)) });
    }
    S[0].v = v0; S[n].v = v1;
    for (let i = 1; i <= n; i++) S[i].v = Math.min(S[i].v, Math.sqrt(S[i - 1].v ** 2 + 2 * acc * ds));
    for (let i = n - 1; i > 0; i--) S[i].v = Math.min(S[i].v, Math.sqrt(S[i + 1].v ** 2 + 2 * acc * ds));
    return S.map(({ s, v }, i) => {
      if (i) t += ds / Math.max(0.2, (v + S[i - 1].v) / 2);
      const lead = pt(s), trail = pt(s - wb), main = back ? lead : trail;
      return [t, main[0], main[1], -1, v / 0.5144, back ? brg(lead, trail) : brg(trail, lead), 0, 1, undefined, true, phase];
    });
  }
  // From a stand to a runway: { push, line, hold (m along line where it waits), along (m from the threshold where the line
  // ends, lined up) }. The tail is pushed back along the lead-in line and round onto the taxiway, away from the way it will go.
  function wayOut(g, stand, d, wb) {
    const back = [stand.key];
    let J = g.nodes.get(stand.key).adj[0][0], len = distM(stand.p, g.nodes.get(J).p);
    for (let prev = stand.key; g.nodes.get(J).adj.length === 2 && len < 260;) {
      const nx = g.nodes.get(J).adj.find(([k]) => k !== prev);
      if (!nx) return null;
      back.push(J); prev = J; J = nx[0]; len += nx[1];
    }
    if (len < wb || len >= 260) return null;
    const Q = (k) => g.nodes.get(k).p, along = (p) => (p[0] - d.thr[0]) * KX * d.ux + (p[1] - d.thr[1]) * KY * d.uy;
    const cross = (p) => Math.abs((p[0] - d.thr[0]) * KX * d.uy - (p[1] - d.thr[1]) * KY * d.ux);
    const goals = new Set([...g.nodes].filter(([, n]) => cross(n.p) < 30 && along(n.p) > -80 && along(n.p) < 500).map(([k]) => k));
    const tail = brg(Q(back.at(-1)), Q(J));
    let best = null;
    for (const [n] of g.nodes.get(J).adj) {
      if (n === back.at(-1)) continue;
      const u = brg(Q(J), Q(n));
      if (Math.abs(wrap(u + 180 - tail)) > 125) continue;
      const r = taxiRoute(g, n, goals, J);
      if (!r) continue;
      const m = pathLen(Q(J), r.map(Q));
      if (!best || m < best.m) best = { m, u, r };
    }
    if (!best) return null;
    const ext = wb + 35, a = best.u * Math.PI / 180, E = [Q(J)[0] - ext * Math.sin(a) / KX, Q(J)[1] - ext * Math.cos(a) / KY];
    const end = Math.max(0, along(Q(best.r.at(-1)))) + 80;
    const line = smoothLine([E, Q(J), ...best.r.map(Q), onRwy(d, end), onRwy(d, end + 40)]);
    let hold = 0, m = 0;
    line.forEach((p, i) => { if (i) m += distM(line[i - 1], p); if (cross(p) > 90) hold = m; });
    if (hold < wb + 60 || hold > m - 60) hold = Math.max(wb + 60, m - 170);
    return { push: smoothLine([...back.map(Q), Q(J), E]), line, hold, along: end + 40 - wb };
  }
  const pathLen = (P, pts) => pts.reduce((m, q, i) => m + distM(i ? pts[i - 1] : P, q), 0);
  // runway receivers saw in use at this airport in the last 40 minutes
  function inUse(id) {
    const s = seen[id], now = Date.now() / 1000;
    let best = null;
    for (const k of ['land', 'dep']) if (s && s[k] && now - s[k].t < 2400 && (!best || s[k].t > best.t)) best = s[k];
    return best && best.name;
  }
  function estDeparture(p) {
    const f = p.fixes[0];
    if (p.fixes.length !== 1 || f[3] == null || f[3] === -1 || f[3] > 10000 || (f[6] ?? 0) < 300) return;
    const r = routeFits(p) ? p.route : null, A = aptById[assoc(f)];
    if (!A || (r && r.o !== A.id)) return;
    // runway in use if known, else whichever gives a climb of about 370 ft a km that meets the first fix on its heading:
    // straight ahead for s metres past the runway end, then a 2.5 km turn towards the fix
    const F = [f[1], f[2]], need = f[3] * 2.7, use = inUse(A.id), trk = f[5] ?? 0;
    let best = null;
    for (const d of DIRS) {
      if (d.apt !== A.id || (use && d.name !== use)) continue;
      const lift = Math.min(d.len * 0.55, 2200);
      for (let s = 500; s <= 15000; s += 500) {
        const S = onRwy(d, d.len + s), pts = flyTo(S, d.hdg, F), len = d.len + s - lift + pathLen(S, pts);
        const fin = brg(pts.length > 1 ? pts[pts.length - 2] : S, F);
        const sc = Math.abs(wrap(fin - trk)) + Math.abs(len - need) / 100 + pts.length * 1.5;   // and no needless loops
        if (!best || sc < best.sc) best = { sc, d, lift, S, pts, len: len };
      }
    }
    if (!best) return;
    const { d, S, pts } = best, gs = f[4] || 220, g = taxi[A.id], wb = WB[modelOf(p)[0]];
    let way = null, stand = null;
    if (g && modelOf(p)[0] !== 'heli') for (const s of standsFor(g, p).slice(0, 5)) { way = wayOut(g, s, d, wb); if (way) { stand = s; break; } }
    const a0 = way ? way.along : 0, lift = Math.min(Math.max(best.lift, a0 + 1300), d.len - 200);
    const legs = [...runLegs(d, a0, lift, 0, 150), [onRwy(d, lift + 300), 100, 155]];
    let run = d.len - lift;
    for (const [i, q] of [S, ...pts].entries()) {
      run += distM(i === 0 ? onRwy(d, d.len) : i === 1 ? S : pts[i - 2], q);
      const k = Math.min(1, run / best.len);
      legs.push([q, i === pts.length ? f[3] : Math.max(150, f[3] * k), 160 + (gs - 160) * k]);
    }
    const start = onRwy(d, a0), fx = [[0, ...start, -1, 0, d.hdg, 0, 1], ...timed(0, [...start, -1, 0], legs)];
    const shift = f[0] - fx.pop()[0];
    if (-shift > 420) return;                          // heard too far out to say how it got there
    for (const x of fx) x[0] += shift;
    while (fx.at(-1)[3] !== -1 && fx.at(-1)[0] > f[0] - 10) fx.pop();    // no sharp little corner just before the first report
    const T0 = Date.now() / 1000 - LAG, tTO = fx[0][0], E = { kind: 'dep', apt: d.apt, rwy: d.name, fixes: fx, T0, tTO };
    if (way) {
      const at0 = roll(PRE, way.push, { wb, from: wb + stand.short, vmax: 1.6, acc: 0.12, back: true, phase: 'push' });
      const out = roll(at0.at(-1)[0] + 25, way.line, { wb, from: wb, to: way.hold, phase: 'out' });
      const up = roll(out.at(-1)[0], way.line, { wb, from: way.hold, vmax: 9, phase: 'up' });
      const own = tTO - 2 - up.at(-1)[0], hold = out.at(-1)[0];
      const still = (t) => { const x = [t, ...at0[0].slice(1)]; x[10] = 'stand'; return x; };
      const ground = [still(0), still(PRE - 0.1), ...at0, ...out, ...up.slice(1)];
      for (const x of ground) x[0] += own;
      // tLU: own time at the holding point; H and S: when it is drawn arriving there and when it moves on to the runway
      const plan = { ...E, fixes: [...ground, ...fx], tLU: hold + own, tPush: PRE + own, H: T0 + hold, S: T0 + hold, stand: stand.ref, standKey: stand.key, span: SPAN[modelOf(p)[0]] };
      p.est = plan;
      settle(p, waiting());
      if (plan.S - T0 < MAX_WAIT) { g.used.set(stand.key, SPAN[modelOf(p)[0]] * modelOf(p)[1]); return; }
    }
    p.est = E;
  }
  // Fit a departure round the rest. It enters the runway once a landing has gone past and starts its run when that one is
  // clear, leaves time before the next, and keeps a minute from other take-offs (`deps`, already settled). It waits at the
  // runway or, while still at its stand, pushes back later, until none comes within 55 m of another on the taxiways.
  const RUN = 36;                      // s from the start of the run to the far end, as replayed
  const lineUp = (E) => E.tTO - E.tLU;
  function settle(p, deps) {
    const E = p.est, now = Date.now() / 1000 - LAG, W = [];
    for (const o of planes.values()) {
      const O = o.est;
      if (O && O.kind === 'arr' && O.apt === E.apt) { const l = lag(o, O.tThr); W.push([O.tThr + l - lineUp(E) - RUN, l + Math.max(O.tThr + 4, O.tClr - lineUp(E))]); }
    }
    for (const o of deps) if (o !== p && o.est.apt === E.apt) W.push([o.est.S - 60, o.est.S + 60]);
    const free = (s) => { for (let ok = false; !ok;) { ok = true; for (const [a, b] of W) if (s > a && s < b) { s = b; ok = false; } } return s; };
    const parked = now < E.H - (E.tLU - E.tPush) - 1;
    if (!parked) { if (now < E.S) E.S = free(E.S); return; }
    const own = [], tab = [];
    for (let t = E.tPush; t < E.tTO; t += 4) { const s = pos(E.fixes, t); own.push([t - E.tLU, s[1], s[2]]); }
    for (const o of planes.values()) {
      const O = o.est;
      if (o === p || !O || O.apt !== E.apt) continue;
      const tr = [];
      for (let t = now; t < now + MAX_WAIT; t += 4) { const s = pos(O.fixes, tw(o, t)); tr.push(s && s[3] === -1 ? s : null); }
      tab.push(tr);
    }
    for (let H = E.H; H < E.T0 + MAX_WAIT; H += 10) {
      const S = free(H);
      E.H = E.S = S; H = S;
      const hit = own.some(([dt, x, y]) => { const i = Math.round((S + dt - now) / 4); return tab.some((tr) => { const s = tr[i]; return s && Math.abs(s[1] - x) * KX < 55 && Math.abs(s[2] - y) * KY < 55; }); });
      if (!hit) return;
    }
    E.H = E.S = E.T0 + MAX_WAIT;
  }
  // position on a list of fixes at its own time t, null outside it
  function pos(F, t) {
    if (t < F[0][0] || t > F.at(-1)[0]) return null;
    let lo = 0, hi = F.length - 1;
    while (hi - lo > 1) { const m = (lo + hi) >> 1; if (F[m][0] <= t) lo = m; else hi = m; }
    const a = F[lo], b = F[hi], k = (t - a[0]) / (b[0] - a[0] || 1);
    return [t, a[1] + (b[1] - a[1]) * k, a[2] + (b[2] - a[2]) * k, a[3]];
  }
  // replayed departures not yet on the runway or just gone: those already moving first, then by their turn
  function waiting() {
    const T = Date.now() / 1000 - LAG, moving = (E) => (T < E.H - (E.tLU - E.tPush) - 1 ? 1 : 0);
    return [...planes.values()].filter((p) => p.est && p.est.S != null && T < p.est.S + 60).sort((a, b) => moving(a.est) - moving(b.est) || a.est.S - b.est.S);
  }
  function freeStand(p) { if (p.est) freeKey(p.est.apt, p.est.standKey); }
  function estArrival(p) {
    const L = p.fixes[p.fixes.length - 1];
    if (p.est && p.est.kind === 'arr') { if (p.est.from === L[0] && p.est.route === p.route) return; freeStand(p); p.est = null; }
    if (L[3] == null || L[3] === -1 || L[3] > 8000 || L[5] == null) return;
    const vr = L[6] ?? 0, r = routeFits(p) ? p.route : null;
    // A flight known to end here may level off and fly past the airport before it turns back to land. One with no known
    // route counts as BOM's, which has most of the traffic, unless it is lined up with a runway at NMI, or is south of
    // NMI's approach line and too low, too far from BOM (over 1.5 times a 3 degree path away), to be landing there.
    // Height alone does not tell: BOM arrivals joining its line from the east were heard at up to 1.7 times
    const forNMI = !r && DIRS.some((x) => {
      if (x.apt !== 'NMI') return false;
      const ex = (L[1] - x.thr[0]) * KX, ey = (L[2] - x.thr[1]) * KY, cross = ex * x.uy - ey * x.ux;
      if (ex * x.ux + ey * x.uy < 0 && Math.abs(cross) < 700 && Math.abs(wrap(L[5] - x.hdg)) < 12) return true;
      return ey - ex * x.uy / x.ux < -5000 && L[3] < 6500 && p.apt === 'NMI' && p.fixes.some((f) => f[6] < -250)
        && distM([L[1], L[2]], aptById.BOM.center) / 1000 * 172 > 1.5 * L[3];
    });
    const known = r ? r.d : forNMI ? 'NMI' : null, to = known || 'BOM', due = aptById[known] && vr < 250;
    if (!due && vr > -250 && !(L[3] < 3000 && vr <= 0)) return;
    let d = null, bs = due ? Infinity : 150;
    for (const x of DIRS) {
      if (to && to !== x.apt) continue;
      const ex = (L[1] - x.thr[0]) * KX, ey = (L[2] - x.thr[1]) * KY, along = ex * x.ux + ey * x.uy;
      // last heard over the threshold: still a landing if it is low and lined up
      const low = L[3] < 1000 && Math.abs(ex * x.uy - ey * x.ux) < 150 && Math.abs(wrap(L[5] - x.hdg)) < 12 && along < 900;
      if ((along > -1500 && !low) || Math.hypot(ex, ey) > 35000) continue;
      const use = inUse(x.apt);
      const sc = Math.abs(wrap(L[5] - x.hdg)) * 0.5 + (low ? 0 : Math.abs(wrap(L[5] - brg([L[1], L[2]], x.thr)))) + (use && use !== x.name ? 60 : 0);
      if (sc < bs) { bs = sc; d = x; }
    }
    if (!d) return;
    const ex = (L[1] - d.thr[0]) * KX, ey = (L[2] - d.thr[1]) * KY, along = ex * d.ux + ey * d.uy, cross = ex * d.uy - ey * d.ux;
    const legs = [];
    const lined = Math.abs(cross) < 500 && Math.abs(wrap(L[5] - d.hdg)) < 25;
    if (!lined) {
      // join the extended centreline at J, lined up, then a 3 degree glide. The turn onto final is built backwards from J
      // (flying away from the runway towards the aircraft), the turn from the aircraft's heading forwards; J sits where
      // the whole path descends at about 170 ft a km and the two turns meet with the least change of heading
      const P0 = [L[1], L[2]], need = L[3] * 5.8;
      let best = null;
      for (let jd = 3000; jd <= 25000; jd += 1000) {
        const J = onRwy(d, -jd), back = flyTo(J, wrap(d.hdg + 180), P0, 2500).slice(0, -1).reverse();
        const M = back.length ? back[0] : J, tail = [...back.slice(1), J], head = flyTo(P0, L[5], M);
        const pts = [...head, ...tail], len = pathLen(P0, pts) + jd;
        const hin = brg(head.length > 1 ? head[head.length - 2] : P0, M), hout = brg(M, tail[0]);
        const sc = Math.abs(len - need) / 150 + Math.abs(wrap(hout - hin)) + (head.length > 30 ? 200 : 0);
        if (!best || sc < best.sc) best = { sc, pts, jd };
      }
      const aJ = Math.min(L[3], best.jd * 0.0524 / 0.3048), tot = pathLen(P0, best.pts);
      let run = 0;
      best.pts.forEach((q, i) => { run += distM(i ? best.pts[i - 1] : P0, q); legs.push([q, L[3] + (aJ - L[3]) * run / tot, 150 + ((L[4] || 180) - 150) * (1 - run / tot)]); });
    }
    const td = Math.max(400, along + 300);                                // touchdown, m past the threshold
    if (along < -150) legs.push([d.thr, 50, 140]);
    legs.push([onRwy(d, td), -1, 130]);
    const g = taxi[d.apt];
    let exit = null;
    if (g) for (const [k, n] of g.nodes) {
      const nx = (n.p[0] - d.thr[0]) * KX, ny = (n.p[1] - d.thr[1]) * KY, a = nx * d.ux + ny * d.uy;
      const c = Math.abs(nx * d.uy - ny * d.ux);
      if (c >= 30 || a <= td + 900 || a >= d.len - 150 || (exit && a >= exit.a)) continue;
      // an exit that leaves the runway ahead or square, not one angled back for the other direction
      // (followed out to 40 m from where it leaves: OSM draws exit curves in short steps)
      const fwd = n.adj.some(([k2]) => {
        let prev = k, cur = k2;
        for (let i = 0; i < 12; i++) {
          const q = g.nodes.get(cur).p, qx = (q[0] - d.thr[0]) * KX, qy = (q[1] - d.thr[1]) * KY, dc = Math.abs(qx * d.uy - qy * d.ux) - c;
          if (dc > 40) return (qx * d.ux + qy * d.uy) - a > -0.2 * dc;
          const nx2 = g.nodes.get(cur).adj.find(([k3]) => k3 !== prev);
          if (!nx2 || dc < -5) return false;
          prev = cur; cur = nx2[0];
        }
        return false;
      });
      if (fwd) exit = { k, a };
    }
    const from = legs.length, stop = exit ? exit.a : Math.min(d.len - 300, 2200);
    legs.push(...runLegs(d, td, stop, 130, 0));                         // stops here unless a stand is found
    let stand = null, line = null;
    if (exit) {
      const goals = new Set(standsFor(g, p).slice(0, 4).map((s) => s.key));
      const path = goals.size ? taxiRoute(g, exit.k, goals) : null;
      if (path) {
        stand = g.stands.find((s) => s.key === path[path.length - 1]);
        // Start the curve on the runway so the nose turns progressively into the exit.
        legs.splice(from, Infinity, ...runLegs(d, td, exit.a - 64, 130, 20));
        line = smoothLine([legs.at(-1)[0], onRwy(d, exit.a), ...path.slice(1).map((k) => g.nodes.get(k).p)]);
        g.used.set(stand.key, SPAN[modelOf(p)[0]] * modelOf(p)[1]);
      }
    }
    p.est = { kind: 'arr', apt: d.apt, rwy: d.name, from: L[0], route: p.route, stand: stand ? stand.ref : null, standKey: stand ? stand.key : null,
      fixes: timed(L[0], [L[1], L[2], L[3], L[4] || 180], legs) };
    const E = p.est, thr = E.fixes.findIndex((x) => x[3] === -1);
    E.tThr = E.fixes[thr][0]; E.tClr = E.fixes.at(-1)[0] + 12;
    if (line) {
      E.fixes.push(...roll(E.fixes.at(-1)[0], line, { wb: WB[modelOf(p)[0]], from: WB[modelOf(p)[0]], v0: 10, short: stand.short, phase: 'in' }).slice(1));
      E.tOn = E.fixes.at(-1)[0];
    }
  }
  // A replayed take-off runs faster than real time from the runway until it catches up; before that, on the ground, at the
  // real pace, waiting at the holding point from H to S.
  function tw(p, T) {
    const E = p.est;
    if (!E || E.kind !== 'dep') return T - lag(p, T);
    // `late` seconds behind at the start of the run; the last of it is made up gently, not with a sudden brake
    const play = (since, late) => {
      const w = Math.min(20, late), g = late - since * (EST_DEP - 1);
      return T - (g >= w ? g : g <= -w ? 0 : (g + w) ** 2 / (4 * w));
    };
    if (E.S == null) return T <= E.T0 ? Math.min(T, E.tTO) : play(T - E.T0, E.T0 - E.tTO);
    if (T <= E.S) return Math.min(E.tLU, E.tLU - (E.H - T));
    const x = T - E.S, up = lineUp(E);
    return x < up ? E.tLU + x : play(x - up, E.S + up - E.tTO);
  }
  function estimate() {
    const T = Date.now() / 1000 - LAG;
    for (const p of planes.values()) {
      if (p.fresh && !p.depChecked) { p.depChecked = true; estDeparture(p); }
      if (p.est && p.est.kind === 'dep') {
        const E = p.est;
        if (E.standKey && tw(p, T) > E.tPush + 60) { freeStand(p); E.standKey = null; }
        if (tw(p, T) >= Math.max(T, p.fixes[0][0])) p.est = null;       // caught up
      }
      if (!p.est || p.est.kind === 'arr') estArrival(p);
    }
    const done = [];
    for (const p of waiting()) { if (T < p.est.S) settle(p, done); done.push(p); }
    pollN++;
  }

  /* ---------- where is it now ---------- */
  // A new report, or a new estimate, can put an aircraft somewhere other than where it is drawn, by kilometres after a
  // gap. It then flies back onto its path instead of jumping: rejoin() works out a track (way: one [east, north, alt,
  // heading, path time, metres off its path] a second from t0) that turns and speeds up no more than an aircraft can.
  // Back on the path at t1 it may be L seconds late, made up at no more than CATCH faster.
  const CATCH = 0.4, TURN = 4;                          // TURN: degrees a second
  const smooth = (x) => (x <= 0 ? 0 : x >= 1 ? 1 : x * x * (3 - 2 * x));
  const clampTo = (x, m) => Math.max(-m, Math.min(m, x));
  function lag(p, T) { const c = p.slip; return c && c.L ? c.L * (1 - smooth((T - c.t1) / c.DL)) : 0; }
  function at(p, T) {
    const c = p.slip;
    if (!c || T >= c.t1) return path(p, tw(p, T));
    // before t0 only for the look a moment back that banks the wings
    const i = Math.max(0, Math.min(c.way.length - 2, Math.floor(T - c.t0))), k = T - c.t0 - i, a = c.way[i], b = c.way[i + 1], mix = (n) => a[n] + (b[n] - a[n]) * k;
    const s = path(p, mix(4));
    return { ...s, lon: mix(0) / KX, lat: mix(1) / KY, alt: a[2] == null || b[2] == null ? s.alt : Math.max(0, mix(2)), trk: (a[3] + wrap(b[3] - a[3]) * k + 360) % 360, est: s.est || a[5] > 200 };
  }
  // where it is drawn, with its speed in m/s
  function drawnAt(p, T) {
    const s = at(p, T), q = at(p, T - 0.5);
    return { ...s, v: Math.hypot((s.lon - q.lon) * KX, (s.lat - q.lat) * KY) / 0.5 };
  }
  // after a change to p's path at T: go on from where it was drawn (`was`)
  function rejoin(p, was, T) {
    const now = at(p, T), E = p.est, dep = E && E.kind === 'dep', c0 = p.slip;
    if (was.alt === -1 || (!(c0 && T < c0.t1) && Math.hypot((now.lon - was.lon) * KX, (now.lat - was.lat) * KY) < 3 && Math.abs((now.alt ?? 0) - (was.alt ?? 0)) < 30)) return;
    // the point of its path to make for: near, on about its heading, and not long past
    let u = T, best = Infinity;
    if (!dep) for (let t = T + 60; t >= Math.max(T - 240, p.fixes[0][0]); t -= 2) {
      const s = path(p, t);
      if (s.alt === -1) continue;
      const c = Math.hypot((s.lon - was.lon) * KX, (s.lat - was.lat) * KY) + 12 * Math.abs(wrap(s.trk - was.trk)) + 15 * Math.abs(T - t);
      if (c < best) { best = c; u = t; }
    }
    p.slip = null;
    if (path(p, dep ? tw(p, T) : u).alt === -1) return;                       // on the ground: nothing to fly back to
    let x = was.lon * KX, y = was.lat * KY, alt = was.alt, h = was.trk, v = was.v, i = 0;
    const way = [];
    for (; i < 900; i++) {
      const w = dep ? tw(p, T + i) : u, s = path(p, w), n = path(p, w + 1), sx = s.lon * KX, sy = s.lat * KY;
      const ex = sx - x, ey = sy - y, off = Math.hypot(ex, ey), up = alt == null || s.alt == null ? 0 : alt - Math.max(0, s.alt);
      way.push([x, y, alt, h, w, off]);
      if (i && ((off < 2 && Math.abs(up) < 5) || s.alt === -1)) break;
      const tx = n.lon * KX - sx, ty = n.lat * KY - sy, cruise = Math.max(50, Math.hypot(tx, ty));
      // far off, the point waits for it (its path is then flown late); close by, both move on together
      const go = dep ? 1 : Math.max(0, Math.min(1, 1 - (off - 150) / 1500));
      if (!dep) u += go;
      const wx = tx * go + ex / 12, wy = ty * go + ey / 12, want = Math.max(cruise * 0.7, Math.min(cruise * 1.4, Math.hypot(wx, wy)));
      const turn = clampTo(wrap(deg(Math.atan2(wx, wy)) - h), TURN), r = (h + turn / 2) * Math.PI / 180, v1 = v + clampTo(want - v, 4);
      x += (v + v1) / 2 * Math.sin(r); y += (v + v1) / 2 * Math.cos(r); h += turn; v = v1;
      if (alt != null && n.alt != null) alt = Math.max(0, n.alt) + up - clampTo(up / 8, 50);
    }
    if (way.length < 2) return;
    const L = dep ? 0 : T + way.length - 1 - way.at(-1)[4];
    p.slip = { t0: T, t1: T + way.length - 1, way, L, DL: Math.max(1, 1.5 * Math.abs(L) / CATCH) };
  }
  // place on its path at the path's own time T
  function path(p, T) {
    const E = p.est;
    let f = !E ? p.fixes : E.kind === 'dep' ? E.fixes.concat(p.fixes) : p.fixes.concat(E.fixes);
    const last = f.at(-1);
    const pack = (x, lon, lat, alt, trk, est = x[7]) => ({ lon, lat, alt, trk: trk ?? x[5] ?? 0, gs: x[4], vr: x[6], est: !!est, ph: x[10] });
    // just heard: where it came from, straight back along its heading, so it does not hang still for LAG seconds
    if (T <= f[0][0]) {
      const o = f[0], b = o[3] === -1 || o[7] || o[4] == null || o[5] == null ? 0 : Math.max(T - o[0], -MAX_DR), [vx, vy] = velocity([o], 0);
      return pack(o, o[1] + vx * b / KX, o[2] + vy * b / KY, b && o[3] != null ? Math.max(0, o[3] + (o[6] || 0) * b / 60) : o[3], undefined, b < 0 || o[7]);
    }
    let i = f.length - 1;
    while (i > 0 && f[i][0] > T) i--;
    const taxiLeg = f[i + 1]?.[8];
    if (taxiLeg) {
      f = [f[i], ...taxiLeg, f[i + 1]];
      i = 0;
      while (i + 1 < f.length && f[i + 1][0] <= T) i++;
    }
    const a = f[i];
    if (i < f.length - 1) {
      const b = f[i + 1], k = (T - a[0]) / (b[0] - a[0]);
      if (a[3] !== -1 && b[3] !== -1) {
        // in the air: a cubic curve that leaves each fix at its speed and heading, so nothing turns on a corner
        let h = b[0] - a[0], t = T - a[0], P = [0, 0], Q = [(b[1] - a[1]) * KX, (b[2] - a[2]) * KY], A = velocity(f, i), B = velocity(f, i + 1);
        if (h > 60) {                                    // a long gap: a turn, a straight leg and a turn
          const w = Math.min(40, h / 4), c = [Q[0] / h, Q[1] / h], M = A.map((v, n) => (v + c[n]) / 2 * w), N = B.map((v, n) => Q[n] - (v + c[n]) / 2 * w);
          const W = N.map((v, n) => (v - M[n]) / (h - 2 * w));
          if (t < w) { h = w; Q = M; B = W; } else if (t > h - w) { t -= h - w; h = w; P = N; A = W; } else { t -= w; h -= 2 * w; P = M; Q = N; A = B = W; }
        }
        const q = t / h, at1 = q * q * (3 - 2 * q), m0 = q * (1 - q) * (1 - q) * h, m1 = -q * q * (1 - q) * h, d1 = 6 * q * (1 - q) / h, n0 = (1 - q) * (1 - 3 * q), n1 = q * (3 * q - 2);
        const [x, y] = P.map((v, n) => v + (Q[n] - v) * at1 + A[n] * m0 + B[n] * m1), [ux, uy] = P.map((v, n) => (Q[n] - v) * d1 + A[n] * n0 + B[n] * n1);
        return pack(b, a[1] + x / KX, a[2] + y / KY, a[3] == null || b[3] == null ? b[3] : a[3] + (b[3] - a[3]) * k,
          Math.hypot(ux, uy) > 5 ? (deg(Math.atan2(ux, uy)) + 360) % 360 : b[5], a[7] || b[7]);
      }
      const dx = (b[1] - a[1]) * KX, dy = (b[2] - a[2]) * KY, seg = Math.hypot(dx, dy);
      const taxiing = a[3] === -1 && b[3] === -1;
      let trk = seg > (taxiing ? 1 : 25) ? deg(Math.atan2(dx, dy)) : b[5] ?? a[5] ?? 0;
      // round each corner: the heading turns halfway to the next leg over the last Rb metres, and on from the last one
      // over the first Rb metres of the next leg
      const Rb = Math.min(seg / 2, a[3] === -1 && b[3] === -1 ? 12 : 250), c = f[i + 2], z = f[i - 1];
      const hdg = (u, v) => (Math.hypot((v[1] - u[1]) * KX, (v[2] - u[2]) * KY) > 1 ? brg([u[1], u[2]], [v[1], v[2]]) : v[5]);
      const far = seg > (a[3] === -1 && b[3] === -1 ? 1 : 25);
      const hn = far && (1 - k) * seg < Rb ? (c ? hdg(b, c) : b[5]) : null, hp = far && z && k * seg < Rb ? hdg(z, a) : null;
      if (hn != null) trk += wrap(hn - trk) * (c ? 0.5 : 1) * (1 - (1 - k) * seg / Rb);   // into the last fix: onto its own track
      else if (hp != null) trk += wrap(hp - trk) * 0.5 * (1 - k * seg / Rb);
      if (a[9] && b[9]) trk = a[5] + wrap(b[5] - a[5]) * k;                                // rolling on its wheels: its own heading
      // touching down or lifting off: all the way along an estimated leg, by the middle of a heard one
      const reach = b[7] ? 1 : 0.5;
      const alt = a[3] === -1 && b[3] === -1 ? -1 : b[3] === -1 ? (k < reach ? Math.max(0, a[3]) * (1 - k / reach) : -1)
        : a[3] === -1 ? (k <= 1 - reach ? -1 : b[3] * (k - 1 + reach) / reach) : a[3] + (b[3] - a[3]) * k;
      return pack(b, a[1] + (b[1] - a[1]) * k, a[2] + (b[2] - a[2]) * k, alt, trk, a[7] || b[7]);
    }
    // past the last heard position: carry on along its track for up to a minute, unless it stood still
    // Never extrapolate a taxiing aircraft across an apron or terminal.
    if (last[3] === -1 || last[4] == null || last[5] == null) return pack(last, last[1], last[2], last[3]);
    const dt = Math.min(T - last[0], MAX_DR), m = last[4] * 0.514444 * dt, r = last[5] * Math.PI / 180;
    const alt = last[3] == null ? null : Math.max(0, last[3] + (last[6] || 0) * dt / 60);
    return pack(last, last[1] + m * Math.sin(r) / KX, last[2] + m * Math.cos(r) / KY, alt, last[5], dt > 0);
  }

  // m/s east and north at fix i in the air: as reported, else (estimated fixes, or a report without them) from the fixes
  // either side
  function velocity(f, i) {
    const x = f[i], z = f[i - 1] || x, c = f[i + 1] || x, dx = (c[1] - z[1]) * KX, dy = (c[2] - z[2]) * KY, m = Math.hypot(dx, dy);
    const trk = (x[7] || x[5] == null) && m > 1 ? deg(Math.atan2(dx, dy)) : x[5] || 0, v = x[4] != null ? x[4] * 0.5144 : m / (c[0] - z[0] || 1);
    return [v * Math.sin(trk * Math.PI / 180), v * Math.cos(trk * Math.PI / 180)];
  }

  // icon kind and wingspan relative to an A320 (36 m)
  function kindOf(p) {
    const t = p.type || '';
    if (p.cat === 'A7' || /^(EC|AS3|AS5|H1[2-6]|R44|R22|B06|B407|S76|AW1|A1[0-6]9|B412|MI8|ALH|H60)/.test(t)) return ['heli', 0.36];
    if (/^(AT[4-7]|DH8|DHC|ATP|SF3|B190|C208|E120|L410|D328)/.test(t)) return ['prop', 0.75];
    if (/^(B74|B76|B77|B78|A30|A310|A33|A34|A35|A38|MD11|IL7|C17)/.test(t) || (!t && p.cat === 'A5')) return ['jet', 1.75];
    if (p.cat === 'A1' || p.cat === 'A2' || /^(C25|C5|C6|C7|CL[36]|GLF|GL[57X]|FA[0-9]|LJ|E55|PC12|BE[0-9]|H25|PRM)/.test(t)) return ['jet', 0.55];
    return ['jet', 0.97];
  }
  function statusOf(p, s) {
    if (s.est && p.est) {
      const E = p.est, R = `runway ${E.rwy}`, g = s.gs || 0;
      const stand = E.stand ? `stand ${E.stand}` : 'a stand';
      const t = E.kind === 'dep' ? (s.alt !== -1 ? 'Climbing out' : s.ph === 'stand' ? `At ${stand}, about to leave` : s.ph === 'push' ? `Being pushed back from ${stand}`
        : s.ph === 'out' || s.ph === 'up' ? (Date.now() / 1000 - LAG > E.H && Date.now() / 1000 - LAG < E.S ? `Waiting for ${R}` : `Taxiing to ${R}`) : `Taking off from ${R}`)
        : s.alt !== -1 ? `Landing on ${R}` : g > 40 ? `Landing roll on ${R}` : E.stand == null ? 'Leaving the runway'
        : g > 1 ? `Taxiing to ${stand}` : `At ${stand}`;
      return `${t} (estimated)`;
    }
    if (s.est) return s.alt === -1 ? 'Taxiing (estimated)' : 'Estimated from last heading';
    if (p.rwy && Date.now() / 1000 - p.rwy.t < 150) return p.rwy.kind === 'land' ? `Landing on runway ${p.rwy.name}` : `Taking off from runway ${p.rwy.name}`;
    if (s.alt === -1) return (s.gs || 0) > 40 ? 'On the runway' : (s.gs || 0) > 3 ? 'Taxiing' : 'Parked';
    const vr = s.vr || 0;
    if (p.apt) {
      if (vr < -300) return s.alt < 3000 ? 'Landing' : 'On approach';
      if (vr > 300) return s.alt < 3000 ? 'Taking off' : 'Climbing out';
      return 'Near the airport';
    }
    return vr > 500 ? 'Climbing' : vr < -500 ? 'Descending' : 'Passing over';
  }
  const altText = (alt) => alt === -1 ? 'on the ground' : alt == null ? 'height unknown' : `${fmt(Math.max(0, alt))} ft`;

  /* ---------- drawing ---------- */
  // top-down silhouettes, nose up, on a 96 px canvas (48 css px at pixelRatio 2)
  const JET = [[48, 4], [52, 9], [53.5, 18], [53.5, 38], [91, 58], [91, 64], [53.5, 55], [53, 75], [69, 86], [69, 91], [51, 88], [48, 93]];
  const PROP = [[48, 8], [51.5, 12], [52.5, 20], [52.5, 33], [92, 35], [92, 43], [52.5, 45], [52, 72], [67, 75], [67, 82], [51, 82], [48, 89]];
  function planeImage(kind, shadow) {
    const S = 96, c = document.createElement('canvas'); c.width = c.height = S;
    const g = c.getContext('2d'); g.lineJoin = 'round';
    const path = new Path2D();
    if (kind === 'heli') {
      path.ellipse(48, 46, 9, 20, 0, 0, Math.PI * 2);
      path.rect(46.5, 60, 3, 30); path.rect(40, 86, 16, 3);
    } else {
      const half = kind === 'prop' ? PROP : JET;
      const pts = half.concat(half.slice(1, -1).reverse().map(([x, y]) => [96 - x, y]));
      pts.forEach(([x, y], i) => (i ? path.lineTo(x, y) : path.moveTo(x, y))); path.closePath();
    }
    if (shadow) { g.fillStyle = 'rgba(17,18,20,0.26)'; g.fill(path); }
    else {
      g.fillStyle = '#ffffff'; g.strokeStyle = '#2b3036'; g.lineWidth = 3; g.fill(path); g.stroke(path);
      if (kind === 'heli') { g.beginPath(); g.arc(48, 44, 38, 0, Math.PI * 2); g.strokeStyle = 'rgba(43,48,54,0.55)'; g.lineWidth = 2; g.stroke(); }
      else {
        g.fillStyle = '#2b3036';
        const eng = kind === 'prop' ? [[66, 40], [30, 40]] : [[67, 52], [29, 52]];
        for (const [x, y] of eng) { g.beginPath(); g.ellipse(x, y, 3, 6, 0, 0, Math.PI * 2); g.fill(); }
      }
    }
    return { width: S, height: S, data: new Uint8Array(g.getImageData(0, 0, S, S).data.buffer) };
  }
  // runway threshold numbers, a little inside each threshold, reading towards the direction of landing
  function runwayNumbers() {
    return { type: 'FeatureCollection', features: DIRS.map((d) => ({ type: 'Feature', properties: { t: d.name, rot: d.hdg },
      geometry: { type: 'Point', coordinates: [d.thr[0] + d.ux * 260 / KX, d.thr[1] + d.uy * 260 / KY] } })) };
  }
  function signImage() {
    const w = 40, h = 36, c = document.createElement('canvas'); c.width = w; c.height = h;
    const g = c.getContext('2d'); g.fillStyle = '#16181b'; g.beginPath(); g.roundRect(0, 0, w, h, 5); g.fill();
    g.strokeStyle = '#f5c400'; g.lineWidth = 2; g.beginPath(); g.roundRect(3, 3, w - 6, h - 6, 3); g.stroke();
    return { width: w, height: h, data: new Uint8Array(g.getImageData(0, 0, w, h).data.buffer) };
  }

  // height drawn above the ground: the real altitude at every zoom (feet to metres, less the model's own height)
  // (that is taken off gradually below 1,500 ft: 0 ft is the runway, so a landing meets it without a step)
  const altM = (s) => (s.alt === -1 ? 0 : Math.max(0, (s.alt || 0) * 0.3048 - 14 + 14 * Math.max(0, 1 - (s.alt || 0) / 1500)));
  function features() {
    const T = Date.now() / 1000 - LAG, planesF = [], shadows = [];
    const list = [...(MTL.isLive() ? planes.values() : [])].map((p) => ({ p, s: at(p, T) })).sort((a, b) => (a.s.alt ?? 0) - (b.s.alt ?? 0));
    for (const { p, s } of list) {
      const [k, span] = kindOf(p), ground = s.alt === -1;
      const props = { hex: p.hex, k, s: span, r: s.trk || 0, sel: p.hex === sel ? 1 : 0, y: altM(s),
        label: `${s.est ? '≈ ' : ''}${p.cs || p.reg || p.hex.toUpperCase()}\n${ground ? '' : altText(s.alt)}`.trim(), high: !ground && (s.alt || 0) > 10000 ? 1 : 0 };
      planesF.push({ type: 'Feature', properties: props, geometry: { type: 'Point', coordinates: [s.lon, s.lat] } });
      // shadow falls away from the sun (vehicles.js SUN, per metre of height), further the higher it flies
      const sh = MTL.sunShadow || [0.26, 0.26], off = ground ? 5 : Math.min(Math.max(0, s.alt || 0), 12000) * 0.3048 * 0.31;
      shadows.push({ type: 'Feature', properties: props, geometry: { type: 'Point', coordinates: [s.lon + off * sh[0] / KX, s.lat - off * sh[1] / KY] } });
    }
    return { planes: { type: 'FeatureCollection', features: planesF }, shadows: { type: 'FeatureCollection', features: shadows } };
  }

  /* ---------- 3D aircraft (vehicles.js) ---------- */
  // From Z3D aircraft are models at their reported altitude (capped below the camera), nose up or down with their
  // climb, gear down when low, a ground shadow and a drop line. Airlines with a reference sheet wear their livery.
  const V = MTL.v3d, Z3D = 11.5;
  const AIRLINE = { IGO: 'indigo', AIC: 'airindia', AXB: 'aixexpress', IAD: 'aixexpress', AKJ: 'akasa', SEJ: 'spicejet' };
  const SHEETS = { indigo: 'a320_indigo', airindia: 'a320_airindia', aixexpress: 'a320_aixexpress', akasa: 'a320_akasa', spicejet: 'b738_spicejet' };
  const SPAN = { a320: 35.8, a321: 35.8, b738: 35.9, widebody: 62, atr72: 27, heli: 11 };
  const GEAR = { a320: 'gear_a320', a321: 'gear_a320', b738: 'gear_a320', widebody: 'gear_widebody', atr72: 'gear_atr72' };
  function modelOf(p) {
    const [k, span] = kindOf(p), t = p.type || '';
    if (k === 'heli') return ['heli', 1];
    if (k === 'prop') return ['atr72', 1];
    if (span >= 1.5) return ['widebody', 1];
    if (span < 0.8) return ['a320', span / 0.97];                // business jets: a small airliner shape
    return [/^A21|^A321/.test(t) ? 'a321' : /^B3[789]|^B73|^B3[89]M/.test(t) ? 'b738' : 'a320', 1];
  }
  function variantOf(p, model, scale) {
    const air = AIRLINE[(p.cs || '').slice(0, 3)];
    if (!air || scale !== 1 || !['a320', 'a321', 'b738', 'widebody'].includes(model)) return `air:${model}:plain`;
    const sheet = air === 'indigo' && model === 'a321' ? 'a321_indigo' : SHEETS[air];
    return `air:${model}_t:${sheet}`;
  }
  function defineAircraft() {
    for (const m of ['a320', 'widebody', 'atr72', 'heli', 'rotor', 'gear_a320', 'gear_widebody', 'gear_atr72']) V.define(`air:${m}:plain`, m);
    for (const m of ['a320', 'a321', 'b738']) V.define(`air:${m}:plain`, 'a320');
    for (const m of ['a320', 'a321', 'b738', 'widebody']) for (const sh of [...Object.values(SHEETS), 'a321_indigo'])
      V.define(`air:${m}_t:${sh}`, `${m}_t`, { sideL: { map: `assets/vehicles/${sh}_s.jpg` }, sideR: { map: `assets/vehicles/${sh}_s.jpg` }, top: { map: `assets/vehicles/${sh}_t.jpg` } });
  }
  // How it carries itself: banks into turns, holds its nose up on approach, flares, rotates on take-off and folds its
  // wheels away. Each eases towards where it should be, so nothing snaps when a new report arrives.
  function attitude(p, s, T, y) {
    const ground = s.alt === -1, W = p.att || (p.att = { t: 0, pitch: 0, roll: 0, gear: ground || y < 600 ? 1 : 0 }), v = (s.gs || 0) * 0.5144;
    const dt = Math.min(1, Math.max(0, T - W.t)); W.t = T;
    let pitch = 0, roll = 0;
    if (!ground) {
      const turn = wrap(at(p, T + 1.5).trk - at(p, T - 1.5).trk) / 3 * Math.PI / 180;
      roll = Math.max(-0.45, Math.min(0.45, Math.atan(v * turn / 9.81)));
      pitch = v ? Math.atan2((s.vr || 0) * 0.00508, v) + (y < 600 && (s.vr || 0) < 0 ? 0.09 : 0.05) : 0;
      if (y < 24 && (s.vr || 0) < 0) pitch = 0.09;                                          // flare
    } else if (p.est && p.est.kind === 'dep' && s.gs > 135) pitch = 0.1;                  // rotation
    const ease = (a, b, sec) => a + (b - a) * (1 - Math.exp(-dt / sec));
    W.pitch = ease(W.pitch, Math.max(-0.2, Math.min(0.28, pitch)), 1.1);
    W.roll = ease(W.roll, roll, 1.4);
    W.gear = Math.max(0, Math.min(1, W.gear + (ground || (y < 600 && (s.vr || 0) < 200) || y < 45 ? dt : -dt) / 5));
    return W;
  }
  function items3d(z) {
    const T = Date.now() / 1000 - LAG, mpp = 78271.517 * Math.cos(19.05 * Math.PI / 180) / Math.pow(2, z);
    const floorPx = z <= 14 ? 36 : z >= 17 ? 0 : z <= 16 ? 36 - (z - 14) * 5 : 26 * (17 - z);
    const out = [], spin = performance.now() / 1000 * 9;
    if (!MTL.isLive()) return out;                           // real aircraft: only at the real time
    for (const p of planes.values()) {
      const s = at(p, T), [model, sb] = modelOf(p), ground = s.alt === -1;
      const k = sb * Math.max(1, floorPx * mpp / (SPAN[model] * sb));
      const y = altM(s), W = attitude(p, s, T, y);
      const it = { v: variantOf(p, model, sb), lon: s.lon, lat: s.lat, y, abs: !ground, yaw: Math.PI / 2 - (s.trk || 0) * Math.PI / 180,
        pitch: W.pitch, roll: W.roll, sx: k, sy: k, sz: k, sh: ground ? 0.3 : y < 300 ? 0.2 : 0.1, drop: !ground, ref: p.hex, hh: 3 };
      out.push(it); p.it = it; p.itT = T;
      if (GEAR[model] && W.gear > 0.02) out.push({ ...it, v: `air:${GEAR[model]}:plain`, y: y + (1 - W.gear) * 2.4 * k, sy: k * W.gear, sh: 0, drop: false, ref: null });
      if (model === 'heli') out.push({ ...it, v: 'air:rotor:plain', y: y + 2.75 * k, yaw: spin, pitch: 0, sh: 0, drop: false, ref: null });
    }
    return out;
  }

  // Runway threshold markings: piano keys from 6 m inside each threshold, aiming-point blocks at 400 m.
  function runwayMarks(widthOf) {
    const F = [], quad = (d, a0, a1, c0, c1) => {          // a: metres along from threshold, c: metres across from the centreline
      const px = -d.uy, py = d.ux, pt = (a, c) => [d.thr[0] + (d.ux * a + px * c) / KX, d.thr[1] + (d.uy * a + py * c) / KY];
      F.push({ type: 'Feature', properties: {}, geometry: { type: 'Polygon', coordinates: [[pt(a0, c0), pt(a1, c0), pt(a1, c1), pt(a0, c1), pt(a0, c0)]] } });
    };
    for (const d of DIRS) {
      const w = widthOf(d), n = w >= 60 ? 8 : w >= 45 ? 6 : 4, edge = w / 2 - 3, step = edge / n;
      for (let i = 0; i < n; i++) for (const s of [-1, 1]) quad(d, 6, 36, s * (1.5 + i * step), s * (1.5 + i * step + step * 0.5));
      for (const s of [-1, 1]) quad(d, 400, 460, s * (w * 0.15), s * (w * 0.15 + 9));
    }
    return { type: 'FeatureCollection', features: F };
  }

  // Airports from OSM (data/airports.json, scripts/build_airports.py): grass, aprons, taxiways with their letters,
  // stands, jet bridges and 3D terminals, hangars and buildings. The base map's own runway and taxiway lines are hidden
  // inside both aerodromes; its buildings stay, enclosed by ours (see scripts/build_airports.py).
  async function addSurfaces(before) {
    let apt;
    try { apt = await (await fetch(MTL.asset('data/airports.json'))).json(); } catch (e) { return; }
    buildTaxi(apt); MTL.air.data = apt;
    const bounds = apt.features.filter((f) => f.properties.k === 'aerodrome').map((f) => f.geometry.coordinates);
    const outside = ['!', ['within', { type: 'MultiPolygon', coordinates: bounds }]];
    for (const id of ['aeroway-taxiway', 'aeroway-runway-casing', 'aeroway-runway']) {     // 'within' filters lines, not polygons
      if (map.getLayer(id)) map.setFilter(id, map.getFilter(id) ? ['all', map.getFilter(id), outside] : outside);
    }
    map.addSource('apt', { type: 'geojson', data: apt, tolerance: 0.2 });
    const k = (...ks) => ks.length === 1 ? ['==', ['get', 'k'], ks[0]] : ['in', ['get', 'k'], ['literal', ks]];
    // metres to pixels at this latitude, for widths drawn to scale
    // (zoom must stay the top-level input, so each stop carries its own floor and inset)
    const metres = (w, floor = 0, inset = () => 0) => ['interpolate', ['exponential', 2], ['zoom'],
      ...[10, 12, 14, 16, 18, 20, 22].flatMap((z) => [z, ['max', floor, ['-', ['*', w, 2 ** z / 148010], inset(z)]]])];
    const add = (spec) => map.addLayer({ source: 'apt', ...spec }, before);
    add({ id: 'apt-ground', type: 'fill', minzoom: 10, filter: k('aerodrome'), paint: { 'fill-color': '#e6ebdf', 'fill-opacity': 0.85 } });
    add({ id: 'apt-grass', type: 'fill', minzoom: 11, filter: k('grass'), paint: { 'fill-color': '#d2e2c0' } });
    add({ id: 'apt-water', type: 'fill', minzoom: 11, filter: k('water'), paint: { 'fill-color': '#c4d6e2' } });
    add({ id: 'apt-apron', type: 'fill', minzoom: 11, filter: k('apron'), paint: { 'fill-color': '#d3d6da', 'fill-outline-color': '#bfc3c8' } });
    add({ id: 'apt-taxi-area', type: 'fill', minzoom: 12, filter: k('taxiway_area', 'stopway_area'), paint: { 'fill-color': '#6a7077' } });
    add({ id: 'apt-taxi', type: 'line', minzoom: 11.5, filter: k('taxiway', 'stopway'), layout: { 'line-join': 'round', 'line-cap': 'round' },
      paint: { 'line-color': '#5d636b', 'line-width': metres(['coalesce', ['get', 'w'], 23], 0.8) } });
    add({ id: 'apt-service', type: 'line', minzoom: 13.5, filter: k('service_road'), layout: { 'line-join': 'round', 'line-cap': 'round' },
      paint: { 'line-color': '#aeb4bb', 'line-width': metres(8, 0.5) } });
    add({ id: 'apt-rwy-area', type: 'fill', minzoom: 11, filter: k('runway_area'), paint: { 'fill-color': '#33373d' } });
    add({ id: 'apt-rwy', type: 'line', minzoom: 10, filter: k('runway'), layout: { 'line-cap': 'butt' },
      paint: { 'line-color': '#33373d', 'line-width': metres(['get', 'w'], 1.6) } });
    add({ id: 'apt-rwy-edge', type: 'line', minzoom: 14.5, filter: k('runway'), layout: { 'line-cap': 'butt' },
      paint: { 'line-color': '#ffffff', 'line-width': ['interpolate', ['linear'], ['zoom'], 14.5, 0.4, 18, 1.2, 21, 5],
        'line-gap-width': metres(['get', 'w'], 1, (z) => (z < 16 ? 2 : z < 20 ? 4 : 16)) } });
    add({ id: 'apt-rwy-cl', type: 'line', minzoom: 13.5, filter: k('runway'), layout: { 'line-cap': 'butt' },
      paint: { 'line-color': '#ffffff', 'line-width': ['interpolate', ['linear'], ['zoom'], 13.5, 0.6, 16, 1.4, 18, 3, 21, 14], 'line-dasharray': [7, 7] } });
    const rwyW = {};
    for (const f of apt.features) if (f.properties.k === 'runway' && f.properties.ref) rwyW[f.properties.a + f.properties.ref.split('/')[0]] = f.properties.w;
    map.addSource('apt-marks', { type: 'geojson', data: runwayMarks((d) => {     // width of the runway this end belongs to
      const r = aptById[d.apt].runways.find((x) => x[0] === d.name || x[2] === d.name);
      return rwyW[d.apt + r[0]] || 45;
    }) });
    map.addLayer({ id: 'apt-rwy-marks', type: 'fill', source: 'apt-marks', minzoom: 14, paint: { 'fill-color': '#ffffff' } }, before);
    add({ id: 'apt-taxi-cl', type: 'line', minzoom: 14.5, filter: k('taxiway'), layout: { 'line-join': 'round' },
      paint: { 'line-color': '#e9b800', 'line-width': ['interpolate', ['linear'], ['zoom'], 14.5, 0.5, 18, 1.6, 21, 6] } });
    add({ id: 'apt-stands', type: 'line', minzoom: 15.5, filter: ['all', k('stand'), ['==', ['geometry-type'], 'LineString']],
      layout: { 'line-join': 'round' }, paint: { 'line-color': '#e9b800', 'line-width': ['interpolate', ['linear'], ['zoom'], 15.5, 0.5, 18, 1.2, 21, 4] } });
    add({ id: 'apt-bridges', type: 'line', minzoom: 15, maxzoom: V && !V.failed ? 15.2 : 24, filter: k('jet_bridge'), layout: { 'line-cap': 'butt' },
      paint: { 'line-color': '#8f969e', 'line-width': metres(3.5, 1) } });
    add({ id: 'apt-buildings', type: 'fill-extrusion', minzoom: 12.5, filter: k('terminal', 'hangar', 'building', 'tower', 'jet_bridge_area'),
      paint: { 'fill-extrusion-color': ['match', ['get', 'k'], 'terminal', '#f2eee6', 'hangar', '#dde2e8', 'tower', '#e9e9e9', '#e4e4e2'],
        'fill-extrusion-height': ['interpolate', ['linear'], ['zoom'], 12.5, 0, 13.5, ['coalesce', ['get', 'h'], 7]],
        'fill-extrusion-opacity': 1, 'fill-extrusion-vertical-gradient': true } });
    if (!map.hasImage('apt-sign')) map.addImage('apt-sign', signImage(), { pixelRatio: 2, stretchX: [[8, 32]], stretchY: [[8, 28]], content: [6, 6, 34, 30] });
    map.addLayer({ id: 'apt-taxi-signs', type: 'symbol', source: 'apt', minzoom: 14.6, filter: ['all', k('taxiway'), ['has', 'ref']],
      layout: { 'symbol-placement': 'line-center', 'text-field': ['get', 'ref'], 'text-font': ['Noto Sans Bold'], 'text-size': 11,
        'text-rotation-alignment': 'viewport', 'icon-image': 'apt-sign', 'icon-text-fit': 'both', 'icon-text-fit-padding': [1, 4, 1, 4] },
      paint: { 'text-color': '#f5c400' } });
    map.addLayer({ id: 'apt-stand-refs', type: 'symbol', source: 'apt', minzoom: 17, filter: ['all', k('stand'), ['has', 'ref']],
      layout: { 'symbol-placement': 'line-center', 'text-field': ['get', 'ref'], 'text-font': ['Noto Sans Regular'], 'text-size': 10 },
      paint: { 'text-color': '#7a5d00', 'text-halo-color': '#ffffff', 'text-halo-width': 1 } });
    map.addLayer({ id: 'apt-gates', type: 'symbol', source: 'apt', minzoom: 16.8, filter: k('gate'),
      layout: { 'text-field': ['get', 'ref'], 'text-font': ['Noto Sans Regular'], 'text-size': 10.5 },
      paint: { 'text-color': '#4b5159', 'text-halo-color': '#ffffff', 'text-halo-width': 1 } });
    map.addLayer({ id: 'apt-names', type: 'symbol', source: 'apt', minzoom: 13.5, filter: ['all', k('terminal', 'tower'), ['has', 'name']],
      layout: { 'text-field': ['get', 'name'], 'text-font': ['Noto Sans Bold'], 'text-size': ['interpolate', ['linear'], ['zoom'], 13.5, 11, 17, 14] },
      paint: { 'text-color': '#2b2f35', 'text-halo-color': '#ffffff', 'text-halo-width': 1.4 } });
    map.addSource('apt-rwy-nums', { type: 'geojson', data: runwayNumbers() });
    map.addLayer({ id: 'apt-rwy-nums', type: 'symbol', source: 'apt-rwy-nums', minzoom: 13.2,
      layout: { 'text-field': ['get', 't'], 'text-font': ['Noto Sans Bold'], 'text-rotate': ['get', 'rot'],
        'text-rotation-alignment': 'map', 'text-pitch-alignment': 'map', 'text-allow-overlap': true, 'text-ignore-placement': true,
        'text-size': ['interpolate', ['exponential', 2], ['zoom'], 13.2, 9, 16, 26, 18, 90] },
      paint: { 'text-color': '#ffffff' } });
  }

  function init(m) {
    map = m;
    addSurfaces('track-casing');
    for (const k of ['jet', 'prop', 'heli']) {
      map.addImage(`ac-${k}`, planeImage(k, false), { pixelRatio: 2 });
      map.addImage(`acs-${k}`, planeImage(k, true), { pixelRatio: 2 });
    }
    const empty = { type: 'FeatureCollection', features: [] };
    map.addSource('air', { type: 'geojson', data: empty, buffer: 64 });
    map.addSource('air-shadow', { type: 'geojson', data: empty, buffer: 64 });
    // zoomed out every aircraft keeps a readable size; from zoom 17 it is drawn at its real wingspan
    const floor = ['max', ['get', 's'], 0.8];
    const size = ['interpolate', ['exponential', 2], ['zoom'], 9, ['*', 0.5, ['^', floor, 0.35]], 14, ['*', 0.8, ['^', floor, 0.5]],
      17, ['*', 1.52, ['max', ['get', 's'], 0.6]], 21, ['*', 24.3, ['get', 's']]];
    const icon = (img) => ({ 'icon-image': img, 'icon-size': size, 'icon-rotate': ['get', 'r'], 'icon-rotation-alignment': 'map',
      'icon-pitch-alignment': 'map', 'icon-allow-overlap': true, 'icon-ignore-placement': true, 'symbol-z-order': 'source' });
    if (V) defineAircraft();
    const flatMax = V && !V.failed ? Z3D : 24;                    // flat icons only while zoomed out
    map.addLayer({ id: 'air-shadow', type: 'symbol', source: 'air-shadow', maxzoom: flatMax, layout: icon(['concat', 'acs-', ['get', 'k']]) });
    map.addLayer({ id: 'air-sel', type: 'circle', source: 'air', filter: ['==', ['get', 'sel'], 1],
      paint: { 'circle-radius': ['interpolate', ['linear'], ['zoom'], 9, 13, 17, 40], 'circle-color': 'rgba(0,0,0,0)',
        'circle-stroke-color': '#16191d', 'circle-stroke-width': 2, 'circle-pitch-alignment': 'map' } });
    map.addLayer({ id: 'air-planes', type: 'symbol', source: 'air', maxzoom: flatMax, layout: icon(['concat', 'ac-', ['get', 'k']]) });
    map.addLayer({ id: 'air-labels', type: 'symbol', source: 'air', minzoom: 10.5,
      filter: ['any', ['==', ['get', 'high'], 0], ['>=', ['zoom'], 12.5]],
      layout: { 'text-field': ['get', 'label'], 'text-font': ['Noto Sans Bold'], 'text-size': 11, 'text-anchor': 'top',
        'text-offset': [0, 1.3], 'text-optional': true },
      paint: { 'text-color': '#16191d', 'text-halo-color': '#ffffff', 'text-halo-width': 1.5 } });
    addPanel();
    $('p-follow').addEventListener('click', (e) => {
      const btn = e.currentTarget;
      if (MTL.following()) { MTL.stopFollow(true); return; }
      MTL.startFollowExt((ahead = 0) => {
        const p = sel && planes.get(sel); if (!p) return null;
        const now = Date.now() / 1000 - LAG, s = at(p, !ahead && p.itT > now - 0.5 ? p.itT : now + ahead), h = altM(s);   // itT: the moment its model was drawn for
        return { center: [s.lon, s.lat], trackBearing: s.trk || 0, zoom: 18 - 2.5 * Math.min(1, h / 900), h };   // closer as it comes down
      }, btn);
    });
    loadRoutes().then(poll); pollMetar();
    timer = setInterval(poll, POLL);
    setInterval(pollMetar, 10 * 60e3);
    document.addEventListener('visibilitychange', () => { if (!document.hidden) poll(); });
  }

  function draw(z) {
    if (!map) return;
    const now = performance.now();
    // following: the models move with the camera, every frame; labels, which MapLibre places later, less often
    const chased = sel && MTL.following() && V && V.ready && z >= Z3D;
    if (chased) V.put('air', items3d(z));
    if (now - lastDraw < (chased ? 120 : z >= 12 ? 50 : 400)) return;
    lastDraw = now;
    const { planes: pf, shadows } = features();
    if (chased) pf.features = pf.features.filter((f) => f.properties.hex !== sel);   // its label and ring would trail behind it
    // in 3D a flying aircraft sits at its altitude: put its label and selection ring where it appears on screen,
    // and drop them when it is above the camera (out of view)
    if (V && V.ready && z >= Z3D) pf.features = pf.features.filter((f) => {
      if (!f.properties.y) return true;
      const q = V.project(f.geometry.coordinates[0], f.geometry.coordinates[1], f.properties.y - V.centre());
      if (!q) return false;
      const g = map.unproject([q.x, q.y]); f.geometry.coordinates = [g.lng, g.lat]; return true;
    });
    map.getSource('air').setData(pf);
    if (!V || V.failed || z < Z3D) map.getSource('air-shadow').setData(shadows);
    if (V && !chased) V.put('air', V.ready && z >= Z3D ? items3d(z) : []);
  }

  /* ---------- panel ---------- */
  const PLANE_SVG = '<svg class="ico" width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M17.8 19.2 16 11l3.5-3.5C21 6 21.5 4 21 3c-1-.5-3 0-4.5 1.5L13 8 4.8 6.2c-.5-.1-.9.1-1.1.5l-.3.3c-.2.5-.1 1 .3 1.3L9 12l-2 3H4l-1 1 3 2 2 3 1-1v-3l3-2 3.5 5.3c.3.4.8.5 1.3.3l.5-.2c.4-.3.6-.7.5-1.2z"/></svg>';
  function addPanel() {
    const li = document.createElement('li');
    li.className = 'group';
    const open = !MTL.isPhone();
    li.innerHTML = `<button type="button" class="group-toggle" aria-expanded="${open}"><span class="label">Airports</span><span class="gcount" data-gcount="air"></span>
      <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="m6 9 6 6 6-6"/></svg></button>
      <ul${open ? '' : ' hidden'}>${AIRPORTS.map((A) => `<li><button type="button" class="line apt" data-apt="${A.id}">
        ${PLANE_SVG}<span class="lname">${A.short} <span class="muted">${A.id}</span></span><span class="count" data-acount="${A.id}"></span></button></li>`).join('')}</ul>`;
    $('lines').prepend(li);
    li.addEventListener('click', (e) => { const b = e.target.closest('button[data-apt]'); if (b) selectAirport(b.dataset.apt, true); });
    $('a-list').addEventListener('click', (e) => { const b = e.target.closest('button[data-hex]'); if (b) selectPlane(b.dataset.hex, true); });
  }

  function counts(id) {
    let moving = 0, parked = 0;
    const T = Date.now() / 1000 - LAG;
    for (const p of planes.values()) {
      if (p.apt !== id) continue;
      const s = at(p, T);
      if (s.alt === -1 && (s.gs || 0) <= 3) parked++; else moving++;
    }
    return { moving, parked };
  }
  function runwayText(A) {
    const s = seen[A.id] || {}, now = Date.now() / 1000, fresh = (x) => x && now - x.t < 40 * 60;
    const land = fresh(s.land) ? s.land : null, dep = fresh(s.dep) ? s.dep : null;
    if (land && dep && land.name === dep.name) return `Landing and taking off on ${land.name} (last seen ${hhmmT(Math.max(land.t, dep.t))})`;
    const bits = [];
    if (land) bits.push(`Landing on ${land.name} (last seen ${hhmmT(land.t)})`);
    if (dep) bits.push(`taking off on ${dep.name} (last seen ${hhmmT(dep.t)})`);
    if (bits.length) return bits.join(', ').replace(/^t/, 'T');
    const e = [...planes.values()].find((p) => p.apt === A.id && p.est);
    if (e) return `${e.est.kind === 'dep' ? 'Taking off' : 'Landing'} on ${e.est.rwy} (estimated, not heard directly)`;
    const m = metar[A.icao];
    if (m && m.wspd >= 10 && typeof m.wdir === 'number') {        // light winds: airports keep their usual runway, so say nothing
      const best = DIRS.filter((d) => d.apt === A.id).sort((a, b) => Math.cos((b.hdg - m.wdir) * Math.PI / 180) - Math.cos((a.hdg - m.wdir) * Math.PI / 180))[0];
      return `No landing seen yet; the wind favours runway ${best.name}`;
    }
    return 'No landing or take-off seen yet';
  }
  const WX = { FU: 'smoke', HZ: 'haze', BR: 'mist', FG: 'fog', RA: 'rain', DZ: 'drizzle', TS: 'thunderstorm', SH: 'showers', DU: 'dust', SA: 'sand' };
  const COMPASS = ['north', 'north-east', 'east', 'south-east', 'south', 'south-west', 'west', 'north-west'];
  function weatherText(m) {
    if (!m) return '';
    const bits = [`${Math.round(m.temp)}°`];
    for (const code of (m.wx || '').split(' ').filter(Boolean)) {
      const k = code.replace(/^[-+]/, '').replace('VC', ''), words = (k.match(/.{2}/g) || []).map((x) => WX[x]).filter(Boolean);
      if (words.length) bits.push((code[0] === '-' ? 'light ' : code[0] === '+' ? 'heavy ' : '') + words.join(' '));
    }
    if (!m.wspd) bits.push('calm');
    else bits.push(`${m.wspd < 11 ? 'light' : m.wspd < 21 ? 'moderate' : 'strong'} wind from the ${typeof m.wdir === 'number' ? COMPASS[Math.round(m.wdir / 45) % 8] : 'changing directions'}`);
    if (m.visib != null && m.visib < 6) bits.push(`${(m.visib * 1.609).toFixed(1)} km visibility`);
    return `${bits.join(', ')}. Weather report from ${hhmmT(m.t)}.`;
  }

  function planeRow(p, s) {
    const r = routeFits(p) ? p.route : null;
    const where = r ? (r.d === p.apt ? `from ${r.on || r.o}` : r.o === p.apt ? `to ${r.dn || r.d}` : `${r.o} → ${r.d}`) : 'Route not known';
    return `<li><button type="button" data-hex="${esc(p.hex)}"><span class="num">${esc(p.cs || p.reg || p.hex.toUpperCase())}</span>
      <span><span class="nm">${esc(where)}</span><span class="sub">${esc([r && r.al, statusOf(p, s)].filter(Boolean).join(' · '))}</span></span>
      <span class="pf">${s.alt === -1 ? '' : esc(altText(s.alt))}</span></button></li>`;
  }
  let aptDrawn = 0;
  function renderAirport() {
    aptDrawn = Date.now();
    const A = selApt, T = Date.now() / 1000 - LAG, c = counts(A.id);
    $('a-status').textContent = feedOk == null ? 'Connecting to aircraft receivers…'
      : `${runwayText(A)}. ${c.moving} aircraft moving, ${c.parked} parked.`;
    $('a-wx').textContent = weatherText(metar[A.icao]);
    const groups = { arr: [], dep: [], gnd: [] };
    for (const p of planes.values()) {
      if (p.apt !== A.id) continue;
      const s = at(p, T), r = routeFits(p) ? p.route : null;
      const g = p.est ? p.est.kind : r ? (r.d === A.id ? 'arr' : 'dep') : s.alt === -1 ? 'gnd' : (s.vr || 0) < 0 ? 'arr' : 'dep';
      groups[g].push({ p, s });
    }
    const order = (x) => (x.s.alt === -1 ? 1e6 : x.s.alt || 0);
    const html = [['arr', 'Arriving and landed'], ['dep', 'Departing and taking off'], ['gnd', 'On the ground, route not known']].map(([k, title]) =>
      groups[k].length ? `<h3 class="label board-title">${title}</h3><ul class="fl-list">${groups[k].sort((a, b) => order(a) - order(b)).map((x) => planeRow(x.p, x.s)).join('')}</ul>` : '').join('');
    const src = Object.entries(status).map(([k, v]) => `${k}: ${typeof v === 'number' ? v + ' heard' : 'not answering'}`).join(', ');
    $('a-list').innerHTML = feedOk == null ? '' : html || `<p class="muted small">${feedOk === false ? 'Flight data is not reachable right now.' : `No aircraft heard near this airport right now.${A.id === 'NMI' ? ' Free receivers seldom hear aircraft flying low over Navi Mumbai, so flights are still landing and taking off here unseen.' : ''}`}</p>`;
    $('a-src').textContent = `Sources this minute: ${src || '…'}. ≈ marks estimated positions. Stand assignments are estimates. Aircraft appear about 45 seconds behind real time; a take-off can appear minutes late, as its pushback and taxi are estimated once it is heard climbing.`;
  }
  function selectAirport(id, fly) {
    MTL.overview();                                   // clears any train, station or bus selection
    const A = aptById[id];
    selApt = A; sel = null;
    $('a-title').textContent = A.short + ' airport';
    $('a-codes').textContent = `${A.name} · ${A.id} / ${A.icao}`;
    renderAirport();
    MTL.show('airport'); MTL.setSheet(true);
    if (fly) {
      // Frame both runway ends in the map area left visible by the panel and controls.
      const bounds = new maplibregl.LngLatBounds();
      for (const [, start, , end] of A.runways) bounds.extend(start).extend(end);
      bounds.extend(A.center);
      const left = MTL.isPhone() ? 24 : $('panel').getBoundingClientRect().right + 32;
      const view = map.cameraForBounds(bounds, { padding: { left, right: 64, top: 80, bottom: 80 }, maxZoom: 14.7 });
      if (view) {
        const opts = { ...view, pitch: 38, bearing: 0 };
        MTL.reduceMotion ? map.jumpTo(opts) : map.easeTo({ ...opts, duration: 1100 });
      }
    }
  }

  function renderPlane() {
    const p = planes.get(sel);
    if (!p) { $('p-status').textContent = 'No longer heard. It may have left the area or turned off its transponder.'; return; }
    const s = at(p, Date.now() / 1000 - LAG), r = p.route, fits = routeFits(p);
    $('p-title').textContent = p.cs || p.reg || p.hex.toUpperCase();
    $('p-meta').textContent = [r && r.al, r && r.no && r.no !== p.cs ? r.no : '', p.type].filter(Boolean).join(' · ');
    $('p-route').textContent = r && fits ? `${r.on || r.o} (${r.o}) → ${r.dn || r.d} (${r.d})` : r ? `Listed route ${r.o} → ${r.d} does not match what we see, so it may be out of date.` : p.route === null ? 'Route not known.' : (/^[A-Z]{3}\d/.test(p.cs) ? 'Looking up the route…' : 'Route not known.');
    const bits = [statusOf(p, s), altText(s.alt)];
    if (s.gs != null && s.gs > 3) bits.push(`${fmt(s.gs)} knots`);
    if (s.alt !== -1 && Math.abs(s.vr || 0) > 200) bits.push(`${s.vr > 0 ? 'climbing' : 'descending'} ${fmt(Math.abs(s.vr))} ft/min`);
    $('p-status').textContent = bits.join(' · ') + '.';
    const lastT = p.heard, ago = Math.max(0, Math.round(Date.now() / 1000 - lastT));
    $('p-facts').innerHTML = [['Registration', p.reg], ['Type', p.type], ['Transponder', p.hex.toUpperCase()],
      ['Last heard', ago < 90 ? `${ago} s ago` : `${Math.round(ago / 60)} min ago`],
      ['Position', s.est ? (p.est ? 'Estimated runway and ground movement' + (p.est.S != null ? `, drawn ${Math.max(1, Math.round((Date.now() / 1000 - LAG - tw(p, Date.now() / 1000 - LAG)) / 60))} min late` : '') : s.alt === -1 ? 'Estimated along mapped taxiways' : 'Projected from last report') : 'Based on receiver reports']].filter(([, v]) => v)
      .map(([k, v]) => `<dt>${k}</dt><dd>${esc(v)}</dd>`).join('');
  }
  function selectPlane(hex, fly) {
    MTL.overview();                                   // clears any train, station or bus selection
    sel = hex; selApt = null;
    const p = planes.get(hex);
    if (p && p.cs) lookupRoute(p);
    renderPlane();
    MTL.show('aircraft'); MTL.setSheet(true);
    if (fly && p) { const s = at(p, Date.now() / 1000 - LAG); MTL.moveTo([s.lon, s.lat], Math.max(map.getZoom(), 14.5)); }
    lastDraw = 0;
  }

  // for airside.js: vehicles, bridges and lights round the aircraft
  MTL.air = { planes, at, tw, taxi, metar, DIRS, AIRPORTS, KX, KY, WB, EST_PARK, now: () => Date.now() / 1000 - LAG, modelOf, altM, ringDist, distM, brg, wrap, spanOf: (p) => SPAN[modelOf(p)[0]] * modelOf(p)[1] };

  const layer = {
    id: 'air', init, draw,
    tick() {
      for (const A of AIRPORTS) { const el = document.querySelector(`[data-acount="${A.id}"]`); if (el) el.textContent = counts(A.id).moving; }
      const g = document.querySelector('[data-gcount="air"]'); if (g) g.textContent = planes.size;
      if (sel) renderPlane();
      if (selApt && Date.now() - aptDrawn > 5000) renderAirport();
    },
    summary: () => (planes.size && MTL.isLive() ? `${planes.size} aircraft` : ''),
    search: (q) => AIRPORTS.filter((A) => `${A.short} airport ${A.name} ${A.id} ${A.icao}`.toLowerCase().includes(q))
      .map((A) => ({ name: `${A.short} airport`, sub: `Airport · ${A.id}`, go: () => selectAirport(A.id, true) })),
    pick(pt) {
      if (!map || !map.getLayer('air-planes')) return null;
      if (V && V.ready && map.getZoom() >= Z3D) { const it = V.pick(pt, 'air', 26); return it ? { hex: it.ref, at: [it.lon, it.lat] } : null; }
      const fs = map.queryRenderedFeatures([[pt.x - 12, pt.y - 12], [pt.x + 12, pt.y + 12]], { layers: ['air-planes'] });
      return fs.length ? { hex: fs[0].properties.hex, at: fs[0].geometry.coordinates } : null;
    },
    label: (hit) => { const p = planes.get(hit.hex); return p ? `${p.cs || p.reg || p.hex.toUpperCase()} · ${statusOf(p, at(p, Date.now() / 1000 - LAG))}` : ''; },
    select: (hit, fly) => selectPlane(hit.hex, fly),
    selected: (hit) => hit.hex === sel,
    clear() { sel = null; selApt = null; lastDraw = 0; },
  };
  MTL.layers.push(layer);
  if (new URLSearchParams(location.search).has('debug')) window.__air = { planes, seen, metar, at, features, poll, selectPlane, ingest, estimate, taxi, DIRS, state: () => ({ status, feedOk }) };
})();
