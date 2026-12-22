// Aircraft around Mumbai's two airports, merged from two open ADS-B networks.
// OpenSky is not asked: it blocks cloud hosts such as this one, and waiting for it made every answer take 7 s.
// Browsers cannot call these networks directly (no CORS), so this edge function relays them.
// The CDN keeps each answer for 30 s, so all visitors share one upstream call per 30 s.
export const config = { runtime: 'edge' };

const C = { lat: 19.04, lon: 72.97 };                          // between BOM and NMI

// each source returns rows: [hex, callsign, reg, type, lat, lon, alt_ft (-1 = on ground), gs_kt, track, vrate_fpm, pos_time, category]
const readsb = (name, url, key) => async () => {
  const r = await fetch(url, { signal: AbortSignal.timeout(7000) });
  if (!r.ok) throw new Error(`${name} ${r.status}`);
  const j = await r.json();
  const now = j.now > 1e11 ? j.now / 1000 : j.now || Date.now() / 1000;
  return (j[key] || []).filter((a) => a.lat != null).map((a) => [a.hex, (a.flight || '').trim(), a.r || '', a.t || '', a.lat, a.lon,
    a.alt_baro === 'ground' ? -1 : a.alt_baro ?? null, a.gs == null ? null : Math.round(a.gs), a.track ?? a.true_heading ?? null,
    a.baro_rate ?? a.geom_rate ?? null, Math.round(now - (a.seen_pos ?? a.seen ?? 0)), a.category || '']);
};
const SOURCES = {
  'adsb.lol': readsb('adsb.lol', `https://api.adsb.lol/v2/point/${C.lat}/${C.lon}/45`, 'ac'),
  'adsb.fi': readsb('adsb.fi', `https://opendata.adsb.fi/api/v2/lat/${C.lat}/lon/${C.lon}/dist/45`, 'aircraft'),
};

export default async function handler() {
  const names = Object.keys(SOURCES);
  const got = await Promise.allSettled(names.map((n) => SOURCES[n]()));
  const byHex = new Map(), status = {};
  got.forEach((g, i) => {
    status[names[i]] = g.status === 'fulfilled' ? g.value.length : String(g.reason?.message || 'failed');
    if (g.status !== 'fulfilled') return;
    for (const row of g.value) {
      const old = byHex.get(row[0]);
      if (!old) { byHex.set(row[0], row); continue; }
      const [newer, other] = row[10] > old[10] ? [row, old] : [old, row];
      for (const k of [1, 2, 3, 11]) if (!newer[k] && other[k]) newer[k] = other[k];   // keep names from whichever source has them
      byHex.set(row[0], newer);
    }
  });
  const ac = [...byHex.values()].map((r) => { r[4] = +r[4].toFixed(5); r[5] = +r[5].toFixed(5); return r; });
  return new Response(JSON.stringify({ now: Math.round(Date.now() / 1000), status, ac }), { headers: {
    'content-type': 'application/json', 'access-control-allow-origin': '*',
    'cache-control': 'public, max-age=0, s-maxage=30, stale-while-revalidate=30' } });
}
