/* Buses: BEST live from GPS (reclaim.city GTFS-Realtime feed); TMT, KDMT and VVMT placed from their timetable (data/bus.json).
   Registers with app.js via window.MTL. */
(() => {
  'use strict';
  const MTL = window.MTL = window.MTL || { layers: [] };
  const FEED = 'https://maps.reclaim.city/mumbai/rt/vehicle_positions.pb';
  const AG = {
    BEST: { name: 'BEST', color: '#D7261E', live: true },
    TMT: { name: 'TMT (Thane)', color: '#1F6FB2' },
    KDMT: { name: 'KDMT (Kalyan–Dombivli)', color: '#E07B00' },
    VVMT: { name: 'VVMT (Vasai–Virar)', color: '#6B3FA0' },
  };
  const POLL = 15000, TWEEN = 12, STALE = 180, PRE = 60;
  const KX = 111320 * Math.cos(19.1 * Math.PI / 180), KY = 110540;
  const $ = (id) => document.getElementById(id);
  const esc = (x) => String(x ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

  let data = null, lines = [], routeById = {}, routeLine = [], stops = null, stopsLoading = null;
  let map = null, sel = null, lastDraw = 0, liveOk = null, liveAt = 0, shown = { live: 0, sched: 0 }, current = new Map();
  const visible = new Set(Object.keys(AG));
  const live = new Map();              // vehicle id -> { from, to, recv, ts, brg, route, stop, status, label }

  const loaded = fetch('data/bus.json').then((r) => r.json()).then((d) => {
    data = d;
    d.routes.forEach((r, i) => { routeById[r[3]] = i; });
    lines = d.lines.map(([rs, enc]) => { const c = decode(enc); return { rs, c, d: cumKm(c) }; });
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
  function livePos(v, now) {
    const k = Math.min(1, (now - v.recv) / 1000 / TWEEN), e = 1 - (1 - k) * (1 - k);
    return [v.from[0] + (v.to[0] - v.from[0]) * e, v.from[1] + (v.to[1] - v.from[1]) * e];
  }
  async function pollLive() {
    if (document.hidden || !visible.has('BEST')) return;
    try {
      const r = await fetch(FEED);
      if (!r.ok) throw new Error(r.status);
      const list = readFeed(await r.arrayBuffer()), now = performance.now(), keep = new Set();
      for (const x of list) {
        keep.add(x.id);
        const to = [x.lon, x.lat], old = live.get(x.id);
        if (old && old.ts === x.ts) { Object.assign(old, { route: x.route, stop: x.stop, status: x.status }); continue; }
        const from = old ? livePos(old, now) : to;
        const moved = Math.hypot((to[0] - from[0]) * KX, (to[1] - from[1]) * KY) > 8;
        live.set(x.id, { from, to, recv: now, ts: x.ts, brg: moved ? bearing(from, to) : x.brg ?? old?.brg ?? 0,
          route: x.route, stop: x.stop, status: x.status, label: x.label || x.id });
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
    return { km: km[i] + (km[i + 1] - km[i]) * f, i, phase: 'run' };
  }
  function schedRunning(t) {
    const out = [];
    if (!data) return out;
    for (let k = 0; k < data.trips.length; k++) {
      const [ti, ri, t0] = data.trips[k], tp = data.tpl[ti];
      if (!visible.has(data.routes[ri][0])) continue;
      const end = tp[2][tp[2].length - 1];
      for (const off of [0, -86400]) {
        const rel = t - (t0 + off);
        if (rel >= -PRE && rel <= end) out.push({ key: `s${k}:${off}`, k, ri, tp, loc: locateSched(tp, rel), t0: t0 + off });
      }
    }
    return out;
  }

  /* ---------- drawing ---------- */
  function box(c, brg, lenM, wM) {
    const r = brg * Math.PI / 180, ux = Math.sin(r), uy = Math.cos(r), h = lenM / 2, w = wM / 2;
    const p = (a, b) => [c[0] + (ux * a + uy * b) / KX, c[1] + (uy * a - ux * b) / KY];
    const ring = [p(h, w), p(h, -w), p(-h, -w), p(-h, w)]; ring.push(ring[0]);
    return [ring];
  }
  function draw(z) {
    if (!map || !data || !map.getSource('bus')) return;      // layers are added once bus.json has loaded
    const now = performance.now();
    if (now - lastDraw < (z >= 15 ? 120 : z >= 12.5 ? 400 : 1000)) return;
    lastDraw = now;
    const pts = [], bodies = [], bodiesOn = z >= 15;
    const b = bodiesOn ? map.getBounds() : null;
    current = new Map();
    shown = { live: 0, sched: 0, by: {} };
    const add = (key, at, brg, agency, num, stale, sched) => {
      const props = { key, c: AG[agency].color, n: num, st: stale ? 1 : 0, s: sched ? 1 : 0, sel: key === sel ? 1 : 0 };
      pts.push({ type: 'Feature', properties: props, geometry: { type: 'Point', coordinates: at } });
      if (bodiesOn && b.contains(at)) bodies.push({ type: 'Feature', properties: props, geometry: { type: 'Polygon', coordinates: box(at, brg, 12, 2.6) } });
      shown.by[agency] = (shown.by[agency] || 0) + 1;
      current.set(key, at);
    };
    if (visible.has('BEST')) {
      const nowS = Date.now() / 1000;
      for (const [id, v] of live) {
        const ri = routeById[v.route], num = ri != null ? data.routes[ri][1] : '';
        add(`L${id}`, livePos(v, now), v.brg, 'BEST', num, nowS - v.ts > STALE, false);
        shown.live++;
      }
    }
    for (const r of schedRunning(nowSec())) {
      const l = lines[r.tp[0]], at = pointAt(l, r.loc.km), prev = pointAt(l, Math.max(0, r.loc.km - 0.03));
      add(r.key, at, bearing(prev, at), data.routes[r.ri][0], data.routes[r.ri][1], false, true);
      shown.sched++;
    }
    map.getSource('bus').setData({ type: 'FeatureCollection', features: pts });
    map.getSource('bus-body').setData({ type: 'FeatureCollection', features: bodies });
  }

  function linesGeoJSON() {
    return { type: 'FeatureCollection', features: lines.map((l) => ({ type: 'Feature',
      properties: { a: data.routes[l.rs[0]][0], r: `|${l.rs.join('|')}|` }, geometry: { type: 'LineString', coordinates: l.c } })) };
  }
  const colorExpr = ['match', ['get', 'a'], ...Object.entries(AG).flatMap(([k, v]) => [k, v.color]), '#777'];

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
    map.addSource('bus-body', { type: 'geojson', data: empty });
    map.addLayer({ id: 'bus-dots', type: 'circle', source: 'bus', maxzoom: 15,
      paint: { 'circle-radius': ['interpolate', ['linear'], ['zoom'], 9, 1.6, 12, 3, 15, 4.5], 'circle-color': ['get', 'c'],
        'circle-stroke-color': '#ffffff', 'circle-stroke-width': ['interpolate', ['linear'], ['zoom'], 9, 0.5, 13, 1.2],
        'circle-opacity': ['case', ['==', ['get', 'st'], 1], 0.4, 1], 'circle-stroke-opacity': ['case', ['==', ['get', 'st'], 1], 0.4, 1] } }, 'stations');
    map.addLayer({ id: 'bus-body', type: 'fill-extrusion', source: 'bus-body', minzoom: 15,
      paint: { 'fill-extrusion-color': ['get', 'c'], 'fill-extrusion-height': 3.2, 'fill-extrusion-base': 0.35,
        'fill-extrusion-opacity': 0.95, 'fill-extrusion-vertical-gradient': false } }, 'stations');
    map.addLayer({ id: 'bus-sel', type: 'circle', source: 'bus', filter: ['==', ['get', 'sel'], 1],
      paint: { 'circle-radius': ['interpolate', ['linear'], ['zoom'], 9, 9, 16, 18], 'circle-color': 'rgba(0,0,0,0)',
        'circle-stroke-color': '#16191d', 'circle-stroke-width': 2, 'circle-pitch-alignment': 'map' } }, 'stations');
    map.addLayer({ id: 'bus-labels', type: 'symbol', source: 'bus', minzoom: 15.2,
      layout: { 'text-field': ['get', 'n'], 'text-font': ['Noto Sans Bold'], 'text-size': 11, 'text-offset': [0, -1.3], 'text-optional': true },
      paint: { 'text-color': ['get', 'c'], 'text-halo-color': '#ffffff', 'text-halo-width': 1.6 } });
    addPanel();
    pollLive();
    setInterval(pollLive, POLL);
    document.addEventListener('visibilitychange', () => { if (!document.hidden) pollLive(); });
  }

  function applyFilter() {
    const f = ['in', ['get', 'a'], ['literal', [...visible]]];
    map.setFilter('bus-lines', f);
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
        <span class="swatch" style="--c:${a.color}"></span><span class="lname">${a.name}${a.live ? ' <span class="live-tag">GPS</span>' : '<span class="approx" title="No live feed: placed from the timetable">≈</span>'}</span>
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
    if (!stopsLoading) stopsLoading = fetch('data/bus_stops.json').then((r) => r.json()).then((d) => {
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
    render();
    loadStops().then(render);
    if (fly) MTL.moveTo(hit.at, Math.max(map.getZoom(), 15.5));
    lastDraw = 0;
  }
  function render() {
    if (!sel || !data) return;
    let ri, agency, statusText, list = [], here = -1, times = null, meta;
    if (sel[0] === 'L') {
      const v = live.get(sel.slice(1));
      if (!v) { $('b-status').textContent = 'This bus has dropped out of the live feed.'; return; }
      ri = routeById[v.route]; agency = 'BEST';
      const age = Math.round(Date.now() / 1000 - v.ts);
      meta = `BEST · bus ${esc(v.label)} · live GPS, position ${age < 90 ? age + ' s' : Math.round(age / 60) + ' min'} old`;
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
      if (sel) render();
    },
    summary: () => (shown.live + shown.sched ? `${(shown.live + shown.sched).toLocaleString('en-IN')} buses` : ''),
    pick(pt) {
      if (!map || !map.getLayer('bus-dots')) return null;
      const fs = map.queryRenderedFeatures([[pt.x - 8, pt.y - 8], [pt.x + 8, pt.y + 8]], { layers: ['bus-dots', 'bus-body'] });
      if (!fs.length) return null;
      const key = fs[0].properties.key;
      return { key, at: current.get(key) || fs[0].geometry.coordinates };
    },
    label(hit) {
      if (!data) return '';
      if (hit.key[0] === 'L') { const v = live.get(hit.key.slice(1)), ri = v && routeById[v.route]; return ri != null ? `BEST ${data.routes[ri][1]} · ${titleCase(data.routes[ri][2])}` : 'BEST bus'; }
      const [k] = hit.key.slice(1).split(':').map(Number), r = data.routes[data.trips[k][1]];
      return `${r[0]} ${r[1]} · ${titleCase(r[2])}`;
    },
    select,
    clear() { sel = null; lastDraw = 0; if (map && map.getLayer('bus-sel-line')) map.setFilter('bus-sel-line', ['==', ['get', 'r'], '-']); },
    status: () => ({ liveOk, liveAt }),
  };
  MTL.layers.push(layer);
})();
