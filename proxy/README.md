# Flight data relay

Two edge functions on Vercel, used by the map for its airport layer:

- `api/air.js`: aircraft around BOM and NMI, merged from OpenSky Network, adsb.lol and adsb.fi. Cached 30 s at the CDN.
- `api/metar.js`: METAR weather reports for VABB and VANM from aviationweather.gov. Cached 10 min.

Optional: set `OPENSKY_CLIENT_ID` and `OPENSKY_CLIENT_SECRET` (a free OpenSky API client) in the Vercel project to lift
OpenSky's anonymous limit of 400 calls a day. Deploy with `vercel deploy --prod` from this folder.
