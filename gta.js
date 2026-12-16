/* GTA mode: the open-world-game look of the Navi Mumbai map (myenv/navi-mumbai-map) on this map. The same base tiles are
   recoloured to its palette (teal sea, green land, lavender built-up areas, white roads), and stations, airports and bus
   stops become outlined tile icons with Lucide-style glyphs. No other places are added. On by default; toggle with the gamepad
   button; a switch-off is kept in localStorage. Registers with app.js via window.MTL. */
(() => {
  'use strict';
  const MTL = window.MTL;
  if (!MTL) return;
  // palette copied from navi-mumbai-map/app.js (C)
  // Reference: Rockstar's GTA VI map of Leonida: teal sea, relief-shaded green land, a light lavender city with white
  // streets. OSM tags almost no residential land in Mumbai, so the city is drawn from data/urban.json (scripts/build_urban.py,
  // built-up area traced from building footprints) in lavender over green ground at every zoom.
  const C = { sea: '#2e91b4', land: '#93bd9b', wood: '#5d9670', grass: '#a3cfa6', urban: '#d3cfe0', building: '#bcb5cf',
    road: '#ffffff', casing: '#a8a2bf', rail: '#8b85a5', label: '#3b3550' };
  // 24-unit glyphs in the Lucide style (train-front, plane, bus, gamepad-2)
  const GLYPH = {
    train: '<path d="M8 3.1V7a4 4 0 0 0 8 0V3.1"/><path d="m9 15-1-1"/><path d="m15 15 1-1"/><path d="M9 19c-2.8 0-5-2.2-5-5v-4a8 8 0 0 1 16 0v4c0 2.8-2.2 5-5 5Z"/><path d="m8 19-2 3"/><path d="m16 19 2 3"/>',
    plane: '<path d="M17.8 19.2 16 11l3.5-3.5C21 6 21.5 4 21 3c-1-.5-3 0-4.5 1.5L13 8 4.8 6.2c-.5-.1-.9.1-1.1.5l-.3.5c-.2.5-.1 1 .3 1.3L9 12l-2 3H4l-1 1 3 2 2 3 1-1v-3l3-2 3.5 5.3c.3.4.8.5 1.3.3l.5-.2c.4-.3.6-.7.5-1.2z"/>',
    bus: '<path d="M8 6v6"/><path d="M15 6v6"/><path d="M2 12h19.6"/><path d="M18 18h3s.5-1.7.8-2.8c.1-.4.2-.8.2-1.2 0-.4-.1-.8-.2-1.2l-1.4-5C20.1 6.8 19.1 6 18 6H4a2 2 0 0 0-2 2v10h3"/><circle cx="7" cy="18" r="2"/><path d="M9 18h5"/><circle cx="16" cy="18" r="2"/>',
    pad: '<line x1="6" x2="10" y1="11" y2="11"/><line x1="8" x2="8" y1="9" y2="13"/><line x1="15" x2="15.01" y1="12" y2="12"/><line x1="18" x2="18.01" y1="10" y2="10"/><path d="M17.32 5H6.68a4 4 0 0 0-3.978 3.59c-.006.052-.01.101-.017.152C2.604 9.416 2 14.456 2 16a3 3 0 0 0 3 3c1 0 1.5-.5 2-1l1.414-1.414A2 2 0 0 1 9.828 16h4.344a2 2 0 0 1 1.414.586L17 18c.5.5 1 1 2 1a3 3 0 0 0 3-3c0-1.545-.604-6.584-.685-7.258-.007-.05-.011-.1-.017-.151A4 4 0 0 0 17.32 5z"/>',
  };
  const TILE = { train: '#ffd34d', plane: '#8fd3ff', bus: '#ff9f8f' };   // tile fills, after the Navi Mumbai legend
  const tileSVG = (g, color) => '<svg xmlns="http://www.w3.org/2000/svg" width="64" height="64" viewBox="0 0 64 64">' +
    '<rect x="6" y="8" width="52" height="52" rx="13" fill="#1d1a26" fill-opacity=".28"/>' +
    `<rect x="4" y="4" width="52" height="52" rx="13" fill="${color}" stroke="#1d1a26" stroke-width="3.5"/>` +
    `<g transform="translate(14 14) scale(1.333)" fill="none" stroke="#1d1a26" stroke-width="2.3" stroke-linecap="round" stroke-linejoin="round">${g}</g></svg>`;
  const KEY = 'mtl-gta';
  let map = null, on = false, saved = [], ranges = [], btn = null;

  function loadIcons() {
    return Promise.all(Object.keys(TILE).map((k) => new Promise((res) => {
      if (map.hasImage(`gta-${k}`)) return res();
      const img = new Image(64, 64);
      img.onload = () => { if (!map.hasImage(`gta-${k}`)) map.addImage(`gta-${k}`, img, { pixelRatio: 2 }); res(); };
      img.onerror = res;
      img.src = 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(tileSVG(GLYPH[k], TILE[k]));
    })));
  }
  // which paint property of a base-map layer takes which palette colour
  function paintFor(l) {
    const sl = l['source-layer'], id = l.id;
    if (l.type === 'background') return { 'background-color': C.land };
    if (l.source !== 'openmaptiles' || /^road-(pavement|asphalt|edge|centre)/.test(id)) return null;   // app.js's real-width roads keep their colours
    if (l.type === 'fill' && sl === 'water') return { 'fill-color': C.sea };
    if (l.type === 'line' && sl === 'waterway') return { 'line-color': C.sea };
    if (l.type === 'fill' && sl === 'landcover') return /wood|forest/.test(id)
      ? { 'fill-color': C.wood, 'fill-opacity': ['interpolate', ['linear'], ['zoom'], 6, 0.75, 10, 1] }    // forests show from far out
      : { 'fill-color': C.grass };
    if (l.type === 'fill' && sl === 'park') return { 'fill-color': C.grass };
    if (l.type === 'fill' && sl === 'landuse') return { 'fill-color': C.urban };
    if (l.type === 'fill' && sl === 'building') return { 'fill-color': C.building };
    if (l.type === 'fill-extrusion') return { 'fill-extrusion-color': C.building };
    if (l.type === 'line' && sl === 'transportation') return { 'line-color': /rail|transit/.test(id) ? C.rail : /casing|outline/.test(id) ? C.casing : C.road };
    if (l.type === 'symbol' && l.layout && l.layout['text-field']) return { 'text-color': C.label, 'text-halo-color': '#ffffff' };
    return null;
  }
  function addIconLayers() {
    const size = (a, b) => ['interpolate', ['linear'], ['zoom'], 10, a, 16, b];
    if (!map.getLayer('gta-stations')) map.addLayer({ id: 'gta-stations', type: 'symbol', source: 'stations', minzoom: 9.5,
      layout: { visibility: 'none', 'icon-image': 'gta-train', 'icon-size': size(0.42, 0.75), 'icon-allow-overlap': true,
        'symbol-sort-key': ['-', 0, ['get', 'big']] } }, 'station-labels');
    if (!map.getSource('gta-airports')) map.addSource('gta-airports', { type: 'geojson', data: { type: 'FeatureCollection',
      features: (MTL.airports || []).map((A) => ({ type: 'Feature', properties: { id: A.id }, geometry: { type: 'Point', coordinates: A.center } })) } });
    if (!map.getLayer('gta-airports')) map.addLayer({ id: 'gta-airports', type: 'symbol', source: 'gta-airports',
      layout: { visibility: 'none', 'icon-image': 'gta-plane', 'icon-size': size(0.6, 0.9), 'icon-allow-overlap': true } });
    if (map.getSource('bus-stops') && !map.getLayer('gta-bus')) map.addLayer({ id: 'gta-bus', type: 'symbol', source: 'bus-stops', minzoom: 14,
      layout: { visibility: 'none', 'icon-image': 'gta-bus', 'icon-size': ['interpolate', ['linear'], ['zoom'], 14, 0.28, 17, 0.5] },
      ...(map.getFilter('bus-stops') ? { filter: map.getFilter('bus-stops') } : {}) }, 'stations');
  }
  // the built-up area
  let urbanData = null;
  function addUrban() {
    if (map.getLayer('gta-urban')) return;
    if (!urbanData) urbanData = fetch(MTL.asset('data/urban.json')).then((r) => r.json()).then((polys) => ({ type: 'FeatureCollection',
      features: polys.map((rings) => ({ type: 'Feature', properties: {}, geometry: { type: 'Polygon', coordinates: rings } })) })).catch(() => null);
    urbanData.then((d) => {
      if (!d || map.getLayer('gta-urban')) return;
      if (!map.getSource('urban')) map.addSource('urban', { type: 'geojson', data: d, tolerance: 0.6 });
      // right above the ground: parks, woods, water, roads and buildings all draw over it
      const firstRoad = map.getStyle().layers.find((l) => l.type !== 'background')?.id;
      map.addLayer({ id: 'gta-urban', type: 'fill', source: 'urban', layout: { visibility: on ? 'visible' : 'none' },
        paint: { 'fill-color': C.urban, 'fill-antialias': false, 'fill-opacity': ['interpolate', ['linear'], ['zoom'], 13, 1, 16, 0.55] } }, firstRoad);
    });
  }
  function setLayers() {
    addUrban();
    if (map.getLayer('gta-urban')) map.setLayoutProperty('gta-urban', 'visibility', on ? 'visible' : 'none');
    for (const id of ['gta-stations', 'gta-airports', 'gta-bus']) if (map.getLayer(id)) map.setLayoutProperty(id, 'visibility', on ? 'visible' : 'none');
    for (const id of ['stations', 'bus-stops']) if (map.getLayer(id)) map.setLayoutProperty(id, 'visibility', on ? 'none' : 'visible');
  }
  function apply(next) {
    on = next;
    document.body.classList.toggle('gta', on);
    if (btn) btn.setAttribute('aria-pressed', String(on));
    try { localStorage.setItem(KEY, on ? '1' : '0'); } catch (e) { /* private mode */ }
    if (on) {
      saved = []; ranges = [];
      for (const l of map.getStyle().layers) if (l.type === 'fill' && l['source-layer'] === 'landcover' && /wood|forest/.test(l.id)) {
        ranges.push([l.id, l.minzoom ?? 0, l.maxzoom ?? 24]); map.setLayerZoomRange(l.id, 0, l.maxzoom ?? 24);
      }
      for (const l of map.getStyle().layers) {
        const p = paintFor(l); if (!p) continue;
        for (const [k, v] of Object.entries(p)) { saved.push([l.id, k, map.getPaintProperty(l.id, k)]); map.setPaintProperty(l.id, k, v); }
      }
    } else {
      for (const [id, k, v] of saved) if (map.getLayer(id)) map.setPaintProperty(id, k, v);
      for (const [id, a, b] of ranges) if (map.getLayer(id)) map.setLayerZoomRange(id, a, b);
      saved = []; ranges = [];
    }
    addIconLayers(); setLayers();
  }
  async function init(m) {
    map = m;
    await loadIcons();
    addIconLayers();
    // bus stops arrive later: add their icons once the source exists
    map.on('sourcedata', (e) => { if (e.sourceId === 'bus-stops' && !map.getLayer('gta-bus') && map.getSource('bus-stops')) { addIconLayers(); setLayers(); } });
    class GtaControl {
      onAdd() {
        const box = document.createElement('div');
        box.className = 'maplibregl-ctrl maplibregl-ctrl-group';
        box.innerHTML = `<button type="button" class="gta-toggle" aria-pressed="false" title="GTA mode" aria-label="GTA mode">
          <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${GLYPH.pad}</svg></button>`;
        btn = box.querySelector('button');
        btn.addEventListener('click', () => apply(!on));
        return box;
      }
      onRemove() {}
    }
    map.addControl(new GtaControl(), 'top-right');
    let stored = null; try { stored = localStorage.getItem(KEY); } catch (e) { /* private mode */ }
    if (stored !== '0') try { apply(true); } catch (e) { window.__gtaErr = String(e.stack || e); }          // GTA is the default; only an explicit switch-off is remembered
  }
  MTL.layers.push({ id: 'gta', init });
})();
