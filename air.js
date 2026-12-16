/* Aircraft at Mumbai (BOM) and Navi Mumbai (NMI) airports, live from open ADS-B networks through the relay in proxy/.
   Positions are drawn LAG seconds behind, moving only between places an aircraft was heard. Registers with app.js via window.MTL. */
(() => {
  'use strict';
  const MTL = window.MTL = window.MTL || { layers: [] };
  const API = new URLSearchParams(location.search).get('airapi') || 'https://mumbai-trains-live-api.vercel.app/api';
  const LAG = 45, POLL = 30000, KEEP_AIR = 150, KEEP_GROUND = 20 * 60, MAX_DR = 60;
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
    if (!p) planes.set(hex, p = { hex, cs: '', reg: '', type: '', cat: '', fixes: [] });
    if (cs) p.cs = cs; if (reg) p.reg = reg; if (type) p.type = type; if (cat) p.cat = cat;
    const last = p.fixes[p.fixes.length - 1];
    if (last && t <= last[0]) return;
    const f = [t, lon, lat, alt, gs, trk ?? (last ? last[5] : null), vr];
    p.fixes.push(f);
    if (p.fixes.length > 8) p.fixes.shift();
    runwayCheck(p, f);
  }
  async function poll() {
    if (document.hidden) return;
    try {
      const r = await fetch(`${API}/air`);
      if (!r.ok) throw new Error(r.status);
      const j = await r.json();
      status = j.status || {}; feedOk = true;
      for (const row of j.ac) ingest(row);
    } catch (e) { feedOk = false; }
    const now = Date.now() / 1000;
    for (const [hex, p] of planes) {
      const f = p.fixes[p.fixes.length - 1];
      if (now - f[0] > (f[3] === -1 ? KEEP_GROUND : KEEP_AIR)) planes.delete(hex);
      else {
        p.apt = assoc(f);
        // in the air, a known route to or from one of the two airports decides which one it belongs to
        const r = p.route, mine = r && [r.d, r.o].find((x) => aptById[x]);
        if (p.apt && f[3] !== -1 && mine) p.apt = mine;
      }
    }
    for (const p of planes.values()) if (p.apt && p.cs) lookupRoute(p);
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
      p.rwy = { kind, name: d.name, t };
    }
  }

  // routes by callsign from adsbdb.com (allows browser calls); cached in this browser for 12 hours
  const routeQueue = [], routeBusy = { on: false };
  function lookupRoute(p) {
    if (p.route !== undefined || !/^[A-Z]{3}\d/.test(p.cs)) return;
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

  /* ---------- where is it now ---------- */
  function at(p, T) {
    const f = p.fixes, last = f[f.length - 1];
    const pack = (x, lon, lat, alt, trk) => ({ lon, lat, alt, trk: trk ?? x[5] ?? 0, gs: x[4], vr: x[6] });
    if (T <= f[0][0]) return pack(f[0], f[0][1], f[0][2], f[0][3]);
    let i = f.length - 1;
    while (i > 0 && f[i][0] > T) i--;
    const a = f[i];
    if (i < f.length - 1) {
      const b = f[i + 1], k = (T - a[0]) / (b[0] - a[0]);
      const dx = (b[1] - a[1]) * KX, dy = (b[2] - a[2]) * KY;
      const trk = Math.hypot(dx, dy) > 25 ? deg(Math.atan2(dx, dy)) : b[5];
      const alt = a[3] === -1 || b[3] === -1 ? (k < 0.5 ? a[3] : b[3]) : a[3] + (b[3] - a[3]) * k;
      return pack(b, a[1] + (b[1] - a[1]) * k, a[2] + (b[2] - a[2]) * k, alt, trk);
    }
    // past the last heard position: carry on along its track for up to a minute, unless it stood still
    const moving = last[3] !== -1 || (last[4] || 0) > 3;
    if (!moving || last[4] == null || last[5] == null) return pack(last, last[1], last[2], last[3]);
    const dt = Math.min(T - last[0], MAX_DR), m = last[4] * 0.514444 * dt, r = last[5] * Math.PI / 180;
    const alt = last[3] === -1 ? -1 : last[3] + (last[6] || 0) * dt / 60;
    return pack(last, last[1] + m * Math.sin(r) / KX, last[2] + m * Math.cos(r) / KY, alt);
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
  const altM = (s) => (s.alt === -1 ? 0 : Math.max(0, (s.alt || 0) * 0.3048 - 14));
  function features() {
    const T = Date.now() / 1000 - LAG, planesF = [], shadows = [];
    const list = [...planes.values()].map((p) => ({ p, s: at(p, T) })).sort((a, b) => (a.s.alt ?? 0) - (b.s.alt ?? 0));
    for (const { p, s } of list) {
      const [k, span] = kindOf(p), ground = s.alt === -1;
      const props = { hex: p.hex, k, s: span, r: s.trk || 0, sel: p.hex === sel ? 1 : 0, y: altM(s),
        label: `${p.cs || p.reg || p.hex.toUpperCase()}\n${ground ? '' : altText(s.alt)}`.trim(), high: !ground && (s.alt || 0) > 10000 ? 1 : 0 };
      planesF.push({ type: 'Feature', properties: props, geometry: { type: 'Point', coordinates: [s.lon, s.lat] } });
      const off = ground ? 2 : Math.min(Math.max(0, s.alt || 0), 12000) * 0.035;   // shadow falls south-east, further the higher it flies
      shadows.push({ type: 'Feature', properties: props, geometry: { type: 'Point', coordinates: [s.lon + off * 0.7 / KX, s.lat - off * 0.7 / KY] } });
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
  function items3d(z) {
    const T = Date.now() / 1000 - LAG, mpp = 78271.517 * Math.cos(19.05 * Math.PI / 180) / Math.pow(2, z);
    const floorPx = z <= 14 ? 36 : z >= 17 ? 0 : z <= 16 ? 36 - (z - 14) * 5 : 26 * (17 - z);
    const out = [], spin = performance.now() / 1000 * 9;
    for (const p of planes.values()) {
      const s = at(p, T), [model, sb] = modelOf(p), ground = s.alt === -1;
      const k = sb * Math.max(1, floorPx * mpp / (SPAN[model] * sb));
      const y = altM(s);
      const climb = ground || !s.gs ? 0 : Math.atan2((s.vr || 0) * 0.00508, s.gs * 0.5144) + 0.05;
      const it = { v: variantOf(p, model, sb), lon: s.lon, lat: s.lat, y, abs: !ground, yaw: Math.PI / 2 - (s.trk || 0) * Math.PI / 180,
        pitch: Math.max(-0.3, Math.min(0.3, climb)), sx: k, sy: k, sz: k, sh: ground ? 0.3 : y < 300 ? 0.2 : 0.1, drop: !ground, ref: p.hex, hh: 3 };
      out.push(it);
      if (GEAR[model] && (ground || y < 600)) out.push({ ...it, v: `air:${GEAR[model]}:plain`, sh: 0, drop: false, ref: null });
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
    add({ id: 'apt-bridges', type: 'line', minzoom: 15, filter: k('jet_bridge'), layout: { 'line-cap': 'butt' },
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
      MTL.startFollowExt(() => {
        const p = sel && planes.get(sel); if (!p) return null;
        const s = at(p, Date.now() / 1000 - LAG);
        return { center: [s.lon, s.lat], trackBearing: s.trk || 0, zoom: s.alt === -1 ? 18 : 15.5, h: altM(s) };
      }, btn);
    });
    poll(); pollMetar();
    timer = setInterval(poll, POLL);
    setInterval(pollMetar, 10 * 60e3);
    document.addEventListener('visibilitychange', () => { if (!document.hidden) poll(); });
  }

  function draw(z) {
    if (!map) return;
    const now = performance.now();
    if (now - lastDraw < (z >= 12 ? 0 : 400)) return;
    lastDraw = now;
    const { planes: pf, shadows } = features();
    // in 3D a flying aircraft sits at its altitude: put its label and selection ring where it appears on screen,
    // and drop them when it is above the camera (out of view)
    if (V && V.ready && z >= Z3D) pf.features = pf.features.filter((f) => {
      if (!f.properties.y) return true;
      const q = V.project(f.geometry.coordinates[0], f.geometry.coordinates[1], f.properties.y - V.centre());
      if (!q) return false;
      const g = map.unproject([q.x, q.y]); f.geometry.coordinates = [g.lng, g.lat]; return true;
    });
    map.getSource('air').setData(pf);
    map.getSource('air-shadow').setData(shadows);
    if (V) V.put('air', V.ready && z >= Z3D ? items3d(z) : []);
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
    $('a-status').textContent = `${runwayText(A)}. ${c.moving} aircraft moving, ${c.parked} parked.`;
    $('a-wx').textContent = weatherText(metar[A.icao]);
    const groups = { arr: [], dep: [], gnd: [] };
    for (const p of planes.values()) {
      if (p.apt !== A.id) continue;
      const s = at(p, T), r = routeFits(p) ? p.route : null;
      const g = r ? (r.d === A.id ? 'arr' : 'dep') : s.alt === -1 ? 'gnd' : (s.vr || 0) < 0 ? 'arr' : 'dep';
      groups[g].push({ p, s });
    }
    const order = (x) => (x.s.alt === -1 ? 1e6 : x.s.alt || 0);
    const html = [['arr', 'Arriving and landed'], ['dep', 'Departing and taking off'], ['gnd', 'On the ground, route not known']].map(([k, title]) =>
      groups[k].length ? `<h3 class="label board-title">${title}</h3><ul class="fl-list">${groups[k].sort((a, b) => order(a) - order(b)).map((x) => planeRow(x.p, x.s)).join('')}</ul>` : '').join('');
    const src = Object.entries(status).map(([k, v]) => `${k}: ${typeof v === 'number' ? v + ' heard' : 'not answering'}`).join(', ');
    $('a-list').innerHTML = html || `<p class="muted small">${feedOk === false ? 'Flight data is not reachable right now.' : 'No aircraft heard near this airport right now.'}</p>`;
    $('a-src').textContent = `Sources this minute: ${src || '…'}. Aircraft whose transponder is off, or that no receiver hears on the ground, do not appear.`;
  }
  function selectAirport(id, fly) {
    MTL.overview();                                   // clears any train, station or bus selection
    const A = aptById[id];
    selApt = A; sel = null;
    $('a-title').textContent = A.short + ' airport';
    $('a-codes').textContent = `${A.name} · ${A.id} / ${A.icao}`;
    renderAirport();
    MTL.show('airport'); MTL.setSheet(true);
    if (fly) MTL.moveTo(A.center, 14.2, 50);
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
    const lastT = p.fixes[p.fixes.length - 1][0], ago = Math.max(0, Math.round(Date.now() / 1000 - lastT));
    $('p-facts').innerHTML = [['Registration', p.reg], ['Type', p.type], ['Transponder', p.hex.toUpperCase()],
      ['Last heard', ago < 90 ? `${ago} s ago` : `${Math.round(ago / 60)} min ago`]].filter(([, v]) => v)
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

  const layer = {
    id: 'air', init, draw,
    tick() {
      for (const A of AIRPORTS) { const el = document.querySelector(`[data-acount="${A.id}"]`); if (el) el.textContent = counts(A.id).moving; }
      const g = document.querySelector('[data-gcount="air"]'); if (g) g.textContent = planes.size;
      if (sel) renderPlane();
      if (selApt && Date.now() - aptDrawn > 5000) renderAirport();
    },
    summary: () => (planes.size ? `${planes.size} aircraft` : ''),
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
  if (new URLSearchParams(location.search).has('debug')) window.__air = { planes, seen, metar, at, features, poll, selectPlane, state: () => ({ status, feedOk }) };
})();
