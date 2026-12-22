/* The dock at the foot of the map: a time bar (scrub the day, run it at up to 300 times real speed) and, while a vehicle is
   followed, a ride bar with cameras, speed and the next stop. app.js owns the clock (setClock) and the cameras (setCam). */
(() => {
  'use strict';
  const MTL = window.MTL; if (!MTL) return;
  const SPEEDS = [1, 10, 60, 300], pad = (n) => String(n).padStart(2, '0'), hm = (s) => `${pad(Math.floor(s / 3600) % 24)}:${pad(Math.floor(s % 3600 / 60))}`;
  const CAMS = [['chase', 'Chase'], ['cab', 'Cab'], ['left', 'Left'], ['right', 'Right'], ['side', 'Side'], ['spin', 'Orbit'], ['sky', 'Sky']];
  const svg = (d) => `<svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${d}</svg>`;
  const PLAY = '<path d="m7 4 13 8-13 8z"/>', PAUSE = '<path d="M8 5v14M16 5v14"/>', CLOCK = '<circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 2"/>';
  const app = document.getElementById('app'), dock = document.createElement('div');
  dock.id = 'dock'; dock.className = 'dock';
  dock.innerHTML = `
    <div id="ride" class="ride" role="group" aria-label="Ride view" hidden>
      <div class="ride-top"><span id="r-title" class="r-title"></span><span id="r-speed" class="r-speed"></span></div>
      <p id="r-next" class="r-next"></p>
      <input id="r-pos" class="bar" type="range" min="0" max="1000" step="1" aria-label="Move along this train's journey">
      <div class="cams" role="group" aria-label="Camera">${CAMS.map(([id, t]) => `<button type="button" data-cam="${id}" aria-pressed="false"${id === 'left' || id === 'right' ? ` aria-label="${t} window" title="${t} window"` : ''}>${t}</button>`).join('')}</div>
    </div>
    <div id="time" class="time" role="group" aria-label="Time of day">
      <button id="tm-play" type="button" class="tm-btn"></button>
      <button id="tm-speed" type="button" class="tm-btn tm-speed" title="Change the speed"></button>
      <output id="tm-now" class="tm-now" for="tm-bar"></output>
      <input id="tm-bar" class="bar" type="range" min="0" max="1439" step="1" aria-label="Time of day in Mumbai">
      <button id="tm-back" type="button" class="tm-back" aria-label="Back to now"><span class="w">Back to now</span><span class="n">Now</span></button>
    </div>`;
  app.append(dock);
  const $ = (id) => document.getElementById(id), unfollow = $('unfollow');
  $('ride').querySelector('.ride-top').append(unfollow);
  let speed = 1, paused = false, asked = null, timer = 0, last = null, kmh = 0;

  function set(sec) { MTL.setClock(sec, paused ? 0 : speed); paint(); }
  // placing every train afresh takes a moment, so a drag moves the trains a few times a second
  function scrub(sec) { asked = sec; $('tm-now').textContent = hm(((sec % 86400) + 86400) % 86400); if (!timer) timer = setTimeout(() => { timer = 0; const s = asked; asked = null; last = null; set(s); }, 140); }
  function live() { speed = 1; paused = false; MTL.setClock(null); last = null; paint(); }
  function paint() {
    const on = MTL.isLive(), t = asked ?? MTL.nowSec();
    if (asked === null) { $('tm-now').textContent = hm(t); $('tm-bar').value = Math.floor(t / 60); }
    $('tm-bar').setAttribute('aria-valuetext', hm(t)); $('tm-bar').style.setProperty('--at', `${t / 864}%`);
    $('time').classList.toggle('is-live', on); $('tm-back').hidden = on;
    const p = paused && !on; if ($('tm-play').dataset.p !== String(p)) { $('tm-play').dataset.p = p; $('tm-play').innerHTML = svg(p ? PLAY : PAUSE); $('tm-play').setAttribute('aria-label', p ? 'Play' : 'Pause'); }
    $('tm-speed').textContent = `${speed}×`; $('tm-speed').setAttribute('aria-label', `Speed ${speed} times. Change speed`);
    const tz = document.querySelector('.indicator .tz b'); if (tz) tz.textContent = on ? 'IST' : 'Not live';
  }
  $('tm-bar').addEventListener('input', (e) => scrub(+e.target.value * 60));
  $('tm-play').addEventListener('click', () => { paused = MTL.isLive() ? true : !paused; set(MTL.nowSec()); });
  $('tm-speed').addEventListener('click', () => { speed = SPEEDS[(SPEEDS.indexOf(speed) + 1) % SPEEDS.length]; paused = false; speed === 1 && MTL.isLive() ? paint() : set(MTL.nowSec()); });
  $('tm-back').addEventListener('click', live);

  /* ---------- the ride bar ---------- */
  const cams = $('ride').querySelector('.cams');
  let camName = 'chase';
  const cam = (name) => { camName = name; MTL.setCam(name); cams.querySelectorAll('button').forEach((b) => b.setAttribute('aria-pressed', String(b.dataset.cam === name))); };
  cams.addEventListener('click', (e) => { const b = e.target.closest('button[data-cam]'); if (b) cam(b.dataset.cam); });
  document.addEventListener('keydown', (e) => {
    if (!MTL.following || !MTL.following() || e.metaKey || e.ctrlKey || e.altKey || /^(INPUT|TEXTAREA|SELECT)$/.test(e.target.tagName) || !(+e.key >= 1 && +e.key <= CAMS.length)) return;
    cam(CAMS[+e.key - 1][0]);
  });
  $('r-pos').addEventListener('input', (e) => { const r = MTL.ride(); if (r && r.end) scrub(r.start + (r.end - r.start) * e.target.value / 1000); });
  let shownAt = 0;
  function ride() {
    const r = MTL.following() ? MTL.ride() : null;
    if ($('ride').hidden === !!r) {
      $('ride').hidden = !r; app.classList.toggle('riding', !!r); last = null; kmh = 0;
      if (r) cam(MTL.cam() === 'chase' ? 'chase' : camName);
    }
    if (!r) return;
    if (r.km != null) {
      if (last && r.t > last.t && r.t - last.t < 60) { const v = Math.abs(r.km - last.km) / (r.t - last.t) * 3600; if (v < 180) kmh += (v - kmh) * 0.15; }
      last = r;
    }
    if (performance.now() - shownAt < 200) return; shownAt = performance.now();
    $('r-title').textContent = r.title; $('r-pos').hidden = !r.end; $('r-next').hidden = !r.end; $('r-speed').hidden = r.km == null;
    if (!r.end) return;
    $('r-speed').textContent = `${Math.round(kmh)} km/h`;
    $('r-next').textContent = r.t < r.start ? `Leaves at ${hm(r.start)}` : r.t >= r.end ? 'Arrived' : `${r.standing ? `At ${r.standing}. ` : ''}Next stop ${r.next}, ${hm(r.at % 86400)}`;
    if (document.activeElement !== $('r-pos') || asked === null) $('r-pos').value = Math.max(0, Math.min(1000, (r.t - r.start) / (r.end - r.start) * 1000));
    $('r-pos').style.setProperty('--at', `${$('r-pos').value / 10}%`);
  }

  // phones: the time bar opens from a button beside the map controls; on wide screens it is always there
  class TimeControl {
    onAdd() {
      const box = document.createElement('div'), b = document.createElement('button'); box.className = 'maplibregl-ctrl maplibregl-ctrl-group time-ctrl';
      b.type = 'button'; b.innerHTML = svg(CLOCK); b.setAttribute('aria-pressed', 'false'); b.title = 'Change the time of day'; b.setAttribute('aria-label', b.title);
      b.addEventListener('click', () => { const on = !dock.classList.contains('show-time'); dock.classList.toggle('show-time', on); b.setAttribute('aria-pressed', String(on)); if (on) MTL.setSheet(false); });
      box.append(b); return (this.box = box);
    }
    onRemove() { this.box.remove(); }
  }
  MTL.goTo = (sec, sp = 1) => { speed = sp; paused = false; last = null; set(sec); };
  MTL.layers.push({ id: 'ride', init: (map) => { map.addControl(new TimeControl(), 'top-right'); paint(); }, draw: ride, tick: paint });
})();
