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
  // 3D cars (vehicles.js, models from scripts/make_models.py) wear the rake sheets (assets/rakes, make_rake_textures.py)
  const V = window.MTL && window.MTL.v3d;
  const SOLID_Z = 12.3, HI_Z = 16;                              // cars replace dots from SOLID_Z; detailed models from HI_Z
  const CAR_DIM = { rail: [20.7, 3.66, 4.15], metro: [22, 3.2, 3.9] };   // model length, width, height in metres
  // metro decks on viaducts and Line 3 in its tunnel, in metres above the street (one height per line: depots and
  // ramps at the ends are not modelled)
  // lines with track but no trains, and why: Monorail suspended since 20 Sep 2025, no restart before 2027 (MMRDA, Nov 2026)
  const NOT_RUNNING = { MONO: 'suspended' };
  const ELEV = { M1: 13, M2A: 13, M2B: 13, M7: 13, NM1: 11, MONO: 10, M3: -14 };
  const NOSE = { siemens_cr: ['raked', 0.027], siemens_wr: ['raked', 0.017], bombardier: ['raked', 0.017], ac: ['flat', 0.006], medha: ['flat', 0.009] };
  const ROOF = { medha: '#9AA0A6', ac: '#B0B5BB' };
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

  /* ---------- trains in 3D ---------- */
  // Each train becomes a row of instanced cars on its track. Zoomed out a train keeps a readable size: cars widen and
  // a rake is drawn as fewer, longer units; from zoom 15.3 every car is drawn, at true size from about zoom 17.
  function trainFeatures(list, zoom, bounds) {
    const mpp = 78271.517 * Math.cos(19.1 * Math.PI / 180) / Math.pow(2, zoom);
    const heads = [], cars3d = [];
    headByKey.clear();
    const solid = zoom >= SOLID_Z && V && V.ready, lod = zoom >= HI_Z ? 'hi' : 'lo';
    const zf = Math.min(1, Math.max(0, (zoom - 9.5) / 4.5));
    const lenPx = 16 + 10 * zf, widthPx = 5 + 7 * Math.pow(zf, 1.6);
    for (const r of list) {
      const tr = trips[r.ti], tp = tpls[tr[4]], sh = net.shapes[tp[3]], line = lineById[tr[0]];
      const head = shapePoint(sh, r.loc.km);
      const key = r.key;
      if (bounds && !bounds.contains(head)) continue;
      const hf = { type: 'Feature', properties: { key, color: line.color, label: labelOf(tr) }, geometry: { type: 'Point', coordinates: head } };
      heads.push(hf); headByKey.set(key, hf);
      if (!solid) continue;
      const cars = carsOf(tr), [modelLen, cw] = CAR_DIM[line.mode];
      const lenKm = Math.max(cars * CAR_M[line.mode] / 1000, lenPx * mpp / 1000);
      const hwFloor = Math.min(widthPx / 2 * mpp, 2.5 + 9 * Math.max(0, 15 - zoom));
      const k = Math.max(1, Math.min(2.4, Math.pow(2, 16.9 - zoom)), hwFloor / (cw / 2));
      const units = zoom >= 15.3 ? cars : Math.max(1, Math.min(cars, Math.round(lenKm * 1000 / (cw * k * 3.2))));
      const gapKm = zoom >= 15.3 ? 0.0006 : Math.max(0.0012, 1.4 * mpp / 1000);
      const carKm = (lenKm - gapKm * (units - 1)) / units;
      const dir = tp[2][tp[2].length - 1] >= tp[2][0] ? 1 : -1, type = rakeTypeOf(tr), y = ELEV[tr[0]] || 0, under = y < 0;
      const metro = line.mode === 'metro', parts = lod === 'hi' && units === cars && !under;
      for (let c = 0; c < units; c++) {
        const k1 = r.loc.km - dir * c * (carKm + gapKm), k0 = k1 - dir * carKm;   // k1 = front of this car
        const pf = shapePoint(sh, k1), pb = shapePoint(sh, k0);
        const dE = (pf[0] - pb[0]) * KX, dN = (pf[1] - pb[1]) * KY, L = Math.hypot(dE, dN) || 1;
        const rear = c === units - 1 && c !== 0;
        const it = { v: `${type}:${c === 0 || rear ? 'cab' : 'mid'}:${lod}${under ? ':u' : ''}`, lon: (pf[0] + pb[0]) / 2, lat: (pf[1] + pb[1]) / 2,
          y, yaw: Math.atan2(dN, dE) + (rear ? Math.PI : 0), sx: L / modelLen, sy: k, sz: k, sh: under ? 0 : 0.3, ref: key };
        cars3d.push(it);
        if (parts && c % 3 === 1) cars3d.push({ ...it, v: metro ? 'part:panto_metro' : 'part:panto', sh: 0, ref: null });
        if (parts && (metro || type === 'ac')) cars3d.push({ ...it, v: metro ? 'part:roof_ac_metro' : 'part:roof_ac', sh: 0, ref: null });
      }
    }
    if (V) V.put('train', cars3d);
    return { type: 'FeatureCollection', features: heads };
  }
  function defineRakes(man) {
    for (const [type, p] of Object.entries(man)) {
      const metro = type.startsWith('metro'), [nose, u0] = metro ? ['metro', 0.022] : NOSE[type] || ['raked', 0.02];
      const roof = metro ? '#CFD6DA' : ROOF[type] || '#C0C3C7', R = (f) => `assets/rakes/${f}`;
      // drawings have the cab on the left: the +Z side shows the cab drawing mirrored so the cab stays at the front;
      // intermediate cars show their drawing the right way round on both sides
      const cab = { sideL: { map: R(p.cab), u: [u0, 1 - u0] }, sideR: { map: R(p.cab), u: [u0, 1 - u0] }, end_front: { map: R(p.front) }, end_rear: { map: R(p.back) }, roof };
      const mid = { sideL: { map: R(p.mid) }, sideR: { map: R(p.mid), u: [1, -1] }, end_front: { map: R(p.back) }, end_rear: { map: R(p.back) }, roof };
      const cm = metro ? 'metro_cab' : `emu_cab_${nose}`, mm = metro ? 'metro_mid' : 'emu_mid';
      for (const [lod, sfx] of [['hi', ''], ['lo', '_lo']]) {
        V.define(`${type}:cab:${lod}`, cm + sfx, cab); V.define(`${type}:mid:${lod}`, mm + sfx, mid);
        V.define(`${type}:cab:${lod}:u`, cm + sfx, cab, 0.45, true); V.define(`${type}:mid:${lod}:u`, mm + sfx, mid, 0.45, true);
      }
    }
    for (const part of ['panto', 'panto_metro', 'roof_ac', 'roof_ac_metro']) V.define(`part:${part}`, part);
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
  let running = [], dotsEverywhere = false;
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
    const heads = trainFeatures(running, z, b);
    map.getSource('heads').setData(heads);
    if (V && V.failed && !dotsEverywhere) { dotsEverywhere = true; map.setLayerZoomRange('train-dots', 0, 24); }
    for (const L of ext.layers) if (L.draw) try { L.draw(z); } catch (err) { console.warn(`${L.id} draw:`, err); }
    if (selTrain && follow && !map.isEasing()) {
      const r = running.find((x) => x.key === selTrain);
      if (r) chase(r, false); else holdAtOrigin(false);
    } else if (followGet && follow && !map.isEasing()) {
      const t = followGet();
      if (t) chaseTo(t, false); else stopFollow(false);              // the bus or aircraft left the feed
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
  function chase(r, ease) { chaseTo(chaseView(r), ease); }
  // v: { center, trackBearing, zoom?, h? }: the camera stays on center at its angle to the heading, turning smoothly.
  // h: height of the followed vehicle (aircraft) in metres. The view aims at it in the air, and zoom in stops while the
  // camera would drop below it (MapLibre's camera is 1.5 x canvas height from the centre, field of view 36.87 degrees).
  function chaseTo(v, ease) {
    trackBearing = camBearing === null || ease ? v.trackBearing : trackBearing + wrap(v.trackBearing - trackBearing) * 0.08;  // smooth turns
    const bearing = trackBearing + relBearing;
    camBearing = bearing;
    const pitch = ease ? 62 : map.getPitch(), h = v.h || 0;
    let center = v.center, zmax = 24;
    if (h > 0) {
      const p = pitch * Math.PI / 180, d = Math.min(h * Math.tan(p), 40000), b = bearing * Math.PI / 180;
      center = [v.center[0] + d * Math.sin(b) / KX, v.center[1] + d * Math.cos(b) / KY];
      zmax = Math.log2(78271.517 * Math.cos(19.1 * Math.PI / 180) * 1.5 * map.getCanvas().clientHeight * Math.cos(p) / (1.25 * h));
    }
    if (ease) {
      const opts = { center, bearing, pitch, zoom: Math.min(Math.max(map.getZoom(), v.zoom || 18.3), zmax) };
      reduceMotion ? map.jumpTo(opts) : map.easeTo({ ...opts, duration: 1400 });
    } else followCam(map.getZoom() > zmax ? { center, bearing, zoom: zmax } : { center, bearing });
  }
  // jumpTo stops every camera handler, so calling it each frame cancelled wheel zooms mid-gesture and reset a pinch
  // before it moved far enough to start. While a gesture runs or a finger is down, move the transform directly
  // instead (MapLibre 4.7 internals: map.handlers, map.transform).
  const pointersDown = new Set();
  function followCam(o) {
    const H = map.handlers;
    if (pointersDown.size || (H && H.isActive && H.isActive())) {
      const tr = map.transform;
      tr.center = maplibregl.LngLat.convert(o.center); tr.bearing = o.bearing; if (o.zoom != null) tr.zoom = o.zoom;
      map.triggerRepaint();
    } else map.jumpTo(o);
  }
  // while following, wheel and pinch zoom about the screen centre (the vehicle), not about the cursor or fingers,
  // so zooming never fights the camera that keeps re-centring on it
  function followGestures(on) {
    const opt = on ? { around: 'center' } : undefined;
    map.scrollZoom.disable(); map.scrollZoom.enable(opt);
    map.touchZoomRotate.disable(); map.touchZoomRotate.enable(opt);
    if (on) map.dragPan.disable(); else map.dragPan.enable();
  }
  // a train that has not left yet: circle its origin station until it appears
  function holdAtOrigin(ease) {
    const ti = +selTrain.split(':')[0], s = net.stations[tpls[trips[ti][4]][0][0]];
    const opts = { center: [s.lon, s.lat], bearing: trackBearing + relBearing };
    if (ease) map.easeTo({ ...opts, pitch: 62, zoom: Math.max(map.getZoom(), 18.3), duration: reduceMotion ? 0 : 1400 });
    else followCam(opts);
  }
  const isPhone = () => matchMedia('(max-width: 760px)').matches;
  function setSheet(open) {
    if (!isPhone()) return;
    $('app').classList.toggle('sheet-min', !open);
    $('sheet-toggle').setAttribute('aria-expanded', String(open));
    $('sheet-toggle').setAttribute('aria-label', open ? 'Hide panel' : 'Show panel');
    requestAnimationFrame(() => map && map.resize());
  }
  // buses and aircraft: their module hands over a getter for { center, trackBearing, zoom } and its button
  let followGet = null, followBtn = null;
  function startFollowExt(get, btn) {
    stopFollow(false);
    const t = get(); if (!t) return;
    follow = true; followGet = get; followBtn = btn; camBearing = null; relBearing = 38;
    btn.setAttribute('aria-pressed', 'true');
    if (btn.nextElementSibling?.classList.contains('follow-hint')) btn.nextElementSibling.hidden = false;
    followGestures(true); setSheet(false);
    chaseTo(t, true);
  }
  function startFollow() {
    follow = true; camBearing = null; relBearing = 38; followBtn = $('follow');
    $('follow').setAttribute('aria-pressed', 'true');
    $('follow-hint').hidden = false;
    followGestures(true);                               // dragging now orbits instead of moving the map away
    setSheet(false);                                    // phones: give the follow view the whole screen
    const r = running.find((x) => x.key === selTrain);
    if (r) chase(r, true); else holdAtOrigin(true);
  }
  function stopFollow(resetView) {
    if (!follow) return;
    follow = false; followGet = null;
    for (const b of [$('follow'), followBtn]) if (b) b.setAttribute('aria-pressed', 'false');
    document.querySelectorAll('.follow-hint').forEach((h) => { h.hidden = true; });
    followBtn = null;
    followGestures(false);
    if (resetView) map.easeTo({ pitch: 45, bearing: -8, zoom: Math.min(map.getZoom(), 16), duration: reduceMotion ? 0 : 600 });
  }
  function setupOrbit() {
    const el = map.getCanvasContainer();
    // one finger or the mouse orbits; a second finger means a pinch, which MapLibre handles, so orbiting stops
    // (each finger's moves used to feed the orbit too, swinging the view about on phones)
    let drag = null;
    const down = pointersDown;
    el.addEventListener('pointerdown', (e) => {
      down.add(e.pointerId);
      drag = follow && e.button === 0 && down.size === 1 ? { id: e.pointerId, x: e.clientX, y: e.clientY, moved: false, k: e.pointerType === 'touch' ? 0.5 : 1 } : null;
    });
    window.addEventListener('pointermove', (e) => {
      if (!drag || !follow || e.pointerId !== drag.id || down.size > 1) return;
      const dx = e.clientX - drag.x, dy = e.clientY - drag.y;
      if (!drag.moved && Math.hypot(dx, dy) < (drag.k < 1 ? 8 : 3)) return;
      drag.moved = true; drag.x = e.clientX; drag.y = e.clientY;
      relBearing = wrap(relBearing - dx * 0.35 * drag.k);
      map.setPitch(Math.max(0, Math.min(85, map.getPitch() - dy * 0.3 * drag.k)));
    });
    const up = (e) => { down.delete(e.pointerId); if (drag && e.pointerId === drag.id) drag = null; };
    window.addEventListener('pointerup', up);
    window.addEventListener('pointercancel', up);
    // right-drag / two-finger rotate also change the angle to the track
    map.on('rotate', (e) => { if (follow && e.originalEvent) relBearing = wrap(map.getBearing() - trackBearing); });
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
          <span class="count" ${l.running ? `data-count="${l.id}"` : ''}>${l.running ? '' : (NOT_RUNNING[l.id] || 'track only')}</span>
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
    map.setFilter('track-tunnel', ['all', f, ['get', 'under'], ['==', ['get', 'running'], true]]);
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
    // stations first, then what the bus and air layers find (bus stops, airports); each result opens the panel a map
    // click on it would
    let found = [];
    const render = () => {
      const q = input.value.trim().toLowerCase();
      if (!q) { list.hidden = true; return; }
      const hits = net.stations.map((s, i) => ({ s, i, p: s.name.toLowerCase().indexOf(q) }))
        .filter((h) => h.p >= 0).sort((a, b) => a.p - b.p || a.s.name.localeCompare(b.s.name)).slice(0, 5);
      const more = ext.layers.flatMap((L) => (L.search ? L.search(q, () => { if (input.value.trim().toLowerCase() === q) render(); }) : []));
      more.sort((a, b) => (a.sub.startsWith('Airport') ? 0 : 1) - (b.sub.startsWith('Airport') ? 0 : 1));
      found = [...hits.map((h) => ({ go: () => selectStation(h.i), html: `<span>${h.s.name}</span><span class="dots">${h.s.lines.map((id) => lineDot(lineById[id])).join('')}</span>` })),
        ...more.slice(0, 10 - hits.length).map((m) => ({ go: m.go, html: `<span>${esc(m.name)}</span><span class="muted small">${esc(m.sub)}</span>` }))];
      list.hidden = false;
      list.innerHTML = found.length ? found.map((f, k) => `<li><button type="button" data-k="${k}">${f.html}</button></li>`).join('')
        : '<li class="muted small">Nothing by that name.</li>';
    };
    input.addEventListener('input', render);
    input.addEventListener('keydown', (e) => {
      if (e.key === 'Enter') { const b = list.querySelector('button'); if (b) b.click(); }
      if (e.key === 'Escape') { input.value = ''; render(); }
    });
    list.addEventListener('click', (e) => {
      const b = e.target.closest('button[data-k]'); if (!b) return;
      const f = found[+b.dataset.k];
      input.value = ''; render(); stopFollow(false); f.go();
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
      return { type: 'Feature', properties: { line: l.id, color: l.color, running: l.running, metro: l.mode === 'metro',
        elev: (ELEV[l.id] || 0) > 0, under: (ELEV[l.id] || 0) < 0 },
        geometry: { type: 'LineString', coordinates: sh.c } };
    }).filter(Boolean) };
  }

  // metro viaducts: a deck in a concrete tint of the line colour on piers every 32 m
  const mix = (a, b, t) => '#' + [1, 3, 5].map((i) => Math.round(parseInt(a.substr(i, 2), 16) * (1 - t) + parseInt(b.substr(i, 2), 16) * t).toString(16).padStart(2, '0')).join('');
  function viaductGeoJSON() {
    const feats = [], seen = new Set();
    net.shapes.forEach((sh, i) => {
      const l = lineById[net.shape_line[i]], y = l && ELEV[l.id];
      if (!l || !l.running || !(y > 0)) return;
      const key = `${sh.c[0]}|${sh.c[sh.c.length - 1]}|${sh.c.length}`;
      if (seen.has(key)) return;
      seen.add(key);
      feats.push({ type: 'Feature', properties: { c: mix(l.color, '#d5d7da', 0.62), b: y - 1.4, h: y - 0.05 }, geometry: { type: 'Polygon', coordinates: [ribbon(sh.c, 2.8)] } });
      for (let km = 0.016; km < sh.d[sh.d.length - 1]; km += 0.032) {
        const [lon, lat] = shapePoint(sh, km), dx = 0.9 / KX, dy = 0.9 / KY;
        feats.push({ type: 'Feature', properties: { c: '#c2c5c9', b: 0, h: y - 1.4 },
          geometry: { type: 'Polygon', coordinates: [[[lon - dx, lat - dy], [lon + dx, lat - dy], [lon + dx, lat + dy], [lon - dx, lat + dy], [lon - dx, lat - dy]]] } });
      }
    });
    return { type: 'FeatureCollection', features: feats };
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
    // Terrain tiles pass through here: inside each aerodrome the ground is levelled to its height (property e of the
    // aerodrome features in data/airports.json), as the elevation survey predates both airports' earthworks.
    const flats = fetch(ext.asset('data/airports.json')).then((r) => r.json()).then((d) => d.features
      .filter((f) => f.properties.k === 'aerodrome').map((f) => {
        const r = f.geometry.coordinates;
        const xs = r[0].map((p) => p[0]), ys = r[0].map((p) => p[1]);
        return { r, e: f.properties.e || 0, bb: [Math.min(...xs), Math.min(...ys), Math.max(...xs), Math.max(...ys)] };
      })).catch(() => []);
    const inPoly = (x, y, rings) => {
      let c = false;
      for (const r of rings) for (let i = 0, j = r.length - 1; i < r.length; j = i++)
        if ((r[i][1] > y) !== (r[j][1] > y) && x < (r[j][0] - r[i][0]) * (y - r[i][1]) / (r[j][1] - r[i][1]) + r[i][0]) c = !c;
      return c;
    };
    maplibregl.addProtocol('flatdem', async (params, abort) => {
      const buf = await (await fetch(params.url.replace('flatdem://', 'https://'), { signal: abort.signal })).arrayBuffer();
      const [z, x, y] = params.url.match(/(\d+)\/(\d+)\/(\d+)\.png$/).slice(1).map(Number), n = 2 ** z;
      const lon = (px) => px / n * 360 - 180, lat = (py) => Math.atan(Math.sinh(Math.PI * (1 - 2 * py / n))) * 180 / Math.PI;
      const tb = [lon(x), lat(y + 1), lon(x + 1), lat(y)];
      const hit = (await flats).filter((f) => f.bb[0] < tb[2] && f.bb[2] > tb[0] && f.bb[1] < tb[3] && f.bb[3] > tb[1]);
      if (!hit.length || typeof OffscreenCanvas === 'undefined') return { data: buf };
      const bmp = await createImageBitmap(new Blob([buf])), cv = new OffscreenCanvas(bmp.width, bmp.height), g = cv.getContext('2d');
      g.drawImage(bmp, 0, 0);
      const img = g.getImageData(0, 0, bmp.width, bmp.height), px = img.data, W = bmp.width;
      for (let j = 0; j < bmp.height; j++) {
        const la = lat(y + (j + 0.5) / bmp.height);
        for (let i = 0; i < W; i++) {
          const lo = lon(x + (i + 0.5) / W);
          for (const f of hit) {
            if (lo < f.bb[0] || lo > f.bb[2] || la < f.bb[1] || la > f.bb[3] || !inPoly(lo, la, f.r)) continue;
            const v = f.e + 32768, k = (j * W + i) * 4;                // Terrarium: height = R*256 + G + B/256 - 32768
            px[k] = Math.floor(v / 256); px[k + 1] = Math.floor(v) % 256; px[k + 2] = Math.round((v % 1) * 256); break;
          }
        }
      }
      g.putImageData(img, 0, 0);
      return { data: await (await cv.convertToBlob({ type: 'image/png' })).arrayBuffer() };
    });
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
    Object.assign(ext, { map, $, esc, show, setSheet, moveTo, overview, hhmm, istDate, nowSec, isPhone, reduceMotion, KX, KY,
      startFollowExt, stopFollow, following: () => follow });
    if (!mobile) map.setPadding({ left: 400, top: 0, right: 0, bottom: 0 });   // keep the centre clear of the panel
    map.on('load', () => {
      const firstSymbol = map.getStyle().layers.find((l) => l.type === 'symbol')?.id;
      // 3D terrain and hill shading from the free AWS terrain tiles (Terrarium PNG, SRTM-based). MapLibre advises one
      // source for the terrain and another for shading; the browser fetches each tile once.
      const dem = (id) => map.addSource(id, { type: 'raster-dem', encoding: 'terrarium', tileSize: 256, maxzoom: 12,
        tiles: ['flatdem://elevation-tiles-prod.s3.amazonaws.com/terrarium/{z}/{x}/{y}.png'],
        attribution: '<a href="https://registry.opendata.aws/terrain-tiles/" target="_blank" rel="noopener">Terrain tiles (AWS Open Data)</a>' });
      dem('dem'); dem('dem-shade');
      map.addLayer({ id: 'hills', type: 'hillshade', source: 'dem-shade',
        paint: { 'hillshade-exaggeration': 0.35, 'hillshade-shadow-color': '#5b6470', 'hillshade-highlight-color': '#ffffff',
          'hillshade-accent-color': '#8a919b' } }, map.getStyle().layers.find((l) => l.type === 'line')?.id);
      // 3D terrain roughly halves the frame rate (60 to 24 fps at Dadar with the CPU slowed 4x; hill shading alone costs
      // nothing measurable), so phones start flat and anyone can switch it with the terrain button
      map.addControl(new maplibregl.TerrainControl({ source: 'dem', exaggeration: 1 }), 'top-right');
      if (!isPhone()) map.setTerrain({ source: 'dem', exaggeration: 1 });
      if (map.getSource('openmaptiles')) {
        map.addLayer({ id: 'buildings-3d', type: 'fill-extrusion', source: 'openmaptiles', 'source-layer': 'building', minzoom: 14,
          paint: { 'fill-extrusion-color': '#e6e7ea', 'fill-extrusion-opacity': 0.55,
            // OSM has typo heights (an apartment of 4 floors tagged 900 m, one of 7 tagged 1,000 m); nothing in Mumbai
            // tops ~320 m, so a taller value is ignored and the building drawn at the default height
            'fill-extrusion-height': ['let', 'h', ['coalesce', ['get', 'render_height'], 8], ['case', ['>', ['var', 'h'], 340], 8, ['var', 'h']]],
            'fill-extrusion-base': ['let', 'b', ['coalesce', ['get', 'render_min_height'], 0], ['case', ['>', ['var', 'b'], 340], 0, ['var', 'b']]] } }, firstSymbol);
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
        paint: { 'line-color': '#ffffff', 'line-width': w([3.2, 5.5, 5], [2.6, 4.5, 4.5]), 'line-opacity': ['interpolate', ['linear'], ['zoom'], 13.5, ['case', ['get', 'under'], 0, 1], 15, 0] } }, firstSymbol);
      map.addLayer({ id: 'track', type: 'line', source: 'tracks', layout: { 'line-join': 'round', 'line-cap': 'round' },
        paint: { 'line-color': ['get', 'color'], 'line-width': w([1.6, 3.2, 2.4], [1.3, 2.6, 2.2]),
          'line-opacity': ['interpolate', ['linear'], ['zoom'], 13.5, ['case', ['get', 'under'], 0.5, 1], 14.6, ['case', ['get', 'elev'], 0, ['get', 'under'], 0, 0.7], 15.5, ['case', ['get', 'elev'], 0, ['get', 'under'], 0, 0.45]] } }, firstSymbol);
      map.addLayer({ id: 'track-tunnel', type: 'line', source: 'tracks', minzoom: 13.5, filter: ['all', ['get', 'under'], ['==', ['get', 'running'], true]],
        paint: { 'line-color': ['get', 'color'], 'line-width': ['interpolate', ['linear'], ['zoom'], 13.5, 1.5, 17, 3], 'line-opacity': ['interpolate', ['linear'], ['zoom'], 13.5, 0, 14.6, 0.75],
          'line-dasharray': [1.2, 1.4] } }, firstSymbol);
      map.addLayer({ id: 'track-static', type: 'line', source: 'tracks', layout: { 'line-join': 'round' },
        paint: { 'line-color': ['get', 'color'], 'line-opacity': 0.75, 'line-width': w([1.4, 3, 4], [1.2, 2.4, 3.5]), 'line-dasharray': [2, 1.6] } }, firstSymbol);

      map.addSource('stations', { type: 'geojson', data: stationGeoJSON() });
      map.addLayer({ id: 'stations', type: 'circle', source: 'stations', minzoom: 9.5,
        paint: { 'circle-color': '#FFD100', 'circle-stroke-color': '#111214',
          'circle-radius': ['interpolate', ['linear'], ['zoom'], 9.5, ['+', 1.6, ['get', 'big']], 13, ['+', 3.5, ['*', 1.5, ['get', 'big']]], 16, 6],
          'circle-stroke-width': ['interpolate', ['linear'], ['zoom'], 9.5, 0.8, 14, 1.6] } });
      map.addSource('viaducts', { type: 'geojson', data: viaductGeoJSON() });
      map.addLayer({ id: 'viaducts', type: 'fill-extrusion', source: 'viaducts', minzoom: 13.2,
        paint: { 'fill-extrusion-color': ['get', 'c'], 'fill-extrusion-base': ['get', 'b'], 'fill-extrusion-height': ['get', 'h'],
          'fill-extrusion-opacity': ['interpolate', ['linear'], ['zoom'], 13.2, 0, 14.2, 0.92], 'fill-extrusion-vertical-gradient': false } });
      if (V && !V.failed) {
        try {
          map.addLayer(V.layer());
          fetch('assets/rakes/manifest.json').then((r) => r.json()).then(defineRakes).catch(() => { console.warn('rake textures missing'); });
        } catch (err) { console.warn('3D vehicles unavailable, showing dots:', err); dotsEverywhere = true; map.setLayerZoomRange('train-dots', 0, 24); }
      } else { dotsEverywhere = true; map.setLayerZoomRange('train-dots', 0, 24); }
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
      const car = V && V.ready && map.getZoom() >= SOLID_Z ? V.pick(pt, 'train', 24) : null;
      if (car && headByKey.has(car.ref)) return { train: headByKey.get(car.ref) };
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
      const [n, t] = await Promise.all(['data/network.json', 'data/trips.json'].map((u) => fetch(ext.asset(u)).then((r) => {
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
