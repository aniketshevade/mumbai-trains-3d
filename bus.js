/* Buses: BEST live from GPS (reclaim.city GTFS-Realtime feed); TMT, KDMT, VVMT and NMMT placed from their timetable (data/bus.json).
   Registers with app.js via window.MTL. */
(() => {
  'use strict';
  const MTL = window.MTL = window.MTL || { layers: [] };
  const FEED = 'https://maps.reclaim.city/mumbai/rt/vehicle_positions.pb';
  const TRIPS_FEED = 'https://maps.reclaim.city/mumbai/rt/trip_updates.pb';
  // Bus colours sit in a darker grade than every rail and metro line colour (CIEDE2000 distance ≥ 20 from each line
  // and ≥ 24 from each other), so a bus never wears a line's colour: the old BEST red was Metro 7's, TMT blue Metro 1's.
  const AG = {
    BEST: { name: 'BEST', color: '#6F1530', live: true },
    TMT: { name: 'TMT (Thane)', color: '#1E4A2A' },
    KDMT: { name: 'KDMT (Kalyan–Dombivli)', color: '#6E4A0E', note: 'trips before 11:00 only' },   // all its published feed has
    VVMT: { name: 'VVMT (Vasai–Virar)', color: '#13314F' },
    NMMT: { name: 'NMMT (Navi Mumbai)', color: '#584C4C' },
  };
  // A BEST bus reports a GPS fix only every few minutes (median gap ~4 min). Between fixes it moves along its route
  // line by the feed's own predicted stop times; a new fix or prediction blends in over BLEND seconds, along the line.
  // A bus never moves off its route line: what cannot be placed on it waits, and a big correction jumps.
  const POLL = 20000, BLEND = 20, STALE = 600, PRE = 60, NEAR_KM = 0.1, FIX_KM = 0.15, ROAD_KM = 0.04, VMAX = 45 / 3.6, JUMP = 400;
  // VMAX m/s; JUMP m: longest correction glided along the line
  const KX = 111320 * Math.cos(19.1 * Math.PI / 180), KY = 110540;
  const $ = (id) => document.getElementById(id);
  const esc = (x) => String(x ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

  let stopIndex = null;
  let data = null, lines = [], routeById = {}, routeLine = [], stops = null, stopsLoading = null, preds = new Map(), headings = new Map();
  let map = null, sel = null, lastDraw = 0, liveOk = null, liveAt = 0, shown = { live: 0, sched: 0 }, current = new Map();
  const visible = new Set(Object.keys(AG));
  const live = new Map();              // vehicle id -> { at, ts, trip, route, stop, status, label, brg, plan, blend, shown }

  const loaded = fetch(MTL.asset('data/bus.json')).then((r) => r.json()).then((d) => {
    data = d;
    d.routes.forEach((r, i) => { routeById[r[3]] = i; });
    lines = d.lines.map(([rs, enc, gaps]) => { const c = decode(enc); return { rs, c, d: cumKm(c), gaps: new Set(gaps) }; });
    routeLine = d.routes.map(() => -1);
    lines.forEach((l, li) => l.rs.forEach((ri) => { routeLine[ri] = li; }));
  }).catch(() => { data = null; });

  /* ---------- geometry ---------- */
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
  function cumKm(c) {
    const d = [0];
    for (let i = 1; i < c.length; i++) d.push(d[i - 1] + Math.hypot((c[i][0] - c[i - 1][0]) * KX, (c[i][1] - c[i - 1][1]) * KY) / 1000);
    return d;
  }
  // Keep the timetable distance across missing links, but never draw, snap or drive across them.
  function crossesGap(l, a, b) {
    for (const i of l.gaps) {
      if (Math.min(a, b) < l.d[i + 1] && Math.max(a, b) > l.d[i]) return true;
      // A terminal or stop between two gaps has no adjacent road to stand on.
      if (a === b && ((a <= 0 && i === 0) || (a >= l.d.at(-1) && i === l.c.length - 2)
        || (a === l.d[i] && l.gaps.has(i - 1)))) return true;
    }
    return false;
  }
  function pointAt(l, km) {
    const d = l.d, c = l.c;
    if (km <= 0) return c[0];
    if (km >= d[d.length - 1]) return c[c.length - 1];
    let lo = 0, hi = d.length - 1;
    while (hi - lo > 1) { const m = (lo + hi) >> 1; if (d[m] <= km) lo = m; else hi = m; }
    const f = (km - d[lo]) / (d[hi] - d[lo] || 1);
    return [c[lo][0] + (c[hi][0] - c[lo][0]) * f, c[lo][1] + (c[hi][1] - c[lo][1]) * f];
  }
  const bearing = (a, b) => (Math.atan2((b[0] - a[0]) * KX, (b[1] - a[1]) * KY) * 180 / Math.PI + 360) % 360;

  /* ---------- live feed: a small reader for the GTFS-Realtime fields we use ---------- */
  function readFeed(buf) {
    const u8 = new Uint8Array(buf), dv = new DataView(buf), td = new TextDecoder();
    let i = 0;
    const varint = () => { let r = 0, s = 1, b; do { b = u8[i++]; r += (b & 0x7f) * s; s *= 128; } while (b & 0x80); return r; };
    const str = (a, b) => td.decode(u8.subarray(a, b));
    function fields(end, cb) {
      while (i < end) {
        const key = varint(), f = Math.floor(key / 8), w = key & 7;
        if (w === 0) cb(f, 0, varint());
        else if (w === 2) { const len = varint(), a = i; i += len; cb(f, 2, a, a + len); }
        else if (w === 5) { const v = dv.getFloat32(i, true); i += 4; cb(f, 5, v); }
        else if (w === 1) { const v = dv.getFloat64(i, true); i += 8; cb(f, 1, v); }
        else throw new Error(`wire type ${w}`);
      }
    }
    const sub = (a, b, cb) => { const keep = i; i = a; fields(b, cb); i = keep; };
    const out = [];
    fields(u8.length, (f, w, a, b) => {
      if (f !== 2 || w !== 2) return;                                   // FeedEntity
      const v = {};
      sub(a, b, (f, w, a, b) => {
        if (f === 1 && w === 2) v.id = str(a, b);
        if (f !== 4 || w !== 2) return;                                 // VehiclePosition
        sub(a, b, (f, w, a, b) => {
          if (f === 1 && w === 2) sub(a, b, (f, w, a, b) => { if (f === 1 && w === 2) v.trip = str(a, b); if (f === 5 && w === 2) v.route = str(a, b); });
          else if (f === 2 && w === 2) sub(a, b, (f, w, x) => { if (f === 1) v.lat = x; else if (f === 2) v.lon = x; else if (f === 3) v.brg = x; });
          else if (f === 4 && w === 0) v.status = a;
          else if (f === 5 && w === 0) v.ts = a;
          else if (f === 7 && w === 2) v.stop = str(a, b);
          else if (f === 8 && w === 2) sub(a, b, (f, w, a, b) => { if (f === 2 && w === 2) v.label = str(a, b); });
        });
      });
      if (v.lat != null && v.lon != null) out.push(v);
    });
    return out;
  }
  // predicted stop times per trip from the GTFS-Realtime trip updates: trip id -> [[unix time, stop id], ...]
  function readTrips(buf) {
    const u8 = new Uint8Array(buf), td = new TextDecoder(), out = new Map();
    let i = 0;
    const varint = () => { let r = 0, s = 1, b; do { b = u8[i++]; r += (b & 0x7f) * s; s *= 128; } while (b & 0x80); return r; };
    function fields(end, cb) {
      while (i < end) {
        const key = varint(), f = Math.floor(key / 8), w = key & 7;
        if (w === 0) cb(f, 0, varint());
        else if (w === 2) { const len = varint(), a = i; i += len; cb(f, 2, a, a + len); }
        else if (w === 5) i += 4;
        else if (w === 1) i += 8;
        else throw new Error(`wire type ${w}`);
      }
    }
    const sub = (a, b, cb) => { const keep = i; i = a; fields(b, cb); i = keep; };
    fields(u8.length, (f, w, a, b) => {
      if (f !== 2 || w !== 2) return;                                   // FeedEntity
      sub(a, b, (f, w, a, b) => {
        if (f !== 3 || w !== 2) return;                                 // TripUpdate
        let trip = null; const st = [];
        sub(a, b, (f, w, a, b) => {
          if (f === 1 && w === 2) sub(a, b, (f, w, a, b) => { if (f === 1 && w === 2) trip = td.decode(u8.subarray(a, b)); });
          else if (f === 2 && w === 2) {                                // StopTimeUpdate: arrival (2) or departure (3) time, stop id (4)
            let t = 0, stop = '';
            sub(a, b, (g, w, a, b) => {
              if (g === 4 && w === 2) stop = td.decode(u8.subarray(a, b));
              else if ((g === 2 || g === 3) && w === 2) sub(a, b, (h, w, x) => { if (h === 2 && w === 0 && (!t || g === 2)) t = x; });
            });
            if (t && stop) st.push([t, stop]);
          }
        });
        if (trip && st.length) out.set(trip, st.sort((p, q) => p[0] - q[0]));
      });
    });
    return out;
  }
  function project(l, p) {                         // nearest point of route line l to p: { km along it, d off it in km }
    const c = l.c, d = l.d;
    let best = Infinity, km = 0;
    for (let i = 0; i < c.length - 1; i++) {
      if (l.gaps.has(i)) continue;
      const ax = (c[i][0] - p[0]) * KX, ay = (c[i][1] - p[1]) * KY, dx = (c[i + 1][0] - c[i][0]) * KX, dy = (c[i + 1][1] - c[i][1]) * KY;
      const L2 = dx * dx + dy * dy, t = L2 ? Math.max(0, Math.min(1, -(ax * dx + ay * dy) / L2)) : 0;
      const ex = ax + dx * t, ey = ay + dy * t, e2 = ex * ex + ey * ey;
      if (e2 < best) { best = e2; km = d[i] + (d[i + 1] - d[i]) * t; }
    }
    return { km, d: Math.sqrt(best) / 1000 };
  }
  // Every route line cut into 0.001° cells, so a live fix can be put on the nearest road any bus line follows.
  let segGrid = null;
  function snapAny(p, maxKm) {                     // nearest point on any route line within maxKm of p, or null
    if (!segGrid) {
      segGrid = new Map();
      lines.forEach((l, li) => {
        for (let i = 0; i < l.c.length - 1; i++) {
          if (l.gaps.has(i)) continue;
          const a = l.c[i], b = l.c[i + 1];
          for (let cx = Math.floor(Math.min(a[0], b[0]) * 1000); cx <= Math.floor(Math.max(a[0], b[0]) * 1000); cx++)
            for (let cy = Math.floor(Math.min(a[1], b[1]) * 1000); cy <= Math.floor(Math.max(a[1], b[1]) * 1000); cy++) {
              const k = cx * 100000 + cy; let g = segGrid.get(k); if (!g) segGrid.set(k, g = []);
              g.push(li, i);
            }
        }
      });
    }
    const cx = Math.floor(p[0] * 1000), cy = Math.floor(p[1] * 1000);
    let best = maxKm * 1000, at = null;
    for (let x = cx - 1; x <= cx + 1; x++) for (let y = cy - 1; y <= cy + 1; y++) {
      const g = segGrid.get(x * 100000 + y); if (!g) continue;
      for (let n = 0; n < g.length; n += 2) {
        const c = lines[g[n]].c, i = g[n + 1];
        const ax = (c[i][0] - p[0]) * KX, ay = (c[i][1] - p[1]) * KY, dx = (c[i + 1][0] - c[i][0]) * KX, dy = (c[i + 1][1] - c[i][1]) * KY;
        const L2 = dx * dx + dy * dy, t = L2 ? Math.max(0, Math.min(1, -(ax * dx + ay * dy) / L2)) : 0;
        const d = Math.hypot(ax + dx * t, ay + dy * t);
        if (d < best) { best = d; at = [c[i][0] + (c[i + 1][0] - c[i][0]) * t, c[i][1] + (c[i + 1][1] - c[i][1]) * t]; }
      }
    }
    return at;
  }
  // A live fix is drawn only on a road: on its own route line if within FIX_KM, else on the nearest line of any route
  // within ROAD_KM (a bus without a line, or on a diversion), else not at all (a depot, a bad GPS fix).
  function snapFix(v) {
    const ri = routeById[v.route], li = ri != null ? routeLine[ri] : -1;
    if (li >= 0) { const q = project(lines[li], v.raw); if (q.d < FIX_KM) return pointAt(lines[li], q.km); }
    return snapAny(v.raw, ROAD_KM);
  }
  const stopKm = new Map();                        // `${line}:${stop}` -> projection, shared by every bus on that line
  // The bus's timeline from its last fix through its predicted stops, along its route line. Predicted stops off the
  // line are skipped; the plan ends where progress would turn back or detour far beyond the straight distance (a
  // looping route matched twice). Without a usable prediction, or with its fix off the line, the bus waits at its fix.
  function plan(v) {
    const ri = routeById[v.route], li = ri != null ? routeLine[ri] : -1, l = li >= 0 ? lines[li] : null;
    const pts = [[v.ts, v.at, null]], ahead = preds.get(v.trip);
    if (ahead && stops) for (const [t, sid] of ahead) {
      const si = stops.index[sid];
      if (si != null && t > pts[pts.length - 1][0]) pts.push([t, [stops.stops[si][1], stops.stops[si][2]], `${li}:${si}`]);
    }
    if (pts.length < 2) return null;
    if (!l) return null;
    const pr = pts.map(([, at, key], k) => {
      if (!k) return v.fixProj || (v.fixProj = project(l, at));
      let q = stopKm.get(key); if (!q) stopKm.set(key, q = project(l, at)); return q;
    });
    if (pr[0].d >= FIX_KM) return null;
    const keep = [0];
    let dir = 0;
    for (let k = 1; k < pts.length; k++) {
      const j = keep[keep.length - 1], step = pr[k].km - pr[j].km;
      if (pr[k].d >= NEAR_KM) continue;
      if (!dir && Math.abs(step) > 0.03) dir = Math.sign(step);
      const straight = Math.hypot((pts[k][1][0] - pts[j][1][0]) * KX, (pts[k][1][1] - pts[j][1][1]) * KY);
      if (crossesGap(l, pr[j].km, pr[k].km) || (dir && step * dir < -0.03) || Math.abs(step) * 1000 > 2.5 * straight + 300) break;
      keep.push(k);
    }
    if (keep.length < 2 || !dir) return null;
    const t0 = keep.map((k) => pts[k][0]), km = keep.map((k) => pr[k].km);
    // the feed often predicts neighbouring stops a second apart: re-time so no hop runs faster than VMAX
    const t = [t0[0]];
    for (let k = 1; k < t0.length; k++) t.push(Math.max(t0[k], t[k - 1] + Math.abs(km[k] - km[k - 1]) * 1000 / VMAX));
    return { t, l, km, dir };
  }
  const far = (a, b) => Math.hypot((b[0] - a[0]) * KX, (b[1] - a[1]) * KY) > 1;
  // where the timeline puts the bus now: [position, heading (null: keep), km along its plan's line (null: off a line)]
  function target(v, nowS) {
    const P = v.plan;
    if (!P) return [v.at, null, null];
    const t = P.t;
    let i = 0; while (i < t.length - 2 && t[i + 1] <= nowS) i++;
    const f = Math.max(0, Math.min(1, (nowS - t[i]) / Math.max(1, t[i + 1] - t[i])));
    const km = P.km[i] + (P.km[i + 1] - P.km[i]) * f, s = Math.sign(P.km[i + 1] - P.km[i]) || P.dir;
    const at = pointAt(P.l, km), back = pointAt(P.l, km - 0.02 * s);
    return [at, far(back, at) ? bearing(back, at) : null, km];
  }
  function livePos(v, now) {
    const [at, brg, km] = target(v, Date.now() / 1000), l = v.plan ? v.plan.l : null;
    if (brg != null) v.brg = brg;
    const b = v.blend, k = b ? (now - b.t0) / 1000 / BLEND : 1;
    let out = at, outKm = km;
    if (k < 1) {
      const e = 1 - (1 - k) * (1 - k);
      outKm = b.km + (km - b.km) * e; out = pointAt(l, outKm);
    } else v.blend = null;
    v.shownKm = outKm; v.shownL = l;
    return out;
  }
  function replan(v, now) {
    v.plan = plan(v);
    const [, , km] = target(v, Date.now() / 1000), l = v.plan ? v.plan.l : null;
    // Correct along a connected road only. Even a short straight blend can cross a block.
    if (v.shown && l && v.shownL === l && v.shownKm != null && Math.abs(km - v.shownKm) * 1000 < JUMP && !crossesGap(l, v.shownKm, km))
      v.blend = { km: v.shownKm, t0: now };
    else v.blend = null;
  }
  async function pollLive() {
    if (document.hidden || !visible.has('BEST')) return;
    try {
      const [r, rt] = await Promise.all([fetch(FEED), fetch(TRIPS_FEED).catch(() => null), loadStops()]);
      if (!r.ok) throw new Error(r.status);
      const list = readFeed(await r.arrayBuffer()), now = performance.now(), keep = new Set();
      if (rt && rt.ok) preds = readTrips(await rt.arrayBuffer());
      for (const x of list) {
        keep.add(x.id);
        let v = live.get(x.id);
        if (v && x.ts < v.ts) continue;                                 // older than the fix we hold (a stale cached feed)
        if (!v) live.set(x.id, v = { brg: x.brg ?? 0 });
        if (v.ts !== x.ts || v.route !== x.route) v.fixProj = null;
        Object.assign(v, { raw: [x.lon, x.lat], ts: x.ts, trip: x.trip, route: x.route, stop: x.stop, status: x.status, label: x.label || x.id });
        const on = snapFix(v);
        v.hide = !on; v.at = on || v.raw;
        if (v.hide) v.shown = null;
        replan(v, now);
      }
      for (const id of [...live.keys()]) if (!keep.has(id)) live.delete(id);
      liveOk = true; liveAt = Date.now();
    } catch (e) { liveOk = false; }
  }

  /* ---------- timetable buses ---------- */
  const nowSec = () => MTL.nowSec();
  function locateSched(tp, t) {                    // t: seconds since first stop
    const km = tp[1], rel = tp[2], n = rel.length;
    if (t <= 0) return { km: km[0], i: 0, phase: 'wait' };
    let i = 0; while (i < n - 2 && rel[i + 1] <= t) i++;
    const f = Math.min(1, (t - rel[i]) / Math.max(1, rel[i + 1] - rel[i]));
    // Ease away from the stop and brake before the next one. Keep the stop times fixed.
    const ramp = Math.min(0.18, 5 / Math.max(1, rel[i + 1] - rel[i]));
    const edge = Math.min(f, 1 - f);
    const dist = (edge < ramp ? edge * edge / (2 * ramp) : edge - ramp / 2) / (1 - ramp);
    return { km: km[i] + (km[i + 1] - km[i]) * (f > 0.5 ? 1 - dist : dist), i, phase: 'run' };
  }
  let soon = null, soonAt = null, soonOf = null;                        // trips that run at some time in this minute, as [k, off]
  function schedRunning(t) {
    const out = [];
    if (!data) return out;
    const m = Math.floor(t / 60);
    if (m !== soonAt || soonOf !== data.trips.length) {
      soon = []; soonAt = m; soonOf = data.trips.length;
      for (let k = 0; k < data.trips.length; k++) {
        const t0 = data.trips[k][2], rel = data.tpl[data.trips[k][0]][2], end = rel[rel.length - 1];
        for (const off of [0, -86400]) if (m * 60 + 60 - t0 - off >= -PRE && m * 60 - t0 - off <= end) soon.push([k, off]);
      }
    }
    for (const [k, off] of soon) {
      const [ti, ri, t0] = data.trips[k], tp = data.tpl[ti];
      if (!visible.has(data.routes[ri][0])) continue;
      const rel = t - (t0 + off);
      if (rel >= -PRE && rel <= tp[2][tp[2].length - 1]) out.push({ key: `s${k}:${off}`, k, ri, tp, loc: locateSched(tp, rel), t0: t0 + off });
    }
    return out;
  }

  /* ---------- drawing ---------- */
  // From BODY_Z buses are 3D models (vehicles.js): BEST, TMT and NMMT wear their reference sheets, KDMT and VVMT a plain
  // body in their colour. Below BODY_Z they are shown as dots.
  const V = MTL.v3d, BODY_Z = 14.5, HI_Z = 16.5;
  const SHEET = { BEST: 'bus_best', TMT: 'bus_tmt', NMMT: 'bus_nmmt' };
  function defineBuses() {
    const sheet = (n) => ({ sideL: { map: `assets/vehicles/${n}_l.jpg` }, sideR: { map: `assets/vehicles/${n}_r.jpg` },
      front: { map: `assets/vehicles/${n}_f.jpg` }, rear: { map: `assets/vehicles/${n}_b.jpg` }, top: { map: `assets/vehicles/${n}_t.jpg` } });
    for (const [lod, sfx] of [['hi', ''], ['lo', '_lo']]) {
      for (const id of Object.keys(AG)) {
        const n = SHEET[id], plain = { body: AG[id].color, roof: AG[id].color, roofunit: '#d9dcdf' };
        V.define(`bus:${id}:${lod}`, n ? `bus_t${sfx}` : `bus${sfx}`, n ? sheet(n) : plain);
        V.define(`bus:${id}:${lod}:old`, n ? `bus_t${sfx}` : `bus${sfx}`, n ? sheet(n) : plain, 0.45);
      }
      if (lod === 'hi') V.define('shelter', 'shelter', Object.fromEntries([['sideL', 'l'], ['sideR', 'r'], ['front', 'f'], ['rear', 'b'], ['top', 't']]
        .map(([slot, v]) => [slot, { map: `assets/vehicles/bus_shelter_${v}.webp`, alpha: true }])));
      // BEST's Switch EiV22 double-decker sheet: ready, but the live feed does not say which buses are double-deckers
      V.define(`bus:BEST_DD:${lod}`, `bus_t_dd${sfx}`, sheet('bus_best_dd'));
    }
  }
  function draw(z) {
    if (!map || !data || !map.getSource('bus')) return;      // layers are added once bus.json has loaded
    const now = performance.now();
    if (now - lastDraw < (sel && MTL.following() ? 0 : z >= 15 ? 120 : z >= 12.5 ? 400 : 1000)) return;   // following: every frame
    lastDraw = now;
    const pts = [], bodies = [], bodiesOn = z >= BODY_Z && V && V.ready;
    const b = bodiesOn ? map.getBounds() : null;
    const lod = z >= HI_Z ? 'hi' : 'lo';
    if (b) b.extend([b.getWest() - 0.001, b.getSouth() - 0.001]).extend([b.getEast() + 0.001, b.getNorth() + 0.001]);
    current = new Map(); headings = new Map();
    shown = { live: 0, sched: 0, by: {} };
    const list = [];
    const add = (key, at, brg, agency, num, stale, sched, l, km, dir) => {
      shown.by[agency] = (shown.by[agency] || 0) + 1;
      if (b && key !== sel && !b.contains(at || pointAt(l, km))) return;
      const x = { key, at, brg: brg || 0, agency, num, stale, sched, l, km, dir };
      if (l) place(x, km);
      list.push(x);
    };
    const emit = () => {
      if (bodiesOn) queue(list, BUS_LEN);
      for (const x of list) {
        const { key, at, brg, agency, num, stale, sched } = x;
        const props = { key, a: agency, c: AG[agency].color, n: num, st: stale ? 1 : 0, s: sched ? 1 : 0, sel: key === sel ? 1 : 0 };
        const yaw = Math.PI / 2 - brg * Math.PI / 180;
        if (bodiesOn && MTL.inTunnel?.(at[0], at[1], yaw, 0)) props.tunnel = true;
        pts.push({ type: 'Feature', properties: props, geometry: { type: 'Point', coordinates: at } });
        if (bodiesOn && !props.tunnel && b.contains(at)) bodies.push({ v: `bus:${agency}:${lod}${stale ? ':old' : ''}`, lon: at[0], lat: at[1],
          yaw, span: 12, sh: 0.32, ref: key, hh: 1.6, k: 0 });
        current.set(key, at); headings.set(key, brg);
      }
    };
    if (visible.has('BEST') && MTL.isLive()) {               // live reports: only at the real time
      const nowS = Date.now() / 1000;
      for (const [id, v] of live) {
        if (v.hide) continue;
        const ri = routeById[v.route], num = ri != null ? data.routes[ri][1] : '';
        const at = v.shown = livePos(v, now);
        add(`L${id}`, at, v.brg, 'BEST', num, nowS - v.ts > STALE && !v.plan, false, v.shownL, v.shownKm, v.plan?.dir);
        shown.live++;
      }
    }
    for (const r of schedRunning(nowSec())) {
      const l = lines[r.tp[0]], km = r.loc.km;
      if (l.c.length < 2 || crossesGap(l, km, km)) continue;
      add(r.key, null, null, data.routes[r.ri][0], data.routes[r.ri][1], false, true, l, km, 1);
      shown.sched++;
    }
    emit();
    map.getSource('bus').setData({ type: 'FeatureCollection', features: pts });
    if (V) V.put('bus', bodies);
    if (V) V.put('shelter', z >= HI_Z && V.ready && stops ? shelters(map.getBounds()) : []);
  }
  // buses in one lane closer than len metres (centre to centre, heading within ~25°): the one behind moves back to len
  // behind the one ahead, a few rounds so a whole queue settles; the selected bus keeps its place
  const LANE = 1.35, BUS_LEN = 12.5;
  function place(x, km) {
    const { l, dir } = x, p = pointAt(l, km);
    const end = (d) => crossesGap(l, km, km + d) ? p : pointAt(l, km + d);
    x.km = km;
    x.brg = bearing(end(-dir * 0.006), end(dir * 0.006));
    // Physical lane offset stays constant at every zoom.
    const r = x.brg * Math.PI / 180;
    x.at = [p[0] - Math.cos(r) * LANE / KX, p[1] + Math.sin(r) * LANE / KY];
  }
  function queue(list, len) {
    const cell = 20;
    for (let round = 0; round < 3; round++) {
      const grid = new Map();
      for (const x of list) { const k = `${Math.floor(x.at[0] * KX / cell)},${Math.floor(x.at[1] * KY / cell)}`; let g = grid.get(k); if (!g) grid.set(k, g = []); g.push(x); }
      let moved = 0;
      for (const x of list) {
        const cx = Math.floor(x.at[0] * KX / cell), cy = Math.floor(x.at[1] * KY / cell), r = x.brg * Math.PI / 180, ux = Math.sin(r), uy = Math.cos(r);
        for (let i = cx - 1; i <= cx + 1; i++) for (let j = cy - 1; j <= cy + 1; j++) for (const o of grid.get(`${i},${j}`) || []) {
          if (o === x || Math.cos((o.brg - x.brg) * Math.PI / 180) < 0.9) continue;
          const dx = (o.at[0] - x.at[0]) * KX, dy = (o.at[1] - x.at[1]) * KY, along = dx * ux + dy * uy, across = Math.abs(dx * uy - dy * ux);
          if (across > 2.6 || Math.abs(along) >= len) continue;
          const back = along >= 0 ? x : o;                        // the bus whose front is behind
          if (back.key === sel || !back.l) continue;
          const km = back.km - back.dir * (len - Math.abs(along) + 0.5) / 1000;
          if (km < 0 || km > back.l.d.at(-1) || crossesGap(back.l, back.km, km)) continue;
          place(back, km);
          moved++;
        }
      }
      if (!moved) break;
    }
  }
  // Bus shelters (the user's shelter sheet) at the stops in view from HI_Z, long side along the road of a route that
  // calls there, street side towards it; a stop lying on the line is set 4 m to the left of travel (India drives left).
  const shelterAt = new Map();
  let stopRoute = null;
  function shelters(b) {
    if (!stopRoute) { stopRoute = new Map(); stops.route_stops.forEach((list, ri) => (list || []).forEach((si) => { let g = stopRoute.get(si); if (!g) stopRoute.set(si, g = []); g.push(ri); })); }
    const out = [], w = b.getWest(), e = b.getEast(), so = b.getSouth(), n = b.getNorth();
    stops.stops.forEach(([, lon, lat], si) => {
      if (lon < w || lon > e || lat < so || lat > n || out.length > 400) return;
      const ag = (stops.ids[si].split('_')[0] || '').toUpperCase();
      if (AG[ag] && !visible.has(ag)) return;
      let s = shelterAt.get(si);
      if (!s) {
        s = { lon, lat, yaw: 0 };
        // the road: the nearest line of any route that calls here (the stop point itself is often set back off the road)
        let l = null, q = null;
        for (const ri of (stopRoute.get(si) || []).slice(0, 8)) {
          const li = routeLine[ri]; if (li < 0) continue;
          const p = project(lines[li], [lon, lat]);
          if (!q || p.d < q.d) { q = p; l = lines[li]; }
        }
        if (l && q.d < 0.06) {
          const a = pointAt(l, q.km - 0.015), c = pointAt(l, q.km + 0.015), r = pointAt(l, q.km);
          const ex = (c[0] - a[0]) * KX, ny = (c[1] - a[1]) * KY, L = Math.hypot(ex, ny) || 1;
          let sx = (lon - r[0]) * KX, sy = (lat - r[1]) * KY, d = Math.hypot(sx, sy);
          if (d < 1) { sx = -ny / L; sy = ex / L; d = 1; }              // on the line: the kerb left of travel
          const off = Math.min(Math.max(d, 6), 8);                        // at the kerb: clear of the lane, not inside a building
          s.lon = r[0] + sx / d * off / KX; s.lat = r[1] + sy / d * off / KY;
          // long side along the road, street face (the model's +z) towards it: +z points to (sin yaw, -cos yaw) east/north
          s.yaw = Math.atan2(-sx, sy);
          s.road = true;
        }
        shelterAt.set(si, s);
      }
      if (!s.road) return;                                               // no road found to stand beside: no shelter
      out.push({ v: 'shelter', lon: s.lon, lat: s.lat, yaw: s.yaw, sh: 0.25, hh: 3 });
    });
    return out;
  }

  function linesGeoJSON() {
    return { type: 'FeatureCollection', features: lines.map((l) => {
      let start = 0;
      const coordinates = [];
      for (const i of [...l.gaps, l.c.length - 1]) {
        if (i > start) coordinates.push(l.c.slice(start, i + 1));
        start = i + 1;
      }
      return { type: 'Feature', properties: { a: data.routes[l.rs[0]][0], r: `|${l.rs.join('|')}|` },
        geometry: { type: 'MultiLineString', coordinates } };
    }) };
  }
  const colorExpr = ['match', ['get', 'a'], ...Object.entries(AG).flatMap(([k, v]) => [k, v.color]), '#777'];

  // Stop points reuse the stop directory already loaded for bus-panel stop names. Dots are neutral so they never
  // wear a bus or line colour; the agency toggles filter them with the route lines.
  function stopsGeoJSON() {
    return { type: 'FeatureCollection', features: stops.stops.map((s, i) => ({ type: 'Feature',
      properties: { i, n: titleCase(s[0]), a: stops.ids[i].split('_')[0] },
      geometry: { type: 'Point', coordinates: [s[1], s[2]] } })) };
  }
  // one name label per stop name within 250 m (both directions' stops and each operator's copy share a name), at
  // their middle; it keeps the agency of the first so the operator toggles still filter it
  function namesGeoJSON() {
    const groups = new Map(), out = [];
    stops.stops.forEach(([n, lon, lat], i) => {
      const key = n.toLowerCase(), list = groups.get(key) || [];
      let g = list.find((x) => Math.hypot((x.lon - lon) * KX, (x.lat - lat) * KY) < 250);
      if (!g) { g = { n, lon, lat, k: 0, sx: 0, sy: 0, i, a: stops.ids[i].split('_')[0] }; list.push(g); groups.set(key, list); out.push(g); }
      g.k++; g.sx += lon; g.sy += lat;
    });
    return { type: 'FeatureCollection', features: out.map((g) => ({ type: 'Feature', properties: { i: g.i, n: titleCase(g.n), a: g.a },
      geometry: { type: 'Point', coordinates: [g.sx / g.k, g.sy / g.k] } })) };
  }
  function addStopLayers() {
    if (!map || !stops || map.getLayer('bus-stops')) return;
    map.addSource('bus-stops', { type: 'geojson', data: stopsGeoJSON(), tolerance: 0.5 });
    map.addSource('bus-stop-names', { type: 'geojson', data: namesGeoJSON(), tolerance: 0.5 });
    map.addLayer({ id: 'bus-stops', type: 'circle', source: 'bus-stops', minzoom: 14,
      paint: { 'circle-radius': ['interpolate', ['linear'], ['zoom'], 14, 1.6, 16, 2.6, 18, 4],
        'circle-color': '#ffffff', 'circle-stroke-color': '#4b5563',
        'circle-stroke-width': ['interpolate', ['linear'], ['zoom'], 14, 0.8, 18, 1.4] } }, 'stations');
    // stop names from zoom 15, beside the stop's icon on whichever side has room
    map.addLayer({ id: 'bus-stop-labels', type: 'symbol', source: 'bus-stop-names', minzoom: 16.3,
      layout: { 'text-field': ['get', 'n'], 'text-font': ['Noto Sans Bold'], 'text-size': ['interpolate', ['linear'], ['zoom'], 15, 10.5, 18, 13],
        'text-variable-anchor': ['top', 'bottom', 'right', 'left'], 'text-radial-offset': ['interpolate', ['linear'], ['zoom'], 15, 0.9, 17, 1.4],
        'text-justify': 'auto', 'text-max-width': 8, 'text-padding': 2, 'text-allow-overlap': false, 'text-optional': true },
      paint: { 'text-color': '#16191d', 'text-halo-color': '#ffffff', 'text-halo-width': 1.6 } });
    applyFilter();
  }

  async function init(m) {
    map = m;
    await loaded;
    if (!data) return;
    const empty = { type: 'FeatureCollection', features: [] };
    map.addSource('bus-lines', { type: 'geojson', data: linesGeoJSON(), tolerance: 0.5 });
    map.addLayer({ id: 'bus-lines', type: 'line', source: 'bus-lines', minzoom: 12.5, layout: { 'line-join': 'round', 'line-cap': 'round' },
      paint: { 'line-color': colorExpr, 'line-width': ['interpolate', ['linear'], ['zoom'], 12.5, 0.5, 15, 1.2, 18, 2.4],
        'line-opacity': ['interpolate', ['linear'], ['zoom'], 12.5, 0.06, 15, 0.16] } }, 'track-casing');
    map.addLayer({ id: 'bus-sel-line', type: 'line', source: 'bus-lines', filter: ['==', ['get', 'r'], '-'],
      layout: { 'line-join': 'round', 'line-cap': 'round' },
      paint: { 'line-color': colorExpr, 'line-width': ['interpolate', ['linear'], ['zoom'], 10, 2.5, 15, 5, 18, 8], 'line-opacity': 0.9 } }, 'track-casing');
    map.addSource('bus', { type: 'geojson', data: empty });
    loadStops().then(addStopLayers);
    if (V) defineBuses();
    map.addLayer({ id: 'bus-dots', type: 'circle', source: 'bus', maxzoom: BODY_Z,
      paint: { 'circle-radius': ['interpolate', ['linear'], ['zoom'], 9, 1.6, 12, 3, 15, 4.5], 'circle-color': ['get', 'c'],
        'circle-stroke-color': '#ffffff', 'circle-stroke-width': ['interpolate', ['linear'], ['zoom'], 9, 0.5, 13, 1.2],
        'circle-opacity': ['case', ['==', ['get', 'st'], 1], 0.4, 1], 'circle-stroke-opacity': ['case', ['==', ['get', 'st'], 1], 0.4, 1] } }, 'stations');
    map.addLayer({ id: 'bus-tunnel', type: 'circle', source: 'bus', minzoom: BODY_Z,
      filter: ['==', ['get', 'tunnel'], true],
      paint: { 'circle-radius': 4, 'circle-color': ['get', 'c'], 'circle-opacity': 0.6 } }, 'stations');
    map.addLayer({ id: 'bus-sel', type: 'circle', source: 'bus', filter: ['==', ['get', 'sel'], 1],
      paint: { 'circle-radius': ['interpolate', ['linear'], ['zoom'], 9, 9, 16, 18], 'circle-color': 'rgba(0,0,0,0)',
        'circle-stroke-color': '#16191d', 'circle-stroke-width': 2, 'circle-pitch-alignment': 'map' } }, 'stations');
    map.addLayer({ id: 'bus-labels', type: 'symbol', source: 'bus', minzoom: 15.2,
      layout: { 'text-field': ['get', 'n'], 'text-font': ['Noto Sans Bold'], 'text-size': 11, 'text-offset': [0, -1.3], 'text-optional': true },
      paint: { 'text-color': ['get', 'c'], 'text-halo-color': '#ffffff', 'text-halo-width': 1.6 } });
    addPanel();
    $('b-follow').addEventListener('click', (e) => {
      const btn = e.currentTarget;
      if (MTL.following()) { MTL.stopFollow(true); return; }
      MTL.startFollowExt(() => (sel && current.has(sel) ? { center: current.get(sel), trackBearing: headings.get(sel) || 0, zoom: 18 } : null), btn);
    });
    pollLive();                                              // waits for the stop positions that anchor the timelines
    setInterval(pollLive, POLL);
    document.addEventListener('visibilitychange', () => { if (!document.hidden) pollLive(); });
  }

  function applyFilter() {
    const f = ['in', ['get', 'a'], ['literal', [...visible]]];
    map.setFilter('bus-lines', f);
    for (const id of ['bus-stops', 'bus-stop-labels', 'gta-bus']) if (map.getLayer(id)) map.setFilter(id, f);
    lastDraw = 0;
    if (visible.has('BEST') && !live.size) pollLive();
  }

  /* ---------- panel ---------- */
  function addPanel() {
    const li = document.createElement('li');
    li.className = 'group';
    const open = !MTL.isPhone();
    li.innerHTML = `<button type="button" class="group-toggle" aria-expanded="${open}"><span class="label">Buses</span><span class="gcount" data-gcount="bus"></span>
      <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="m6 9 6 6 6-6"/></svg></button>
      <ul${open ? '' : ' hidden'}>${Object.entries(AG).map(([id, a]) => `<li><button type="button" class="line" data-bus="${id}" aria-pressed="true">
        <span class="swatch" style="--c:${a.color}"></span><span class="lname">${a.name}${a.live ? ' <span class="live-tag">GPS</span>' : '<span class="approx" title="No live feed: placed from the timetable">≈</span>'}${a.note ? ` <span class="muted">· ${a.note}</span>` : ''}</span>
        <span class="count" data-bcount="${id}"></span></button></li>`).join('')}</ul>`;
    $('lines').appendChild(li);
    li.addEventListener('click', (e) => {
      const b = e.target.closest('button[data-bus]'); if (!b) return;
      const id = b.dataset.bus, on = !visible.has(id);
      on ? visible.add(id) : visible.delete(id);
      b.setAttribute('aria-pressed', String(on));
      applyFilter();
    });
  }

  function loadStops() {
    if (!stopsLoading) stopsLoading = fetch(MTL.asset('data/bus_stops.json')).then((r) => r.json()).then((d) => {
      stops = d; stops.index = {}; d.ids.forEach((id, i) => { stops.index[id] = i; });
    }).catch(() => { stopsLoading = null; });
    return stopsLoading;
  }
  const stopName = (si) => (stops ? stops.stops[si][0] : '');
  const titleCase = (s) => s.toLowerCase().replace(/(^|[\s(/-])([a-z])/g, (m, a, b) => a + b.toUpperCase());

  function select(hit, fly) {
    MTL.overview();
    sel = hit.key;
    MTL.show('bus'); MTL.setSheet(true);
    if (sel[0] === 'S') { renderStop(Number(sel.slice(1))); if (fly) MTL.moveTo(hit.at, Math.max(map.getZoom(), 16)); lastDraw = 0; return; }
    render();
    loadStops().then(render);
    if (fly) MTL.moveTo(hit.at, Math.max(map.getZoom(), 15.5));
    lastDraw = 0;
  }
  // A selected stop shows the routes that call there, using the same panel as a selected bus.
  function renderStop(si) {
    if (!stops || !data) return;
    const name = titleCase(stopName(si)), agency = stops.ids[si].split('_')[0];
    const routes = data.routes.map((r, i) => i).filter((i) => stops.route_stops[i] && stops.route_stops[i].includes(si));
    const color = AG[agency] ? AG[agency].color : '#777';
    $('b-title').innerHTML = `<span class="dot" style="--c:${color}"></span>${esc(name)}`;
    $('b-route').textContent = 'Bus stop';
    $('b-meta').textContent = `${AG[agency] ? AG[agency].name : agency} · ${routes.length} ${routes.length === 1 ? 'route' : 'routes'}`;
    $('b-follow').hidden = true;
    $('b-status').textContent = routes.length
      ? `Routes ${routes.slice(0, 8).map((i) => data.routes[i][1]).join(', ')}${routes.length > 8 ? '…' : ''}.`
      : 'No scheduled routes in the bundled timetable.';
    map.setFilter('bus-sel-line', routes.length ? ['any', ...routes.map((i) => ['in', `|${i}|`, ['get', 'r']])] : ['==', ['get', 'r'], '-']);
    const ol = $('b-stops');
    ol.style.setProperty('--lc', color);
    ol.innerHTML = routes.map((i) => { const r = data.routes[i];
      return `<li><time>${esc(r[1])}</time><span>${esc(titleCase(r[2]))}</span><span></span></li>`; }).join('')
      || '<li><span></span><span class="muted">No routes.</span></li>';
  }

  function render() {
    if (!sel || !data || sel[0] === 'S') return;
    $('b-follow').hidden = false;
    let ri, agency, statusText, list = [], here = -1, times = null, meta;
    if (sel[0] === 'L') {
      const v = live.get(sel.slice(1));
      if (!v) { $('b-status').textContent = 'This bus has dropped out of the live feed.'; return; }
      ri = routeById[v.route]; agency = 'BEST';
      const age = Math.round(Date.now() / 1000 - v.ts);
      meta = `BEST · bus ${esc(v.label)} · last GPS fix ${age < 90 ? age + ' s' : Math.round(age / 60) + ' min'} ago`
        + (v.plan ? ', moving since by its predicted stop times' : ', shown where it was last heard');
      const si = stops && v.stop ? stops.index[v.stop] : undefined;
      const sn = si != null ? titleCase(stopName(si)) : '';
      statusText = ri == null ? 'Not on a scheduled trip right now.' : !sn ? 'On its route.' : v.status === 1 ? `At ${sn}.` : `Next stop ${sn}.`;
      if (ri != null && stops) { list = stops.route_stops[ri]; here = si != null ? list.indexOf(si) : -1; }
    } else {
      const [k, off] = sel.slice(1).split(':').map(Number), [ti, r, t0] = data.trips[k], tp = data.tpl[ti];
      ri = r; agency = data.routes[ri][0];
      const rel = MTL.nowSec() - (t0 + off), loc = locateSched(tp, rel);
      meta = `${esc(AG[agency].name)} · placed from the timetable, not GPS`;
      list = tp[3]; times = tp[2].map((x) => t0 + off + x);
      here = loc.phase === 'wait' ? 0 : loc.i + 0.5;
      if (rel > tp[2][tp[2].length - 1]) statusText = 'Reached the end of its trip.';
      else statusText = loc.phase === 'wait' ? `Leaves ${titleCase(stopName(list[0]) || 'its first stop')} at ${MTL.hhmm(t0 + off)}.`
        : `Next stop ${titleCase(stopName(list[loc.i + 1]) || '…')} at ${MTL.hhmm(times[loc.i + 1])}.`;
    }
    const route = ri != null ? data.routes[ri] : null;
    $('b-title').innerHTML = `<span class="dot" style="--c:${AG[agency].color}"></span>${route ? esc(route[1]) : 'Bus'}`;
    $('b-route').textContent = route ? titleCase(route[2]) : '';
    $('b-meta').innerHTML = meta;
    $('b-status').textContent = statusText;
    map.setFilter('bus-sel-line', ['in', `|${ri ?? -9}|`, ['get', 'r']]);
    const ol = $('b-stops');
    ol.style.setProperty('--lc', AG[agency].color);
    ol.innerHTML = stops ? list.map((si, i) => `<li class="${i < here ? 'passed' : i === here ? 'here' : ''}"><time>${times ? MTL.hhmm(times[i]) : ''}</time><span>${esc(titleCase(stopName(si)))}</span><span></span></li>`).join('')
      : '<li><span></span><span class="muted">Loading stops…</span></li>';
    const h = ol.querySelector('.here') || ol.children[Math.ceil(here)];
    if (h) ol.scrollTop = h.offsetTop - ol.clientHeight / 2;
  }

  const layer = {
    id: 'bus', late: true, init, draw,
    tick() {
      for (const id of Object.keys(AG)) { const el = document.querySelector(`[data-bcount="${id}"]`); if (el) el.textContent = visible.has(id) ? (shown.by?.[id] || 0) : '–'; }
      const g = document.querySelector('[data-gcount="bus"]'); if (g) g.textContent = shown.live + shown.sched;
      if (sel && sel[0] !== 'S') render();
    },
    summary: () => (shown.live + shown.sched ? `${(shown.live + shown.sched).toLocaleString('en-IN')} buses` : ''),
    pick(pt) {
      if (!map || !map.getLayer('bus-dots')) return null;
      if (V && V.ready && map.getZoom() >= BODY_Z) {
        const it = V.pick(pt, 'bus', 18);
        if (it) return { key: it.ref, at: current.get(it.ref) || [it.lon, it.lat] };
      }
      const fs = map.queryRenderedFeatures([[pt.x - 8, pt.y - 8], [pt.x + 8, pt.y + 8]], { layers: ['bus-dots', 'bus-tunnel'] });
      if (!fs.length) {
        const sl = ['bus-stops', 'gta-bus', 'bus-stop-labels'].filter((id) => map.getLayer(id));   // dots, or GTA mode's icons
        const ss = sl.length ? map.queryRenderedFeatures([[pt.x - 10, pt.y - 10], [pt.x + 10, pt.y + 10]], { layers: sl }) : [];
        return ss.length ? { key: `S${ss[0].properties.i}`, at: ss[0].geometry.coordinates } : null;
      }
      const key = fs[0].properties.key;
      return { key, at: current.get(key) || fs[0].geometry.coordinates };
    },
    label(hit) {
      if (!data) return '';
      if (hit.key[0] === 'S') return titleCase(stopName(Number(hit.key.slice(1)))) || 'Bus stop';
      if (hit.key[0] === 'L') { const v = live.get(hit.key.slice(1)), ri = v && routeById[v.route]; return ri != null ? `BEST ${data.routes[ri][1]} · ${titleCase(data.routes[ri][2])}` : 'BEST bus'; }
      const [k] = hit.key.slice(1).split(':').map(Number), r = data.routes[data.trips[k][1]];
      return `${r[0]} ${r[1]} · ${titleCase(r[2])}`;
    },
    select,
    selected: (hit) => hit.key === sel,
    // search: bus stops by name, one result per name within 2.5 km (both directions' stops), with the operators there
    search(q, again) {
      if (!stops) { loadStops().then(again); return []; }
      if (!stopIndex) {
        const byName = new Map();
        stopIndex = [];
        stops.stops.forEach(([name, lon, lat], i) => {
          const n = name.toLowerCase(), ag = (stops.ids[i].split('_')[0] || '').toUpperCase();
          const near = (byName.get(n) || []).find((x) => Math.hypot((x.at[0] - lon) * KX, (x.at[1] - lat) * KY) < 2500);
          const x = near || { n, name: titleCase(name), i, at: [lon, lat], ag: new Set() };
          if (!near) { stopIndex.push(x); byName.set(n, [...(byName.get(n) || []), x]); }
          if (AG[ag]) x.ag.add(ag);
        });
      }
      return stopIndex.map((x) => ({ x, p: x.n.indexOf(q) })).filter((h) => h.p >= 0)
        .sort((a, b) => a.p - b.p || a.x.n.length - b.x.n.length).slice(0, 6)
        .map(({ x }) => ({ name: x.name, sub: `Bus stop${x.ag.size ? ' · ' + [...x.ag].join(', ') : ''}`,
          go: () => select({ key: `S${x.i}`, at: x.at }, true) }));
    },
    clear() { sel = null; lastDraw = 0; if (map && map.getLayer('bus-sel-line')) map.setFilter('bus-sel-line', ['==', ['get', 'r'], '-']); },
    status: () => ({ liveOk, liveAt }),
  };
  MTL.layers.push(layer);
  if (new URLSearchParams(location.search).has('debug')) window.__bus = { live, pollLive, project, get lines() { return lines; }, get routeById() { return routeById; }, get routeLine() { return routeLine; }, get preds() { return preds; } };
})();
