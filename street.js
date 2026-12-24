/* The way into the street game and back: the Street button, the flight down from the sky and up again, and handing the map
   back. view3d.js asks MTL.streetEye() each frame; while it returns a view the camera stands there. The game itself is in
   city3d/game/ and is loaded on first use; nothing of it runs outside. */
(() => {
  'use strict';
  const MTL = window.MTL = window.MTL || { layers: [] };
  const me = document.currentScript && document.currentScript.src, ver = me ? new URL(me).search : '';
  const RAD = Math.PI / 180, turn = (a) => ((a % 360) + 540) % 360 - 180;
  const icon = (d) => `<svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${d}</svg>`;
  let map = null, G = null, starting = false, button = null, root = null, pad = null, move = null;

  MTL.streetEye = () => {
    if (!G || !G.eye) return null; if (!move) return G.eye;
    const now = performance.now(), t = Math.min(1, (now - move.t0) / move.ms), k = t * t * (3 - 2 * t), a = move.from, b = move.to || G.eye, mix = (p) => a[p] + (b[p] - a[p]) * k;
    if (t === 1) { const out = move.to; move = null; if (out) { setTimeout(land); return { ...G.eye, ...out }; } return G.eye; }
    // the height goes down in equal parts of itself, so the last metres are not a crash
    const g = G.ctx.groundHeight(mix('x'), mix('z')), y = Math.exp(Math.log(Math.max(1, a.y - g)) * (1 - k) + Math.log(Math.max(1, b.y - g)) * k) + g;
    return { ...G.eye, x: mix('x'), z: mix('z'), y, yaw: a.yaw + turn(b.yaw - a.yaw) * k, tilt: mix('tilt'), roll: 0, fov: 37 + ((G.eye.fov || 58) - 37) * (move.to ? 1 - k : k) };
  };

  async function enter() {
    const city = window.city; if (G && G.on || starting || !city || !MTL.city3d) return; starting = true; button.setAttribute('aria-busy', 'true');
    try {
      const ctx = city.ctx, c = map.getCenter(), [x, z] = ctx.geo.toLocal(c.lng, c.lat), cam = ctx.camera, d = cam.getWorldDirection(new ctx.THREE.Vector3());
      const from = { x: cam.position.x, y: cam.position.y, z: cam.position.z, yaw: Math.atan2(d.x, -d.z) / RAD, tilt: Math.asin(Math.max(-1, Math.min(1, d.y))) / RAD };
      if (!G) G = await (await import(`./city3d/game/main.js${ver}`)).makeGame({ ctx, map, MTL, pad, root });
      if (!MTL.city3d) return;
      if (MTL.following && MTL.following()) MTL.stopFollow(false);
      const bearing = map.getBearing(); map.stop(); if (!MTL.reduceMotion) move = { t0: performance.now(), ms: 1600, from, to: null };
      document.body.classList.add('in-street'); document.activeElement?.blur();
      if (!await G.start(x, z, bearing)) { move = null; document.body.classList.remove('in-street'); note('No road near here.'); return; }
      button.setAttribute('aria-pressed', 'true'); if (MTL.setSheet) MTL.setSheet(false);
    } catch (err) { console.error('street:', err); move = null; end(); note('The street could not load.'); }
    finally { starting = false; button.removeAttribute('aria-busy'); }
  }
  // drop everything at once; the map is left to whoever is moving it now
  function end() { if (G) G.stop(); move = null; document.body.classList.remove('in-street'); button.setAttribute('aria-pressed', 'false'); if (MTL.setSheet) MTL.setSheet(true); }
  const skyView = () => { const [lng, lat] = G.ctx.geo.toLonLat(G.me.x, G.me.z); return { center: [lng, lat], zoom: 17.2, pitch: 60, bearing: turn(G.cam.yaw) }; };
  // back to the sky: climb to where the map's camera will be, then hand over
  function rise() {
    if (!G || !G.on || move && move.to) return; if (MTL.reduceMotion) { land(); return; }
    const ctx = G.ctx, v = skyView(), h = ctx.renderer.domElement.clientHeight || 700, p = v.pitch * RAD, b = v.bearing * RAD;
    const dist = ctx.geo.WORLD / (512 * 2 ** v.zoom) * h * 0.5 / Math.tan(36.87 / 2 * RAD), g = ctx.groundHeight(G.me.x, G.me.z), e = G.eye;
    G.paused = true; move = { t0: performance.now(), ms: 1400, from: { x: e.x, y: e.y, z: e.z, yaw: e.yaw, tilt: e.tilt }, to: { x: G.me.x - Math.sin(b) * Math.sin(p) * dist, y: g + Math.cos(p) * dist, z: G.me.z + Math.cos(b) * Math.sin(p) * dist, yaw: v.bearing, tilt: v.pitch - 90 } };
  }
  function land() { if (!G || !G.on) return; const v = skyView(); G.paused = false; end(); map.jumpTo(v); }
  function note(text) { const el = document.getElementById('v3-load'); el.textContent = text; el.hidden = false; setTimeout(() => { if (el.textContent === text) el.hidden = true; }, 3000); }

  MTL.layers.push({ id: 'street', init(m) {
    map = m;
    pad = document.createElement('div'); pad.className = 'st-view'; pad.hidden = true; pad.setAttribute('aria-hidden', 'true');
    root = document.createElement('div'); root.className = 'gm'; root.hidden = true; document.getElementById('map').after(pad, root);
    class StreetControl {
      onAdd() {
        const box = document.createElement('div'); box.className = 'maplibregl-ctrl maplibregl-ctrl-group st-ctrl';
        box.innerHTML = `<button type="button" aria-pressed="false" title="Play in the street in the middle of the view">${icon('<circle cx="12" cy="5" r="1"/><path d="m9 20 3-6 3 6"/><path d="m6 8 6 2 6-2"/><path d="M12 10v4"/>')}<span>Street</span></button>`;
        button = box.firstChild; button.addEventListener('click', () => (G && G.on ? rise() : enter())); return box;
      }
      onRemove() {}
    }
    map.addControl(new StreetControl(), 'top-right');
    // search, a departure, a landmark: anything else that moves the map takes the player out of the street
    map.on('move', (e) => { if (G && G.on && !e.street && !starting && !move && G.elsewhere()) end(); });
    // the 3D view paused or switched to the map
    new MutationObserver(() => { if (G && G.on && !document.body.classList.contains('in3d')) { const v = skyView(); end(); map.jumpTo(v); } }).observe(document.body, { attributes: true, attributeFilter: ['class'] });
  } });

  MTL.street = { enter, leave: rise, get game() { return G; }, get world() { return G && G.world; }, get state() { return G && G.on && { x: +G.me.x.toFixed(2), y: +G.me.y.toFixed(2), z: +G.me.z.toFixed(2), head: +turn(G.me.head).toFixed(1), mode: G.ride ? G.ride.id : 'foot', kmh: +(G.me.v * 3.6).toFixed(1), moving: !!move }; } };
})();
