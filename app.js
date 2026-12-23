/* Mumbai trains, right now — places every suburban local and metro train by its timetable at the current IST time. */
(() => {
  'use strict';

  const IST = 19800;                // UTC+5:30, no DST
  const PRE = 120, POST = 45;       // seconds a train sits at its origin before departure / at its terminus after arrival
  const DWELL = 20;                 // seconds stopped at each intermediate station
  const KX = 111320 * Math.cos(19.1 * Math.PI / 180), KY = 110540;
  const CAR_M = { rail: 20.5, metro: 22, ld: 23.6 };   // ld: LHB coach over buffers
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
  const SOLID_Z = 14, HI_Z = 16;                              // cars replace dots from SOLID_Z; detailed models from HI_Z
  const CAR_DIM = { rail: [20.7, 3.66, 4.15], metro: [22, 3.2, 3.9], ld: [20.7, 3.66, 4.15] };   // model length, width, height in metres
  // metro decks on viaducts and Line 3 in its tunnel, in metres above the street (one height per line: depots and
  // ramps at the ends are not modelled)
  // lines with track but no trains, and why: Monorail suspended since 20 Sep 2025, no restart before 2027 (MMRDA, Nov 2026)
  const NOT_RUNNING = { MONO: 'suspended' };
  const ELEV = { M1: 13, M2A: 13, M2B: 13, M7: 13, NM1: 11, MONO: 10, M3: -14 };
  const NOSE = { ld_wap5: ['flat', 0.004], ld_wap7: ['flat', 0.004], ld_wdp4d: ['flat', 0.004], ld_vb: ['raked', 0.03], siemens_cr: ['raked', 0.027], siemens_wr: ['raked', 0.017], bombardier: ['raked', 0.017], ac: ['flat', 0.006], medha: ['flat', 0.009] };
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
  const rakeFrom = new Map();       // trip -> the trip its rake came in as (linkTurnarounds): it keeps that livery
  function liveryOf(tr) {
    tr = rakeFrom.get(tr) || tr;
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
  let nextRake, prevRake;           // turnarounds: the trip the same rake runs next / ran before (-1: none)
  let svcCache = {};
  let selTrain = null, selStation = null, follow = false, lastStopIdx = -1;
  let map, hoverPopup, lastFrame = 0, ready = false;
  // extension point: air.js and bus.js register layers in window.MTL.layers (init, draw, tick, pick, label, select, clear, summary)
  const ext = window.MTL = window.MTL || { layers: [] };
  const clearExt = () => ext.layers.forEach((L) => L.clear && L.clear());

  /* ---------- time ---------- */
  // the map's clock: real time until setClock() moves it (ride.js time bar), then running at its speed from there
  let clock = null;                                          // { at, since, speed } in ms, or null: now
  const nowMs = () => (clock ? clock.at + (Date.now() - clock.since) * clock.speed : Date.now());
  const istDate = (offsetDays = 0) => new Date(nowMs() + IST * 1000 + offsetDays * 864e5);
  // ?debug&t=HH:MM runs the clock from that time today (testing only)
  const qs = new URLSearchParams(location.search), tq = qs.has('debug') && /^(\d\d):(\d\d)$/.exec(qs.get('t') || '');
  if (tq) clock = { at: Date.now() + ((+tq[1] * 3600 + +tq[2] * 60) - ((Date.now() / 1000 + IST) % 86400)) * 1000, since: Date.now(), speed: 1 };
  const nowSec = () => ((nowMs() / 1000 + IST) % 86400 + 86400) % 86400;
  // sec: seconds into today, or null for back to now
  function setClock(sec, speed = 1) {
    clock = sec === null ? null : { at: nowMs() + (sec - nowSec()) * 1000, since: Date.now(), speed };
    lastFrame = 0;
    if (ready) { draw(); tick(nowSec()); }
  }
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
    const gap = rel[i + 1] - rel[i], dwell = tp[4] ? Math.min(tp[4][i + 1], gap * 0.6) : Math.min(DWELL, gap * 0.25), arr = rel[i + 1] - dwell;
    if (t >= arr) return { km: km[i + 1], i: i + 1, phase: 'dwell' };
    const f = (t - rel[i]) / Math.max(1, arr - rel[i]);
    const progress = profile(f);
    return { km: km[i] + (km[i + 1] - km[i]) * progress, i, phase: 'run', progress };
  }

  // long-distance trips (data/longdist.json, RailRadar) carry their coach kinds, front first: tr[9] 'wap7,lhb_eog,...'
  const ldKinds = new Map();
  const kindsOf = (tr) => { let k = ldKinds.get(tr); if (!k) ldKinds.set(tr, k = tr[9].split(',')); return k; };
  const carsOf = (tr) => (tr[0] === 'LD' ? kindsOf(tr).length : tr[6] & 4 ? 15 : CARS[tr[0]] || 6);
  // The timetable puts a train's head at the station point, the middle of the platform. A real rake stops with its cab
  // at the far end so it fills the platform: move the head forward by half the rake's length, never past the track's end.
  // Compute each platform berth before interpolation. Clamping after interpolation
  // makes trains stick at a terminus and then depart at cruising speed.
  // berthOf: where the head stands at stop i, on arrival or (Wadala, where the trailing cab leads after the stop) to depart.
  const lenOf = (tr) => carsOf(tr) * CAR_M[lineById[tr[0]].mode] / 1000;
  function berthOf(tr, tp, i, departing) {
    const sh = net.shapes[tp[3]], len = lenOf(tr), km = tp[2][i];
    if (sh.turn != null && Math.abs(km - sh.turn) <= 0.00051) return sh.turn + (departing ? len : 0);
    return Math.min(sh.d.at(-1), Math.max(sh.d[0] + len, km + len / 2));
  }
  function headAtPlatformEnd(tr, tp, loc) {
    loc.km = berthOf(tr, tp, loc.i, loc.phase === 'run');
    if (loc.phase === 'run') loc.km += (berthOf(tr, tp, loc.i + 1, false) - loc.km) * loc.progress;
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
        // tr[8]: a long-distance train parked before departure. A rake that turns round waits at the platform from its
        // arrival as its next trip, and is drawn only as that trip from then on.
        const nx = off === 0 ? nextRake[ti] : -1, pv = off === 0 ? prevRake[ti] : -1;
        if (t < s - (pv >= 0 ? tripStart[ti] - tripEnd[pv] : tr[8] || PRE) || t > e + (nx >= 0 ? 0 : POST) || (nx >= 0 && t >= e)) continue;
        out.push({ key: `${ti}:${off}`, ti, off, loc: headAtPlatformEnd(tr, tpls[tr[4]], locate(tpls[tr[4]], t - s)) });
      }
    }
    return out;
  }

  // Reserve the full length of each rake, including its tail. Test the actual
  // polyline segments so the result doesn't depend on the spacing of samples.
  function occupied(x) {
    const lo = x.km - x.len, hi = x.km + x.look;
    const { c, d } = x.sh;
    let i = 0, j = d.length;
    while (i < j) { const mid = (i + j) >> 1; if (d[mid] <= lo) i = mid + 1; else j = mid; }
    const pts = [shapePoint(x.sh, lo)];
    while (i < d.length && d[i] < hi) pts.push(c[i++]);
    pts.push(shapePoint(x.sh, hi));
    return pts.map(([lon, lat]) => [lon * KX, lat * KY]);
  }
  function overlaps(x, o) {
    if (x.z !== o.z || Math.abs(x.x - o.x) > x.radius + o.radius || Math.abs(x.y - o.y) > x.radius + o.radius) return false;
    const a = x.pts ||= occupied(x), b = o.pts ||= occupied(o);
    const near = (p, u, dx, dy, l2) => {
      const px = p[0] - u[0], py = p[1] - u[1], t = Math.max(0, Math.min(1, (px * dx + py * dy) / l2));
      return (px - t * dx) ** 2 + (py - t * dy) ** 2 < 3.4 ** 2;
    };
    for (let i = 1; i < a.length; i++) {
      const p = a[i - 1], q = a[i], dx = q[0] - p[0], dy = q[1] - p[1], l2 = dx * dx + dy * dy;
      if (!l2) continue;
      for (let j = 1; j < b.length; j++) {
        const u = b[j - 1], v = b[j], ex = v[0] - u[0], ey = v[1] - u[1], m2 = ex * ex + ey * ey;
        if (!m2 || (dx * ex + dy * ey) ** 2 < 0.8 * l2 * m2) continue;  // different lines crossing
        if (near(p, u, ex, ey, m2) || near(q, u, ex, ey, m2) || near(u, p, dx, dy, l2) || near(v, p, dx, dy, l2)) return true;
        const cross = dx * ey - dy * ex;
        if (!cross) continue;
        const t = ((u[0] - p[0]) * ey - (u[1] - p[1]) * ex) / cross;
        const s = ((u[0] - p[0]) * dy - (u[1] - p[1]) * dx) / cross;
        if (t > 0 && t < 1 && s > 0 && s < 1) return true;
      }
    }
    return false;
  }

  /* ---------- how trains move ---------- */
  // The timetable says where a train should be; here it drives there. A train never runs ahead of its times, only moves
  // onto free track, brakes for what is in its way and makes up lost time at a normal speed. As nobody ever enters
  // occupied track, a train that is on the map stays on it, whole, for as long as it runs.
  const ACC = 0.0006, BRK = 0.0008, VMAX = 0.028, GAP = 0.012, MIN_DWELL = 15;   // km, seconds: 0.6 m/s2, 0.8 m/s2, 100 km/h, 12 m
  const ROOM = 0.4;                 // km to spare for a train to wait between two single-line sections
  const STUCK = 900;                // seconds without moving before a late train gives up its place and rejoins its timetable
  const CELL = 800;
  let sim = new Map(), simTime = -Infinity, simGrid = new Map(), holders = new Map(), simVisible = '';
  const gridKey = (x) => Math.floor(x.x / CELL) * 100000 + Math.floor(x.y / CELL);
  // x: a train's body from its tail to `look` km ahead of its head, for overlaps()
  function body(q, km, look = 0) {
    const x = { q, sh: q.sh, len: q.len, z: q.z, km, look, radius: (q.len + look) * 500 + 3 };
    const p = shapePoint(q.sh, km + (look - q.len) / 2);
    x.x = p[0] * KX; x.y = p[1] * KY;
    return x;
  }
  // OSM draws some neighbouring tracks less than a train's width apart. Trains side by side are in each other's way only
  // near a place where their tracks join or cross on the level, not at a flyover (net.shapes[].f, build.py). Opposite metro
  // tracks that cross are one above the other.
  const JOIN = 0.1;                                          // km to look either side of where they touch
  function meets(x, o) {
    const known = (x.sh.near ||= new Map()).get(o.sh) || x.sh.near.set(o.sh, new Map()).get(o.sh);
    const other = occupied({ sh: o.sh, km: o.km + 2 * JOIN, len: o.len + 4 * JOIN, look: o.look });
    const to = (other, km, limit, metro) => {
      const [lon, lat] = shapePoint(x.sh, km), px = lon * KX, py = lat * KY;
      for (let i = 1; i < other.length; i++) {
        const u = other[i - 1], ex = other[i][0] - u[0], ey = other[i][1] - u[1], m2 = ex * ex + ey * ey;
        if (!m2) continue;
        const t = Math.max(0, Math.min(1, ((px - u[0]) * ex + (py - u[1]) * ey) / m2));
        if ((px - u[0] - t * ex) ** 2 + (py - u[1] - t * ey) ** 2 >= limit * limit) continue;
        if (!metro) return true;
        const b = shapePoint(x.sh, km + 0.005), a = shapePoint(x.sh, km - 0.005);
        if ((b[0] - a[0]) * KX * ex + (b[1] - a[1]) * KY * ey > 0) return true;
      }
      return false;
    };
    for (let b = Math.floor((x.km - x.len) * 100); b <= Math.ceil((x.km + x.look) * 100); b++) {
      if (!to(o.pts, b / 100, 4)) continue;
      let joined = known.get(b);
      if (joined === undefined) {
        joined = false;
        const over = x.sh.f?.some(([km, n]) => Math.abs(km - b / 100) < JOIN && o.sh.f?.some((y) => y[1] === -n));
        if (!over) for (let e = -JOIN; e <= JOIN && !joined; e += 0.005) joined = to(other, b / 100 + e, 1, x.q.metro);
        known.set(b, joined);
      }
      if (joined) return true;
    }
    return false;
  }
  function blocked(x, pass) {
    const cx = Math.floor(x.x / CELL), cy = Math.floor(x.y / CELL);
    for (let i = -1; i <= 1; i++) for (let j = -1; j <= 1; j++) {
      const g = simGrid.get((cx + i) * 100000 + cy + j);
      if (g) for (const o of g) if (o.q !== x.q && !pass?.(o.q) && overlaps(x, o) && meets(x, o)) return o.q;
    }
    return null;
  }
  function settle(q, x) {                                    // the train now stands at x
    if (q.x) { const g = simGrid.get(gridKey(q.x)); g.splice(g.indexOf(q.x), 1); }
    q.x = x;
    if (!x) return;
    q.km = x.km;
    const k = gridKey(x), g = simGrid.get(k);
    if (g) g.push(x); else simGrid.set(k, [x]);
  }
  // Single-line sections (net.shapes[].x, build.py): [from km, to km, +-section] where trains also run the other way.
  // A train takes every section up to the next place it can wait clear of them before it enters the first.
  const heldBy = (id) => { let h = holders.get(id); if (!h) holders.set(id, h = new Map()); return h; };
  const hold = (q, x) => { heldBy(Math.abs(x[2])).set(q, Math.sign(x[2])); q.held.add(x); };
  const release = (q, x) => { q.held.delete(x); if (![...q.held].some((y) => Math.abs(y[2]) === Math.abs(x[2]))) heldBy(Math.abs(x[2])).delete(q); };
  // from: first section to take, as an index into the shape's list. Takes the run or returns the section that is not free.
  function takeRun(q, from) {
    const S = q.sh.x, run = [];
    for (let i = from; i < S.length && (i === from || S[i][0] < S[i - 1][1] + q.len + ROOM); i++) run.push(S[i]);
    const berth = q.stops.at(-1)[0];
    for (const x of run) {
      const last = x[1] > berth - q.len && x[0] < berth;     // the platform it ends at: nobody else may be bound for it
      for (const [o, dir] of heldBy(Math.abs(x[2]))) if (o !== q && (last || dir !== Math.sign(x[2]))) return x;
    }
    // and no train may stand in the way, all along the run and a train's length beyond, unless it leaves by the same way
    const end = Math.min(run.at(-1)[1] + q.len + 0.03, berth), CHUNK = 0.4;
    const ahead = (o) => [...o.held].some((y) => run.some((x) => x[2] === y[2]));
    for (let a = q.km; a < end; a += CHUNK) {
      const b = Math.min(a + CHUNK, end);
      const p = { q, sh: q.sh, z: q.z, km: b, len: b - a, look: 0, radius: (b - a) * 500 + 3 }, c = shapePoint(q.sh, (a + b) / 2);
      p.x = c[0] * KX; p.y = c[1] * KY;
      if (blocked(p, ahead)) return run[0];
    }
    for (const x of run) hold(q, x);
    return null;
  }
  function removeTrain(q) {
    settle(q, null);
    for (const x of [...q.held]) release(q, x);
    sim.delete(q.key);
  }
  // put a train where its timetable has it, if there is room for all of it
  function enter(q, km) {
    const x = body(q, km);
    if (blocked(x)) return false;
    const S = q.sh.x || [], under = S.filter((y) => y[1] > km - q.len && y[0] < km);
    if (under.some((y) => [...heldBy(Math.abs(y[2]))].some(([o, dir]) => o !== q && dir !== Math.sign(y[2])))) return false;
    for (const y of under) hold(q, y);
    settle(q, x);
    return true;
  }
  function newTrain(r) {
    const tr = trips[r.ti], tp = tpls[tr[4]], n = tp[2].length, start = tripStart[r.ti] + r.off;
    const stops = tp[2].map((_, i) => [berthOf(tr, tp, i, false), berthOf(tr, tp, i, true), start + tp[1][i]]);   // arrive km, depart km, departure
    return { key: r.key, r, sh: net.shapes[tp[3]], len: lenOf(tr), z: ELEV[tr[0]] || 0, metro: lineById[tr[0]].mode === 'metro', stops, n, held: new Set(), v: 0, late: false, next: 0, leave: null, still: 0, x: null, km: 0 };
  }
  // drive one train for dt seconds; loc is where the timetable has it
  function drive(q, loc, t, dt) {
    const target = loc.km;
    if (!q.late) {                                           // on time: the timetable knows which stop it is at or bound for
      q.next = loc.phase === 'run' ? loc.i + 1 : loc.i;
      q.leave = loc.phase === 'run' ? null : q.stops[loc.i][2];
    } else if (q.next < q.n - 1 && q.stops[q.next][0] - q.km < 0.0004) {     // late, and standing at a stop
      if (q.leave === null) q.leave = Math.max(q.stops[q.next][2], t + MIN_DWELL);
      if (t >= q.leave) {
        q.leave = null;
        if (q.stops[q.next][1] > q.stops[q.next][0] + 0.001) settle(q, body(q, q.stops[q.next][1]));   // change of ends
        q.next++;
      }
    }
    // change of ends on time (Wadala): same place, other cab
    if (!q.late && q.sh.turn != null && q.km <= q.sh.turn + 1e-6 && target > q.sh.turn) settle(q, body(q, q.sh.turn + q.len));
    const stop = q.stops[q.next][0], S = q.sh.x || [];
    for (const x of q.held) if (x[1] < q.km - q.len) release(q, x);
    let goal = Math.min(target, q.late ? stop : Infinity);
    if (goal - q.km < 1e-7) { q.v = 0; q.still = goal < target - 1e-6 && q.leave === null ? q.still + dt : 0; return; }
    const vt = q.late || !q.target ? 0 : Math.max(0, (target - q.target) / dt);   // the timetable's own speed
    // when late, start and brake like a train; close in on a moving timetable position gently
    let v = q.late ? Math.min(q.v + ACC * dt, VMAX, (goal === target ? Math.max(0, (target - (q.target ?? target)) / dt) : 0) + Math.sqrt(2 * BRK * (goal - q.km))) : VMAX * 1.3;
    v = Math.min(v, (goal - q.km) / dt);
    const reach = (u) => u * u / (2 * BRK) + GAP;            // braking distance and a margin
    // sections ahead: ask in good time, and stop short of the first until the whole run is free
    let end = Infinity;
    const ask = q.km + reach(Math.max(v, q.v)) + 0.05;
    for (let i = 0; i < S.length && S[i][0] < ask; i++) {
      if (S[i][1] <= q.km - q.len || q.held.has(S[i])) continue;
      if (takeRun(q, i)) { end = Math.max(q.km, S[i][0] - 0.005); break; }
    }
    if (end < Infinity) v = Math.min(v, Math.sqrt(2 * BRK * Math.max(0, end - q.km)), Math.max(0, end - q.km) / dt);
    const clear = (u) => {
      const km = Math.min(goal, q.km + u * dt);
      return !blocked(body(q, km, Math.max(0, Math.min(reach(u), Math.max(stop, km) - km, q.sh.d.at(-1) - km))));
    };
    if (v > 0 && !clear(v)) {                                // something ahead: brake, and never touch it
      v = Math.min(v, Math.max(0, q.v - BRK * dt));
      while (v > 0 && blocked(body(q, q.km + v * dt))) v = v < 0.0005 ? 0 : v / 2;
      if (v < 0.0005 && !clear(v)) v = 0;
    }
    if (v > 0) settle(q, body(q, q.km + v * dt));
    q.still = v > 0 ? 0 : q.still + dt;
    q.v = v;
    if (target - q.km > 0.003) q.late = true;
    else if (q.late && target - q.km < 0.0005) q.late = false;
  }
  // advance every train to time t; list: where the timetable has them (runningTrains)
  function step(list, t, dt) {
    const seen = new Map(list.map((r) => [r.key, r]));
    for (const q of [...sim.values()]) {
      let r = seen.get(q.key);
      if (!r) {                                              // its timetable is over, but it may still be on its way
        if (q.x && q.next < q.n && q.stops[q.n - 1][0] - q.km > 0.0004 && dt < 60 && visible.has(trips[q.r.ti][0])) {
          r = { key: q.key, ti: q.r.ti, off: q.r.off, loc: { km: q.stops[q.n - 1][0], i: q.n - 1, phase: 'end' } };
        } else { removeTrain(q); continue; }
      }
      q.r = r;
    }
    for (const r of list) {
      let q = sim.get(r.key);
      if (q?.x) continue;
      const before = r.off === 0 ? sim.get(`${prevRake[r.ti]}:0`) : null;
      if (before?.x) {                                       // the same rake, about to go back: only once it has arrived
        if (before.stops[before.n - 1][0] - before.km > 0.0004) continue;
        removeTrain(before);
      }
      if (!q) q = newTrain(r);
      const wait = t - q.stops[0][2];
      // due: it starts at its first platform, late if that was not free (or its rake not back) in time
      if (q.due === undefined) q.due = !!before?.x || wait < 120;
      const late = q.due && wait > 0;
      if (enter(q, late ? q.stops[0][0] : r.loc.km)) { q.late = late; q.next = 0; }
      else if (wait > STUCK) q.due = false;
      q.target = r.loc.km;
      sim.set(r.key, q);
    }
    for (const q of [...sim.values()].sort((a, b) => a.stops[0][2] - b.stops[0][2])) {
      if (!q.x) continue;
      drive(q, q.r.loc, t, dt);
      q.target = q.r.loc.km;
      if (q.still > STUCK) { const r = q.r; removeTrain(q); sim.set(q.key, Object.assign(newTrain(r), { due: false })); }
    }
  }
  // list: runningTrains(time). Small time steps carry on from the last frame. After a jump (page load, a tab left in the
  // background) the last few minutes are replayed, so that trains are where they would have been.
  const REPLAY = 480, REPLAY_STEP = 2;
  function separate(list, time) {
    const lines = [...visible].join();
    const from = time - simTime;
    if (!(from >= 0 && from < REPLAY) || lines !== simVisible) {
      sim = new Map(); simGrid = new Map(); holders = new Map(); simVisible = lines;
      simTime = time - REPLAY;
      step(runningTrains(simTime), simTime, REPLAY_STEP);
    }
    while (time - simTime > REPLAY_STEP * 1.5) { simTime += REPLAY_STEP; step(runningTrains(simTime), simTime, REPLAY_STEP); }
    if (time > simTime) { step(list, time, time - simTime); simTime = time; }
    const out = [];
    for (const q of sim.values()) {
      const { loc } = q.r, idle = loc.phase === 'wait' || loc.phase === 'end';
      if (q.x) out.push({ ...q.r, loc: { ...loc, km: q.km, held: q.late && q.v === 0 && q.leave === null, catchingUp: q.late, at: q.leave === null ? q.next - 0.5 : q.next } });
      else if (!idle && !q.due) out.push({ ...q.r, loc: { ...loc, marker: true } });
    }
    return out;
  }

  /* ---------- trains in 3D ---------- */
  // Physical dimensions stay fixed. At city scale the train dots carry visibility.
  function trainFeatures(list, zoom, bounds) {
    const heads = [], cars3d = [];
    headByKey.clear();
    const solid = zoom >= SOLID_Z && V && V.ready, lod = zoom >= HI_Z ? 'hi' : 'lo';
    for (const r of list) {
      const tr = trips[r.ti], tp = tpls[tr[4]], sh = net.shapes[tp[3]], line = lineById[tr[0]];
      const head = shapePoint(sh, r.loc.km);
      const key = r.key;
      if (bounds && !bounds.contains(head)) continue;
      const hf = { type: 'Feature', properties: { key, color: line.color, label: labelOf(tr) }, geometry: { type: 'Point', coordinates: head } };
      heads.push(hf); headByKey.set(key, hf);
      if (r.loc.marker) hf.properties.marker = true;
      if (!solid || r.loc.marker) continue;
      const cars = carsOf(tr), modelLen = CAR_DIM[line.mode][0];
      const gapKm = 0.0006, carKm = CAR_M[line.mode] / 1000 - gapKm;
      const dir = tp[2][tp[2].length - 1] >= tp[2][0] ? 1 : -1, type = rakeTypeOf(tr), y = ELEV[tr[0]] || 0, under = y < 0;
      const metro = line.mode === 'metro', parts = lod === 'hi' && !under;
      for (let c = 0; c < cars; c++) {
        const k1 = r.loc.km - dir * c * (carKm + gapKm), k0 = k1 - dir * carKm;   // k1 = front of this car
        const pf = shapePoint(sh, k1), pb = shapePoint(sh, k0);
        const dE = (pf[0] - pb[0]) * KX, dN = (pf[1] - pb[1]) * KY, L = Math.hypot(dE, dN) || 1;
        let rear = c === cars - 1 && c !== 0, v = `${type}:${c === 0 || rear ? 'cab' : 'mid'}:${lod}${under ? ':u' : ''}`;
        if (tr[0] === 'LD') {                            // each car its own kind; only locomotives and Vande Bharat ends have a cab
          const kd = kindsOf(tr)[c];
          const cab = kd === 'vb' || kd.startsWith('wap') || kd === 'wdp4d';
          rear = rear && cab;
          v = `ld_${kd}:${cab && (c === 0 || rear) ? 'cab' : 'mid'}:${lod}`;
        }
        if (pf === pb) continue;   // the rest of the rake lies beyond the mapped terminus
        const [lon, lat] = shapePoint(sh, (k0 + k1) / 2);
        const yaw = Math.atan2(dN, dE) + (rear ? Math.PI : 0);
        if (!y && ext.inTunnel?.(lon, lat, yaw, 1)) {
          if (!c) hf.properties.marker = true;
          continue;
        }
        const it = { v, lon, lat, span: L,
          y, yaw, sx: L / modelLen, sh: under ? 0 : 0.3, ref: key, k: 1 };
        cars3d.push(it);
        if (parts && (tr[0] === 'LD' ? c === 0 && v.includes('_wap') : c % 3 === 1)) cars3d.push({ ...it, v: metro ? 'part:panto_metro' : 'part:panto', sh: 0, ref: null });
        if (parts && tr[0] !== 'LD' && (metro || type === 'ac')) cars3d.push({ ...it, v: metro ? 'part:roof_ac_metro' : 'part:roof_ac', sh: 0, ref: null });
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
      // a locomotive has a cab at each end: its sides read the right way round like a coach, lettering and all
      const loco = /^ld_(wap|wdp)/.test(type);
      const cab = { sideL: { map: R(p.cab), u: loco ? undefined : [u0, 1 - u0] }, sideR: { map: R(p.cab), u: loco ? [1, -1] : [u0, 1 - u0] }, end_front: { map: R(p.front) }, end_rear: { map: R(p.back) }, roof };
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
    if (tr[0] === 'LD') return `${tr[2]} ${tr[10]}`;
    const kind = tr[0] === 'VD' ? ' MEMU' : line.mode === 'rail' ? (tr[6] & 1 ? ' fast' : ' slow') : '';
    return `${net.headsigns[tr[3]]}${kind}`;
  }
  function typeBadge(tr) {
    if (tr[0] === 'LD') return `<span class="fs m" title="${esc(tr[11])}">${esc(tr[2])}</span>`;
    if (lineById[tr[0]].mode !== 'rail') return '<span class="fs m" title="Metro">M</span>';
    if (tr[0] === 'VD') return '<span class="fs m" title="MEMU">MEMU</span>';
    const f = tr[6] & 1;
    return `<span class="fs ${f ? 'f' : 's'}" title="${f ? 'Fast' : 'Slow'}">${f ? 'F' : 'S'}</span>` + (tr[6] & 2 ? '<span class="fs ac" title="Air-conditioned">AC</span>' : '')
      + (tr[6] & 4 ? '<span class="fs c15" title="15-car rake">15</span>' : '');
  }
  function typeOf(tr) {
    const line = lineById[tr[0]];
    if (tr[0] === 'LD') return tr[11];
    if (line.mode !== 'rail') return 'Metro';
    return (tr[6] & 1 ? 'Fast' : 'Slow') + (tr[6] & 2 ? ' · AC' : '');
  }

  /* ---------- frame loop ---------- */
  let running = [], dotsEverywhere = false, lastHeads = -Infinity;
  const headByKey = new Map();
  function frame(ts) {
    requestAnimationFrame(frame);
    if (document.hidden || !ready) return;
    const z = map.getZoom();
    let every = reduceMotion ? 1000 : z >= SOLID_Z ? 0 : z >= 13 ? 50 : z >= 11 ? 120 : 250;
    if (map.isMoving()) every = Math.max(every, ext.city3d ? 33 : 160);
    if (follow && !reduceMotion) every = 0;          // chase camera: redraw every screen frame
    if (ts - lastFrame < every) return;
    lastFrame = ts;
    draw();
  }

  function draw() {
    const t = nowSec();
    running = separate(runningTrains(t), t);
    const z = map.getZoom();
    const b = z >= 12.4 ? map.getBounds() : null;
    if (b) b.extend([b.getWest() - 0.007, b.getSouth() - 0.007]).extend([b.getEast() + 0.007, b.getNorth() + 0.007]);
    const heads = trainFeatures(running, z, b);
    // MapLibre rebuilds symbol tiles on setData. Keep model movement independent of labels.
    const now = performance.now();
    ext.heads = heads.features;                      // the 3D city draws its own dots and names
    if (!ext.city3d && (z < SOLID_Z || now - lastHeads >= 120 || dotsEverywhere)) {
      map.getSource('heads').setData(heads);
      lastHeads = now;
    }
    if (V && V.failed && !dotsEverywhere) { dotsEverywhere = true; map.setLayerZoomRange('train-dots', 0, 24); }
    for (const L of ext.layers) if (L.draw) try { L.draw(z); } catch (err) { console.warn(`${L.id} draw:`, err); }
    if (selTrain && !running.some((x) => x.key === selTrain)) {
      const [ti, off] = selTrain.split(':').map(Number), nx = off === 0 ? nextRake[ti] : -1;
      if (nx >= 0 && running.some((x) => x.key === `${nx}:0`)) handOver(`${nx}:0`);
    }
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
  const FOLLOW_MS = 1400;                                    // time to fly to the vehicle
  // cam: 'chase' (drag to orbit), 'spin' (circles by itself), or one placed on the vehicle: 'cab', 'left', 'right'
  let cam = 'chase', spun = 0;
  const ONBOARD = { cab: [0, 0, 0], left: [-90, -0.035, 2.4], right: [90, -0.035, 2.4] };   // turned by, km along the train, metres out
  function setCam(name) {
    const view = { chase: [38, 62, 18.3], side: [90, 78, 18.6], sky: [0, 40, 16.2], spin: [null, 66, 17.8] }[name];
    cam = name === 'side' || name === 'sky' ? 'chase' : name; spun = performance.now();
    if (!view || !follow) return;
    if (view[0] !== null) relBearing = view[0];
    zoomSet = null;
    if (followGet) { const v = followGet(); if (v && v.zoom) zoomOff = name === 'sky' ? -2 : 0; }
    map.jumpTo({ pitch: view[1], ...(followGet ? {} : { zoom: view[2] }) });
  }
  // the eye stands h metres up and looks along `brg`, 6 degrees below level: MapLibre looks at a point on the ground
  function onboard(v) {
    const [turn, , out] = ONBOARD[cam], b = (trackBearing + turn) * Math.PI / 180, p = 84 * Math.PI / 180;
    const eye = (v.h || 0) + (v.eye || 4.6), d = eye * Math.tan(p) + out + (turn ? 0 : 3), H = map.getCanvas().clientHeight;
    const mpp = eye / Math.cos(p) / (1.5 * H);
    followCam({ center: [v.center[0] + d * Math.sin(b) / KX, v.center[1] + d * Math.cos(b) / KY], bearing: trackBearing + turn, pitch: 84,
      zoom: Math.min(21.5, Math.log2(78271.517 * Math.cos(19.1 * Math.PI / 180) / mpp)) });
  }
  let zoomOff = 0, zoomSet = null;                           // zoom chosen by the viewer, relative to v.zoom; zoom last set here
  let landing = null;                                        // [d lon, d lat, since]: where the flight there ended, off a moving vehicle
  function chaseView(r) {
    const tp = tpls[trips[r.ti][4]], sh = net.shapes[tp[3]];
    const dir = tp[2][tp[2].length - 1] >= tp[2][0] ? 1 : -1;
    const a = shapePoint(sh, r.loc.km - dir * 0.05), b = shapePoint(sh, r.loc.km + dir * 0.01);
    const tb = Math.atan2((b[0] - a[0]) * KX, (b[1] - a[1]) * KY) * 180 / Math.PI;
    return { center: shapePoint(sh, r.loc.km + dir * (ONBOARD[cam] ? ONBOARD[cam][1] : 0)), trackBearing: tb, h: ONBOARD[cam] ? Math.max(0, ELEV[trips[r.ti][0]] || 0) : 0 };   // the engine (front cab) is the follow point
  }
  const wrap = (d) => ((d % 360) + 540) % 360 - 180;
  let glide = null;                                          // [d lon, d lat, since]: what is left of a change of ends
  function chase(r, ease) {
    const v = chaseView(r), k = glide ? Math.max(0, 1 - (performance.now() - glide[2]) / 2500) : 0;
    if (k && !reduceMotion) { const f = k * k * (3 - 2 * k); v.center = [v.center[0] + glide[0] * f, v.center[1] + glide[1] * f]; } else glide = null;
    chaseTo(v, ease);
  }
  // v: { center, trackBearing, zoom?, h? }: the camera stays on center at its angle to the heading, turning smoothly.
  // h: height of the followed vehicle (aircraft) in metres. The view aims at it in the air, and zoom in stops while the
  // camera would drop below it (MapLibre's camera is 1.5 x canvas height from the centre, field of view 36.87 degrees).
  function chaseTo(v, ease) {
    trackBearing = camBearing === null || ease ? v.trackBearing : trackBearing + wrap(v.trackBearing - trackBearing) * 0.08;  // smooth turns
    if (ONBOARD[cam] && !ease) { camBearing = trackBearing; onboard(v); return; }
    if (cam === 'spin' && !ease) { const now = performance.now(); if (!pointersDown.size) relBearing = wrap(relBearing + Math.min(100, now - spun) * 0.012); spun = now; }
    const bearing = trackBearing + relBearing;
    camBearing = bearing;
    const pitch = ease ? 62 : map.getPitch(), h = v.h || 0;
    let center = v.center, zmax = 24;
    if (h > 0) {
      const p = pitch * Math.PI / 180, d = Math.min(h * Math.tan(p), 40000), b = bearing * Math.PI / 180;
      center = [v.center[0] + d * Math.sin(b) / KX, v.center[1] + d * Math.cos(b) / KY];
      zmax = Math.log2(78271.517 * Math.cos(19.1 * Math.PI / 180) * 1.5 * map.getCanvas().clientHeight * Math.cos(p) / (1.25 * h));
    }
    const z = map.getZoom();
    if (ease) {
      const zoom = Math.max(z, v.zoom || 18.3);
      zoomOff = zoom - v.zoom; zoomSet = null; landing = null;
      const opts = { center, bearing, pitch, zoom: Math.min(zoom, zmax) };
      reduceMotion ? map.jumpTo(opts) : map.easeTo({ ...opts, duration: FOLLOW_MS });
      return;
    }
    let zoom = Math.min(z, zmax);
    if (v.zoom) {                                      // a bus or an aircraft
      const c = map.getCenter(), now = performance.now();
      if (!landing) landing = reduceMotion ? [0, 0, 0] : [c.lng - center[0], c.lat - center[1], now];
      const k = 1 - Math.min(1, (now - landing[2]) / 700), f = k * k * (3 - 2 * k);
      center = [center[0] + landing[0] * f, center[1] + landing[1] * f];
      // zoom changes with v.zoom, at the distance the viewer chose
      if (zoomSet !== null && Math.abs(z - zoomSet) > 1e-3) zoomOff = zoom - v.zoom;
      zoom = Math.min(v.zoom + zoomOff, zmax);
    }
    followCam(Math.abs(zoom - z) > 1e-4 ? { center, bearing, zoom } : { center, bearing });
    zoomSet = map.getZoom();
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
    if (on) map.doubleClickZoom.disable(); else map.doubleClickZoom.enable();   // double-click leaves the follow instead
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
  // the panel's follow button reads "Stop following" while it is on; a second exit sits on the map itself, since phones
  // fold the panel away while following
  function followUI(btn, on) {
    if (!btn) return;
    btn.setAttribute('aria-pressed', String(on));
    const label = [...btn.childNodes].find((n) => n.nodeType === 3 && n.textContent.trim());
    if (label) {
      if (!btn.dataset.label) btn.dataset.label = label.textContent.trim();
      label.textContent = on ? ' Stop following ' : ` ${btn.dataset.label} `;
    }
    if (btn.nextElementSibling?.classList.contains('follow-hint')) btn.nextElementSibling.hidden = !on;
    $('unfollow').hidden = !on;
  }
  function startFollowExt(get, btn) {
    stopFollow(false);
    const t = get(); if (!t) return;
    follow = true; cam = 'chase'; followGet = get; followBtn = btn; camBearing = null; relBearing = 38;
    followUI(btn, true);
    followGestures(true); setSheet(false);
    chaseTo((!reduceMotion && get(FOLLOW_MS / 1000)) || t, true);   // to where it will be on arrival
  }
  // where the followed vehicle is, or null (view3d.js: the W A S D keys rest while following)
  ext.followed = () => {
    if (!follow) return null;
    if (followGet) { const t = followGet(); return t && t.center; }
    const r = running.find((x) => x.key === selTrain); return r ? shapePoint(net.shapes[tpls[trips[r.ti][4]][3]], r.loc.km) : null;
  };
  // the followed train for the ride bar: how far along it is, how fast, and what comes next
  ext.ride = () => {
    if (!follow) return null;
    if (followGet) return { title: $('p-title').closest('section').hidden ? '' : $('p-title').textContent };
    const [ti, off] = selTrain.split(':').map(Number), tr = trips[ti], tp = tpls[tr[4]], s0 = tripStart[ti] + off, r = running.find((x) => x.key === selTrain), t = nowSec();
    const i = r ? r.loc.phase === 'run' ? r.loc.i + 1 : Math.min(r.loc.i + 1, tp[0].length - 1) : 0;
    return { title: labelOf(tr), color: lineById[tr[0]].color, km: r && r.loc.km, t, start: s0, end: s0 + tp[1].at(-1), next: name(tp[0][i]), at: s0 + tp[1][i],
      standing: r && r.loc.phase !== 'run' ? name(tp[0][r.loc.i]) : null };
  };
  function startFollow() {
    follow = true; cam = 'chase'; camBearing = null; relBearing = 38; followBtn = $('follow');
    followUI($('follow'), true);
    followGestures(true);                               // dragging now orbits instead of moving the map away
    setSheet(false);                                    // phones: give the follow view the whole screen
    const r = running.find((x) => x.key === selTrain);
    if (r) chase(r, true); else holdAtOrigin(true);
  }
  function stopFollow(resetView) {
    if (!follow) return;
    follow = false; followGet = null;
    for (const b of [$('follow'), followBtn]) followUI(b, false);
    document.querySelectorAll('.follow-hint').forEach((h) => { h.hidden = true; });
    $('unfollow').hidden = true;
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
      if (!drag || !follow || ONBOARD[cam] || e.pointerId !== drag.id || down.size > 1) return;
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
    const moving = running.filter((r) => !r.loc.held && (r.loc.phase === 'run' || r.loc.phase === 'dwell'));
    const counts = {};
    for (const r of moving) counts[trips[r.ti][0]] = (counts[trips[r.ti][0]] || 0) + 1;
    for (const l of net.lines) {
      const el = document.querySelector(`[data-count="${l.id}"]`);
      if (el && l.running) el.textContent = visible.has(l.id) ? (counts[l.id] || 0) : '–';
    }
    for (const L of ext.layers) if (L.tick) try { L.tick(); } catch (err) { console.warn(`${L.id} tick:`, err); }
    $('summary').textContent = [`${WEEKDAY[d.getUTCDay()]} · ${moving.length} trains moving`,
      ...ext.layers.map((L) => L.summary && L.summary()).filter(Boolean)].join(' · ');
    for (const mode of ['rail', 'ld', 'metro']) {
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
    const groups = [['rail', 'Suburban rail'], ['ld', 'Long distance'], ['metro', 'Metro and monorail']].filter(([m]) => net.lines.some((l) => l.mode === m));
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
    $('t-title').innerHTML = lineDot(line) + (tr[0] === 'LD' ? esc(tr[12]) : `${hhmm(tripStart[ti])} ${name(tp[0][0])} → ${net.headsigns[tr[3]]}`);
    const bits = tr[0] === 'LD' ? [`${tr[13]} → ${net.headsigns[tr[3]]}`, typeOf(tr)] : [line.name, typeOf(tr)];
    if (tr[2]) bits.push(`Train ${tr[2]}`);
    bits.push(line.approx ? 'Headway estimate' : 'Timetable estimate');
    $('t-meta').textContent = bits.join(' · ');
    $('t-stops').style.setProperty('--lc', line.color);
    $('follow').setAttribute('aria-pressed', 'false');
    show('train');
    renderTrain(nowSec());
    ext.onView && ext.onView();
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
    const plotted = running.find((r) => r.key === selTrain);
    if (plotted?.loc.catchingUp) status = `${plotted.loc.held ? 'Waiting for the track ahead to clear' : 'Catching up with the timetable'} on this map, not a reported delay. Scheduled times below.`;
    if (!plotted && loc.phase === 'run') status = `Waiting for its platform at ${name(st[0])} on this map, not a reported delay. Scheduled times below.`;
    $('t-status').textContent = status;
    const cur = plotted?.loc.catchingUp ? plotted.loc.at : loc.phase === 'run' ? loc.i + 0.5 : t - s0 < 0 ? -1 : loc.i;   // where it is drawn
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
    stopFollow(false);                 // (setting follow = false here left dragging and double-click switched off)
    setSheet(true);
    clearExt();
    selStation = si; selTrain = null;
    map.setFilter('sel-halo', ['==', ['get', 'key'], '']);
    const s = net.stations[si];
    $('s-title').textContent = s.name;
    $('s-lines').innerHTML = s.lines.map((id) => `${lineDot(lineById[id])}${lineById[id].name}`).join('<span class="sep"></span>');
    show('station');
    renderStation(nowSec());
    ext.onView && ext.onView();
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
    ext.onView && ext.onView();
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

  const esc = (x) => String(x ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

  /* ---------- map ---------- */
  function trackGeoJSON() {
    return { type: 'FeatureCollection', features: net.shapes.map((sh, i) => {
      const l = lineById[net.shape_line[i]]; if (!l || l.mode === 'ld') return null;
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
      feats.push({ type: 'Feature', properties: { c: mix(l.color, '#d5d7da', 0.62), b: y - 1.4, h: y - 0.05 }, geometry: { type: 'Polygon', coordinates: [ribbon(sh.c, 2.2)] } });
      for (const side of [-1, 1]) feats.push({ type: 'Feature', properties: { c: '#55545a', b: y - 0.05, h: y + 0.09 },
        geometry: { type: 'Polygon', coordinates: [ribbon(sh.c, 0.07, side * 0.72)] } });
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

  // Close up, the real track: ballast, sleepers and the two rails of every OSM running line and siding the trains are
  // routed on (data/rails.json), and each platform (data/platforms.json, OSM) as a 0.9 m slab with a yellow edge.
  // Widths are metres: at zoom z one metre is 2^z / 73,950 pixels here (latitude 19.1).
  const metres = (m, floor = 0) => ['interpolate', ['exponential', 2], ['zoom'], 13, Math.max(floor, m * 0.1108), 22, m * 56.72];
  function decodeP(s, f) {
    const pts = []; let i = 0, la = 0, lo = 0;
    while (i < s.length) {
      for (let k = 0; k < 2; k++) {
        let r = 0, sh = 0, b;
        do { b = s.charCodeAt(i++) - 63; r |= (b & 0x1f) << sh; sh += 5; } while (b >= 0x20);
        const d = r & 1 ? ~(r >> 1) : r >> 1;
        if (k === 0) la += d; else lo += d;
      }
      pts.push([lo / f, la / f]);
    }
    return pts;
  }
  function decodeKm(s, c) {                                  // distance along the line at each point (build.py encode_km)
    const out = []; let i = 0, km = 0;
    for (let n = 0; n < c.length; n++) {
      let r = 0, sh = 0, b;
      do { b = s.charCodeAt(i++) - 63; r |= (b & 0x1f) << sh; sh += 5; } while (b >= 0x20);
      km += r & 1 ? ~(r >> 1) : r >> 1;
      if (n) km += Math.floor(Math.hypot((c[n][0] - c[n - 1][0]) * KX, (c[n][1] - c[n - 1][1]) * KY) * 10 + 0.5);
      out.push(km / 1e4);
    }
    return out;
  }
  // Close up, roads at their real width the same way: asphalt by road class (OSM via the base tiles), a pavement each side,
  // white edge lines and a dashed centre line on two-way roads. Bridges and tunnels are left out: bridges.js draws decks.
  const ROAD_Z = 15.8;
  function addRoadDetail(before) {
    if (!map.getSource('openmaptiles')) return;
    const W = ['*', ['match', ['get', 'class'], 'motorway', 11, 'trunk', 10.5, 'primary', 9.5, 'secondary', 8, 'tertiary', 7,
      'minor', 5.5, 'service', 3.6, 5], ['case', ['==', ['get', 'oneway'], 1], 0.8, 1]];
    const m = (e) => ['interpolate', ['exponential', 2], ['zoom'], 13, ['*', e, 0.1108], 22, ['*', e, 56.72]];
    const filt = ['all', ['match', ['get', 'class'], ['motorway', 'trunk', 'primary', 'secondary', 'tertiary', 'minor', 'service'], true, false],
      ['!', ['match', ['get', 'brunnel'], ['bridge', 'tunnel'], true, false]]];
    // Motorway approaches need a visible surface as soon as the 3D decks appear.
    const fade = ['interpolate', ['linear'], ['zoom'], ROAD_Z, ['case', ['==', ['get', 'class'], 'motorway'], 1, 0], ROAD_Z + 0.6, 1];
    const base = { type: 'line', source: 'openmaptiles', 'source-layer': 'transportation', minzoom: 14.4, filter: filt };
    map.addLayer({ ...base, id: 'road-pavement', layout: { 'line-join': 'round', 'line-cap': 'round' },
      paint: { 'line-color': '#d4d0dc', 'line-width': m(['+', W, 3.4]), 'line-opacity': fade } }, before);
    map.addLayer({ ...base, id: 'road-asphalt', layout: { 'line-join': 'round', 'line-cap': 'round' },
      paint: { 'line-color': '#7c7f88', 'line-width': m(W), 'line-opacity': fade } }, before);
    for (const sd of [1, -1]) map.addLayer({ ...base, id: `road-edge-${sd > 0 ? 'r' : 'l'}`, minzoom: 16.5, filter: ['all', filt, ['!=', ['get', 'class'], 'service']],
      layout: { 'line-join': 'round' },
      paint: { 'line-color': '#f4f4f6', 'line-width': metres(0.15, 0.5), 'line-offset': m(['*', sd, ['-', ['/', W, 2], 0.45]]),
        'line-opacity': ['interpolate', ['linear'], ['zoom'], 16.5, 0, 17, 0.9] } }, before);
    map.addLayer({ ...base, id: 'road-centre', minzoom: 16.5,
      filter: ['all', filt, ['!=', ['get', 'oneway'], 1], ['match', ['get', 'class'], ['minor', 'service'], false, true]],
      layout: { 'line-join': 'round' },
      paint: { 'line-color': '#f4f4f6', 'line-width': metres(0.15, 0.5), 'line-dasharray': [20, 30],
        'line-opacity': ['interpolate', ['linear'], ['zoom'], 16.5, 0, 17, 0.9] } }, before);
  }
  function addTrackDetail(before) {
    addRoadDetail(before);
    const empty = { type: 'FeatureCollection', features: [] }, RZ = 15;
    map.addSource('rails', { type: 'geojson', data: empty, tolerance: 0.2 });
    map.addSource('platforms', { type: 'geojson', data: empty, tolerance: 0.2 });
    map.addLayer({ id: 'rail-ballast', type: 'line', source: 'rails', minzoom: RZ, layout: { 'line-join': 'round', 'line-cap': 'butt' },
      paint: { 'line-color': '#b3aa98', 'line-width': metres(4.4, 1.2), 'line-opacity': ['interpolate', ['linear'], ['zoom'], RZ, 0, RZ + 0.6, 1] } }, before);
    map.addLayer({ id: 'rail-sleepers', type: 'line', source: 'rails', minzoom: 17.5, layout: { 'line-join': 'round', 'line-cap': 'butt' },
      paint: { 'line-color': '#8d877c', 'line-width': metres(2.75), 'line-dasharray': [0.1, 0.13],
        'line-opacity': ['interpolate', ['linear'], ['zoom'], 17.5, 0, 18.3, 1] } }, before);
    map.addLayer({ id: 'rail-rails', type: 'line', source: 'rails', minzoom: RZ, layout: { 'line-join': 'round', 'line-cap': 'butt' },
      paint: { 'line-color': ['case', ['==', ['get', 's'], 1], '#6d7178', '#454a52'], 'line-gap-width': metres(1.676),
        'line-width': ['interpolate', ['exponential', 2], ['zoom'], RZ, 0.6, 18, 1, 20, 2.2, 22, 7],
        'line-opacity': ['interpolate', ['linear'], ['zoom'], RZ, 0, RZ + 0.6, 1] } }, before);
    map.addLayer({ id: 'platforms-3d', type: 'fill-extrusion', source: 'platforms', minzoom: 14,
      paint: { 'fill-extrusion-color': '#e2dccd', 'fill-extrusion-height': 0.9, 'fill-extrusion-base': 0, 'fill-extrusion-vertical-gradient': false,
        'fill-extrusion-opacity': ['interpolate', ['linear'], ['zoom'], 14, 0, 14.8, 1] } }, before);
    map.addLayer({ id: 'platform-edge', type: 'line', source: 'platforms', minzoom: 15.5, layout: { 'line-join': 'round' },
      paint: { 'line-color': '#ffd100', 'line-width': metres(0.6, 0.8) } }, before);
    // platform numbers as OSM records them (302 of 387 platforms), painted on the platform like a station's PF board
    map.addLayer({ id: 'platform-numbers', type: 'symbol', source: 'platforms', minzoom: 16.3, filter: ['!=', ['get', 'ref'], ''],
      layout: { 'text-field': ['concat', 'PF ', ['get', 'ref']], 'text-font': ['Noto Sans Bold'],
        'text-size': ['interpolate', ['linear'], ['zoom'], 16.3, 11, 19, 15], 'text-padding': 1, 'text-optional': true },
      paint: { 'text-color': '#111214', 'text-halo-color': '#ffd100', 'text-halo-width': 2.2 } });
    // the base map's own rail lines would show under ours, slightly off: keep them only while ours are not drawn
    for (const id of ['railway', 'railway_dashline', 'railway_service', 'railway_service_dashline']) if (map.getLayer(id)) map.setLayerZoomRange(id, map.getLayer(id).minzoom || 0, RZ + 0.6);
    Promise.all([...['data/rails.json', 'data/platforms.json'].map((u) => fetch(ext.asset(u)).then((r) => r.json())), ext.bridgesReady]).then(([rails, plats]) => {
      const lines = rails.map(([s, enc]) => [s, decodeP(enc, 1e6)]);
      map.getSource('rails').setData({ type: 'FeatureCollection', features: offDecks(lines).map(([s, c]) => ({ type: 'Feature', properties: { s },
        geometry: { type: 'LineString', coordinates: c } })) });
      indexRails(lines);
      map.getSource('platforms').setData({ type: 'FeatureCollection', features: plats.map(([enc, ref]) => ({ type: 'Feature', properties: { ref },
        geometry: { type: 'Polygon', coordinates: [decodeP(enc, 1e6)] } })) });
    }).catch((err) => console.warn('track detail unavailable:', err));
  }

  // Rails on a bridge are drawn on its deck (bridges.js); painted on the ground as well they would show beside a train
  // riding the deck. Each line is cut where it runs along a rail bridge (checked every 3 m).
  function offDecks(lines) {
    if (!ext.deckH) return lines;
    const out = [];
    const covered = (p, yaw) => ext.deckH(p[0], p[1], yaw, 1) > 0.25 || ext.inTunnel(p[0], p[1], yaw, 1);
    for (const [s, c] of lines) {
      const yawAt = (i) => Math.atan2((c[i + 1][1] - c[i][1]) * KY, (c[i + 1][0] - c[i][0]) * KX);
      let prevOn = covered(c[0], yawAt(0)), run = prevOn ? [] : [c[0]];
      const flush = () => { if (run.length > 1) out.push([s, run]); run = []; };
      for (let i = 0; i < c.length - 1; i++) {
        const a = c[i], b = c[i + 1], yaw = yawAt(i), n = Math.max(1, Math.ceil(Math.hypot((b[0] - a[0]) * KX, (b[1] - a[1]) * KY) / 3));
        for (let k = 1; k <= n; k++) {
          const p = k === n ? b : [a[0] + (b[0] - a[0]) * k / n, a[1] + (b[1] - a[1]) * k / n];
          const on = covered(p, yaw);
          if (on && !prevOn) { run.push(p); flush(); }          // a deck starts: the ground piece ends here
          else if (!on && prevOn) run = [p];                     // back on the ground
          else if (!on && k === n) run.push(p);
          prevOn = on;
        }
      }
      flush();
    }
    return out;
  }

  // Station sheds: OSM building outlines over the tracks (CSMT's platform roofs) would hide the rails while the trains draw
  // over them. A building with running rail inside its outline is left out. Rails are sampled every 8 m into a grid.
  // OpenFreeMap merges every building of one height in a tile into a single feature (one z14 tile near Masjid: 1,624
  // outlines of 5 m in one feature), and MapLibre clamps extrusion heights at 0, so a shed can be neither sunk nor
  // filtered alone: the merged feature is filtered out of 'buildings-3d' and its other outlines are redrawn from
  // 'bld-keep'. Each outline is kept by the one tile holding its centre, as tiles repeat their neighbours' edges.
  const railGrid = new Map(), RG = 0.0004;
  function indexRails(lines) {
    for (const [, c] of lines) for (let i = 0; i < c.length - 1; i++) {
      const a = c[i], b = c[i + 1], n = Math.max(1, Math.ceil(Math.hypot((b[0] - a[0]) * KX, (b[1] - a[1]) * KY) / 8));
      for (let k = 0; k < n; k++) {
        const p = [a[0] + (b[0] - a[0]) * k / n, a[1] + (b[1] - a[1]) * k / n], key = `${Math.floor(p[0] / RG)},${Math.floor(p[1] / RG)}`;
        let g = railGrid.get(key); if (!g) railGrid.set(key, g = []); g.push(p);
      }
    }
    flattenSheds();
  }
  const inside = (p, ring) => { let o = false; for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const [xi, yi] = ring[i], [xj, yj] = ring[j]; if ((yi > p[1]) !== (yj > p[1]) && p[0] < (xj - xi) * (p[1] - yi) / (yj - yi) + xi) o = !o; } return o; };
  const railHits = (ring) => {
    let x0 = 1e9, y0 = 1e9, x1 = -1e9, y1 = -1e9, hit = 0;
    for (const [x, y] of ring) { x0 = Math.min(x0, x); x1 = Math.max(x1, x); y0 = Math.min(y0, y); y1 = Math.max(y1, y); }
    for (let gx = Math.floor(x0 / RG); gx <= Math.floor(x1 / RG); gx++) for (let gy = Math.floor(y0 / RG); gy <= Math.floor(y1 / RG); gy++)
      for (const p of railGrid.get(`${gx},${gy}`) || []) if (p[0] >= x0 && p[0] <= x1 && p[1] >= y0 && p[1] <= y1 && inside(p, ring)) hit++;
    return hit;
  };
  const tileLng = (x, z) => x / 2 ** z * 360 - 180, tileLat = (y, z) => Math.atan(Math.sinh(Math.PI * (1 - 2 * y / 2 ** z))) * 180 / Math.PI;
  const shedIds = new Set(), pieceId = new Map(), keptPiece = new Set(), keep = [];
  function flattenSheds() {
    const sc = map.style?.sourceCaches?.openmaptiles;
    if (!railGrid.size || !sc || !map.getLayer('buildings-3d') || map.getZoom() < 14) return;
    let changed = false;
    const tiles = Object.values(sc._tiles).filter((t) => t.tileID.canonical.z === 14 && t.latestFeatureIndex);
    const polys = (f, t) => { const { x, y, z } = t.tileID.canonical, g = f.toGeoJSON(x, y, z).geometry;
      return g.type === 'Polygon' ? [g.coordinates] : g.type === 'MultiPolygon' ? g.coordinates : []; };
    for (const t of tiles) {                                   // find sheds
      const L = t.latestFeatureIndex.loadVTLayers().building; if (!L) continue;
      for (let i = 0; i < L.length; i++) {
        const key = `${t.tileID.key}#${i}`; if (pieceId.has(key)) continue;
        const f = L.feature(i); pieceId.set(key, f.id);
        if (f.id == null || shedIds.has(f.id)) continue;
        if (polys(f, t).some((pg) => railHits(pg[0]) >= 3)) { shedIds.add(f.id); changed = true; }
      }
    }
    for (const t of tiles) {                                   // redraw the rest of each shed's feature
      const L = t.latestFeatureIndex.loadVTLayers().building; if (!L) continue;
      const { x, y, z } = t.tileID.canonical, w = tileLng(x, z), e = tileLng(x + 1, z), n = tileLat(y, z), s = tileLat(y + 1, z);
      for (let i = 0; i < L.length; i++) {
        const key = `${t.tileID.key}#${i}`; if (keptPiece.has(key) || !shedIds.has(pieceId.get(key))) continue;
        keptPiece.add(key); changed = true;
        const f = L.feature(i), pr = f.properties;
        for (const pg of polys(f, t)) {
          const r = pg[0]; let cx = 0, cy = 0; for (const [px, py] of r) { cx += px; cy += py; } cx /= r.length; cy /= r.length;
          if (cx < w || cx >= e || cy <= s || cy > n || railHits(r) >= 3) continue;
          keep.push({ type: 'Feature', properties: { render_height: pr.render_height, render_min_height: pr.render_min_height },
            geometry: { type: 'Polygon', coordinates: pg } });
        }
      }
    }
    if (!changed) return;
    map.setFilter('buildings-3d', ['!', ['in', ['id'], ['literal', [...shedIds]]]]);
    map.getSource('bld-keep')?.setData({ type: 'FeatureCollection', features: keep });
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
    // The sea (data/sea.json, from OSM's coastline) is levelled to 0 m: the SRTM-based tiles put land where the vector
    // coast has water, and the water fill and shore roads draped over it stood up as spikes in the sea.
    const sea = fetch(ext.asset('data/sea.json')).then((r) => r.json()).then((polys) => polys.map((rings) => {
      const rs = rings.map((s) => {
        const pts = []; let i = 0, la = 0, lo = 0;
        while (i < s.length) {
          for (let k = 0; k < 2; k++) {
            let r = 0, sh = 0, b;
            do { b = s.charCodeAt(i++) - 63; r |= (b & 0x1f) << sh; sh += 5; } while (b >= 0x20);
            const d = r & 1 ? ~(r >> 1) : r >> 1;
            if (k === 0) la += d; else lo += d;
          }
          pts.push([lo / 1e5, la / 1e5]);
        }
        return pts;
      });
      const all = rs.flat();
      return { rs, bb: [Math.min(...all.map((p) => p[0])), Math.min(...all.map((p) => p[1])), Math.max(...all.map((p) => p[0])), Math.max(...all.map((p) => p[1]))] };
    })).catch(() => []);
    // Only the hills stand up. The survey (SRTM) reads buildings, trees and noise as ground, so the flat city rose in odd
    // humps and spikes: each tile gets a 3x3 median (single-pixel spikes go) and heights pass through a knee, nothing
    // under 12 m, a soft ramp to 32 m, then the real slope 22 m lower (Malabar Hill ~28 m, the national park's ridges
    // ~400 m). The sea and airports are then levelled as before. Both terrain sources share one processed tile.
    const knee = (h) => (h <= 12 ? 0 : h < 32 ? (h - 12) * (h - 12) / 40 : h - 22);
    const demCache = new Map();
    maplibregl.addProtocol('flatdem', async (params, abort) => {
      if (!demCache.has(params.url)) {
        if (demCache.size > 300) demCache.delete(demCache.keys().next().value);
        const job = flatTile(params.url); demCache.set(params.url, job);
        job.catch(() => demCache.delete(params.url));
      }
      return { data: (await demCache.get(params.url)).slice(0) };
    });
    async function flatTile(url) {
      const buf = await (await fetch(url.replace('flatdem://', 'https://'))).arrayBuffer();
      const [z, x, y] = url.match(/(\d+)\/(\d+)\/(\d+)\.png$/).slice(1).map(Number), n = 2 ** z;
      const lon = (px) => px / n * 360 - 180, lat = (py) => Math.atan(Math.sinh(Math.PI * (1 - 2 * py / n))) * 180 / Math.PI;
      const tb = [lon(x), lat(y + 1), lon(x + 1), lat(y)];
      const meets = (f) => f.bb[0] < tb[2] && f.bb[2] > tb[0] && f.bb[1] < tb[3] && f.bb[3] > tb[1];
      const hit = (await flats).filter(meets), wet = (await sea).filter(meets);
      if (typeof OffscreenCanvas === 'undefined') return buf;
      const bmp = await createImageBitmap(new Blob([buf]), { colorSpaceConversion: 'none', premultiplyAlpha: 'none' });
      const W = bmp.width, H = bmp.height, cv = new OffscreenCanvas(W, H), g = cv.getContext('2d', { willReadFrequently: true });
      g.drawImage(bmp, 0, 0);
      const img = g.getImageData(0, 0, W, H), px = img.data;
      const put = (k, e) => { const v = e + 32768; px[k] = Math.floor(v / 256); px[k + 1] = Math.floor(v) % 256; px[k + 2] = Math.round((v % 1) * 256); };  // Terrarium: R*256 + G + B/256 - 32768
      const h0 = new Float32Array(W * H);
      for (let k = 0; k < W * H; k++) h0[k] = px[k * 4] * 256 + px[k * 4 + 1] + px[k * 4 + 2] / 256 - 32768;
      const win = new Float32Array(9);
      for (let j = 0; j < H; j++) for (let i = 0; i < W; i++) {
        let c = 0;
        for (let dj = -1; dj <= 1; dj++) for (let di = -1; di <= 1; di++)
          win[c++] = h0[Math.min(H - 1, Math.max(0, j + dj)) * W + Math.min(W - 1, Math.max(0, i + di))];
        win.sort();
        put((j * W + i) * 4, knee(win[4]));
      }
      if (wet.length) {                                                 // sea mask: draw the polygons, keep pixels more than half covered
        const mc = new OffscreenCanvas(W, H), m = mc.getContext('2d');
        m.fillStyle = '#000';
        for (const f of wet) {
          m.beginPath();
          for (const r of f.rs) r.forEach(([lo, la], i) => {
            const X = ((lo + 180) / 360 * n - x) * W, Y = ((1 - Math.asinh(Math.tan(la * Math.PI / 180)) / Math.PI) / 2 * n - y) * H;
            if (i) m.lineTo(X, Y); else m.moveTo(X, Y);
          });
          m.fill('evenodd');
        }
        const a = m.getImageData(0, 0, W, H).data;
        for (let k = 0; k < W * H; k++) if (a[k * 4 + 3] >= 128) put(k * 4, 0);
      }
      for (let j = 0; j < H && hit.length; j++) {
        const la = lat(y + (j + 0.5) / H);
        for (let i = 0; i < W; i++) {
          const lo = lon(x + (i + 0.5) / W);
          for (const f of hit) {
            if (lo < f.bb[0] || lo > f.bb[2] || la < f.bb[1] || la > f.bb[3] || !inPoly(lo, la, f.r)) continue;
            put((j * W + i) * 4, knee(f.e)); break;
          }
        }
      }
      g.putImageData(img, 0, 0);
      return (await cv.convertToBlob({ type: 'image/png' })).arrayBuffer();
    }
    map = new maplibregl.Map({
      container: 'map', style: 'https://tiles.openfreemap.org/styles/positron',
      center: mobile ? [72.93, 19.08] : [72.93, 19.1], zoom: mobile ? 9.6 : 10.3, pitch: mobile ? 30 : 45, bearing: -8,
      minZoom: 8.6, maxZoom: 21.5, maxPitch: 85,
      maxBounds: [[72.4, 18.55], [73.8, 19.95]],   // MMR only: no national boundaries come into view
      antialias: true,
      attributionControl: { compact: true, customAttribution: 'Timetables: TracksideTransport (rail), reclaim.city (metro, buses) · Live: reclaim.city (BEST), OpenSky, adsb.lol, adsb.fi' },
    });
    if (new URLSearchParams(location.search).has('debug')) {
      window.__map = map;
      window.__app = { get running() { return running; }, get net() { return net; }, get trips() { return trips; }, get tpls() { return tpls; },
        shapePoint, carsOf, lineById, CAR_M, KX, KY, runningTrains, separate, get follow() { return follow; } };
    }
    map.addControl(new maplibregl.NavigationControl({ visualizePitch: true }), 'top-right');
    Object.assign(ext, { map, $, esc, show, setSheet, moveTo, overview, hhmm, istDate, nowSec, isPhone, reduceMotion, KX, KY,
      startFollowExt, stopFollow, following: () => follow, startFollow, setClock, setCam, name, pfOf, labelOf, lineDot, services, lineById,
      data: () => ({ net, tpls, trips, tripStart, running }), selection: () => ({ train: selTrain, station: selStation }),
      cam: () => cam, isLive: () => !clock, speed: () => (clock ? clock.speed : 1), selectStation, selectTrain,
      nearestStations: (lon, lat, n) => net.stations.map((s, si) => ({ si, name: s.name, km: Math.hypot((s.lon - lon) * KX, (s.lat - lat) * KY) / 1000,
        run: s.lines.some((id) => lineById[id].running), lines: s.lines.map((id) => lineById[id].name).join(', ') })).filter((s) => s.run).sort((a, b) => a.km - b.km).slice(0, n) });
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
        map.addSource('bld-keep', { type: 'geojson', data: { type: 'FeatureCollection', features: [] } });
        const { paint: bp, minzoom: bz } = map.getStyle().layers.find((l) => l.id === 'buildings-3d');
        map.addLayer({ id: 'bld-keep', type: 'fill-extrusion', source: 'bld-keep', minzoom: bz, paint: bp }, firstSymbol);
        // same colour as the tile buildings, GTA mode included
        map.on('styledata', () => { const c = map.getPaintProperty('buildings-3d', 'fill-extrusion-color');
          if (map.getLayer('bld-keep') && JSON.stringify(c) !== JSON.stringify(map.getPaintProperty('bld-keep', 'fill-extrusion-color'))) map.setPaintProperty('bld-keep', 'fill-extrusion-color', c); });
        // after a move and as building tiles arrive ('idle' never comes while trains animate)
        let shedTimer = 0;
        const sheds = () => { clearTimeout(shedTimer); shedTimer = setTimeout(flattenSheds, 300); };
        map.on('moveend', sheds);
        map.on('sourcedata', (e) => { if (e.sourceId === 'openmaptiles' && e.tile) sheds(); });
      }
      if (map.getSource('openmaptiles')) {
        // the station's own footprint: railway land tinted
        map.addLayer({ id: 'rail-land', type: 'fill', source: 'openmaptiles', 'source-layer': 'landuse', minzoom: 12.5,
          filter: ['==', ['get', 'class'], 'railway'], paint: { 'fill-color': '#ffd100', 'fill-opacity': 0.12 } }, firstSymbol);
      }
      addTrackDetail(firstSymbol);
      map.addSource('tracks', { type: 'geojson', data: trackGeoJSON() });
      const w = (rail, metro) => ['interpolate', ['linear'], ['zoom'], 9, ['case', ['get', 'metro'], metro[0], rail[0]], 14, ['case', ['get', 'metro'], metro[1], rail[1]], 17, ['case', ['get', 'metro'], metro[2], rail[2]]];
      map.addLayer({ id: 'track-casing', type: 'line', source: 'tracks', filter: ['==', ['get', 'running'], true],
        layout: { 'line-join': 'round', 'line-cap': 'round' },
        paint: { 'line-color': '#ffffff', 'line-width': w([3.2, 5.5, 5], [2.6, 4.5, 4.5]), 'line-opacity': ['interpolate', ['linear'], ['zoom'], 13.5, ['case', ['get', 'under'], 0, 1], 15, 0] } }, firstSymbol);
      map.addLayer({ id: 'track', type: 'line', source: 'tracks', layout: { 'line-join': 'round', 'line-cap': 'round' },
        paint: { 'line-color': ['get', 'color'], 'line-width': w([1.6, 3.2, 2.4], [1.3, 2.6, 2.2]),
          'line-opacity': ['interpolate', ['linear'], ['zoom'], 13.5, ['case', ['get', 'under'], 0.5, 1], 14.6, ['case', ['get', 'elev'], 0, ['get', 'under'], 0, 0.7], 15.5, ['case', ['get', 'elev'], 0, ['get', 'under'], 0, 0.45], 16.3, 0] } }, firstSymbol);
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
      map.addLayer({ id: 'train-dots', type: 'circle', source: 'heads', maxzoom: SOLID_Z,
        paint: { 'circle-radius': ['interpolate', ['linear'], ['zoom'], 9, 4, 12.3, 6.5], 'circle-color': '#ffffff',
          'circle-stroke-color': ['get', 'color'], 'circle-stroke-width': ['interpolate', ['linear'], ['zoom'], 9, 2.5, 12.3, 3.5] } });
      map.addLayer({ id: 'train-estimate', type: 'circle', source: 'heads', minzoom: SOLID_Z,
        filter: ['==', ['get', 'marker'], true],
        paint: { 'circle-radius': 5, 'circle-color': '#fff', 'circle-stroke-color': ['get', 'color'], 'circle-stroke-width': 2 } });
      map.addLayer({ id: 'train-hit', type: 'circle', source: 'heads',
        paint: { 'circle-radius': 14, 'circle-color': '#000', 'circle-opacity': 0 } });
      map.addLayer({ id: 'train-labels', type: 'symbol', source: 'heads', minzoom: 13.6,
        layout: { 'text-field': ['get', 'label'], 'text-font': ['Noto Sans Regular'], 'text-size': 11.5,
          'text-offset': [0, -2.1], 'text-allow-overlap': false, 'text-optional': true },
        paint: { 'text-color': '#16191d', 'text-halo-color': '#ffffff', 'text-halo-width': 1.4 } });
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
      // a click right on a station's icon or name board opens the station, even with trains standing at it
      const onStation = map.queryRenderedFeatures([[pt.x - 4, pt.y - 4], [pt.x + 4, pt.y + 4]], { layers: ['gta-stations', 'station-labels'].filter((id) => map.getLayer(id)) });
      if (onStation.length) return { station: onStation[0] };
      const car = V && V.ready && map.getZoom() >= SOLID_Z ? V.pick(pt, 'train', 24) : null;
      if (car && headByKey.has(car.ref)) return { train: headByKey.get(car.ref) };
      const tr = map.queryRenderedFeatures(box, { layers: ['train-hit'] });
      if (tr.length) return { train: near(tr) };
      const tryExt = (late) => { for (const L of ext.layers) { if (!L.pick || !!L.late !== late) continue; const h = L.pick(pt); if (h) return { ext: L, hit: h }; } return null; };
      const early = tryExt(false); if (early) return early;
      // GTA mode hides the dots and shows tile icons instead: either one can be clicked
      const st = map.queryRenderedFeatures(box, { layers: ['stations', 'gta-stations', 'station-labels'].filter((id) => map.getLayer(id)) });
      if (st.length) return { station: near(st) };
      return tryExt(true) || {};
    };
    // While following, clicking another vehicle or stop shows it (and ends the follow); clicking the followed vehicle or
    // empty ground changes nothing; a double-click anywhere leaves the follow.
    const isFollowed = (p) => (p.train && p.train.properties.key === selTrain) || (p.ext && p.ext.selected && p.ext.selected(p.hit));
    map.on('click', (e) => {
      let p;
      try { p = pick(e.point); } catch (err) { console.warn('pick:', err); return; }
      if (follow && (isFollowed(p) || !(p.train || p.station || p.ext))) return;
      if (p.train) selectTrain(p.train.properties.key, false);
      else if (p.station) selectStation(p.station.properties.si, false);
      else if (p.ext) { stopFollow(false); selTrain = null; selStation = null; map.setFilter('sel-halo', ['==', ['get', 'key'], '']); clearExt(); p.ext.select(p.hit, false); }
    });
    map.on('dblclick', () => { if (follow) stopFollow(true); });
    // hover: at most one pick per frame, on the latest pointer position (picking walks every car on screen)
    let hoverAt = null;
    map.on('mousemove', (e) => {
      if (!canHover) return;
      if (!hoverAt) requestAnimationFrame(() => {
        const pt = hoverAt; hoverAt = null;
        let p = {};
        try { p = pick(pt); } catch (err) { /* a layer mid-update: try again on the next move */ }
        map.getCanvas().style.cursor = p.train || p.station || p.ext ? 'pointer' : '';
        if (p.train) hoverPopup.setLngLat(p.train.geometry.coordinates).setText(p.train.properties.label).addTo(map);
        else if (p.station) hoverPopup.setLngLat(p.station.geometry.coordinates).setText(p.station.properties.name).addTo(map);
        else if (p.ext) hoverPopup.setLngLat(p.hit.at).setText(p.ext.label(p.hit)).addTo(map);
        else hoverPopup.remove();
      });
      hoverAt = e.point;
    });
    map.getCanvas().addEventListener('mouseleave', () => hoverPopup.remove());
    $('unfollow').addEventListener('click', () => stopFollow(true));
    setupOrbit();
  }

  /* ---------- long-distance trains (data/longdist.json, built by scripts/build_ld.py) ---------- */
  // appended to the suburban timetable: its stations join the nearest suburban station within 350 m, else are added
  const unpack = (sh) => { if (sh.e) { sh.c = decodeP(sh.e, 1e6); sh.d = decodeKm(sh.k, sh.c); delete sh.e; delete sh.k; } };   // build.py ships them encoded
  async function mergeLongDistance(pending) {
    const ld = await pending;
    if (!ld) return;
    ld.shapes.forEach(unpack);
    const s0 = net.shapes.length, v0 = net.services.length, h0 = net.headsigns.length, t0 = tpls.length;
    const stIx = ld.stations.map((st) => {
      let best = -1, bd = 350;
      net.stations.forEach((o, i) => { const d = Math.hypot((o.lon - st.lon) * KX, (o.lat - st.lat) * KY); if (d < bd) { bd = d; best = i; } });
      if (best < 0) { net.stations.push({ id: st.id, name: st.name, lon: st.lon, lat: st.lat, lines: ['LD'] }); return net.stations.length - 1; }
      if (!net.stations[best].lines.includes('LD')) net.stations[best].lines.push('LD');
      return best;
    });
    ld.stations.forEach((st, i) => { net.stations[stIx[i]].code = st.code; });
    net.lines.push(ld.line);
    ld.shapes.forEach((sh) => { net.shapes.push(sh); net.shape_line.push('LD'); });
    net.services.push(...ld.services); Object.assign(net.calendar, ld.calendar); net.headsigns.push(...ld.headsigns);
    for (const tp of ld.tpl) tpls.push([tp[0].map((i) => stIx[i]), tp[1], tp[2], tp[3] + s0, tp[4]]);
    for (const tr of ld.trips) trips.push([tr[0], tr[1] + v0, tr[2], tr[3] + h0, tr[4] + t0, ...tr.slice(5)]);
  }

  // At a terminus a local's rake waits a few minutes and leaves again the other way: the timetable lists that as two
  // trips, and drawing both put an arriving train onto the one waiting to leave. Each of today's arrivals is joined to
  // the earliest unclaimed departure of the same railway, AC or not, and length from the same platform (rake centres within
  // 15 m, both ends within 3 m) between TURN_MIN and TURN_MAX later, with no intervening stop (else the rake
  // has gone to a siding: both trips keep their short waits). That rake is then drawn as one train throughout.
  const TURN_MIN = 90, TURN_MAX = 30 * 60, TURN_M = 15, TURN_CELL = 30;
  function linkTurnarounds() {
    nextRake = new Int32Array(trips.length).fill(-1); prevRake = new Int32Array(trips.length).fill(-1);
    const today = services(0), deps = new Map(), arrs = [];
    const at = (ti, last) => {
      const tr = trips[ti], tp = tpls[tr[4]], sh = net.shapes[tp[3]];
      const loc = headAtPlatformEnd(tr, tp, locate(tp, last ? tp[1].at(-1) : 0));
      const len = carsOf(tr) * CAR_M[lineById[tr[0]].mode] / 1000;
      const p = shapePoint(sh, loc.km), q = shapePoint(sh, loc.km - len);
      return [(p[0] + q[0]) / 2, (p[1] + q[1]) / 2, p, q];
    };
    const sameTrack = (a, b) => {
      const near = (p, q) => Math.hypot((p[0] - q[0]) * KX, (p[1] - q[1]) * KY) < 3;
      return (near(a[2], b[3]) && near(a[3], b[2])) || (near(a[2], b[2]) && near(a[3], b[3]));
    };
    const cellKey = (p, dx = 0, dy = 0) => `${Math.floor(p[0] * KX / TURN_CELL) + dx},${Math.floor(p[1] * KY / TURN_CELL) + dy}`;
    const kind = (tr) => `${lineById[tr[0]].mode === 'rail' ? tr[0] === 'WR' || tr[0] === 'VD' ? tr[0] : 'CR' : tr[0]}|${tr[6] & 2}|${carsOf(tr)}`;
    trips.forEach((tr, ti) => {
      if (tr[0] === 'LD' || !today.has(tr[1])) return;
      const p = at(ti, false), k = `${kind(tr)}|${cellKey(p)}`;
      let g = deps.get(k); if (!g) deps.set(k, g = []); g.push([tripStart[ti], ti, p]);
      arrs.push(ti);
    });
    for (const g of deps.values()) g.sort((a, b) => a[0] - b[0]);
    arrs.sort((a, b) => tripEnd[a] - tripEnd[b]);
    const stops = new Map();                                 // every stop of today's trains: [time, trip, point] by cell
    for (const ti of arrs) {
      const tp = tpls[trips[ti][4]], sh = net.shapes[tp[3]];
      tp[2].forEach((km, pos) => { const q = shapePoint(sh, km), k = cellKey(q); let g = stops.get(k); if (!g) stops.set(k, g = []); g.push([tripStart[ti] + tp[1][pos], ti, q]); });
    }
    const busy = (p, t0, t1, a, b) => {
      for (let dx = -1; dx <= 1; dx++) for (let dy = -1; dy <= 1; dy++) for (const [tt, ti, q] of stops.get(cellKey(p, dx, dy)) || [])
        if (tt > t0 && tt < t1 && ti !== a && ti !== b && Math.hypot((q[0] - p[0]) * KX, (q[1] - p[1]) * KY) < TURN_M) return true;
      return false;
    };
    let n = 0;
    for (const ti of arrs) {
      const e = tripEnd[ti], p = at(ti, true), kd = kind(trips[ti]);
      let best = null;
      for (let dx = -1; dx <= 1; dx++) for (let dy = -1; dy <= 1; dy++) for (const d of deps.get(`${kd}|${cellKey(p, dx, dy)}`) || []) {
        if (d[0] < e + TURN_MIN) continue;
        if (d[0] > e + TURN_MAX || (best && d[0] >= best[0])) break;
        if (prevRake[d[1]] >= 0 || d[1] === ti || !sameTrack(p, d[2])) continue;
        if (busy(p, e, d[0], ti, d[1])) break;               // the platform is used before this departure: no later one either
        best = d;
      }
      if (best) { nextRake[ti] = best[1]; prevRake[best[1]] = ti; rakeFrom.set(trips[best[1]], rakeFrom.get(trips[ti]) || trips[ti]); n++; }
    }
    if (location.search.includes('debug')) {
      console.log('turnarounds linked:', n, 'of', arrs.length, 'trips');
      // ?debug: how many trains separate() has to take off or hold at a time of day, with or without turnarounds
      ext.dbgOverlap = (t, linked = true) => {
        const nx = nextRake, pv = prevRake;
        if (!linked) { nextRake = new Int32Array(trips.length).fill(-1); prevRake = nextRake; }
        const raw = runningTrains(t), kept = separate(raw, t);
        nextRake = nx; prevRake = pv;
        const ks = new Set(kept.map((r) => r.key)), at = (r) => { const tp = tpls[trips[r.ti][4]]; return shapePoint(net.shapes[tp[3]], r.loc.km).map((v) => +v.toFixed(4)); };
        return { raw: raw.length, dropped: raw.length - kept.length, held: kept.filter((r) => r.loc.held).length,
          gone: raw.filter((r) => !ks.has(r.key)).map((r) => [trips[r.ti][0], r.loc.phase, ...at(r)]) };
      };
    }
  }
  // the followed rake reaches its terminus and becomes its next trip: keep following it
  function handOver(key) {
    const keep = follow, was = cam, from = map.getCenter(), bearing = map.getBearing();
    selectTrain(key, false);
    if (!keep) return;
    startFollow(); cam = was;
    map.stop();                                              // no fly-in: same view, gliding from the old front cab to the new
    const v = chaseView(running.find((x) => x.key === key));
    glide = [from.lng - v.center[0], from.lat - v.center[1], performance.now()];
    relBearing = wrap(bearing - v.trackBearing);
  }

  /* ---------- boot ---------- */
  async function boot() {
    const ldPending = fetch(ext.asset('data/longdist.json')).then((r) => (r.ok ? r.json() : null)).catch(() => null);   // alongside the timetable
    try {
      const [n, t] = await Promise.all(['data/network.json', 'data/trips.json'].map((u) => fetch(ext.asset(u)).then((r) => {
        if (!r.ok) throw new Error(u); return r.json(); })));
      net = n; tpls = t.tpl; trips = t.trips;
    } catch (e) {
      $('summary').textContent = 'Could not load the timetable. Reload the page to try again.';
      return;
    }
    net.shapes.forEach(unpack);
    await mergeLongDistance(ldPending);
    net.lines.forEach((l) => { lineById[l.id] = l; visible.add(l.id); });
    tripStart = trips.map((tr) => tr[5]);
    tripEnd = trips.map((tr) => { const r = tpls[tr[4]][1]; return tr[5] + r[r.length - 1]; });
    linkTurnarounds();
    stationTrips = net.stations.map(() => []);
    trips.forEach((tr, ti) => tpls[tr[4]][0].forEach((si, pos) => stationTrips[si].push([ti, pos])));
    buildLineList();
    setupSearch();
    setupMap();
    ext.ready && ext.ready();
    document.querySelectorAll('[data-back]').forEach((b) => b.addEventListener('click', overview));
    document.addEventListener('keydown', (e) => {
      if (e.key !== 'Escape') return;
      if (follow) stopFollow(true); else overview();
    });
    $('follow').addEventListener('click', () => { follow ? stopFollow(true) : startFollow(); });
    $('sheet-toggle').addEventListener('click', () => setSheet($('app').classList.contains('sheet-min')));
    $('s-board').addEventListener('click', (e) => { const r = e.target.closest('tr[data-key]'); if (r) selectTrain(r.dataset.key); });
    $('s-board').addEventListener('keydown', (e) => { const r = e.target.closest('tr[data-key]'); if (r && e.key === 'Enter') selectTrain(r.dataset.key); });
  }
  boot();
})();
