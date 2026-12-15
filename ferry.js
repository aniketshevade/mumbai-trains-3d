/* Ferries: Mumbai-region passenger ferries placed from their published first and last sailings and frequency
   (data/ferries.json, scripts/build_ferries.py). No timetable lists single sailings, so boats are spaced evenly at the
   stated frequency, like the metro lines marked ≈. Registers with app.js via window.MTL. */
(() => {
  'use strict';
  const MTL = window.MTL;
  if (!MTL) return;
  const COLOR = '#967E6C';                          // CIEDE2000 ≥ 21 from every line and bus colour; boats keep to water
  const KX = 111320 * Math.cos(19.1 * Math.PI / 180), KY = 110540;
  let map = null, data = null, popup = null, sel = null, shown = 0, lastDraw = 0;

  const istNow = () => new Date(Date.now() + 5.5 * 3600e3);
  function open(r) {                                 // monsoon closures (June to September) and Monday closures
    const d = istNow(), m = d.getUTCMonth();
    return !(r.monsoon && m >= 5 && m <= 8) && !(r.mon && d.getUTCDay() === 1);
  }
  function prep(r) {
    const d = [0];
    for (let i = 1; i < r.c.length; i++) d.push(d[i - 1] + Math.hypot((r.c[i][0] - r.c[i - 1][0]) * KX, (r.c[i][1] - r.c[i - 1][1]) * KY));
    r.d = d;
  }
  function pointAt(r, f) {
    const L = r.d[r.d.length - 1] * f;
    let i = 1; while (i < r.d.length - 1 && r.d[i] < L) i++;
    const a = r.c[i - 1], b = r.c[i], t = (L - r.d[i - 1]) / Math.max(1e-6, r.d[i] - r.d[i - 1]);
    return [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t];
  }
  // boats under way now: departures every f minutes from each end between its first and last sailing
  function boats() {
    const m = MTL.nowSec() / 60, out = [];
    data.routes.forEach((r, ri) => {
      if (!open(r)) return;
      for (const dir of [0, 1]) {
        const first = r.t[2 * dir], last = r.t[2 * dir + 1];
        for (let dep = first; dep <= last; dep += r.f) {
          if (m < dep || m >= dep + r.j) continue;
          const f = (m - dep) / r.j;
          out.push({ type: 'Feature', properties: { ri, dir, key: `${ri}:${dir}:${dep}` },
            geometry: { type: 'Point', coordinates: pointAt(r, dir ? 1 - f : f) } });
        }
      }
    });
    return out;
  }
  const hhmm = (x) => `${String(Math.floor(x / 60) % 24).padStart(2, '0')}:${String(Math.round(x % 60)).padStart(2, '0')}`;
  const esc = (x) => String(x ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

  async function init(m) {
    map = m;
    try { data = await (await fetch('data/ferries.json')).json(); } catch (e) { return; }
    data.routes.forEach(prep);
    map.addSource('ferry-lines', { type: 'geojson', data: { type: 'FeatureCollection', features: data.routes.map((r, ri) => ({
      type: 'Feature', properties: { ri, s: r.s }, geometry: { type: 'LineString', coordinates: r.c } })) } });
    map.addLayer({ id: 'ferry-lines', type: 'line', source: 'ferry-lines', minzoom: 9,
      paint: { 'line-color': COLOR, 'line-width': ['interpolate', ['linear'], ['zoom'], 9, 1, 14, 2.4], 'line-opacity': 0.75,
        'line-dasharray': [2, 2] } }, 'stations');
    map.addSource('ferry', { type: 'geojson', data: { type: 'FeatureCollection', features: [] } });
    map.addLayer({ id: 'ferry-boats', type: 'circle', source: 'ferry',
      paint: { 'circle-radius': ['interpolate', ['linear'], ['zoom'], 9, 2.5, 13, 5, 16, 8], 'circle-color': COLOR,
        'circle-stroke-color': '#ffffff', 'circle-stroke-width': ['interpolate', ['linear'], ['zoom'], 9, 1, 14, 2] } }, 'stations');
    map.addLayer({ id: 'ferry-labels', type: 'symbol', source: 'ferry', minzoom: 13,
      layout: { 'text-field': 'Ferry', 'text-font': ['Noto Sans Bold'], 'text-size': 11, 'text-offset': [0, -1.3], 'text-optional': true },
      paint: { 'text-color': '#5c4a3d', 'text-halo-color': '#ffffff', 'text-halo-width': 1.5 } });
  }
  function draw() {
    if (!map || !data || !map.getSource('ferry')) return;
    const now = performance.now();
    if (now - lastDraw < 500) return;
    lastDraw = now;
    const f = boats(); shown = f.length;
    map.getSource('ferry').setData({ type: 'FeatureCollection', features: f });
  }
  function select(hit) {
    const r = data.routes[hit.ri], dir = hit.dir, from = dir ? r.b : r.a, to = dir ? r.a : r.b;
    if (popup) popup.remove();
    popup = new maplibregl.Popup({ closeButton: true, maxWidth: '280px' }).setLngLat(hit.at).setHTML(
      `<strong>${esc(from)} → ${esc(to)}</strong><br>Every ${r.f} min, ${r.j} min crossing; from ${esc(r.a)} ${hhmm(r.t[0])}–${hhmm(r.t[1])}, ` +
      `from ${esc(r.b)} ${hhmm(r.t[2])}–${hhmm(r.t[3])}.${r.fare ? ` Fare ${esc(r.fare)}.` : ''}<br>` +
      `<span class="muted small">Placed from the published frequency, not GPS${r.s ? '; path drawn straight across the water' : ''}.</span>`).addTo(map);
    sel = hit.key;
  }
  MTL.layers.push({
    id: 'ferry', init, draw,
    summary: () => (shown ? `${shown} ${shown === 1 ? 'ferry' : 'ferries'}` : ''),
    pick(pt) {
      if (!map || !map.getLayer('ferry-boats')) return null;
      const fs = map.queryRenderedFeatures([[pt.x - 8, pt.y - 8], [pt.x + 8, pt.y + 8]], { layers: ['ferry-boats'] });
      return fs.length ? { ...fs[0].properties, at: fs[0].geometry.coordinates } : null;
    },
    label(hit) { const r = data.routes[hit.ri]; return hit.dir ? `Ferry ${r.b} → ${r.a}` : `Ferry ${r.a} → ${r.b}`; },
    select,
    clear() { sel = null; if (popup) { popup.remove(); popup = null; } },
  });
})();
