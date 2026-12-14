/* Mumbai trains, right now — places every suburban local and metro train by its timetable at the current IST time. */
(() => {
  'use strict';

  const IST = 19800;                // UTC+5:30, no DST
  const PRE = 120, POST = 45;       // seconds a train sits at its origin before departure / at its terminus after arrival
  const DWELL = 20;                 // seconds stopped at each intermediate station
  const KX = 111320 * Math.cos(19.1 * Math.PI / 180), KY = 110540;
  const CAR_M = { rail: 20.5, metro: 22 };
  const CARS = { WR: 12, CR: 12, HB: 12, TH: 12, PT: 12, M1: 4, M2A: 6, M2B: 6, M3: 8, M7: 6, NM1: 3 };
  const UNDERGROUND = new Set(['M3']);
  const reduceMotion = matchMedia('(prefers-reduced-motion: reduce)').matches;
  const $ = (id) => document.getElementById(id);

  let net, tpls, trips, lineById = {}, visible = new Set(), stationTrips = [];
  let tripStart, tripEnd;           // absolute seconds (service-day clock) of first / last stop
  let svcCache = {};
  let selTrain = null, selStation = null, follow = false, lastStopIdx = -1;
  let map, hoverPopup, lastFrame = 0, ready = false;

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
    const pts = [shapePoint(sh, a)];
    for (let i = 0; i < sh.d.length; i++) if (sh.d[i] > a && sh.d[i] < b) pts.push(sh.c[i]);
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

  // every train on the map now: [{key, ti, off, loc}]
  function runningTrains(t) {
    const out = [], today = services(0), yday = services(-1);
    for (const [off, svc] of [[0, today], [-86400, yday]]) {
      for (let ti = 0; ti < trips.length; ti++) {
        const tr = trips[ti];
        if (!svc.has(tr[1]) || !visible.has(tr[0])) continue;
        const s = tripStart[ti] + off, e = tripEnd[ti] + off;
        if (t < s - PRE || t > e + POST) continue;
        out.push({ key: `${ti}:${off}`, ti, off, loc: locate(tpls[tr[4]], t - s) });
      }
    }
    return out;
  }

  /* ---------- 3D bodies ---------- */
  function trainFeatures(list, zoom, bounds) {
    const mpp = 78271.517 * Math.cos(19.1 * Math.PI / 180) / Math.pow(2, zoom);
    const feats = [], heads = [];
    // on-screen size floor so trains stay visible when zoomed out, small enough not to merge into bands
    const zf = Math.min(1, Math.max(0, (zoom - 9.5) / 4.5));
    const lenPx = 10 + 14 * zf, widthPx = 3 + 9 * Math.pow(zf, 1.6);
    for (const r of list) {
      const tr = trips[r.ti], tp = tpls[tr[4]], sh = net.shapes[tp[3]], line = lineById[tr[0]];
      const head = shapePoint(sh, r.loc.km);
      const key = r.key;
      heads.push({ type: 'Feature', id: r.ti * 2 + (r.off ? 1 : 0), properties: { key, color: line.color, label: labelOf(tr) },
        geometry: { type: 'Point', coordinates: head } });
      if (bounds && !bounds.contains(head)) continue;
      const cars = CARS[tr[0]] || 6, carM = CAR_M[line.mode];
      const realLen = cars * carM / 1000;
      const lenKm = Math.max(realLen, lenPx * mpp / 1000);
      // half-width: pixel floor when zoomed out; close to a real 3.7 m car (tracks ~5 m apart) when zoomed in
      const hw = Math.max(2.2, Math.min(widthPx / 2 * mpp, 2.5 + 9 * Math.max(0, 15 - zoom))), h = Math.max(4.4, hw * 2.3);
      const dir = tp[2][tp[2].length - 1] >= tp[2][0] ? 1 : -1;
      // left-hand running: each train sits left of its direction of travel, fast trains one track further out
      const shift = sh.t ? 0 : dir * hw * (tr[6] & 1 ? 3.4 : 1.15);   // shapes on real OSM tracks need no offset
      const nCars = zoom >= 14.2 ? cars : zoom >= 12.6 ? 3 : 1;
      const gapKm = nCars > 1 ? Math.max(0.0012, 1.4 * mpp / 1000) : 0;
      const carKm = (lenKm - gapKm * (nCars - 1)) / nCars;
      const under = UNDERGROUND.has(tr[0]) ? 1 : 0;
      const detail = zoom >= 13.4;
      const ac = (tr[6] & 2) !== 0;
      const push = (a0, b0, w, z0, z1, color) => feats.push({ type: 'Feature',
        properties: { key, color, b: z0 * h, h: z1 * h, under },
        geometry: { type: 'Polygon', coordinates: [ribbon(shapeSlice(sh, Math.min(a0, b0), Math.max(a0, b0)), hw * w, shift)] } });
      for (let c = 0; c < nCars; c++) {
        const k1 = r.loc.km - dir * c * (carKm + gapKm), k0 = k1 - dir * carKm;   // k1 = front of this car
        if (!detail) { push(k0, k1, 1, 0, 1, line.color); continue; }
        // rake: undercarriage, livery band in the line colour, window band, white upper body, grey roof
        push(k0, k1, 0.78, 0, 0.2, '#2d3137');
        push(k0, k1, 1, 0.2, 0.5, line.color);
        push(k0, k1, 1, 0.5, 0.75, ac ? '#24405e' : '#28313b');
        push(k0, k1, 1, 0.75, 0.9, ac ? '#eaf1f8' : '#f2f3f5');
        push(k0, k1, 0.8, 0.9, 1, '#b4bac2');
        // driving cabs at both ends of the rake: dark windscreen face
        const face = Math.min(carKm * 0.07, 0.0025);
        if (c === 0) push(k1 - dir * face, k1, 1.02, 0.5, 0.86, '#161a1f');
        if (c === nCars - 1) push(k0, k0 + dir * face, 1.02, 0.5, 0.86, '#161a1f');
      }
    }
    return { bodies: { type: 'FeatureCollection', features: feats }, heads: { type: 'FeatureCollection', features: heads } };
  }

  const name = (si) => net.stations[si].name;
  function labelOf(tr) {
    const line = lineById[tr[0]];
    const kind = line.mode === 'rail' ? (tr[6] & 1 ? ' fast' : ' slow') : '';
    return `${net.headsigns[tr[3]]}${kind}`;
  }
  function typeOf(tr) {
    const line = lineById[tr[0]];
    if (line.mode !== 'rail') return 'Metro';
    return (tr[6] & 1 ? 'Fast' : 'Slow') + (tr[6] & 2 ? ' · AC' : '');
  }

  /* ---------- frame loop ---------- */
  let running = [];
  function frame(ts) {
    requestAnimationFrame(frame);
    if (document.hidden || !ready) return;
    const every = reduceMotion ? 1000 : 50;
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
    map.getSource('heads').setData(heads);
    if (selTrain && follow) {
      const r = running.find((x) => x.key === selTrain);
      if (r) map.setCenter(shapePoint(net.shapes[tpls[trips[r.ti][4]][3]], r.loc.km));
    }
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
    $('summary').textContent = `${WEEKDAY[d.getUTCDay()]} · ${moving.length} trains moving`;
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
    for (const v of ['overview', 'train', 'station']) $(`view-${v}`).hidden = v !== view;
    $('panel').scrollTop = 0;
  }

  function lineDot(l) { return `<span class="dot" style="--c:${l.color}"></span>`; }

  function buildLineList() {
    const groups = [['rail', 'Suburban rail'], ['metro', 'Metro and monorail']];
    $('lines').innerHTML = groups.map(([mode, title]) => `
      <li class="group"><span class="label">${title}</span><ul>${net.lines.filter((l) => l.mode === mode).map((l) => `
        <li><button type="button" class="line" data-line="${l.id}" aria-pressed="true" ${l.running ? '' : 'data-static'}>
          <span class="swatch${l.running ? '' : ' dashed'}" style="--c:${l.color}"></span>
          <span class="lname">${l.name}${l.approx ? '<span class="approx" title="Timetable gives headways only, so positions are approximate">≈</span>' : ''}</span>
          <span class="count" ${l.running ? `data-count="${l.id}"` : ''}>${l.running ? '' : 'track only'}</span>
        </button></li>`).join('')}</ul></li>`).join('');
    $('lines').addEventListener('click', (e) => {
      const b = e.target.closest('button.line'); if (!b) return;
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
    selTrain = key; selStation = null; lastStopIdx = -1; follow = false;
    const [ti, off] = key.split(':').map(Number);
    const tr = trips[ti], tp = tpls[tr[4]], line = lineById[tr[0]];
    $('t-title').innerHTML = `${lineDot(line)}${hhmm(tripStart[ti])} ${name(tp[0][0])} → ${net.headsigns[tr[3]]}`;
    const bits = [line.name, typeOf(tr)];
    if (tr[2]) bits.push(`Train ${tr[2]}`);
    if (line.approx) bits.push('position approximate');
    $('t-meta').textContent = bits.join(' · ');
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
      return `<li class="${cls}"><time>${hhmm(s0 + rel[i])}</time><span>${name(si)}</span></li>`;
    }).join('');
    const list = $('t-stops'), here = list.querySelector('.here') || list.children[Math.ceil(cur)];
    if (here) list.scrollTop = here.offsetTop - list.clientHeight / 2;   // scroll the stop list only, keep the title in view
    $('t-stops').style.setProperty('--progress', cur < 0 ? 0 : Math.min(1, (cur + 0.5) / st.length));
  }

  /* station view */
  function selectStation(si, fly = true) {
    selStation = si; selTrain = null; follow = false;
    map.setFilter('sel-halo', ['==', ['get', 'key'], '']);
    const s = net.stations[si];
    $('s-title').textContent = s.name;
    $('s-lines').innerHTML = s.lines.map((id) => `${lineDot(lineById[id])}${lineById[id].name}`).join('<span class="sep"></span>');
    show('station');
    renderStation(nowSec());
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
        if (at >= t - 30 && at < t + 3 * 3600) rows.push({ ti, off, at });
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
        <td>${lineDot(line)}${net.headsigns[tr[3]]}</td><td class="muted">${typeOf(tr)}</td>
        <td class="num">${m === 0 ? 'now' : m + ' min'}</td></tr>`;
    }).join('');
  }

  function moveTo(center, zoom, pitch) {
    const opts = { center, zoom };
    if (pitch !== undefined) opts.pitch = pitch;
    reduceMotion ? map.jumpTo(opts) : map.easeTo({ ...opts, duration: 1100 });
  }

  function overview() {
    selTrain = null; selStation = null; follow = false;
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

  function setupMap() {
    const mobile = matchMedia('(max-width: 760px)').matches;
    map = new maplibregl.Map({
      container: 'map', style: 'https://tiles.openfreemap.org/styles/positron',
      center: mobile ? [72.93, 19.08] : [72.93, 19.1], zoom: mobile ? 9.6 : 10.3, pitch: mobile ? 30 : 45, bearing: -8,
      minZoom: 8.6, maxZoom: 17.5, maxPitch: 70,
      maxBounds: [[72.4, 18.55], [73.8, 19.95]],   // MMR only: no national boundaries come into view
      antialias: true,
      attributionControl: { compact: true, customAttribution: 'Timetables: TracksideTransport (rail), reclaim.city (metro)' },
    });
    map.addControl(new maplibregl.NavigationControl({ visualizePitch: true }), 'top-right');
    if (!mobile) map.setPadding({ left: 400, top: 0, right: 0, bottom: 0 });   // keep the centre clear of the panel
    map.on('load', () => {
      const firstSymbol = map.getStyle().layers.find((l) => l.type === 'symbol')?.id;
      if (map.getSource('openmaptiles')) {
        map.addLayer({ id: 'buildings-3d', type: 'fill-extrusion', source: 'openmaptiles', 'source-layer': 'building', minzoom: 14,
          paint: { 'fill-extrusion-color': '#e6e7ea', 'fill-extrusion-opacity': 0.55,
            'fill-extrusion-height': ['coalesce', ['get', 'render_height'], 8], 'fill-extrusion-base': ['coalesce', ['get', 'render_min_height'], 0] } }, firstSymbol);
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
        paint: { 'circle-color': '#ffffff', 'circle-stroke-color': '#2b3036',
          'circle-radius': ['interpolate', ['linear'], ['zoom'], 9.5, ['+', 1.6, ['get', 'big']], 13, ['+', 3.5, ['*', 1.5, ['get', 'big']]], 16, 6],
          'circle-stroke-width': ['interpolate', ['linear'], ['zoom'], 9.5, 0.8, 14, 1.6] } });
      map.addSource('bodies', { type: 'geojson', data: { type: 'FeatureCollection', features: [] } });
      map.addLayer({ id: 'trains-under', type: 'fill-extrusion', source: 'bodies', filter: ['==', ['get', 'under'], 1],
        paint: { 'fill-extrusion-color': ['get', 'color'], 'fill-extrusion-height': ['get', 'h'], 'fill-extrusion-base': ['get', 'b'], 'fill-extrusion-opacity': 0.5 } });
      map.addLayer({ id: 'trains', type: 'fill-extrusion', source: 'bodies', filter: ['==', ['get', 'under'], 0],
        paint: { 'fill-extrusion-color': ['get', 'color'], 'fill-extrusion-height': ['get', 'h'], 'fill-extrusion-base': ['get', 'b'],
          'fill-extrusion-opacity': 1, 'fill-extrusion-vertical-gradient': false } });
      map.addSource('heads', { type: 'geojson', data: { type: 'FeatureCollection', features: [] } });
      map.addLayer({ id: 'sel-halo', type: 'circle', source: 'heads', filter: ['==', ['get', 'key'], ''],
        paint: { 'circle-radius': ['interpolate', ['linear'], ['zoom'], 9, 11, 15, 22], 'circle-color': 'rgba(0,0,0,0)',
          'circle-stroke-color': '#16191d', 'circle-stroke-width': 2, 'circle-pitch-alignment': 'map' } });
      map.addLayer({ id: 'train-hit', type: 'circle', source: 'heads',
        paint: { 'circle-radius': 14, 'circle-color': '#000', 'circle-opacity': 0 } });
      map.addLayer({ id: 'train-labels', type: 'symbol', source: 'heads', minzoom: 13.6,
        layout: { 'text-field': ['get', 'label'], 'text-font': ['Noto Sans Regular'], 'text-size': 11.5,
          'text-offset': [0, -2.1], 'text-allow-overlap': false, 'text-optional': true },
        paint: { 'text-color': '#16191d', 'text-halo-color': '#ffffff', 'text-halo-width': 1.4 } });
      map.addLayer({ id: 'station-labels', type: 'symbol', source: 'stations', minzoom: 11.2,
        layout: { 'text-field': ['get', 'name'], 'text-font': ['Noto Sans Regular'],
          'text-size': ['interpolate', ['linear'], ['zoom'], 11, 10.5, 15, 13], 'text-offset': [0.8, 0], 'text-anchor': 'left',
          'symbol-sort-key': ['-', 0, ['get', 'big']] },
        paint: { 'text-color': '#3a4048', 'text-halo-color': '#ffffff', 'text-halo-width': 1.3 } });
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
      const tr = map.queryRenderedFeatures(box, { layers: ['train-hit'] });
      if (tr.length) return { train: near(tr) };
      const st = map.queryRenderedFeatures(box, { layers: ['stations'] });
      if (st.length) return { station: near(st) };
      return {};
    };
    map.on('click', (e) => {
      const p = pick(e.point);
      if (p.train) selectTrain(p.train.properties.key, false);
      else if (p.station) selectStation(p.station.properties.si, false);
    });
    map.on('mousemove', (e) => {
      if (!canHover) return;
      const p = pick(e.point);
      map.getCanvas().style.cursor = p.train || p.station ? 'pointer' : '';
      if (p.train) hoverPopup.setLngLat(p.train.geometry.coordinates).setText(p.train.properties.label).addTo(map);
      else if (p.station) hoverPopup.setLngLat(p.station.geometry.coordinates).setText(p.station.properties.name).addTo(map);
      else hoverPopup.remove();
    });
    map.on('dragstart', () => { if (follow) { follow = false; $('follow').setAttribute('aria-pressed', 'false'); } });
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
    document.addEventListener('keydown', (e) => { if (e.key === 'Escape' && (selTrain || selStation !== null)) overview(); });
    $('follow').addEventListener('click', () => {
      follow = !follow; $('follow').setAttribute('aria-pressed', String(follow));
      if (follow) { const r = running.find((x) => x.key === selTrain); if (r) moveTo(shapePoint(net.shapes[tpls[trips[r.ti][4]][3]], r.loc.km), Math.max(map.getZoom(), 14)); }
    });
    $('s-board').addEventListener('click', (e) => { const r = e.target.closest('tr[data-key]'); if (r) selectTrain(r.dataset.key); });
    $('s-board').addEventListener('keydown', (e) => { const r = e.target.closest('tr[data-key]'); if (r && e.key === 'Enter') selectTrain(r.dataset.key); });
  }
  boot();
})();
