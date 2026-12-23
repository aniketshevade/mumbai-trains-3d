/* Street mode: walk or ride a scooter through the 3D city at eye height. view3d.js asks MTL.streetEye() each frame; while
   it returns a position the camera stands there. Helpers (city3d/street.*.js) load on first use, and nothing runs outside. */
(() => {
  'use strict';
  const MTL = window.MTL = window.MTL || { layers: [] };
  const me = document.currentScript && document.currentScript.src, ver = me ? new URL(me).search : '';
  const RAD = Math.PI / 180, clamp = (v, a, b) => Math.max(a, Math.min(b, v)), turn = (a) => ((a + 540) % 360) - 180;
  const EYE = { walk: 1.65, ride: 1.45 }, BODY = { walk: 0.35, ride: 0.55 }, TOP = 12.5, KEYS = ['w', 'a', 's', 'd', 'q', 'e', 'r', 'f', 'arrowup', 'arrowdown', 'arrowleft', 'arrowright', 'escape'];
  const icon = (d) => `<svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${d}</svg>`;

  let map = null, S = null, world = null, scooter = null, starting = false, button = null, hud = null, pad = null;
  const held = new Set(), stick = { x: 0, y: 0 };

  MTL.streetEye = () => S && S.eye;

  /* ---------- in and out ---------- */
  async function enter() {
    const city = window.city; if (S || starting || !city || !MTL.city3d) return; starting = true; button.setAttribute('aria-busy', 'true');
    try {
      const ctx = city.ctx, geo = ctx.geo;
      if (!world) world = await (await import(`./city3d/street.world.js${ver}`)).makeWorld(ctx);
      const c = map.getCenter(), [x, z] = geo.toLocal(c.lng, c.lat), bearing = map.getBearing();
      for (let i = 0; i < 2; i++) await world.ensure(x, z, 600);
      if (!MTL.city3d) return;
      if (MTL.following && MTL.following()) MTL.stopFollow(false);
      map.stop();
      const spot = place(x, z, bearing, 'walk', 1500);
      if (!spot) { note('No road near here.'); return; }
      const cam = ctx.camera, d = cam.getWorldDirection(new ctx.THREE.Vector3()), floor = ctx.groundHeight(spot.x, spot.z) + 0.15;
      S = { mode: 'walk', x: spot.x, z: spot.z, head: spot.yaw, look: 0, tilt: 0, v: 0, steer: 0, lean: 0, drag: false, shownAt: 0, synced: null, eye: null,
        move: { t: 0, from: { x: cam.position.x, z: cam.position.z, h: Math.max(2, cam.position.y - floor), yaw: Math.atan2(d.x, -d.z) / RAD, tilt: Math.max(-88, Math.asin(d.y) / RAD) }, out: null } };
      if (MTL.reduceMotion) S.move = null;
      pose(); show(); sync(true);
      ctx.layers.street = { id: 'street', update: (_, dt) => step(dt) };
    } catch (err) { console.error('street:', err); note('The street could not load.'); }
    finally { starting = false; button.removeAttribute('aria-busy'); }
  }

  // drop everything at once; the map is left to whoever is moving it now
  function end() {
    if (!S) return; S = null; held.clear(); stick.x = stick.y = 0;
    const ctx = window.city.ctx; delete ctx.layers.street;
    if (scooter) { scooter.dispose(); scooter = null; }
    hud.hidden = pad.hidden = true; document.body.classList.remove('in-street'); button.setAttribute('aria-pressed', 'false');
    if (MTL.setSheet) MTL.setSheet(true);
  }
  const skyView = () => { const [lng, lat] = window.city.ctx.geo.toLonLat(S.x, S.z); return { center: [lng, lat], zoom: 17.2, pitch: 60, bearing: turn(S.head) }; };
  // back to the sky: climb to where the map's camera will be, then hand over
  function rise() {
    if (!S || S.move && S.move.out) return;
    if (MTL.reduceMotion) { land(); return; }
    const ctx = window.city.ctx, v = skyView(), h = ctx.renderer.domElement.clientHeight || 700;
    const dist = ctx.geo.WORLD / (512 * 2 ** v.zoom) * h * 0.5 / Math.tan(36.87 / 2 * RAD), p = v.pitch * RAD, b = S.head * RAD;
    if (scooter) { scooter.dispose(); scooter = null; }
    S.v = 0; S.lean = 0;
    S.move = { t: 0, from: { ...S.eye }, out: { x: S.x - Math.sin(b) * Math.sin(p) * dist, z: S.z + Math.cos(b) * Math.sin(p) * dist, h: Math.cos(p) * dist, yaw: S.head, tilt: v.pitch - 90 } };
  }
  function land() { const v = skyView(); end(); map.jumpTo(v); }

  /* ---------- the map underneath follows, so vehicles and boards are placed round us ---------- */
  function sync(now) {
    const t = performance.now(); if (!now && t - S.shownAt < 700) return;
    const [lng, lat] = window.city.ctx.geo.toLonLat(S.x, S.z); S.shownAt = t; S.synced = { lng, lat };
    map.jumpTo({ center: [lng, lat], zoom: 18, pitch: 60, bearing: turn(S.head) }, { street: true });
  }
  // search, a departure, a landmark: anything else that moves the map takes us out of the street
  function moved(e) {
    if (!S || e.street || !S.synced) return;
    const c = map.getCenter();
    if (map.isEasing() || Math.abs(c.lng - S.synced.lng) > 3e-4 || Math.abs(c.lat - S.synced.lat) > 3e-4) end();
  }

  /* ---------- finding a place to stand ---------- */
  function place(x, z, heading, mode, reach) {
    let spot = null;
    for (const max of [40, 150, 500, reach]) {
      world.road(x, z, max, (h) => {
        if (spot && h.d >= spot.d) return false;
        const yaw = Math.abs(turn(h.yaw - heading)) > 90 ? h.yaw + 180 : h.yaw, b = yaw * RAD, off = h.hw * 0.5;      // the left lane
        const px = h.x - Math.cos(b) * off, pz = h.z - Math.sin(b) * off;
        if (world.wall(px, pz, 1).d < BODY[mode] || world.sea(px, pz)) return false;
        spot = { d: h.d, x: px, z: pz, yaw }; return false;
      });
      if (spot) return spot;
    }
    return null;
  }

  /* ---------- moving ---------- */
  function free(x, z, r) { return world.wall(x, z, r).d >= r - 0.02 && (!world.sea(x, z) || world.sea(S.x, S.z)); }
  // small steps so nothing is jumped over; at a wall, push out along it and keep the part of the step that slides
  function travel(dx, dz) {
    const r = BODY[S.mode], n = Math.max(1, Math.ceil(Math.hypot(dx, dz) / 0.15)), x0 = S.x, z0 = S.z;
    for (let i = 0; i < n; i++) {
      let x = S.x + dx / n, z = S.z + dz / n;
      for (let k = 0; k < 3; k++) { const w = world.wall(x, z, r); if (w.d >= r) break; x += w.nx * (r - w.d); z += w.nz * (r - w.d); }
      if (Math.hypot(x - S.x, z - S.z) > 2 * r) break;
      if (free(x, z, r)) { S.x = x; S.z = z; } else if (free(S.x + dx / n, S.z, r)) S.x += dx / n; else if (free(S.x, S.z + dz / n, r)) S.z += dz / n; else break;
    }
    return Math.hypot(S.x - x0, S.z - z0);
  }
  const axis = (plus, minus) => (plus.some((k) => held.has(k)) ? 1 : 0) - (minus.some((k) => held.has(k)) ? 1 : 0);

  function walk(dt) {
    S.head += (axis(['e', 'arrowright'], ['q', 'arrowleft'])) * 90 * dt;
    let f = axis(['w', 'arrowup'], ['s', 'arrowdown']) - stick.y, r = axis(['d'], ['a']) + stick.x;
    const m = Math.hypot(f, r); if (m < 0.08) { S.v = 0; return; }
    if (m > 1) { f /= m; r /= m; }
    const sp = (held.has('shift') ? 4 : 1.5) * dt, b = S.head * RAD;
    S.v = travel((Math.sin(b) * f + Math.cos(b) * r) * sp, (-Math.cos(b) * f + Math.sin(b) * r) * sp) / dt;
  }
  function ride(dt) {
    const gas = clamp(axis(['w', 'arrowup'], []) - stick.y, 0, 1), brake = clamp(axis(['s', 'arrowdown'], []) + (stick.y > 0.25 ? stick.y : 0), 0, 1);
    const want = clamp(axis(['d', 'e', 'arrowright'], ['a', 'q', 'arrowleft']) + stick.x, -1, 1);
    S.steer += (want - S.steer) * Math.min(1, dt * 6);
    if (brake && S.v <= 0.05) S.v = -0.8;                                   // paddle backwards out of a corner
    else {
      if (S.v < 0) S.v = 0;
      S.v = clamp(S.v + (gas * 3.2 * (1 - S.v / (TOP * 1.15)) - brake * 6 - (gas ? 0 : 0.7)) * dt, 0, TOP);
    }
    const rate = S.steer * clamp(S.v / 2.2, -1, 1) * 9 / (Math.abs(S.v) + 6);  // radians a second
    S.head += rate / RAD * dt;
    if (!want && S.v > 1) keepLeft(dt);
    if (S.v) {
      const b = S.head * RAD, step = S.v * dt, went = travel(Math.sin(b) * step, -Math.cos(b) * step);
      if (went < Math.abs(step) * 0.9) S.v *= went / Math.abs(step);         // scraping a wall takes the speed off
    }
    S.lean += (clamp(Math.atan(S.v * rate / 9.8), -0.3, 0.3) * (MTL.reduceMotion ? 0 : 0.7) - S.lean) * Math.min(1, dt * 5);
    if (!S.drag && S.v > 1) S.look *= Math.exp(-dt * 1.5);                  // eyes come back to the road
  }
  // a light hand towards the left lane of the road we are roughly following; never while steering
  function keepLeft(dt) {
    const along = (h) => Math.abs(turn(h.yaw - S.head)) > 90 ? turn(h.yaw + 180) : h.yaw, h = world.road(S.x, S.z, 14, (h) => Math.abs(turn(along(h) - S.head)) < 35 && h.d < h.hw + 1.5);
    if (!h) return;
    const yaw = along(h), b = yaw * RAD, side = (S.x - h.x) * Math.cos(b) + (S.z - h.z) * Math.sin(b);   // metres right of the centre line
    S.head += turn(yaw - Math.atan2(side + h.hw * 0.5, 10) / RAD - S.head) * Math.min(1, dt * 0.8) * Math.min(1, S.v / 4);
  }

  function pose() {
    const ctx = window.city.ctx, floor = ctx.groundHeight(S.x, S.z) + 0.15, m = S.move;
    let e = { x: S.x, z: S.z, y: floor, h: EYE[S.mode], yaw: S.head + S.look, tilt: S.tilt + (S.mode === 'ride' ? -8 : 0) };
    if (m) {
      const a = m.from, b = m.out || e, k = m.t * m.t * (3 - 2 * m.t);
      e = { x: a.x + (b.x - a.x) * k, z: a.z + (b.z - a.z) * k, y: floor, h: Math.exp(Math.log(a.h) * (1 - k) + Math.log(b.h) * k), yaw: a.yaw + turn(b.yaw - a.yaw) * k, tilt: a.tilt + (b.tilt - a.tilt) * k };
    }
    S.eye = e;
  }
  function step(dt) {
    if (!S) return;
    if (!MTL.city3d || MTL.following && MTL.following()) { end(); return; }
    if (S.move) {
      S.move.t = Math.min(1, S.move.t + dt);
      if (S.move.t === 1) { if (S.move.out) { land(); return; } S.move = null; }
    } else if (world.ensure(S.x, S.z) === true) { (S.mode === 'ride' ? ride : walk)(dt); sync(false); }
    pose(); draw();
  }
  // after the engine has aimed the camera, before it renders: the lean and the scooter under the rider
  function draw() {
    const cam = window.city.ctx.camera, el = window.city.ctx.renderer.domElement, o = map.transform.centerOffset;
    // as over the map: look ahead from the middle of what the side panel leaves uncovered
    if (o.x || o.y) { cam.setViewOffset(el.clientWidth, el.clientHeight, -o.x, -o.y, el.clientWidth, el.clientHeight); cam.updateProjectionMatrix(); }
    if (scooter) {
      const g = scooter.root; g.visible = !S.move;
      g.position.set(S.x, S.eye.y + S.eye.h, S.z); g.rotation.set(0, -S.head * RAD, 0); g.rotateZ(-S.lean); g.scale.x = clamp((el.clientWidth - 2 * o.x) / el.clientHeight / 1.4, 0.5, 1);
      scooter.steer(S.steer * 0.3);
      const k = `${Math.round(Math.abs(S.v) * 3.6)}`; if (hud.speed.textContent !== k) hud.speed.textContent = k;
    }
    if (S.lean) { cam.rotateZ(-S.lean); cam.updateMatrixWorld(); }
  }

  async function setMode(mode) {
    if (!S || S.mode === mode || S.move && S.move.out) return;
    S.mode = mode; S.v = S.steer = S.lean = 0; S.look = 0; S.tilt = 0;
    for (const b of hud.querySelectorAll('[data-mode]')) b.setAttribute('aria-pressed', String(b.dataset.mode === mode));
    hud.dial.hidden = mode !== 'ride';
    if (mode === 'walk') { if (scooter) scooter.dispose(); scooter = null; return; }
    if (world.wall(S.x, S.z, 1).d < BODY.ride) back();
    const { makeScooter } = await import(`./city3d/street.scooter.js${ver}`);
    if (S && S.mode === 'ride' && !scooter) { scooter = makeScooter(window.city.ctx); window.city.ctx.scene.add(scooter.root); }
  }
  function back() {
    const spot = S && !S.move && place(S.x, S.z, S.head, S.mode, 1500);
    if (spot) { S.x = spot.x; S.z = spot.z; S.head = spot.yaw; S.look = S.tilt = S.v = S.steer = 0; pose(); }
  }

  /* ---------- screen ---------- */
  function note(text) { const el = document.getElementById('v3-load'); el.textContent = text; el.hidden = false; setTimeout(() => { if (el.textContent === text) el.hidden = true; }, 3000); }
  function show() {
    document.body.classList.add('in-street'); hud.hidden = pad.hidden = false; button.setAttribute('aria-pressed', 'true'); document.activeElement?.blur();
    for (const b of hud.querySelectorAll('[data-mode]')) b.setAttribute('aria-pressed', String(b.dataset.mode === S.mode));
    hud.dial.hidden = true; hud.knob.style.transform = '';
    if (MTL.setSheet) MTL.setSheet(false);
    lift();
  }
  // the stick sits above the time bar, however tall that is now
  function lift() {
    if (!S) return;
    const dock = document.querySelector('.dock'), r = dock && dock.getBoundingClientRect(), p = pad.getBoundingClientRect();
    hud.style.setProperty('--st-lift', `${r && r.height && r.top < p.bottom ? Math.round(p.bottom - r.top) : 0}px`);
  }

  function build() {
    pad = document.createElement('div'); pad.className = 'st-view'; pad.hidden = true; pad.setAttribute('aria-hidden', 'true');
    hud = document.createElement('div'); hud.className = 'st-hud'; hud.hidden = true;
    hud.innerHTML = `<div class="st-bar">
        <button type="button" class="st-up">${icon('<path d="m5 12 7-7 7 7"/><path d="M12 19V5"/>')}<span>Back to the sky</span></button>
        <div class="st-modes" role="group" aria-label="How to move"><button type="button" data-mode="walk">Walk</button><button type="button" data-mode="ride">Ride</button></div>
        <p class="st-dial" hidden><b>0</b> km/h</p>
      </div>
      <p class="st-help">W A S D or arrows to move, drag to look, Shift to run, R back to the road</p>
      <div class="st-stick" role="presentation"><i></i></div>`;
    document.getElementById('map').after(pad, hud);
    hud.speed = hud.querySelector('.st-dial b'); hud.dial = hud.querySelector('.st-dial'); hud.knob = hud.querySelector('.st-stick i');
    hud.querySelector('.st-up').addEventListener('click', rise);
    hud.querySelector('.st-modes').addEventListener('click', (e) => { const b = e.target.closest('button'); if (b) { setMode(b.dataset.mode); b.blur(); } });

    let last = null;
    pad.addEventListener('pointerdown', (e) => { if (!S || last) return; last = { id: e.pointerId, x: e.clientX, y: e.clientY }; S.drag = true; pad.setPointerCapture(e.pointerId); });
    pad.addEventListener('pointermove', (e) => {
      if (!S || !last || e.pointerId !== last.id) return;
      const dx = (e.clientX - last.x) * 0.25, dy = (e.clientY - last.y) * 0.2; last.x = e.clientX; last.y = e.clientY;
      if (S.mode === 'walk') S.head += dx; else S.look = clamp(S.look + dx, -110, 110);
      S.tilt = clamp(S.tilt - dy, -50, 60);
    });
    const drop = (e) => { if (last && e.pointerId === last.id) { last = null; if (S) S.drag = false; } };
    pad.addEventListener('pointerup', drop); pad.addEventListener('pointercancel', drop);

    const base = hud.querySelector('.st-stick'); let thumb = null;
    const push = (e) => {
      if (e.pointerId !== thumb) return;
      const r = base.getBoundingClientRect(), R = r.width / 2; let x = (e.clientX - r.left - R) / (R * 0.75), y = (e.clientY - r.top - R) / (R * 0.75); const m = Math.hypot(x, y); if (m > 1) { x /= m; y /= m; }
      stick.x = x; stick.y = y; hud.knob.style.transform = `translate(${x * R * 0.55}px, ${y * R * 0.55}px)`;
    };
    base.addEventListener('pointerdown', (e) => { thumb = e.pointerId; base.setPointerCapture(thumb); push(e); });
    base.addEventListener('pointermove', push);
    const rest = (e) => { if (e.pointerId === thumb) { thumb = null; stick.x = stick.y = 0; hud.knob.style.transform = ''; } };
    base.addEventListener('pointerup', rest); base.addEventListener('pointercancel', rest);
  }

  // captured before view3d's gliding keys, the map's arrows and the app's Escape
  addEventListener('keydown', (e) => {
    if (!S || e.metaKey || e.ctrlKey || e.altKey || /^(INPUT|TEXTAREA|SELECT)$/.test(e.target.tagName)) return;
    const k = e.key.toLowerCase(); if (k === 'shift') { held.add(k); return; }
    if (!KEYS.includes(k)) return;
    e.preventDefault(); e.stopImmediatePropagation();
    if (k === 'escape') rise(); else if (k === 'r') back(); else held.add(k);
  }, true);
  addEventListener('keyup', (e) => held.delete(e.key.toLowerCase()), true);
  addEventListener('blur', () => held.clear()); addEventListener('resize', () => requestAnimationFrame(lift));

  MTL.layers.push({ id: 'street', init(m) {
    map = m; build();
    class StreetControl {
      onAdd() {
        const box = document.createElement('div'); box.className = 'maplibregl-ctrl maplibregl-ctrl-group st-ctrl';
        box.innerHTML = `<button type="button" aria-pressed="false" title="Walk or ride the street in the middle of the view">${icon('<circle cx="12" cy="5" r="1"/><path d="m9 20 3-6 3 6"/><path d="m6 8 6 2 6-2"/><path d="M12 10v4"/>')}<span>Street</span></button>`;
        button = box.firstChild; button.addEventListener('click', () => (S ? rise() : enter())); return box;
      }
      onRemove() {}
    }
    map.addControl(new StreetControl(), 'top-right');
    map.on('move', moved);
    // the 3D view paused or switched to the map
    new MutationObserver(() => { if (S && !document.body.classList.contains('in3d')) { const v = skyView(); end(); map.jumpTo(v); } }).observe(document.body, { attributes: true, attributeFilter: ['class'] });
  } });

  MTL.street = { enter, leave: rise, setMode, get state() { return S && { x: +S.x.toFixed(2), z: +S.z.toFixed(2), head: +turn(S.head).toFixed(1), mode: S.mode, kmh: +(S.v * 3.6).toFixed(1), moving: !!S.move, wall: +world.wall(S.x, S.z, 30).d.toFixed(2) }; }, get world() { return world; } };
})();
