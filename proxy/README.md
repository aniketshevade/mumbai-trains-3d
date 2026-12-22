# Flight data relay

Two edge functions on Vercel, used by the map for its airport layer:

- `api/air.js`: aircraft around BOM and NMI, merged from adsb.lol and adsb.fi. Cached 30 s at the CDN.
- `api/metar.js`: METAR weather reports for VABB and VANM from aviationweather.gov. Cached 10 min.

OpenSky Network is left out: it blocks cloud hosts, so it never answers here. Deploy with `vercel deploy --prod` from this folder.
