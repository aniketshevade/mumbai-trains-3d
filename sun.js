/* Sunlight mode: light the map from where the sun really is over Mumbai right now. Buildings (MapLibre light), hills
   (hillshade direction), the 3D vehicles and bridges (vehicles.js setSun) and their shadows follow the sun's azimuth
   and height; dawn and dusk turn warm and night darkens the ground. On by default; toggle with the sun button, a
   switch-off is kept in localStorage. ?debug&sun=HH:MM fixes the time of day (IST). Registers with app.js via window.MTL. */
(() => {
  'use strict';
  const MTL = window.MTL = window.MTL || { layers: [] };
  const KEY = 'mtl-sun', LAT = 19.05, LON = 72.87, RAD = Math.PI / 180;
  const qs = new URLSearchParams(location.search), fix = qs.has('debug') && /^(\d\d):(\d\d)$/.exec(qs.get('sun') || '');
  const GLYPH = '<circle cx="12" cy="12" r="4"/><path d="M12 2v2M12 20v2M4.93 4.93l1.41 1.41M17.66 17.66l1.41 1.41M2 12h2M20 12h2M6.34 17.66l-1.41 1.41M19.07 4.93l-1.41 1.41"/>';
  let map = null, on = false, btn = null, timer = null, saved = null;

  // sun azimuth (degrees clockwise from north) and elevation for a time in ms (low-precision solar ephemeris, ~0.1 deg)
  function sunAt(ms) {
    const d = ms / 864e5 - 10957.5;                                  // days since J2000.0
    const g = (357.529 + 0.98560028 * d) * RAD, q = 280.459 + 0.98564736 * d;
    const L = (q + 1.915 * Math.sin(g) + 0.020 * Math.sin(2 * g)) * RAD, e = (23.439 - 0.00000036 * d) * RAD;
    const ra = Math.atan2(Math.cos(e) * Math.sin(L), Math.cos(L)), dec = Math.asin(Math.sin(e) * Math.sin(L));
    const H = ((280.46061837 + 360.98564736629 * d + LON) % 360) * RAD - ra, phi = LAT * RAD;
    const el = Math.asin(Math.sin(phi) * Math.sin(dec) + Math.cos(phi) * Math.cos(dec) * Math.cos(H));
    const az = Math.atan2(-Math.sin(H), Math.tan(dec) * Math.cos(phi) - Math.sin(phi) * Math.cos(H));
    return { az: (az / RAD + 360) % 360, el: el / RAD };
  }
  function nowMs() {
    const day = (s) => ((s % 86400) + 86400) % 86400, real = day(Date.now() / 1000 + 19800);
    let want = real;
    if (fix) want = +fix[1] * 3600 + +fix[2] * 60;
    else if (MTL.nowSec) want = MTL.nowSec();                      // follows app.js ?debug&t=HH:MM
    let dt = want - real; if (dt > 43200) dt -= 86400; if (dt < -43200) dt += 86400;
    return Date.now() + dt * 1000;
  }

  const clamp = (x, a, b) => Math.min(b, Math.max(a, x));
  const hex = (c) => '#' + c.map((v) => Math.round(clamp(v, 0, 255)).toString(16).padStart(2, '0')).join('');
  const rgb = (h) => [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16));
  const mix = (a, b, t) => a.map((v, i) => v + (b[i] - v) * t);
  const num = (c) => (Math.round(c[0]) << 16) | (Math.round(c[1]) << 8) | Math.round(c[2]);
  const WHITE = rgb('#ffffff'), WARM = rgb('#ffbe7a'), DUSK = rgb('#ff8f45'), NIGHT = rgb('#0b1636'), MOON = rgb('#7d8bb8');
  const SKYN = rgb('#8fa3d6'), GND = rgb('#8c8a84'), GNDN = rgb('#3a3f50');
  const COMPASS = ['north', 'north-east', 'east', 'south-east', 'south', 'south-west', 'west', 'north-west'];

  function apply() {
    if (!map) return;
    const { az, el } = sunAt(nowMs());
    const dark = clamp((4 - el) / 16, 0, 1);                        // 0 with the sun 4 deg up, 1 at 12 deg below the horizon
    const warm = clamp(1 - Math.abs(el - 3) / 9, 0, 1);             // strongest just after sunrise and before sunset
    MTL.dark = dark;                                                 // airside.js: lights glow brighter on a darkened map
    const e = Math.max(el, 3) * RAD, a = az * RAD;
    // buildings: MapLibre's light, anchored to the map so turning the map does not move the sun
    const lc = mix(mix(WHITE, WARM, warm), MOON, dark);
    map.setLight({ anchor: 'map', position: [1.15, az, clamp(90 - el, 10, 85)], color: hex(lc), intensity: 0.5 - 0.15 * dark });
    // ground: a tint under the buildings, warm at dawn and dusk, deep blue at night
    const shade = MTL.shade = [hex(mix(DUSK, NIGHT, dark)), 0.08 * warm * (1 - dark) + 0.62 * dark];   // airside.js tints the airports with it too
    if (map.getLayer('sun-shade')) {
      map.setPaintProperty('sun-shade', 'fill-color', shade[0]);
      map.setPaintProperty('sun-shade', 'fill-opacity', shade[1]);
    }
    if (map.getLayer('night-roads')) map.setPaintProperty('night-roads', 'line-opacity', 0.85 * dark);
    paintSky(dark, warm);
    if (map.getLayer('hills')) map.setPaintProperty('hills', 'hillshade-illumination-direction', az);
    // vehicles and bridges: the light towards the sun; shadows fall away from it, no longer than 2.5 m per metre of height
    const len = el > 0 ? Math.min(2.5, 1 / Math.tan(Math.max(el, 5) * RAD)) : 0.15;
    MTL.v3d && MTL.v3d.setSun && MTL.v3d.setSun({
      dir: [Math.sin(a) * Math.cos(e), Math.sin(e), -Math.cos(a) * Math.cos(e)],
      shadow: [-Math.sin(a) * len, Math.cos(a) * len],
      sun: [num(mix(WHITE, WARM, warm)), 1.9 * clamp(Math.sin(el * RAD) * 3, 0, 1)],
      sky: [num(mix(WHITE, SKYN, dark)), num(mix(GND, GNDN, dark)), 2.1 * (1 - 0.15 * dark)],
    });
    if (btn) {
      const t = el > 0 ? `Sun ${Math.round(el)}° up in the ${COMPASS[Math.round(az / 45) % 8]}` : 'Sun below the horizon';
      btn.title = `Sunlight from the real sun: ${t}. Click for fixed light.`;
    }
  }
  // the sky beyond the horizon: day blue, a warm band at dawn and dusk, deep blue at night
  function paintSky(dark, warm) {
    if (!map.setSky) return;
    const day = mix(rgb('#7fb4e6'), rgb('#5c78b8'), warm), low = mix(rgb('#e4eef6'), DUSK, warm * 0.75);
    try { map.setSky({ 'sky-color': hex(mix(day, rgb('#070b1e'), dark)), 'horizon-color': hex(mix(low, rgb('#2b3260'), dark)), 'fog-color': hex(mix(low, rgb('#1a2244'), dark)),
      'sky-horizon-blend': 0.7, 'horizon-fog-blend': 0.6, 'fog-ground-blend': 0.82 }); } catch (e) { /* older MapLibre */ }
  }
  function addShade() {
    if (map.getLayer('sun-shade')) return;
    const b = map.getMaxBounds(), [w, s, e, n] = b ? [b.getWest(), b.getSouth(), b.getEast(), b.getNorth()] : [72, 18, 74, 20];
    map.addSource('sun-shade', { type: 'geojson', data: { type: 'Feature', properties: {},
      geometry: { type: 'Polygon', coordinates: [[[w - 1, s - 1], [e + 1, s - 1], [e + 1, n + 1], [w - 1, n + 1], [w - 1, s - 1]]] } } });
    // over the roads, rails and platforms app.js draws, under the routes and labels
    const before = ['bus-lines', 'apt-ground', 'track-casing'].find((id) => map.getLayer(id)) || map.getStyle().layers.find((l) => l.type === 'fill-extrusion' || l.type === 'symbol')?.id;
    map.addLayer({ id: 'sun-shade', type: 'fill', source: 'sun-shade', paint: { 'fill-color': '#000000', 'fill-opacity': 0, 'fill-antialias': false } }, before);
    // street lamps: the roads glow amber above the darkened ground
    if (map.getSource('openmaptiles')) map.addLayer({ id: 'night-roads', type: 'line', source: 'openmaptiles', 'source-layer': 'transportation', minzoom: 10,
      filter: ['in', ['get', 'class'], ['literal', ['motorway', 'trunk', 'primary', 'secondary', 'tertiary', 'minor']]], layout: { 'line-cap': 'round', 'line-join': 'round' },
      paint: { 'line-opacity': 0, 'line-color': ['match', ['get', 'class'], ['motorway', 'trunk', 'primary'], '#ffb74f', '#f08c33'],
        'line-width': ['interpolate', ['exponential', 1.7], ['zoom'], 10, ['match', ['get', 'class'], ['motorway', 'trunk', 'primary'], 0.8, 0.2], 15, ['match', ['get', 'class'], ['motorway', 'trunk', 'primary'], 6, 'minor', 2, 4], 19, 34],
        'line-blur': ['interpolate', ['linear'], ['zoom'], 10, 0.3, 15, 1.2, 19, 14] } }, before);
  }
  function set(next) {
    on = next;
    if (btn) { btn.setAttribute('aria-pressed', String(on)); if (!on) btn.title = 'Sunlight from the real sun position'; }
    try { localStorage.setItem(KEY, on ? '1' : '0'); } catch (e) { /* private mode */ }
    clearInterval(timer); timer = null;
    if (on) {
      if (!saved) saved = { light: map.getLight(), hill: map.getLayer('hills') ? map.getPaintProperty('hills', 'hillshade-illumination-direction') : undefined };
      addShade(); apply();
      timer = setInterval(apply, 60e3);                              // the sun moves a quarter of a degree a minute
    } else {
      if (saved) {
        map.setLight({ anchor: 'viewport', position: [1.15, 210, 30], color: '#ffffff', intensity: 0.5, ...saved.light });   // MapLibre's defaults unless the style set its own
        if (map.getLayer('hills')) map.setPaintProperty('hills', 'hillshade-illumination-direction', saved.hill);
      }
      if (map.getLayer('sun-shade')) map.setPaintProperty('sun-shade', 'fill-opacity', 0);
      if (map.getLayer('night-roads')) map.setPaintProperty('night-roads', 'line-opacity', 0);
      paintSky(0, 0);
      MTL.dark = 0; MTL.shade = null;
      MTL.v3d && MTL.v3d.setSun && MTL.v3d.setSun(null);
    }
  }
  function init(m) {
    map = m;
    class SunControl {
      onAdd() {
        const box = document.createElement('div');
        box.className = 'maplibregl-ctrl maplibregl-ctrl-group';
        box.innerHTML = `<button type="button" class="sun-toggle" aria-pressed="false" title="Sunlight from the real sun position" aria-label="Sunlight from the real sun position">
          <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${GLYPH}</svg></button>`;
        btn = box.querySelector('button');
        btn.addEventListener('click', () => set(!on));
        return box;
      }
      onRemove() {}
    }
    map.addControl(new SunControl(), 'top-right');
    let stored = null; try { stored = localStorage.getItem(KEY); } catch (e) { /* private mode */ }
    if (stored !== '0' || fix) set(true); else paintSky(0, 0);   // on unless switched off
  }
  MTL.sunAt = sunAt; MTL.sunNow = () => sunAt(nowMs());
  let at = 0;                                                        // follow the time bar
  MTL.layers.push({ id: 'sun', init, tick() { const t = nowMs(); if (on && Math.abs(t - at) > 60e3) { at = t; apply(); } } });
})();
