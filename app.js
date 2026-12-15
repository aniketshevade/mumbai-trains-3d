/* Mumbai trains, right now — places every suburban local and metro train by its timetable at the current IST time. */
(() => {
  'use strict';

  const IST = 19800;                // UTC+5:30, no DST
  const PRE = 120, POST = 45;       // seconds a train sits at its origin before departure / at its terminus after arrival
  const DWELL = 20;                 // seconds stopped at each intermediate station
  const KX = 111320 * Math.cos(19.1 * Math.PI / 180), KY = 110540;
  const CAR_M = { rail: 20.5, metro: 22 };
  const CARS = { VD: 8, WR: 12, CR: 12, HB: 12, TH: 12, PT: 12, M1: 4, M2A: 6, M2B: 6, M3: 8, M7: 6, NM1: 3 };
  const UNDERGROUND = new Set(['M3']);
  // Rake liveries, colours from the reference sheets. The timetable does not say which rake works a service,
  // so non-AC locals get a livery picked from the train number: illustrative, not a record.
  const LIVERY = {
    siemens:    { body: '#F5F5F5', band: '#2E1437', door: '#2E1437', roof: '#C0C0C0', cab: '#F9A825' },
    bombardier: { body: '#F5F5F5', band: '#7C1D24', door: '#7C1D24', roof: '#C0C0C0', cab: '#F9A825' },
    medha:      { body: '#EBD9A6', band: '#7C1D24', door: '#7C1D24', roof: '#9AA0A6', cab: '#EBD9A6', tall: true },
    ac:         { body: '#C0C0C0', band: '#0D47A1', door: '#0D47A1', roof: '#B0B5BB', cab: '#1D2530', stripe: '#D32F2F', glass: '#1C2F4A' },
    m1:         { body: '#B0BEC5', band: '#004B87', door: '#00A3E0', roof: '#CFD6DA', cab: '#004B87' },
    beml:       { body: '#F9A825', band: '#F9A825', door: '#E08E0B', roof: '#CFD3D6', cab: '#F9A825', stripe: '#D32F2F' },
    m3:         { body: '#B0BEC5', band: '#009688', door: '#009688', roof: '#CFD6DA', cab: '#00796B' },
    nm1:        { body: '#B0BEC5', band: '#77248B', door: '#77248B', roof: '#CFD6DA', cab: '#77248B' },
  };
  // Textured 3D cars, cut from the rake asset sheets (assets/rakes, built by scripts/make_rake_textures.py)
  const RAKE_Z = 16;                                           // from this zoom the textured cars replace the simple boxes
  const CAR_DIM = { rail: [20.7, 3.66, 4.15], metro: [22, 3.2, 3.9] };   // length, width, height in metres
  let rakeCars = [];
  function rakeTypeOf(tr) {
    const id = tr[0];
    if (id === 'M1') return 'metro_l1';
    if (id === 'M3') return 'metro_l3';
    if (id === 'NM1') return 'metro_nm1';
    if (id === 'M2A' || id === 'M2B' || id === 'M7') return 'metro_beml';
    if (tr[6] & 2) return 'ac';
    if (id === 'VD') return 'medha';
    const lv = liveryOf(tr);
    if (lv === LIVERY.medha) return 'medha';
    if (lv === LIVERY.bombardier) return 'bombardier';
    return id === 'WR' ? 'siemens_wr' : 'siemens_cr';
  }
  function liveryOf(tr) {
    const id = tr[0];
    if (id === 'M1') return LIVERY.m1;
    if (id === 'M2A' || id === 'M2B' || id === 'M7') return LIVERY.beml;
    if (id === 'M3') return LIVERY.m3;
    if (id === 'NM1') return LIVERY.nm1;
    if (tr[6] & 2) return LIVERY.ac;
    const h = [...String(tr[2] || tr[5])].reduce((a, ch) => (a * 31 + ch.charCodeAt(0)) >>> 0, 7) % 10;
    if (id === 'WR') return h < 6 ? LIVERY.siemens : LIVERY.bombardier;
    return h < 5 ? LIVERY.siemens : h < 8 ? LIVERY.bombardier : LIVERY.medha;
  }
  const reduceMotion = matchMedia('(prefers-reduced-motion: reduce)').matches;
  const $ = (id) => document.getElementById(id);

  let net, tpls, trips, lineById = {}, visible = new Set(), stationTrips = [];
  let tripStart, tripEnd;           // absolute seconds (service-day clock) of first / last stop
  let svcCache = {};
  let selTrain = null, selStation = null, follow = false, lastStopIdx = -1;
  let map, hoverPopup, lastFrame = 0, ready = false;
  // extension point: air.js and bus.js register layers in window.MTL.layers (init, draw, tick, pick, label, select, clear, summary)
  const ext = window.MTL = window.MTL || { layers: [] };
  const clearExt = () => ext.layers.forEach((L) => L.clear && L.clear());

  /* ---------- time ---------- */
  const istDate = (offsetDays = 0) => new Date(Date.now() + IST * 1000 + offsetDays * 864e5);
  const nowSec = () => ((Date.now() / 1000 + IST) % 86400 + 86400) % 86400;
  const pad = (n) => String(n).padStart(2, '0');
  const hhmm = (s) => { s = ((Math.round(s) % 86400) + 86400) % 86400; return `${pad(Math.floor(s / 3600))}:${pad(Math.floor(s % 3600 / 60))}`; };
  const WEEKDAY = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];

  function services(offsetDays) {
    const d = istDate(offsetDays);
    const ymd = `${d.getUTCFullYear()}${pad(d.getUTCMonth() + 1)}${pad(d.getUTCDate())}`;
    if (svcCache[ymd]) return svcCache[ymd];
    const wd = (d.getUTCDay() + 6) % 7, set = new Set();
    net.services.forEach((sid, i) => { const c = net.calendar[sid]; if (c && c.days[wd]) set.add(i); });
    for (const [sid, date, type] of net.exceptions) {
      if (date !== ymd) continue;
      const i = net.services.indexOf(sid);
      if (type === 1) set.add(i); else set.delete(i);
    }
    return (svcCache = { [ymd]: set, ...svcCache })[ymd];
  }

  /* ---------- geometry ---------- */
  function shapePoint(sh, km) {
    const d = sh.d, c = sh.c;
    if (km <= d[0]) return c[0];
    if (km >= d[d.length - 1]) return c[c.length - 1];
    let lo = 0, hi = d.length - 1;
    while (hi - lo > 1) { const m = (lo + hi) >> 1; if (d[m] <= km) lo = m; else hi = m; }
    const f = (km - d[lo]) / (d[hi] - d[lo] || 1);
    return [c[lo][0] + (c[hi][0] - c[lo][0]) * f, c[lo][1] + (c[hi][1] - c[lo][1]) * f];
  }

  // centreline points from km a to km b (a < b), including shape vertices in between
  function shapeSlice(sh, a, b) {
    const d = sh.d, pts = [shapePoint(sh, a)];
    let lo = 0, hi = d.length - 1;                     // first vertex after a, by binary search
    while (lo < hi) { const m = (lo + hi) >> 1; if (d[m] <= a) lo = m + 1; else hi = m; }
    for (let i = lo; i < d.length && d[i] < b; i++) pts.push(sh.c[i]);
    pts.push(shapePoint(sh, b));
    return pts;
  }

  // a curved box following the track: polygon ring around the centreline, half-width hw metres
  function ribbon(pts, hw, shift = 0) {
    const m = pts.map(([lon, lat]) => [lon * KX, lat * KY]);
    const L = [], R = [];
    for (let i = 0; i < m.length; i++) {
      const p = m[Math.max(0, i - 1)], n = m[Math.min(m.length - 1, i + 1)];
      let dx = n[0] - p[0], dy = n[1] - p[1];
      const len = Math.hypot(dx, dy) || 1; dx /= len; dy /= len;
      const l = shift + hw, r = shift - hw;
      L.push([(m[i][0] - dy * l) / KX, (m[i][1] + dx * l) / KY]);
      R.push([(m[i][0] - dy * r) / KX, (m[i][1] + dx * r) / KY]);
    }
    const ring = L.concat(R.reverse()); ring.push(ring[0]);
    return ring;
  }

  /* ---------- where is a train ---------- */
  // speed profile between stations: accelerate, cruise, brake (trapezoid), as fraction of distance
  function profile(f) {
    const a = 0.22, v = 1 / (1 - a);
    if (f < a) return 0.5 * v * f * f / a;
    if (f > 1 - a) { const g = 1 - f; return 1 - 0.5 * v * g * g / a; }
    return 0.5 * v * a + v * (f - a);
  }

  // t: seconds since the trip's first departure
  function locate(tp, t) {
    const rel = tp[1], km = tp[2], n = rel.length;
    if (t <= 0) return { km: km[0], i: 0, phase: 'wait' };
    if (t >= rel[n - 1]) return { km: km[n - 1], i: n - 1, phase: 'end' };
    let i = 0; while (i < n - 2 && rel[i + 1] <= t) i++;
    const gap = rel[i + 1] - rel[i], dwell = Math.min(DWELL, gap * 0.25), arr = rel[i + 1] - dwell;
    if (t >= arr) return { km: km[i + 1], i: i + 1, phase: 'dwell' };
    const f = (t - rel[i]) / Math.max(1, arr - rel[i]);
    return { km: km[i] + (km[i + 1] - km[i]) * profile(f), i, phase: 'run' };
  }

  const carsOf = (tr) => (tr[6] & 4 ? 15 : CARS[tr[0]] || 6);
  // The timetable puts a train's head at the station point, the middle of the platform. A real rake stops with its cab
  // at the far end so it fills the platform: move the head forward by half the rake's length, never past the track's end.
  // The shift is the same everywhere along the run, so trains still move smoothly.
  function headAtPlatformEnd(tr, tp, loc) {
    const d = net.shapes[tp[3]].d, dir = tp[2][tp[2].length - 1] >= tp[2][0] ? 1 : -1;
    const half = carsOf(tr) * CAR_M[lineById[tr[0]].mode] / 2000;
    loc.km = Math.min(d[d.length - 1], Math.max(d[0], loc.km + dir * half));
    return loc;
  }

  // every train on the map now: [{key, ti, off, loc}]
  function runningTrains(t) {
    const out = [], today = services(0), yday = services(-1);
    for (const [off, svc] of [[0, today], [-86400, yday]]) {
      for (let ti = 0; ti < trips.length; ti++) {
        const tr = trips[ti];
        if (!svc.has(tr[1]) || !visible.has(tr[0])) continue;
        const s = tripStart[ti] + off, e = tripEnd[ti] + off;
        if (t < s - PRE || t > e + POST) continue;
        out.push({ key: `${ti}:${off}`, ti, off, loc: headAtPlatformEnd(tr, tpls[tr[4]], locate(tpls[tr[4]], t - s)) });
      }
    }
    return out;
  }

  /* ---------- 3D bodies ---------- */
  function trainFeatures(list, zoom, bounds) {
    const mpp = 78271.517 * Math.cos(19.1 * Math.PI / 180) / Math.pow(2, zoom);
    const feats = [], heads = [];
    headByKey.clear();
    rakeCars = [];
    const rake3d = zoom >= RAKE_Z && rakesReady;
    const sw = Math.min(2.4, Math.max(1, Math.pow(2, 17.4 - zoom)));   // widen cars a little until they read on screen
    // on-screen size floor so trains stay visible when zoomed out, small enough not to merge into bands
    const zf = Math.min(1, Math.max(0, (zoom - 9.5) / 4.5));
    const lenPx = 16 + 10 * zf, widthPx = 5 + 7 * Math.pow(zf, 1.6);
    for (const r of list) {
      const tr = trips[r.ti], tp = tpls[tr[4]], sh = net.shapes[tp[3]], line = lineById[tr[0]];
      const head = shapePoint(sh, r.loc.km);
      const key = r.key;
      if (bounds && !bounds.contains(head)) continue;
      const hf = { type: 'Feature', properties: { key, color: line.color, label: labelOf(tr) }, geometry: { type: 'Point', coordinates: head } };
      heads.push(hf); headByKey.set(key, hf);
      const cars = carsOf(tr), carM = CAR_M[line.mode];
      const realLen = cars * carM / 1000;
      const lenKm = Math.max(realLen, lenPx * mpp / 1000);
      // half-width: pixel floor when zoomed out; close to a real 3.7 m car (tracks ~5 m apart) when zoomed in
      const hw = Math.max(2.2, Math.min(widthPx / 2 * mpp, 2.5 + 9 * Math.max(0, 15 - zoom))), h = Math.max(4.4, hw * 2.3);
      const dir = tp[2][tp[2].length - 1] >= tp[2][0] ? 1 : -1;
      // trains routed onto real OSM tracks sit exactly on their track, never shifted (a shift put rakes on platforms);
      // only the few patterns left on the timetable's own line keep left of it, fast trains one track further out
      const shift = sh.t ? 0 : dir * hw * (tr[6] & 1 ? 3.4 : 1.15);
      const nCars = zoom >= 14.2 ? cars : zoom >= 12.6 ? 3 : 1;
      const gapKm = nCars > 1 ? Math.max(0.0012, 1.4 * mpp / 1000) : 0;
      const carKm = (lenKm - gapKm * (nCars - 1)) / nCars;
      const under = UNDERGROUND.has(tr[0]) ? 1 : 0;
      const detail = zoom >= 13.4;
      const lv = liveryOf(tr), doors = zoom >= 15.3, glass = lv.glass || '#232A33';
      let slice = null;                                  // centreline of the current car, sliced once
      const part = (w, z0, z1, color, pts = slice) => feats.push({ type: 'Feature',
        properties: { key, color, b: z0 * h, h: z1 * h, under },
        geometry: { type: 'Polygon', coordinates: [ribbon(pts, hw * w, shift)] } });
      const cut = (a0, b0) => shapeSlice(sh, Math.min(a0, b0), Math.max(a0, b0));
      for (let c = 0; c < nCars; c++) {
        const k1 = r.loc.km - dir * c * (carKm + gapKm), k0 = k1 - dir * carKm;   // k1 = front of this car
        if (rake3d) {
          const pf = shapePoint(sh, k1), pb = shapePoint(sh, k0);
          const dE = (pf[0] - pb[0]) * KX, dN = (pf[1] - pb[1]) * KY, L = Math.hypot(dE, dN) || 1;
          let lon = (pf[0] + pb[0]) / 2, lat = (pf[1] + pb[1]) / 2;
          if (shift) { const o = dir * shift / L; lon += -dN * o / KX; lat += dE * o / KY; }
          const [, cw, ch] = CAR_DIM[line.mode];
          const rearCab = c === nCars - 1 && c !== 0;
          rakeCars.push({ key, type: rakeTypeOf(tr), cab: c === 0 || rearCab, lon, lat, len: L - 0.6,
            w: cw * sw, h: ch * sw, yaw: Math.atan2(dN, dE) + (rearCab ? Math.PI : 0) });
          continue;
        }
        slice = cut(k0, k1);
        if (!detail) { part(1, 0, 0.72, '#1B1E23'); part(1, 0.72, 1, '#FFFFFF'); continue; }
        // car body: undercarriage, livery band, (stripe), window band, upper body, roof
        const top = lv.tall ? 0.55 : 0.47;
        part(0.78, 0, 0.18, '#2D3137');
        part(1, 0.18, top, lv.band);
        if (lv.stripe) part(1.01, top - 0.05, top, lv.stripe);
        part(1, top, 0.74, glass);
        part(1, 0.74, 0.9, lv.body);
        part(0.82, 0.9, 1, lv.roof);
        // doors: four per side, in the door colour, over the window band
        if (doors) for (const f of [0.13, 0.38, 0.62, 0.87]) {
          const m = k0 + (k1 - k0) * f, half = 0.0007;
          part(1.015, 0.18, 0.86, lv.door, cut(m - half, m + half));
        }
        // driving cabs at both ends of the rake: cab-colour nose with a dark windscreen
        const nose = Math.min(carKm * 0.14, 0.0032), wind = Math.min(carKm * 0.05, 0.0009);
        for (const [end, sgn] of [[c === 0 ? k1 : null, -1], [c === nCars - 1 ? k0 : null, 1]]) {
          if (end === null) continue;
          part(1.01, 0.18, 0.9, lv.cab, cut(end + sgn * dir * nose, end));
          part(1.02, 0.5, 0.8, '#14181D', cut(end + sgn * dir * wind, end));
        }
      }
    }
    return { bodies: { type: 'FeatureCollection', features: feats }, heads: { type: 'FeatureCollection', features: heads } };
  }

  const name = (si) => net.stations[si].name;
  const pfCache = new Map();
  function pfOf(ti, pos) {                               // platform of trip ti at its stop pos (m-Indicator data), or ''
    const raw = trips[ti][7];
    if (!raw) return '';
    if (!pfCache.has(ti)) pfCache.set(ti, raw.split(','));
    return pfCache.get(ti)[pos] || '';
  }
  function labelOf(tr) {
    const line = lineById[tr[0]];
    const kind = tr[0] === 'VD' ? ' MEMU' : line.mode === 'rail' ? (tr[6] & 1 ? ' fast' : ' slow') : '';
    return `${net.headsigns[tr[3]]}${kind}`;
  }
  function typeBadge(tr) {
    if (lineById[tr[0]].mode !== 'rail') return '<span class="fs m" title="Metro">M</span>';
    if (tr[0] === 'VD') return '<span class="fs m" title="MEMU">MEMU</span>';
    const f = tr[6] & 1;
    return `<span class="fs ${f ? 'f' : 's'}" title="${f ? 'Fast' : 'Slow'}">${f ? 'F' : 'S'}</span>` + (tr[6] & 2 ? '<span class="fs ac" title="Air-conditioned">AC</span>' : '')
      + (tr[6] & 4 ? '<span class="fs c15" title="15-car rake">15</span>' : '');
  }
  function typeOf(tr) {
    const line = lineById[tr[0]];
    if (line.mode !== 'rail') return 'Metro';
    return (tr[6] & 1 ? 'Fast' : 'Slow') + (tr[6] & 2 ? ' · AC' : '');
  }

  /* ---------- frame loop ---------- */
  let running = [];
  const headByKey = new Map();
  function frame(ts) {
    requestAnimationFrame(frame);
    if (document.hidden || !ready) return;
    const z = map.getZoom();
    let every = reduceMotion ? 1000 : z >= 13 ? 50 : z >= 11 ? 120 : 250;
    if (map.isMoving()) every = Math.max(every, 160);
    if (follow && !reduceMotion) every = 0;          // chase camera: redraw every screen frame
    if (ts - lastFrame < every) return;
    lastFrame = ts;
    draw();
  }

  function draw() {
    const t = nowSec();
    running = runningTrains(t);
    const z = map.getZoom();
    const b = z >= 12.4 ? map.getBounds() : null;
    if (b) b.extend([b.getWest() - 0.02, b.getSouth() - 0.02]).extend([b.getEast() + 0.02, b.getNorth() + 0.02]);
    const { bodies, heads } = trainFeatures(running, z, b);
    map.getSource('bodies').setData(bodies);
    if (rakeCars.length) map.triggerRepaint();
    map.getSource('heads').setData(heads);
    for (const L of ext.layers) if (L.draw) try { L.draw(z); } catch (err) { console.warn(`${L.id} draw:`, err); }
    if (selTrain && follow && !map.isEasing()) {
      const r = running.find((x) => x.key === selTrain);
      if (r) chase(r, false); else holdAtOrigin(false);
    }
  }

  /* ---------- chase camera: behind the followed train, turning with the track ---------- */
  let camBearing = null;
  // Follow = orbit camera locked on the train. The view keeps its angle to the track (relBearing) as the train turns;
  // drag orbits and tilts, scroll or pinch zooms from right beside the train out to the whole line.
  let relBearing = 38, trackBearing = 0;
  function chaseView(r) {
    const tp = tpls[trips[r.ti][4]], sh = net.shapes[tp[3]];
    const dir = tp[2][tp[2].length - 1] >= tp[2][0] ? 1 : -1;
    const a = shapePoint(sh, r.loc.km - dir * 0.05), b = shapePoint(sh, r.loc.km + dir * 0.01);
    const tb = Math.atan2((b[0] - a[0]) * KX, (b[1] - a[1]) * KY) * 180 / Math.PI;
    return { center: shapePoint(sh, r.loc.km), trackBearing: tb };   // the engine (front cab) is the follow point
  }
  const wrap = (d) => ((d % 360) + 540) % 360 - 180;
  function chase(r, ease) {
    const v = chaseView(r);
    trackBearing = camBearing === null || ease ? v.trackBearing : trackBearing + wrap(v.trackBearing - trackBearing) * 0.08;  // smooth turns
    const bearing = trackBearing + relBearing;
    camBearing = bearing;
    if (ease) {
      const opts = { center: v.center, bearing, pitch: 62, zoom: Math.max(map.getZoom(), 18.3) };
      reduceMotion ? map.jumpTo(opts) : map.easeTo({ ...opts, duration: 1400 });
    } else map.jumpTo({ center: v.center, bearing });
  }
  // a train that has not left yet: circle its origin station until it appears
  function holdAtOrigin(ease) {
    const ti = +selTrain.split(':')[0], s = net.stations[tpls[trips[ti][4]][0][0]];
    const opts = { center: [s.lon, s.lat], bearing: trackBearing + relBearing };
    if (ease) map.easeTo({ ...opts, pitch: 62, zoom: Math.max(map.getZoom(), 18.3), duration: reduceMotion ? 0 : 1400 });
    else map.jumpTo(opts);
  }
  const isPhone = () => matchMedia('(max-width: 760px)').matches;
  function setSheet(open) {
    if (!isPhone()) return;
    $('app').classList.toggle('sheet-min', !open);
    $('sheet-toggle').setAttribute('aria-expanded', String(open));
    $('sheet-toggle').setAttribute('aria-label', open ? 'Hide panel' : 'Show panel');
    requestAnimationFrame(() => map && map.resize());
  }
  function startFollow() {
    follow = true; camBearing = null; relBearing = 38;
    $('follow').setAttribute('aria-pressed', 'true');
    $('follow-hint').hidden = false;
    map.dragPan.disable();                              // dragging now orbits instead of moving the map away
    setSheet(false);                                    // phones: give the follow view the whole screen
    const r = running.find((x) => x.key === selTrain);
    if (r) chase(r, true); else holdAtOrigin(true);
  }
  function stopFollow(resetView) {
    if (!follow) return;
    follow = false;
    $('follow').setAttribute('aria-pressed', 'false');
    $('follow-hint').hidden = true;
    map.dragPan.enable();
    if (resetView) map.easeTo({ pitch: 45, bearing: -8, zoom: Math.min(map.getZoom(), 16), duration: reduceMotion ? 0 : 600 });
  }
  function setupOrbit() {
    const el = map.getCanvasContainer();
    let drag = null;
    el.addEventListener('pointerdown', (e) => { if (follow && e.button === 0) drag = { x: e.clientX, y: e.clientY, moved: false }; });
    window.addEventListener('pointermove', (e) => {
      if (!drag || !follow) return;
      const dx = e.clientX - drag.x, dy = e.clientY - drag.y;
      if (!drag.moved && Math.hypot(dx, dy) < 3) return;
      drag.moved = true; drag.x = e.clientX; drag.y = e.clientY;
      relBearing = wrap(relBearing - dx * 0.35);
      map.setPitch(Math.max(0, Math.min(85, map.getPitch() - dy * 0.3)));
    });
    window.addEventListener('pointerup', () => { drag = null; });
    // right-drag / two-finger rotate also change the angle to the track
    map.on('rotate', (e) => { if (follow && e.originalEvent) relBearing = wrap(map.getBearing() - trackBearing); });
  }

  /* ---------- textured 3D rakes: three.js inside the map ---------- */
  let rakesReady = false;
  function makeRakeLayer() {
    let renderer, scene, camera;
    const meshes = {}, MAX = 600, texCache = {};
    return {
      id: 'rakes-3d', type: 'custom', renderingMode: '3d',
      onAdd(m, gl) {
        camera = new THREE.Camera();
        scene = new THREE.Scene();
        scene.add(new THREE.AmbientLight(0xffffff, 1.6));
        const sun = new THREE.DirectionalLight(0xffffff, 1.1); sun.position.set(0.5, 1, 0.7); scene.add(sun);
        renderer = new THREE.WebGLRenderer({ canvas: m.getCanvas(), context: gl, antialias: true });
        renderer.autoClear = false;
        const aniso = renderer.capabilities.getMaxAnisotropy(), loader = new THREE.TextureLoader();
        const tex = (file, mirror) => {
          const k = file + (mirror ? ':m' : '');
          if (texCache[k]) return texCache[k];
          const t = loader.load('assets/rakes/' + file, () => m.triggerRepaint());
          t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = aniso;
          if (mirror) { t.wrapS = THREE.RepeatWrapping; t.repeat.x = -1; }
          return (texCache[k] = t);
        };
        const geo = new THREE.BoxGeometry(1, 1, 1);
        const lam = (o) => new THREE.MeshLambertMaterial(o);
        fetch('assets/rakes/manifest.json').then((r) => r.json()).then((man) => {
          for (const [type, p] of Object.entries(man)) {
            const roof = lam({ color: type.startsWith('metro') ? 0xc9d1d6 : 0xb9bec5 }), under = lam({ color: 0x2a2d31 });
            for (const kind of ['cab', 'mid']) {
              // box faces: +x front end, -x rear end, +y roof, -y floor, +z and -z sides. The car points along +x.
              // Drawings have the cab on the left, so the +z side (front on the viewer's right) is mirrored.
              const mats = [lam({ map: tex(kind === 'cab' ? p.front : p.back) }), lam({ map: tex(p.back) }), roof, under,
                lam({ map: tex(p[kind], true) }), lam({ map: tex(p[kind]) })];
              const mesh = new THREE.InstancedMesh(geo, mats, MAX);
              mesh.count = 0; mesh.frustumCulled = false;
              meshes[type + ':' + kind] = mesh; scene.add(mesh);
            }
          }
          rakesReady = true; lastFrame = 0; m.triggerRepaint();
        }).catch(() => { /* textures missing: the simple boxes stay */ });
      },
      render(gl, matrix) {
        if (!rakesReady || map.getZoom() < RAKE_Z) return;
        const c = map.getCenter(), kx = 111320 * Math.cos(c.lat * Math.PI / 180);
        const origin = maplibregl.MercatorCoordinate.fromLngLat(c, 0), s = origin.meterInMercatorCoordinateUnits();
        for (const mesh of Object.values(meshes)) mesh.count = 0;
        const M = new THREE.Matrix4(), q = new THREE.Quaternion(), up = new THREE.Vector3(0, 1, 0);
        const pos = new THREE.Vector3(), sc = new THREE.Vector3();
        for (const car of rakeCars) {
          const mesh = meshes[car.type + ':' + (car.cab ? 'cab' : 'mid')];
          if (!mesh || mesh.count >= MAX) continue;
          // local metres around the map centre: x east, y up, z south
          pos.set((car.lon - c.lng) * kx, car.h / 2, -(car.lat - c.lat) * KY);
          q.setFromAxisAngle(up, car.yaw);
          sc.set(car.len, car.h, car.w);
          mesh.setMatrixAt(mesh.count++, M.compose(pos, q, sc));
        }
        for (const mesh of Object.values(meshes)) mesh.instanceMatrix.needsUpdate = true;
        const model = new THREE.Matrix4().makeTranslation(origin.x, origin.y, origin.z)
          .scale(new THREE.Vector3(s, -s, s)).multiply(new THREE.Matrix4().makeRotationX(Math.PI / 2));
        camera.projectionMatrix = new THREE.Matrix4().fromArray(matrix).multiply(model);
        renderer.resetState();
        renderer.setViewport(0, 0, gl.drawingBufferWidth, gl.drawingBufferHeight);
        renderer.render(scene, camera);
      },
    };
  }

  /* ---------- panel ---------- */
  function tick(t) {
    const d = istDate();
    $('clock').textContent = `${pad(d.getUTCHours())}:${pad(d.getUTCMinutes())}:${pad(d.getUTCSeconds())}`;
    const moving = running.filter((r) => r.loc.phase === 'run' || r.loc.phase === 'dwell');
    const counts = {};
    for (const r of moving) counts[trips[r.ti][0]] = (counts[trips[r.ti][0]] || 0) + 1;
    for (const l of net.lines) {
      const el = document.querySelector(`[data-count="${l.id}"]`);
      if (el && l.running) el.textContent = visible.has(l.id) ? (counts[l.id] || 0) : '–';
    }
    for (const L of ext.layers) if (L.tick) try { L.tick(); } catch (err) { console.warn(`${L.id} tick:`, err); }
    $('summary').textContent = [`${WEEKDAY[d.getUTCDay()]} · ${moving.length} trains moving`,
      ...ext.layers.map((L) => L.summary && L.summary()).filter(Boolean)].join(' · ');
    for (const mode of ['rail', 'metro']) {
      const el = document.querySelector(`[data-gcount="${mode}"]`);
      if (el) el.textContent = net.lines.filter((l) => l.mode === mode && visible.has(l.id)).reduce((n, l) => n + (counts[l.id] || 0), 0);
    }
    const empty = $('empty');
    if (!moving.length) {
      empty.hidden = false;
      const nx = nextDeparture(t);
      empty.textContent = nx ? `No trains are running on the shown lines right now. Next: ${hhmm(nx.time)} ${name(tpls[trips[nx.ti][4]][0][0])} → ${net.headsigns[trips[nx.ti][3]]} (${lineById[trips[nx.ti][0]].name}).`
        : 'No trains are running on the shown lines right now.';
    } else empty.hidden = true;
    if (selTrain) renderTrain(t);
    if (selStation !== null) renderStation(t);
  }

  function nextDeparture(t) {
    let best = null;
    for (const [off, svc] of [[0, services(0)], [86400, services(1)]]) {
      for (let ti = 0; ti < trips.length; ti++) {
        const tr = trips[ti];
        if (!svc.has(tr[1]) || !visible.has(tr[0])) continue;
        const s = tripStart[ti] + off;
        if (s >= t && (!best || s < best.time)) best = { ti, time: s };
      }
    }
    return best;
  }

  function show(view) {
    document.querySelectorAll('#panel > section[id^="view-"]').forEach((el) => { el.hidden = el.id !== `view-${view}`; });
    $('panel').scrollTop = 0;
  }

  function lineDot(l) { return `<span class="dot" style="--c:${l.color}"></span>`; }

  function buildLineList() {
    const groups = [['rail', 'Suburban rail'], ['metro', 'Metro and monorail']];
    $('lines').innerHTML = groups.map(([mode, title]) => `
      <li class="group"><button type="button" class="group-toggle" aria-expanded="${!isPhone()}" data-mode="${mode}">
        <span class="label">${title}</span><span class="gcount" data-gcount="${mode}"></span>
        <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="m6 9 6 6 6-6"/></svg>
      </button><ul${isPhone() ? ' hidden' : ''}>${net.lines.filter((l) => l.mode === mode).map((l) => `
        <li><button type="button" class="line" data-line="${l.id}" aria-pressed="true" ${l.running ? '' : 'data-static'}>
          <span class="swatch${l.running ? '' : ' dashed'}" style="--c:${l.color}"></span>
          <span class="lname">${l.name}${l.approx ? '<span class="approx" title="Timetable gives headways only, so positions are approximate">≈</span>' : ''}</span>
          <span class="count" ${l.running ? `data-count="${l.id}"` : ''}>${l.running ? '' : 'track only'}</span>
        </button></li>`).join('')}</ul></li>`).join('');
    $('lines').addEventListener('click', (e) => {
      const g = e.target.closest('button.group-toggle');
      if (g) {
        const open = g.getAttribute('aria-expanded') !== 'true';
        g.setAttribute('aria-expanded', String(open)); g.nextElementSibling.hidden = !open;
        return;
      }
      const b = e.target.closest('button.line[data-line]'); if (!b) return;
      const id = b.dataset.line, on = !visible.has(id);
      on ? visible.add(id) : visible.delete(id);
      b.setAttribute('aria-pressed', on);
      applyLineFilter();
    });
    $('sources').innerHTML = net.lines.map((l) => `<li>${lineDot(l)}<strong>${l.name}</strong>: ${l.source}</li>`).join('');
  }

  function applyLineFilter() {
    const f = ['in', ['get', 'line'], ['literal', [...visible]]];
    map.setFilter('track-casing', ['all', f, ['==', ['get', 'running'], true]]);
    map.setFilter('track', ['all', f, ['==', ['get', 'running'], true]]);
    map.setFilter('track-static', ['all', f, ['==', ['get', 'running'], false]]);
    const sf = visible.size ? ['any', ...[...visible].map((id) => ['in', `|${id}|`, ['get', 'lines']])] : ['==', 1, 0];
    map.setFilter('stations', sf);
    map.setFilter('station-labels', sf);
    lastFrame = 0;
  }

  /* train view */
  function selectTrain(key, fly = true) {
    stopFollow(false);
    setSheet(true);
    clearExt();
    selTrain = key; selStation = null; lastStopIdx = -1;
    const [ti, off] = key.split(':').map(Number);
    const tr = trips[ti], tp = tpls[tr[4]], line = lineById[tr[0]];
    $('t-title').innerHTML = `${lineDot(line)}${hhmm(tripStart[ti])} ${name(tp[0][0])} → ${net.headsigns[tr[3]]}`;
    const bits = [line.name, typeOf(tr)];
    if (tr[2]) bits.push(`Train ${tr[2]}`);
    if (line.approx) bits.push('position approximate');
    $('t-meta').textContent = bits.join(' · ');
    $('t-stops').style.setProperty('--lc', line.color);
    $('follow').setAttribute('aria-pressed', 'false');
    show('train');
    renderTrain(nowSec());
    map.setFilter('sel-halo', ['==', ['get', 'key'], key]);
    if (fly) {
      const r = running.find((x) => x.key === key);
      const at = r ? shapePoint(net.shapes[tp[3]], r.loc.km) : [net.stations[tp[0][0]].lon, net.stations[tp[0][0]].lat];
      moveTo(at, Math.max(map.getZoom(), 15.4), 55);
    }
  }

  function renderTrain(t) {
    const [ti, off] = selTrain.split(':').map(Number);
    const tr = trips[ti], tp = tpls[tr[4]];
    const s0 = tripStart[ti] + off, rel = tp[1], st = tp[0];
    const loc = locate(tp, t - s0);
    const mins = (sec) => { const m = Math.round((sec - t) / 60); return m <= 0 ? 'now' : `in ${m} min`; };
    let status;
    if (t - s0 < -PRE) status = `Departs ${name(st[0])} at ${hhmm(s0)} (${mins(s0)}).`;
    else if (loc.phase === 'wait') status = `Waiting at ${name(st[0])}, departs ${mins(s0)}.`;
    else if (loc.phase === 'end') status = `Arrived at ${name(st[st.length - 1])} at ${hhmm(s0 + rel[rel.length - 1])}.`;
    else if (loc.phase === 'dwell') status = loc.i === st.length - 1 ? `Arriving at ${name(st[loc.i])}.` : `At ${name(st[loc.i])}, departs ${hhmm(s0 + rel[loc.i])}.`;
    else status = `Between ${name(st[loc.i])} and ${name(st[loc.i + 1])}. Next stop ${name(st[loc.i + 1])} at ${hhmm(s0 + rel[loc.i + 1])} (${mins(s0 + rel[loc.i + 1])}).`;
    $('t-status').textContent = status;
    const cur = loc.phase === 'run' ? loc.i + 0.5 : t - s0 < 0 ? -1 : loc.i;
    if (cur === lastStopIdx) return;
    lastStopIdx = cur;
    $('t-stops').innerHTML = st.map((si, i) => {
      const cls = i < cur ? 'passed' : i === cur ? 'here' : '';
      const pf = pfOf(ti, i);
      return `<li class="${cls}"><time>${hhmm(s0 + rel[i])}</time><span>${name(si)}</span><span class="spf">${pf ? 'PF ' + esc(pf) : ''}</span></li>`;
    }).join('');
    const list = $('t-stops'), here = list.querySelector('.here') || list.children[Math.ceil(cur)];
    if (here) list.scrollTop = here.offsetTop - list.clientHeight / 2;   // scroll the stop list only, keep the title in view
    $('t-stops').style.setProperty('--progress', cur < 0 ? 0 : Math.min(1, (cur + 0.5) / st.length));
  }

  /* station view */
  function selectStation(si, fly = true) {
    setSheet(true);
    clearExt();
    selStation = si; selTrain = null; follow = false;
    map.setFilter('sel-halo', ['==', ['get', 'key'], '']);
    const s = net.stations[si];
    $('s-title').textContent = s.name;
    $('s-lines').innerHTML = s.lines.map((id) => `${lineDot(lineById[id])}${lineById[id].name}`).join('<span class="sep"></span>');
    show('station');
    renderStation(nowSec());
    ldReset(si);
    if (fly) moveTo([s.lon, s.lat], 16.3, 58);   // bird's-eye view of the station
  }

  function renderStation(t) {
    const rows = [];
    for (const [off, svc] of [[-86400, services(-1)], [0, services(0)], [86400, services(1)]]) {
      for (const [ti, pos] of stationTrips[selStation]) {
        const tr = trips[ti];
        if (!svc.has(tr[1])) continue;
        const tp = tpls[tr[4]];
        if (pos === tp[0].length - 1) continue;          // terminates here
        const at = tripStart[ti] + tp[1][pos] + off;
        if (at >= t - 30 && at < t + 3 * 3600) rows.push({ ti, off, at, pos });
      }
    }
    rows.sort((a, b) => a.at - b.at);
    const top = rows.slice(0, 14);
    const s = net.stations[selStation];
    const note = s.lines.map((id) => lineById[id]).find((l) => !l.running);
    $('s-empty').hidden = top.length > 0;
    $('s-empty').textContent = note && s.lines.every((id) => !lineById[id].running) ? note.note : 'No departures in the next three hours.';
    $('s-board').innerHTML = top.map((r) => {
      const tr = trips[r.ti], line = lineById[tr[0]], m = Math.max(0, Math.round((r.at - t) / 60));
      return `<tr data-key="${r.ti}:${r.off}" tabindex="0"><td class="num">${hhmm(r.at)}</td>
        <td>${lineDot(line)}${net.headsigns[tr[3]]}</td><td>${typeBadge(tr)}</td><td class="pfc">${pfOf(r.ti, r.pos) ? `<span>${esc(pfOf(r.ti, r.pos))}</span>` : ''}</td>
        <td class="num">${m === 0 ? 'now' : m + ' min'}</td></tr>`;
    }).join('');
  }

  function moveTo(center, zoom, pitch) {
    const opts = { center, zoom };
    if (pitch !== undefined) opts.pitch = pitch;
    reduceMotion ? map.jumpTo(opts) : map.easeTo({ ...opts, duration: 1100 });
  }

  function overview() {
    stopFollow(false);
    selTrain = null; selStation = null;
    clearExt();
    map.setFilter('sel-halo', ['==', ['get', 'key'], '']);
    show('overview');
  }

  /* search + nearest */
  function setupSearch() {
    const input = $('search'), list = $('results');
    const render = () => {
      const q = input.value.trim().toLowerCase();
      if (!q) { list.hidden = true; return; }
      const hits = net.stations.map((s, i) => ({ s, i, p: s.name.toLowerCase().indexOf(q) }))
        .filter((h) => h.p >= 0).sort((a, b) => a.p - b.p || a.s.name.localeCompare(b.s.name)).slice(0, 8);
      list.hidden = false;
      list.innerHTML = hits.length ? hits.map((h) => `<li><button type="button" data-si="${h.i}">
        <span>${h.s.name}</span><span class="dots">${h.s.lines.map((id) => lineDot(lineById[id])).join('')}</span></button></li>`).join('')
        : '<li class="muted small">No station by that name.</li>';
    };
    input.addEventListener('input', render);
    input.addEventListener('keydown', (e) => {
      if (e.key === 'Enter') { const b = list.querySelector('button'); if (b) b.click(); }
      if (e.key === 'Escape') { input.value = ''; render(); }
    });
    list.addEventListener('click', (e) => {
      const b = e.target.closest('button[data-si]'); if (!b) return;
      input.value = ''; render(); selectStation(+b.dataset.si);
    });
    $('near').addEventListener('click', () => {
      const msg = $('near-msg');
      if (!navigator.geolocation) { msg.hidden = false; msg.textContent = 'This browser cannot share your location.'; return; }
      msg.hidden = false; msg.textContent = 'Finding you…';
      navigator.geolocation.getCurrentPosition((p) => {
        const { latitude: la, longitude: lo } = p.coords;
        let best = 0, bd = Infinity;
        net.stations.forEach((s, i) => { const d = ((s.lon - lo) * KX) ** 2 + ((s.lat - la) * KY) ** 2; if (d < bd) { bd = d; best = i; } });
        const km = Math.sqrt(bd) / 1000;
        if (km > 40) { msg.textContent = 'You seem to be outside the Mumbai region.'; return; }
        msg.hidden = true; selectStation(best);
      }, () => { msg.textContent = 'Location was not shared. Search for a station instead.'; }, { timeout: 10000 });
    });
  }

  /* ---------- live long-distance trains (RailRadar, with the visitor's own key) ---------- */
  const RR = 'https://api.railradar.in/v1';
  const ldCache = new Map();                       // station code -> { at, data }; saves requests for 2 minutes
  const esc = (x) => String(x ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const rrKey = () => localStorage.getItem('rrKey') || '';
  const LIVE = { 'at-station': 'At platform', upcoming: 'Arriving', 'not-started': 'Starts here', departed: 'Departed', cancelled: 'Cancelled', scheduled: 'No live data' };

  async function rr(path) {
    const r = await fetch(RR + path, { headers: { Authorization: `Bearer ${rrKey()}` } });
    const left = r.headers.get('X-RateLimit-Remaining-Month');
    if (left !== null) { localStorage.setItem('rrLeft', left); showQuota(); }
    const body = await r.json().catch(() => ({}));
    if (r.status === 401 || r.status === 403) throw new Error('RailRadar did not accept the key. Check it, or forget it and paste it again.');
    if (r.status === 429) throw new Error('Request limit reached. Try again later.');
    if (!r.ok || !body.success) throw new Error((body.error && body.error.message) || `RailRadar error ${r.status}.`);
    return body.data;
  }
  function showQuota() {
    const l = localStorage.getItem('rrLeft');
    $('ld-quota').textContent = rrKey() && l ? `${l} requests left this month.` : '';
    $('ld-forget').hidden = !rrKey();
  }
  function ldReset(si) {
    const s = net.stations[si], ok = !s.id.startsWith('m:');
    $('ld').hidden = !ok; $('ld-list').innerHTML = ''; $('ld-msg').textContent = ''; $('ld-key').hidden = true;
    map.getSource('ld')?.setData({ type: 'FeatureCollection', features: [] });
    showQuota();
    const c = ldCache.get(s.id);
    if (ok && c && Date.now() - c.at < 120000) renderLd(c.data);
  }
  async function checkLd() {
    if (!rrKey()) { $('ld-key').hidden = false; $('ld-key-input').focus(); return; }
    const code = net.stations[selStation].id, c = ldCache.get(code);
    if (c && Date.now() - c.at < 120000) { renderLd(c.data); return; }
    $('ld-btn').disabled = true; $('ld-msg').textContent = 'Checking…';
    try { const data = await rr(`/stations/${encodeURIComponent(code)}/live?hours=2`); ldCache.set(code, { at: Date.now(), data }); renderLd(data); }
    catch (e) { $('ld-msg').textContent = e.message; }
    finally { $('ld-btn').disabled = false; }
  }
  function renderLd(data) {
    const list = (data.trains || []).filter((x) => !/suburban/i.test(x.train.type || ''));
    $('ld-msg').textContent = list.length ? `As of ${hhmm(nowSec())}. Tap a train to see where it is.` : 'No long-distance trains here in the next 2 hours.';
    $('ld-list').innerHTML = list.map((x) => {
      const L = x.live || {}, st = x.stop || {}, d = L.delayMinutes || 0;
      const iso = L.expectedDepartureTime || L.expectedArrivalTime;
      const time = iso ? iso.slice(11, 16) : (st.departure || st.arrival || '');
      const delay = L.type === 'cancelled' ? '' : d > 0 ? `<span class="${d >= 5 ? 'late' : ''}">${d} min late</span>`
        : L.type === 'scheduled' ? '' : '<span class="ontime">on time</span>';
      return `<li><button type="button" data-num="${esc(x.train.number)}"><span class="num">${esc(time)}</span>
        <span><span class="nm">${esc(x.train.number)} ${esc(x.train.name)}</span>
        <span class="sub">${esc(x.train.source)} → ${esc(x.train.destination)} · <span class="${L.type === 'cancelled' ? 'late' : ''}">${esc(LIVE[L.type] || L.type || '')}</span>${delay ? ' · ' + delay : ''}</span></span>
        <span class="pf">${st.platform ? 'PF ' + esc(st.platform) : ''}</span></button></li>`;
    }).join('');
  }
  async function locateLd(num) {
    $('ld-msg').textContent = `Finding ${num}…`;
    try {
      const d = await rr(`/trains/${encodeURIComponent(num)}/live?includeCoordinates=true`);
      const cl = d.currentLocation || {}, c = cl.coordinates;
      if (!c) { $('ld-msg').textContent = `${num}: no live position yet (${d.status || 'not running'}).`; return; }
      const delay = d.delayMinutes > 0 ? `${d.delayMinutes} min late` : 'on time';
      const where = cl.status === 'at-station' || !cl.distanceFromLastStationKm ? `at ${cl.stationName}` : `${cl.distanceFromLastStationKm} km past ${cl.stationName}`;
      const inside = c.lng > 72.4 && c.lng < 73.8 && c.lat > 18.55 && c.lat < 19.95;
      map.getSource('ld').setData({ type: 'FeatureCollection', features: inside ? [{ type: 'Feature',
        properties: { label: `${num} · ${delay}` }, geometry: { type: 'Point', coordinates: [c.lng, c.lat] } }] : [] });
      $('ld-msg').textContent = `${num} ${d.trainName || ''} is ${where}, ${delay}. From passengers' GPS, updated ${(d.lastUpdatedAt || '').slice(11, 16)}.`
        + (inside ? '' : ' That is outside the Mumbai region, so it is not on this map.');
      if (inside) moveTo([c.lng, c.lat], 15.2, 55);
    } catch (e) { $('ld-msg').textContent = e.message; }
  }

  /* ---------- map ---------- */
  function trackGeoJSON() {
    return { type: 'FeatureCollection', features: net.shapes.map((sh, i) => {
      const l = lineById[net.shape_line[i]]; if (!l) return null;
      return { type: 'Feature', properties: { line: l.id, color: l.color, running: l.running, metro: l.mode === 'metro' },
        geometry: { type: 'LineString', coordinates: sh.c } };
    }).filter(Boolean) };
  }

  function stationGeoJSON() {
    return { type: 'FeatureCollection', features: net.stations.map((s, i) => ({ type: 'Feature', id: i,
      properties: { si: i, name: s.name, lines: `|${s.lines.join('|')}|`, big: s.lines.length > 1 ? 1 : 0 },
      geometry: { type: 'Point', coordinates: [s.lon, s.lat] } })) };
  }

  // yellow station name board with a black edge, stretched behind the label text
  function boardImage() {
    const w = 48, h = 40, c = document.createElement('canvas'); c.width = w; c.height = h;
    const g = c.getContext('2d');
    const rr = (x, y, ww, hh, r) => { g.beginPath(); g.roundRect(x, y, ww, hh, r); g.fill(); };
    g.fillStyle = '#111214'; rr(0, 0, w, h, 7);
    g.fillStyle = '#ffd100'; rr(3, 3, w - 6, h - 6, 5);
    return { width: w, height: h, data: new Uint8Array(g.getImageData(0, 0, w, h).data.buffer) };
  }

  function setupMap() {
    const mobile = matchMedia('(max-width: 760px)').matches;
    map = new maplibregl.Map({
      container: 'map', style: 'https://tiles.openfreemap.org/styles/positron',
      center: mobile ? [72.93, 19.08] : [72.93, 19.1], zoom: mobile ? 9.6 : 10.3, pitch: mobile ? 30 : 45, bearing: -8,
      minZoom: 8.6, maxZoom: 21.5, maxPitch: 85,
      maxBounds: [[72.4, 18.55], [73.8, 19.95]],   // MMR only: no national boundaries come into view
      antialias: true,
      attributionControl: { compact: true, customAttribution: 'Timetables: TracksideTransport (rail), reclaim.city (metro, buses) · Live: reclaim.city (BEST), OpenSky, adsb.lol, adsb.fi' },
    });
    if (new URLSearchParams(location.search).has('debug')) window.__map = map;
    map.addControl(new maplibregl.NavigationControl({ visualizePitch: true }), 'top-right');
    Object.assign(ext, { map, $, esc, show, setSheet, moveTo, overview, hhmm, istDate, nowSec, isPhone, reduceMotion, KX, KY });
    if (!mobile) map.setPadding({ left: 400, top: 0, right: 0, bottom: 0 });   // keep the centre clear of the panel
    map.on('load', () => {
      const firstSymbol = map.getStyle().layers.find((l) => l.type === 'symbol')?.id;
      if (map.getSource('openmaptiles')) {
        map.addLayer({ id: 'buildings-3d', type: 'fill-extrusion', source: 'openmaptiles', 'source-layer': 'building', minzoom: 14,
          paint: { 'fill-extrusion-color': '#e6e7ea', 'fill-extrusion-opacity': 0.55,
            'fill-extrusion-height': ['coalesce', ['get', 'render_height'], 8], 'fill-extrusion-base': ['coalesce', ['get', 'render_min_height'], 0] } }, firstSymbol);
      }
      if (map.getSource('openmaptiles')) {
        // the station's own footprint: railway land tinted, platforms in name-board yellow
        map.addLayer({ id: 'rail-land', type: 'fill', source: 'openmaptiles', 'source-layer': 'landuse', minzoom: 12.5,
          filter: ['==', ['get', 'class'], 'railway'], paint: { 'fill-color': '#ffd100', 'fill-opacity': 0.12 } }, firstSymbol);
        const plat = ['==', ['get', 'subclass'], 'platform'];
        map.addLayer({ id: 'platform-areas', type: 'fill', source: 'openmaptiles', 'source-layer': 'transportation', minzoom: 14,
          filter: ['all', plat, ['==', ['geometry-type'], 'Polygon']],
          paint: { 'fill-color': '#ffd100', 'fill-opacity': 0.9, 'fill-outline-color': '#111214' } }, firstSymbol);
        map.addLayer({ id: 'platform-lines-casing', type: 'line', source: 'openmaptiles', 'source-layer': 'transportation', minzoom: 14,
          filter: ['all', plat, ['==', ['geometry-type'], 'LineString']], layout: { 'line-cap': 'butt' },
          paint: { 'line-color': '#111214', 'line-width': ['interpolate', ['exponential', 2], ['zoom'], 14, 3, 18, 22, 20, 80] } }, firstSymbol);
        map.addLayer({ id: 'platform-lines', type: 'line', source: 'openmaptiles', 'source-layer': 'transportation', minzoom: 14,
          filter: ['all', plat, ['==', ['geometry-type'], 'LineString']], layout: { 'line-cap': 'butt' },
          paint: { 'line-color': '#ffd100', 'line-width': ['interpolate', ['exponential', 2], ['zoom'], 14, 2, 18, 19, 20, 74] } }, firstSymbol);
      }
      map.addSource('tracks', { type: 'geojson', data: trackGeoJSON() });
      const w = (rail, metro) => ['interpolate', ['linear'], ['zoom'], 9, ['case', ['get', 'metro'], metro[0], rail[0]], 14, ['case', ['get', 'metro'], metro[1], rail[1]], 17, ['case', ['get', 'metro'], metro[2], rail[2]]];
      map.addLayer({ id: 'track-casing', type: 'line', source: 'tracks', filter: ['==', ['get', 'running'], true],
        layout: { 'line-join': 'round', 'line-cap': 'round' },
        paint: { 'line-color': '#ffffff', 'line-width': w([3.2, 5.5, 5], [2.6, 4.5, 4.5]), 'line-opacity': ['interpolate', ['linear'], ['zoom'], 13.5, 1, 15, 0] } }, firstSymbol);
      map.addLayer({ id: 'track', type: 'line', source: 'tracks', layout: { 'line-join': 'round', 'line-cap': 'round' },
        paint: { 'line-color': ['get', 'color'], 'line-width': w([1.6, 3.2, 2.4], [1.3, 2.6, 2.2]), 'line-opacity': ['interpolate', ['linear'], ['zoom'], 13.5, 1, 15.5, 0.45] } }, firstSymbol);
      map.addLayer({ id: 'track-static', type: 'line', source: 'tracks', layout: { 'line-join': 'round' },
        paint: { 'line-color': ['get', 'color'], 'line-opacity': 0.75, 'line-width': w([1.4, 3, 4], [1.2, 2.4, 3.5]), 'line-dasharray': [2, 1.6] } }, firstSymbol);

      map.addSource('stations', { type: 'geojson', data: stationGeoJSON() });
      map.addLayer({ id: 'stations', type: 'circle', source: 'stations', minzoom: 9.5,
        paint: { 'circle-color': '#FFD100', 'circle-stroke-color': '#111214',
          'circle-radius': ['interpolate', ['linear'], ['zoom'], 9.5, ['+', 1.6, ['get', 'big']], 13, ['+', 3.5, ['*', 1.5, ['get', 'big']]], 16, 6],
          'circle-stroke-width': ['interpolate', ['linear'], ['zoom'], 9.5, 0.8, 14, 1.6] } });
      map.addSource('bodies', { type: 'geojson', data: { type: 'FeatureCollection', features: [] }, buffer: 32, tolerance: 0.2 });
      map.addLayer({ id: 'trains-under', type: 'fill-extrusion', source: 'bodies', minzoom: 12.3, maxzoom: RAKE_Z, filter: ['==', ['get', 'under'], 1],
        paint: { 'fill-extrusion-color': ['get', 'color'], 'fill-extrusion-height': ['get', 'h'], 'fill-extrusion-base': ['get', 'b'], 'fill-extrusion-opacity': 0.5 } });
      map.addLayer({ id: 'trains', type: 'fill-extrusion', source: 'bodies', minzoom: 12.3, maxzoom: RAKE_Z, filter: ['==', ['get', 'under'], 0],
        paint: { 'fill-extrusion-color': ['get', 'color'], 'fill-extrusion-height': ['get', 'h'], 'fill-extrusion-base': ['get', 'b'],
          'fill-extrusion-opacity': 1, 'fill-extrusion-vertical-gradient': false } });
      try { if (window.THREE) map.addLayer(makeRakeLayer()); }
      catch (err) { console.warn('3D rakes unavailable, using simple boxes:', err); rakesReady = false; }
      map.addSource('heads', { type: 'geojson', data: { type: 'FeatureCollection', features: [] }, buffer: 32 });
      map.addLayer({ id: 'sel-halo', type: 'circle', source: 'heads', filter: ['==', ['get', 'key'], ''],
        paint: { 'circle-radius': ['interpolate', ['linear'], ['zoom'], 9, 11, 15, 22], 'circle-color': 'rgba(0,0,0,0)',
          'circle-stroke-color': '#16191d', 'circle-stroke-width': 2, 'circle-pitch-alignment': 'map' } });
      // zoomed out: each train is a white dot ringed in its line colour (stations are yellow dots)
      map.addLayer({ id: 'train-dots', type: 'circle', source: 'heads', maxzoom: 12.3,
        paint: { 'circle-radius': ['interpolate', ['linear'], ['zoom'], 9, 4, 12.3, 6.5], 'circle-color': '#ffffff',
          'circle-stroke-color': ['get', 'color'], 'circle-stroke-width': ['interpolate', ['linear'], ['zoom'], 9, 2.5, 12.3, 3.5] } });
      map.addLayer({ id: 'train-hit', type: 'circle', source: 'heads',
        paint: { 'circle-radius': 14, 'circle-color': '#000', 'circle-opacity': 0 } });
      map.addLayer({ id: 'train-labels', type: 'symbol', source: 'heads', minzoom: 13.6,
        layout: { 'text-field': ['get', 'label'], 'text-font': ['Noto Sans Regular'], 'text-size': 11.5,
          'text-offset': [0, -2.1], 'text-allow-overlap': false, 'text-optional': true },
        paint: { 'text-color': '#16191d', 'text-halo-color': '#ffffff', 'text-halo-width': 1.4 } });
      map.addSource('ld', { type: 'geojson', data: { type: 'FeatureCollection', features: [] } });
      map.addLayer({ id: 'ld-dot', type: 'circle', source: 'ld', paint: { 'circle-radius': 9, 'circle-color': '#0b2545',
        'circle-stroke-color': '#ffffff', 'circle-stroke-width': 2.5, 'circle-pitch-alignment': 'map' } });
      map.addLayer({ id: 'ld-label', type: 'symbol', source: 'ld', layout: { 'text-field': ['get', 'label'], 'text-font': ['Noto Sans Bold'],
        'text-size': 13, 'text-offset': [0, -1.7], 'text-allow-overlap': true },
        paint: { 'text-color': '#0b2545', 'text-halo-color': '#ffffff', 'text-halo-width': 1.6 } });
      // station names: plain bold labels when zoomed out, yellow station name boards from zoom 12.8, growing with zoom
      map.addImage('nameboard', boardImage(), { pixelRatio: 2, stretchX: [[10, 38]], stretchY: [[10, 30]], content: [8, 7, 40, 33] });
      map.addLayer({ id: 'station-labels', type: 'symbol', source: 'stations', minzoom: 11,
        layout: { 'text-field': ['get', 'name'], 'text-font': ['Noto Sans Bold'],
          'text-size': ['interpolate', ['linear'], ['zoom'], 11, 11.5, 13, 13.5, 15, 16, 17, 19, 19, 23],
          'text-anchor': 'bottom', 'text-offset': [0, -0.9], 'text-max-width': 9,
          'icon-image': 'nameboard', 'icon-text-fit': 'both', 'icon-text-fit-padding': [3, 7, 2, 7],
          'icon-optional': false, 'symbol-sort-key': ['-', 0, ['get', 'big']] },
        paint: { 'text-color': '#111214', 'icon-opacity': ['step', ['zoom'], 0, 12.8, 1],
          'text-halo-color': '#ffffff', 'text-halo-width': ['step', ['zoom'], 1.6, 12.8, 0] } });
      for (const L of ext.layers) { try { L.init(map); } catch (err) { console.warn(`${L.id} layer unavailable:`, err); } }
      applyLineFilter();
      ready = true;
      draw(); tick(nowSec());
      requestAnimationFrame(frame);
      setInterval(() => { if (reduceMotion || document.hidden) draw(); tick(nowSec()); }, 1000);
    });

    const canHover = matchMedia('(hover: hover)').matches;
    map.once('load', () => document.querySelector('.maplibregl-ctrl-attrib.maplibregl-compact-show')?.classList.remove('maplibregl-compact-show'));
    hoverPopup = new maplibregl.Popup({ closeButton: false, closeOnClick: false, offset: 14, className: 'hover' });
    const pick = (pt) => {
      const box = [[pt.x - 14, pt.y - 14], [pt.x + 14, pt.y + 14]];
      const near = (fs) => fs.sort((a, b) => {
        const pa = map.project(a.geometry.coordinates), pb = map.project(b.geometry.coordinates);
        return Math.hypot(pa.x - pt.x, pa.y - pt.y) - Math.hypot(pb.x - pt.x, pb.y - pt.y);
      })[0];
      if (rakeCars.length) {
        let best = null, bd = 28;
        for (const car of rakeCars) {
          const p = map.project([car.lon, car.lat]), d = Math.hypot(p.x - pt.x, p.y - pt.y);
          if (d < bd && headByKey.has(car.key)) { bd = d; best = car; }
        }
        if (best) return { train: headByKey.get(best.key) };
      }
      const body = map.queryRenderedFeatures([[pt.x - 6, pt.y - 6], [pt.x + 6, pt.y + 6]], { layers: ['trains', 'trains-under'] })
        .find((f) => headByKey.has(f.properties.key));
      if (body) return { train: headByKey.get(body.properties.key) };
      const tr = map.queryRenderedFeatures(box, { layers: ['train-hit'] });
      if (tr.length) return { train: near(tr) };
      const tryExt = (late) => { for (const L of ext.layers) { if (!L.pick || !!L.late !== late) continue; const h = L.pick(pt); if (h) return { ext: L, hit: h }; } return null; };
      const early = tryExt(false); if (early) return early;
      const st = map.queryRenderedFeatures(box, { layers: ['stations'] });
      if (st.length) return { station: near(st) };
      return tryExt(true) || {};
    };
    map.on('click', (e) => {
      const p = pick(e.point);
      if (p.train) selectTrain(p.train.properties.key, false);
      else if (p.station) selectStation(p.station.properties.si, false);
      else if (p.ext) { stopFollow(false); selTrain = null; selStation = null; map.setFilter('sel-halo', ['==', ['get', 'key'], '']); clearExt(); p.ext.select(p.hit, false); }
    });
    map.on('mousemove', (e) => {
      if (!canHover) return;
      const p = pick(e.point);
      map.getCanvas().style.cursor = p.train || p.station || p.ext ? 'pointer' : '';
      if (p.train) hoverPopup.setLngLat(p.train.geometry.coordinates).setText(p.train.properties.label).addTo(map);
      else if (p.station) hoverPopup.setLngLat(p.station.geometry.coordinates).setText(p.station.properties.name).addTo(map);
      else if (p.ext) hoverPopup.setLngLat(p.hit.at).setText(p.ext.label(p.hit)).addTo(map);
      else hoverPopup.remove();
    });
    setupOrbit();
  }

  /* ---------- boot ---------- */
  async function boot() {
    try {
      const [n, t] = await Promise.all(['data/network.json', 'data/trips.json'].map((u) => fetch(u).then((r) => {
        if (!r.ok) throw new Error(u); return r.json(); })));
      net = n; tpls = t.tpl; trips = t.trips;
    } catch (e) {
      $('summary').textContent = 'Could not load the timetable. Reload the page to try again.';
      return;
    }
    net.lines.forEach((l) => { lineById[l.id] = l; visible.add(l.id); });
    tripStart = trips.map((tr) => tr[5]);
    tripEnd = trips.map((tr) => { const r = tpls[tr[4]][1]; return tr[5] + r[r.length - 1]; });
    stationTrips = net.stations.map(() => []);
    trips.forEach((tr, ti) => tpls[tr[4]][0].forEach((si, pos) => stationTrips[si].push([ti, pos])));
    buildLineList();
    setupSearch();
    setupMap();
    document.querySelectorAll('[data-back]').forEach((b) => b.addEventListener('click', overview));
    document.addEventListener('keydown', (e) => {
      if (e.key !== 'Escape') return;
      if (follow) stopFollow(true); else overview();
    });
    $('follow').addEventListener('click', () => { follow ? stopFollow(true) : startFollow(); });
    $('sheet-toggle').addEventListener('click', () => setSheet($('app').classList.contains('sheet-min')));
    $('ld-btn').addEventListener('click', checkLd);
    $('ld-key').addEventListener('submit', (e) => {
      e.preventDefault();
      const v = $('ld-key-input').value.trim();
      if (!/^rg_[A-Za-z0-9]{8,}$/.test(v)) { $('ld-msg').textContent = 'That does not look like a RailRadar key. It starts with rg_.'; return; }
      localStorage.setItem('rrKey', v); $('ld-key-input').value = ''; $('ld-key').hidden = true; checkLd();
    });
    $('ld-forget').addEventListener('click', () => {
      localStorage.removeItem('rrKey'); localStorage.removeItem('rrLeft'); showQuota();
      $('ld-msg').textContent = 'Key removed from this browser.';
    });
    $('ld-list').addEventListener('click', (e) => { const b = e.target.closest('button[data-num]'); if (b) locateLd(b.dataset.num); });
    $('s-board').addEventListener('click', (e) => { const r = e.target.closest('tr[data-key]'); if (r) selectTrain(r.dataset.key); });
    $('s-board').addEventListener('keydown', (e) => { const r = e.target.closest('tr[data-key]'); if (r && e.key === 'Enter') selectTrain(r.dataset.key); });
  }
  boot();
})();
