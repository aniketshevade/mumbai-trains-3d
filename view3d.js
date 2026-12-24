/* The 3D view: city3d (three.js) drawn in place of the map, with everything else kept. The map goes on running unseen:
   its camera, gestures, search, follow and ride cameras steer the 3D camera, and the vehicles it places are drawn in the
   city. Opens by default on computers; the 3D / Map switch is remembered. ?view=3d or ?view=map decides for one visit. */
(() => {
  'use strict';
  const MTL = window.MTL; if (!MTL) return;
  const KEY = 'mtl-view', qs = new URLSearchParams(location.search), $ = (id) => document.getElementById(id);
  const me = document.currentScript && document.currentScript.src, ver = me ? new URL(me).search : '';
  let map = null, city = null, on = false, busy = false, keep = null, box = null, names = null, sound = null, snd = null, heard = 0, rainy = null;
  const able = () => { try { return !!document.createElement('canvas').getContext('webgl2'); } catch (e) { return false; } };
  const wanted = () => { const q = qs.get('view'); if (q) return q === '3d'; let s = null; try { s = localStorage.getItem(KEY); } catch (e) { /* private mode */ } if (s) return s === '3d'; return !matchMedia('(max-width: 760px)').matches && (navigator.deviceMemory || 8) > 4; };

  /* the map without its drawing: camera moves and gestures still run, no tiles load and nothing is painted */
  function idle() {
    keep = { render: map._render, query: map.queryRenderedFeatures, terrain: map.getTerrain && map.getTerrain() };
    if (keep.terrain) map.setTerrain(null);
    map._render = function (t) { this._renderTaskQueue.run(t); };          // MapLibre 4.7 internals
    map.queryRenderedFeatures = () => [];
  }
  function wake() {
    if (!keep) return;
    map._render = keep.render; map.queryRenderedFeatures = keep.query; if (keep.terrain) map.setTerrain(keep.terrain);
    keep = null; map.resize(); map.triggerRepaint();
  }
  const say = (text) => { const el = $('v3-load'); el.textContent = text || ''; el.hidden = !text; };

  // the engine can start while the hidden map is still loading: it needs only the map's camera
  let starting = null;
  function engine() {
    return starting = starting || (async () => {
      say('Building the city…');
      const { start } = await import(`./city3d/core.js${ver}`);
      const c = await start({ canvas: $('city3d'), asset: MTL.asset, reduceMotion: MTL.reduceMotion, quality: qs.get('q') || 'auto',
        layers: ['sky', 'ground', 'roads', 'buildings', 'landmarks', 'trees', 'rail', 'life', 'airport', 'harbour', 'furniture', 'rain', 'vehicles'],
        view: () => { const t = map.transform; const o = t.centerOffset; return { eye: MTL.streetEye ? MTL.streetEye() : null, lng: t.center.lng, lat: t.center.lat, zoom: t.zoom, pitch: t.pitch, bearing: t.bearing, sx: o.x, sy: o.y }; }, now });
      c.ctx.vehiclesLive = true; return window.city = c;
    })();
  }
  function opening() { if (!location.hash && map.getZoom() < 12) map.jumpTo({ center: [72.8262, 18.9405], zoom: 14.6, pitch: 66, bearing: 38 }); }   // open on the bay: Marine Drive, Fort, the harbour behind

  async function enter() {
    if (on || busy) return; busy = true; paint();
    try {
      if (!city) {
        city = await engine();
        names = (await import(`./city3d/names.js${ver}`)).names({ city, MTL, map, root: $('names3d') });
      } else city.resume();
      on = true; MTL.city3d = true; idle(); document.body.classList.add('in3d');
      MTL.v3d.eye = (it) => { const L = city.ctx.layers.vehicles; if (!L) return null; const p = L.height(city.ctx, it); return city.project(p[0], p[1] + (it.hh || 2), p[2]); };
      const t0 = performance.now(); (function wait() { if (!on || city.idle || performance.now() - t0 > 15000) say(''); else setTimeout(wait, 250); })();
    } catch (err) {
      console.error('3D view:', err); say('');  on = false; const m = $('v3-load'); m.hidden = false; m.textContent = '3D could not start here. Showing the map.'; setTimeout(() => say(''), 5000);
    }
    busy = false; paint();
  }
  function leave() {
    if (!on) return; on = false; MTL.city3d = false; MTL.v3d.eye = null; if (sound && sound.playing) hear(false); document.body.classList.remove('in3d'); city.pause(); wake(); say(''); paint();
  }
  function choose(v) { try { localStorage.setItem(KEY, v); } catch (e) { /* private mode */ } if (v === '3d') enter(); else leave(); }
  function paint() { for (const b of box.querySelectorAll('button')) b.setAttribute('aria-pressed', String((b.dataset.v === '3d') === (on || busy))); }

  // the city's sound, made in the browser; loaded and heard only once asked for
  async function hear(want) {
    snd.disabled = true;
    try { if (!sound) sound = (await import(`./city3d/sound.js${ver}`)).makeSound({ ctx: city.ctx }); await (want ? sound.on() : sound.off()); }
    catch (err) { console.error('sound:', err); want = false; }
    MTL.hears = want; snd.disabled = false; snd.setAttribute('aria-pressed', String(want)); snd.title = want ? 'Turn the sound off' : 'Hear the city'; snd.innerHTML = speaker(want);
  }
  const speaker = (loud) => `<svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M11 5 6 9H2v6h4l5 4z"/>${loud ? '<path d="M15.5 8.5a5 5 0 0 1 0 7"/><path d="M19 5a10 10 0 0 1 0 14"/>' : '<path d="m22 9-6 6"/><path d="m16 9 6 6"/>'}</svg><span>Sound</span>`;

  // the monsoon: a switch, off until pressed
  function pour(want) {
    const rain = city && city.ctx.layers.rain; if (!rain) return;
    rain.onThunder = (wait, strength) => { if (sound && sound.playing && sound.thunder) sound.thunder(wait, strength); };
    rain.set(want); rainy.setAttribute('aria-pressed', String(want)); rainy.title = want ? 'Stop the rain' : 'Make it rain';
  }

  // the clock of the app: real time, or the time chosen on the time bar
  function now() {
    const day = (s) => ((s % 86400) + 86400) % 86400, real = day(Date.now() / 1000 + 19800); let dt = (MTL.nowSec ? MTL.nowSec() : real) - real;
    if (dt > 43200) dt -= 86400; if (dt < -43200) dt += 86400; return Date.now() + dt * 1000;
  }

  /* W A S D: glide over the city, Q and E turn, R and F rise and sink. Speed goes with the height. */
  const held = new Set(), KEYS = 'wasdqerf'; let last = 0;
  function glide(t) {
    if (!held.size || !on) { last = 0; return; }
    const dt = last ? Math.min(0.05, (t - last) / 1000) : 0.016; last = t;
    const v = map.transform, d = city.ctx.view.dist, b = v.bearing * Math.PI / 180, f = (held.has('w') - held.has('s')) * d * 0.55 * dt, r = (held.has('d') - held.has('a')) * d * 0.55 * dt;
    const G = city.ctx.geo, [x, z] = G.toLocal(v.center.lng, v.center.lat), c = G.toLonLat(x + Math.sin(b) * f + Math.cos(b) * r, z - Math.cos(b) * f + Math.sin(b) * r);
    map.jumpTo({ center: c, bearing: v.bearing + (held.has('e') - held.has('q')) * 50 * dt, zoom: v.zoom + (held.has('f') - held.has('r')) * 0.9 * dt });
    requestAnimationFrame(glide);
  }
  addEventListener('keydown', (e) => {
    const k = e.key.toLowerCase(); if (!on || e.metaKey || e.ctrlKey || e.altKey || k.length !== 1 || !KEYS.includes(k) || /INPUT|TEXTAREA|SELECT/.test(document.activeElement?.tagName)) return;
    if (MTL.followed && MTL.followed()) return; const first = !held.size; held.add(k); if (first) requestAnimationFrame(glide);
  });
  addEventListener('keyup', (e) => held.delete(e.key.toLowerCase())); addEventListener('blur', () => held.clear());

  function init(m) {
    map = m;
    class ViewControl {
      onAdd() {
        box = document.createElement('div'); box.className = 'maplibregl-ctrl maplibregl-ctrl-group v3-switch'; box.setAttribute('role', 'group'); box.setAttribute('aria-label', 'View');
        box.innerHTML = '<button type="button" data-v="3d">3D</button><button type="button" data-v="map">Map</button>';
        box.addEventListener('click', (e) => { const b = e.target.closest('button'); if (b) choose(b.dataset.v); }); return box;
      }
      onRemove() {}
    }
    map.addControl(new ViewControl(), 'top-right'); const g = box.parentElement; g.prepend(box); paint();
    class SoundControl {
      onAdd() {
        const el = document.createElement('div'); el.className = 'maplibregl-ctrl maplibregl-ctrl-group v3-switch v3-sound'; snd = document.createElement('button');
        snd.type = 'button'; snd.setAttribute('aria-pressed', 'false'); snd.title = 'Hear the city'; snd.innerHTML = speaker(false);
        snd.addEventListener('click', () => { if (city) hear(!sound || !sound.playing); });
        rainy = document.createElement('button'); rainy.type = 'button'; rainy.setAttribute('aria-pressed', 'false'); rainy.title = 'Make it rain';
        rainy.innerHTML = '<svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M4 14.9A7 7 0 1 1 15.7 8h1.8a4.5 4.5 0 0 1 2.5 8.2"/><path d="M16 14v6"/><path d="M8 14v6"/><path d="M12 16v6"/></svg><span>Rain</span>';
        rainy.addEventListener('click', () => pour(rainy.getAttribute('aria-pressed') !== 'true')); el.append(snd, rainy); return el;
      }
      onRemove() {}
    }
    map.addControl(new SoundControl(), 'top-right');
    if (!able()) { box.hidden = true; return; }
    if (wanted()) {
      opening();
      enter();
    }
  }
  MTL.layers.push({ id: 'view3d', init, draw() { if (!on) return; if (names) names.update(); if (sound && sound.playing) { const t = performance.now(); sound.update(Math.min(0.1, (t - heard) / 1000)); heard = t; } } });
  if (able() && wanted()) (function early() {
    if (!MTL.map) { setTimeout(early, 30); return; }
    map = MTL.map; opening(); engine().then(() => document.body.classList.add('in3d'), () => { starting = null; });     // enter() tries again and says so if it fails
  })();
  MTL.view3d = { enter, leave, get on() { return on; } };
})();
