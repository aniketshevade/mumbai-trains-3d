// Latest weather reports (METAR) for Mumbai (VABB) and Navi Mumbai (VANM), from aviationweather.gov.
export const config = { runtime: 'edge' };

export default async function handler() {
  let body = '[]', ok = false;
  try {
    const r = await fetch('https://aviationweather.gov/api/data/metar?ids=VABB,VANM&format=json', { signal: AbortSignal.timeout(7000) });
    if (r.ok) {
      body = JSON.stringify((await r.json()).map((m) => ({ id: m.icaoId, raw: m.rawOb, t: m.obsTime, temp: m.temp,
        wdir: m.wdir, wspd: m.wspd, visib: m.visib, wx: m.wxString || '', cover: m.cover || '' })));
      ok = true;
    }
  } catch (e) { /* answer with an empty list */ }
  return new Response(body, { headers: { 'content-type': 'application/json', 'access-control-allow-origin': '*',
    'cache-control': `public, max-age=0, s-maxage=${ok ? 600 : 60}` } });
}
