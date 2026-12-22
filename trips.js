/* Trips between two stations, live running of long-distance trains, saved places and share links. Reads the timetable that
   app.js holds (MTL.data()). Live running comes from Loko (loko.devh.in), asked only when somebody presses the button. */
(() => {
  'use strict';
  const MTL = window.MTL; if (!MTL) return;
  const $ = (id) => document.getElementById(id), esc = (s) => MTL.esc(s), hm = (s) => MTL.hhmm(s);
  const store = { get: (k, d) => { try { return JSON.parse(localStorage.getItem(k)) || d; } catch (e) { return d; } }, set: (k, v) => { try { localStorage.setItem(k, JSON.stringify(v)); } catch (e) { /* private mode */ } } };
  const places = () => MTL.layers.find((l) => l.id === 'landmarks');

  /* ---------- journeys: earliest arrival over every train of the next hours (connection scan) ---------- */
  const CHANGE = 180, WALK = 1.33, NEAR = 600, AHEAD = 5 * 3600;     // seconds, metres a second, metres, seconds
  let feet = null;
  function walks(si) {                                               // stations within reach on foot: [index, seconds]
    const S = MTL.data().net.stations;
    if (!feet) feet = new Map();
    if (!feet.has(si)) feet.set(si, S.flatMap((o, i) => { const d = i === si ? 1e9 : Math.hypot((o.lon - S[si].lon) * MTL.KX, (o.lat - S[si].lat) * MTL.KY); return d < NEAR ? [[i, d * 1.25 / WALK + 60]] : []; }));
    return feet.get(si);
  }
  function connections(t) {
    const { tpls, trips, tripStart } = MTL.data(), out = [];
    for (const [off, svc] of [[-86400, MTL.services(-1)], [0, MTL.services(0)], [86400, MTL.services(1)]]) trips.forEach((tr, ti) => {
      if (tr[0] === 'LD' || !svc.has(tr[1])) return;
      const s = tripStart[ti] + off, [st, rel] = tpls[tr[4]]; if (s > t + AHEAD || s + rel.at(-1) < t) return;
      for (let i = 0; i < st.length - 1; i++) if (s + rel[i] >= t) out.push([s + rel[i], s + rel[i + 1], st[i], st[i + 1], `${ti}:${off}`, i]);
    });
    return out.sort((a, b) => a[0] - b[0] || a[1] - b[1]);
  }
  function journey(conns, from, to, t) {
    const ready = new Map(), via = new Map(), aboard = new Map(), reach = (s, at, how) => { if (at < (ready.get(s) ?? Infinity)) { ready.set(s, at); via.set(s, how); return true; } return false; };
    for (const s of from) { reach(s, t, null); for (const [n, w] of walks(s)) if (!from.includes(n)) reach(n, t + w, { walk: s, secs: w }); }
    let best = Infinity, end = null;
    for (const c of conns) {
      if (c[0] < t) continue; if (c[0] >= best) break;
      if (!aboard.has(c[4])) { if ((ready.get(c[2]) ?? Infinity) <= c[0]) aboard.set(c[4], c); else continue; }
      const on = aboard.get(c[4]);
      if (to.includes(c[3])) { if (c[1] < best) { best = c[1]; end = { on, off: c }; } continue; }
      if (reach(c[3], c[1] + CHANGE, { on, off: c })) for (const [n, w] of walks(c[3])) {
        reach(n, c[1] + Math.max(w, CHANGE), { walk: c[3], secs: w });
        if (to.includes(n) && c[1] + w < best) { best = c[1] + w; end = { walk: c[3], secs: w }; }
      }
    }
    if (!end) return null;
    const legs = []; let h = end;
    while (h) { legs.unshift(h); h = via.get(h.on ? h.on[2] : h.walk); if (legs.length > 12) return null; }
    const rides = legs.filter((l) => l.on); if (!rides.length) return null;
    const lead = legs[0].on ? 0 : legs[0].secs;
    return { legs, dep: rides[0].on[0] - lead, arr: best, changes: rides.length - 1 };
  }
  function plan(from, to, t) {
    const conns = connections(t), found = [];
    for (let at = t, k = 0; k < 14 && found.length < 9; k++) {
      const j = journey(conns, from, to, at); if (!j) break;
      found.push(j); at = j.dep + 1;
    }
    // trains that go all the way, too: worth a few minutes to stay in one seat
    const first = new Map();
    for (const c of conns) { if (from.includes(c[2]) && !first.has(c[4])) first.set(c[4], c); if (to.includes(c[3]) && first.has(c[4])) { const on = first.get(c[4]); if (on[5] <= c[5]) found.push({ legs: [{ on, off: c }], dep: on[0], arr: c[1], changes: 0 }); first.set(c[4], [0, 0, 0, 0, '', 1e9]); } }
    const cost = (j) => j.arr + j.changes * 240, seen = new Set();
    return found.filter((j) => !found.some((o) => o !== j && o.dep >= j.dep && cost(o) <= cost(j) && (o.dep > j.dep || cost(o) < cost(j))))
      .filter((j) => { const k = `${j.dep}|${j.arr}`; return !seen.has(k) && seen.add(k); }).sort((a, b) => a.dep - b.dep).slice(0, 8);
  }
  const byName = (q) => { const S = MTL.data().net.stations, n = q.trim().toLowerCase(), run = (s) => s.lines.some((id) => id !== 'LD' && MTL.lineById[id].running);
    if (!n) return []; const all = S.map((s, i) => [s, i]).filter(([s]) => run(s)); let hit = all.filter(([s]) => s.name.toLowerCase() === n);
    if (!hit.length) { const p = all.find(([s]) => s.name.toLowerCase().startsWith(n)) || all.find(([s]) => s.name.toLowerCase().includes(n)); if (p) hit = all.filter(([s]) => s.name === p[0].name); }
    return hit.map(([, i]) => i); };
  let shown = [];
  function openPlan(from, to) {
    MTL.overview(); MTL.setSheet(true); MTL.show('trip');
    if (from != null) $('j-from').value = from; if (to != null) $('j-to').value = to;
    search(); if (!$('j-from').value) $('j-from').focus(); else if (!$('j-to').value) $('j-to').focus();
    tools();
  }
  function search() {
    const a = byName($('j-from').value), b = byName($('j-to').value), msg = $('j-msg'), S = MTL.data().net.stations; $('j-list').innerHTML = ''; shown = [];
    const missing = [['j-from', a], ['j-to', b]].find(([id, x]) => $(id).value.trim() && !x.length);
    if (missing) { msg.textContent = `No station called “${$(missing[0]).value.trim()}”.`; return; }
    if (!a.length || !b.length) { msg.textContent = 'Choose two stations.'; return; }
    if (S[a[0]].name === S[b[0]].name) { msg.textContent = 'Those are the same station.'; return; }
    const t = MTL.nowSec(); shown = plan(a, b, t);
    msg.textContent = shown.length ? `${S[a[0]].name} to ${S[b[0]].name}, leaving after ${hm(t)}` : 'No trains between them in the next five hours.';
    const { trips } = MTL.data(), quick = shown.length && Math.min(...shown.map((j) => j.arr));
    $('j-list').innerHTML = shown.map((j, i) => `<li>
      <div class="j-head"><b>${hm(j.dep)} – ${hm(j.arr)}</b><span>${Math.round((j.arr - j.dep) / 60)} min${j.arr === quick ? ' · arrives first' : ''}</span></div>
      <ul class="j-legs">${j.legs.map((l) => { if (!l.on) return `<li class="walk">Walk ${Math.max(1, Math.round(l.secs / 60))} min</li>`;
        const [ti] = l.on[4].split(':').map(Number), tr = trips[ti], pf = MTL.pfOf(ti, l.on[5]);
        return `<li><button type="button" data-key="${l.on[4]}">${MTL.lineDot(MTL.lineById[tr[0]])}<span><b>${hm(l.on[0])}</b> ${esc(MTL.name(l.on[2]))}${pf ? `, platform ${esc(pf)}` : ''}<br><span class="muted">${esc(MTL.labelOf(tr))}, off at ${esc(MTL.name(l.off[3]))} ${hm(l.off[1])}</span></span></button></li>`; }).join('')}</ul>
      <button type="button" class="j-ride" data-ride="${i}">Preview the ride</button></li>`).join('');
  }
  // jump the clock to just before this train leaves and climb aboard
  function preview(j) { const l = j.legs.find((x) => x.on); MTL.goTo(l.on[0] - 20); MTL.selectTrain(l.on[4], false); MTL.startFollow(); }

  /* ---------- live running of a long-distance train ---------- */
  let liveFor = null;
  const ld = () => { const k = MTL.selection().train; if (!k) return null; const [ti, off] = k.split(':').map(Number), tr = MTL.data().trips[ti]; return tr[0] === 'LD' ? { tr, ti, off } : null; };
  function liveCard() {
    const x = ld(); $('t-live').hidden = !x; if (!x) return;
    const late = x.tr[14]; $('t-usual').hidden = !late;
    if (late) $('t-usual').textContent = late[0] <= 3 ? `Usually on time in Mumbai (last ${late[1]} runs to 22 December).` : `Usually about ${late[0] >= 90 ? `${(late[0] / 60).toFixed(1)} hours` : `${late[0]} min`} late in Mumbai (last ${late[1]} runs to 22 December).`;
    if (liveFor !== x.tr[2]) { $('t-now').hidden = true; $('t-now').textContent = ''; liveFor = x.tr[2]; }
  }
  async function check() {
    const x = ld(); if (!x) return; const btn = $('t-check'), out = $('t-now'), no = x.tr[2];
    btn.disabled = true; out.hidden = false; out.textContent = 'Asking…';
    try {
      const d = new Date(Date.now() + 5.5 * 3600e3 + (x.off / 86400 - (x.tr[15] || 0)) * 864e5).toISOString().slice(0, 10);
      const r = await fetch('https://lokox.devh.in/api/v1/train/live/status', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ train_number: no, date: d }), signal: AbortSignal.timeout(12000) });
      const j = await r.json(); if (liveFor !== no) return;
      const S = MTL.data().net.stations, sched = j.days_schedule || [], mine = new Set(MTL.data().tpls[x.tr[4]][0].map((si) => S[si].code).filter(Boolean));
      const late = (m) => (m > 0 ? `${m >= 90 ? `${Math.floor(m / 60)} h ${m % 60} min` : `${m} min`} late` : m < 0 ? `${-m} min early` : 'on time');
      const at = S.find((s) => s.code === j.curStn), here = sched.filter((s) => mine.has(s.station_code) && s.stops), next = here.find((s) => !s.departed);
      if (j.delay == null) throw new Error('no report');
      out.textContent = `${late(j.delay)[0].toUpperCase()}${late(j.delay).slice(1)}, last reported ${j.departed ? 'leaving' : 'at'} ${at ? at.name : j.curStn}${j.lastUpdated ? ` (${String(j.lastUpdated).slice(-5)})` : ''}.`
        + (next ? ` ${S.find((s) => s.code === next.station_code).name}: expected ${next.actual_arrival_time || next.actual_departure_time}${next.platform ? `, platform ${next.platform}` : ''}.` : '') + ' The map still shows it on its timetable.';
    } catch (e) { if (liveFor === no) out.textContent = 'No live report for this train right now. It may not have started, or the service is busy.'; }
    btn.disabled = false;
  }

  /* ---------- saved places and share links ---------- */
  const KEY = 'mtl-saved';
  // what is open now, as the part of a link after the #
  function here() {
    const { train, station } = MTL.selection(), { trips, net } = MTL.data(), p = places() && places().current();
    if (train) { const [ti] = train.split(':').map(Number); return { h: `train=${encodeURIComponent(trips[ti][2] || `i${ti}`)}`, t: MTL.labelOf(trips[ti]), s: 'Train' }; }
    if (station !== null && station !== undefined) return { h: `station=${encodeURIComponent(net.stations[station].id)}`, t: net.stations[station].name, s: 'Station' };
    if (p) return { h: `place=${p.id}`, t: p.name, s: 'Place' };
    if (!$('view-trip').hidden && shown.length) return { h: `from=${encodeURIComponent($('j-from').value)}&to=${encodeURIComponent($('j-to').value)}`, t: `${$('j-from').value} to ${$('j-to').value}`, s: 'Trip' };
    return null;
  }
  function open(hash) {
    const q = new URLSearchParams(hash.replace(/^#/, '')), { trips, net } = MTL.data();
    const tm = /^(\d\d):(\d\d)$/.exec(q.get('t') || ''); if (tm) MTL.goTo(+tm[1] * 3600 + +tm[2] * 60);
    if (q.has('train')) {
      const no = q.get('train'), run = MTL.data().running.find((r) => trips[r.ti][2] === no), today = MTL.services(0);
      const ti = run ? run.ti : /^i\d+$/.test(no) ? +no.slice(1) : trips.findIndex((t) => t[2] === no && today.has(t[1]));
      if (trips[ti]) MTL.selectTrain(run ? run.key : `${ti}:0`); else say(`Train ${no} does not run today.`);
    } else if (q.has('station')) { const si = net.stations.findIndex((s) => s.id === q.get('station')); if (si >= 0) MTL.selectStation(si); }
    else if (q.has('place')) places() && places().open(q.get('place'));
    else if (q.has('from') && q.has('to')) openPlan(q.get('from'), q.get('to'));
  }
  const say = (m) => { const p = $('empty'); p.hidden = false; p.textContent = m; };
  const ICON = { save: '<path d="M19 21l-7-5-7 5V5a2 2 0 0 1 2-2h10a2 2 0 0 1 2 2z"/>', share: '<path d="M4 12v7a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2v-7M16 6l-4-4-4 4M12 2v13"/>' };
  const bar = document.createElement('div'); bar.className = 'v-tools';
  bar.innerHTML = ['save', 'share'].map((k) => `<button type="button" id="v-${k}"><svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${ICON[k]}</svg><span></span></button>`).join('');
  const word = (id, t) => { bar.querySelector(`#v-${id} span`).textContent = t; };
  // the two buttons sit beside "Overview" in whichever view can be saved or shared
  function tools() {
    const x = here(), view = [...document.querySelectorAll('#panel > section')].find((s) => !s.hidden);
    if (x && view) { view.querySelector('.back').after(bar); const on = store.get(KEY, []).some((s) => s.h === x.h); bar.querySelector('#v-save').setAttribute('aria-pressed', String(on)); word('save', on ? 'Saved' : 'Save'); word('share', 'Share'); } else bar.remove();
    liveCard(); saved();
  }
  function saved() {
    const L = store.get(KEY, []); $('saved').hidden = !L.length;
    $('saved-list').innerHTML = L.map((s, i) => `<li><button type="button" data-i="${i}"><span class="nm">${esc(s.t)}</span><span class="sub">${esc(s.s)}</span></button></li>`).join('');
  }
  bar.addEventListener('click', async (e) => {
    const b = e.target.closest('button'), x = here(); if (!b || !x) return;
    if (b.id === 'v-save') { const L = store.get(KEY, []), at = L.findIndex((s) => s.h === x.h); if (at >= 0) L.splice(at, 1); else L.unshift(x); store.set(KEY, L.slice(0, 20)); tools(); return; }
    const url = `${location.origin}${location.pathname}#${x.h}${MTL.isLive() ? '' : `&t=${hm(MTL.nowSec())}`}`;
    try { if (navigator.share && MTL.isPhone()) await navigator.share({ title: `${x.t} · Mumbai on the Move`, url }); else { await navigator.clipboard.writeText(url); word('share', 'Link copied'); setTimeout(() => word('share', 'Share'), 2000); } }
    catch (err) { if (err.name !== 'AbortError') { location.hash = x.h; word('share', 'Link is in the address bar'); } }
  });

  /* ---------- surprise me: climb aboard something that is moving ---------- */
  function surprise() {
    const { running, net, trips } = MTL.data(), P = places(), moving = running.filter((r) => r.loc.phase === 'run' && !r.loc.marker && !r.loc.held), one = (a) => a[Math.floor(Math.random() * a.length)];
    const lines = [...new Set(moving.map((r) => trips[r.ti][0]))];
    if (moving.length && Math.random() < 0.65) { const id = one(lines), r = one(moving.filter((x) => trips[x.ti][0] === id)); MTL.selectTrain(r.key, false); MTL.startFollow(); return; }   // a line first, so small lines get their turn
    if (P && P.all().length) P.open(one(P.all()).id); else MTL.selectStation(Math.floor(Math.random() * net.stations.length));
  }

  MTL.plan = openPlan; MTL.onView = tools;
  MTL.ready = () => {
    const names = [...new Set(MTL.data().net.stations.filter((s) => s.lines.some((id) => id !== 'LD' && MTL.lineById[id].running)).map((s) => s.name))].sort();
    $('j-names').innerHTML = names.map((n) => `<option value="${esc(n)}">`).join('');
    for (const id of ['j-from', 'j-to']) $(id).addEventListener('change', search);
    $('j-form').addEventListener('submit', (e) => { e.preventDefault(); search(); });
    $('j-swap').addEventListener('click', () => { [$('j-from').value, $('j-to').value] = [$('j-to').value, $('j-from').value]; search(); });
    $('j-list').addEventListener('click', (e) => { const r = e.target.closest('[data-ride]'), k = e.target.closest('[data-key]'); if (r) preview(shown[+r.dataset.ride]); else if (k) MTL.selectTrain(k.dataset.key); });
    $('q-trip').addEventListener('click', () => openPlan()); $('q-any').addEventListener('click', surprise); $('t-check').addEventListener('click', check);
    $('saved-list').addEventListener('click', (e) => { const b = e.target.closest('[data-i]'); if (b) open(store.get(KEY, [])[+b.dataset.i].h); });
    saved();
  };
  // a shared link opens once every layer is up
  MTL.layers.push({ id: 'trips', init() { if (location.hash.length > 1) setTimeout(() => open(location.hash), 300); addEventListener('hashchange', () => location.hash.length > 1 && open(location.hash)); } });
})();
