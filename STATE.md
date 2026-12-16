# Mumbai Trains Live: state
Updated 2026-12-16 (evening)

## Goal
Live 3D map of every Mumbai local, metro, BEST/TMT/KDMT/VVMT/NMMT bus, ferry, BOM/NMI aircraft and long-distance train,
placed from timetables and live feeds, on real tracks, roads, water and bridges, wearing the user's sheets, smooth on phones.
Live: https://aniketshevade.github.io/mumbai-trains-live/ (push to main = deploy). Pushed HEAD: dcb9b12.
Local commits after it: STATE.md notes only, not pushed.

## Done (verified)
- dbb4eca: clicks fixed in GTA mode, follow Stop button/double-click/switch (CDP real mouse events, scratchpad inter2.mjs);
  platform-aware routing, stops on OSM platforms, separate() overlaps 3–12 → 0–1 pairs; rails/ballast/sleepers + 3D
  platforms; bus lanes, queueing, kerb shelters, stop names z15; terrain knee + median; GTA VI look (data/urban.json).
- d34ba7d + stamp dcb9b12 (live, checked at Panvel 2026-12-16 16:22 IST): NMMT disc gone; rail bridges from OSM extract;
  6.2 m clearance under road bridges at rail crossings; smooth curved decks; PF labels from z16.3 (302/387 platforms);
  3673 rails, 387 platforms load; ~235 trains moving.
- prompts/long-distance-sheets.md: image prompts for WAP-7/WAP-5/WDP-4D, LHB/ICF coaches, Rajdhani/Duronto/Tejas/
  Shatabdi/Humsafar/Vande Bharat, train→sheet map per Mumbai terminal (liveries from memory; user to attach photos).
- RAILRADAR_KEY repo secret set by user on aniketshevade/mumbai-trains-live (2026-12-16 16:32 IST; name confirmed via
  `gh secret list`, value never seen).

## Unverified
- fps with 4x CPU throttle never measured (60 fps desktop only). Panvel WDFC deck overlaps the station name board.
- One platform label rendered as bare "PF" (empty ref after parse?): seen once, not traced.

## Next
1. RailRadar bake: write `.github/workflows/railradar.yml` (cron, ~16 calls/day, key from secrets.RAILRADAR_KEY, never
   logged) + `scripts/fetch_railradar.py` that resumes from a cache committed to the repo (e.g. data/rr_cache/):
   first `GET /v1/stations/{code}/trains` for CSMT, LTT, MMCT, BDTS, DR, DDR, TNA, KYN, PNVL, BSR, BVI (+ ~1 more),
   then `GET /v1/trains/{number}` per unique train (~400–460 total, under 480/month). Base https://api.railradar.in/v1,
   header `Authorization: Bearer <key>`. Then a build step placing trains on mail/express tracks (lane 'express'),
   no conflicts with suburban; measure head-on km.
2. Parked aircraft, Tiny BLR style: landing heard → taxi to free OSM stand by terminal → parked till heard again
   (relay is stateless: new page sees only landings since open).
3. Load time: network.json 2.9 MB (encode shape coords as polylines), bus.json 2.0 MB, bus_stops 0.9 MB, urban 315 KB;
   lazy-load buses/stops after first paint; profile pick()/draw at 4x CPU.
4. Optional: hide or lower freight (WDFC) viaducts if user wants.

## Dead ends
- urllib to maps.reclaim.city → 403. CDP synthetic touch does not reach a background window.
- MapLibre 4.7 'within' does not filter polygons. queryTerrainElevation is relative to screen-centre height.
- road_graph.lonlat assumes z14: z12 bakes use build_sea.lonlat. KDMT feeds: only early-morning trips. Monorail suspended.
- Test Chrome caches index.html: disable cache over CDP (Network.setCacheDisabled).
- Overpass mirrors kumi/private.coffee failed; overpass-api.de works on retry after 502.
- Rail bridges from z12 tiles were displaced (put WDFC over Panvel station): use OSM rail extract.

## Open questions
- Source of ferries.csv. Keep DECISIONS.md public?

## Key files
- app.js: trains, separate(), trackPoint, follow, pick, addTrackDetail (rails/platforms/PF labels), terrain flatdem.
- vehicles.js: three.js layer, ground() + bridge lift by kind. bridges.js: MTL.deckH, curved decks.
- bus.js, gta.js (urban layer, GTA VI palette), air.js, ferry.js.
- scripts/build.py (Platforms, RailGraph, rails.json/platforms.json), build_bridges.py, build_urban.py, stamp.py.
- raw/ (git-ignored): feeds, OSM extracts, tiles, trackside/platforms_overpass.json.gz, vehicle sheets.

## Commands
- Dev: `python3 -m http.server 8820 --directory .` → http://localhost:8820/index.html?debug (__map/__app/__air/__bus).
- Data: `python3 scripts/build.py`; build_bus.py then build_nmmt.py; build_airports.py [--fetch]; build_ferries.py;
  build_sea.py then build_bridges.py; build_urban.py.
- Test: own Chrome `--remote-debugging-port=9333 --user-data-dir=<scratch>/chrome`; `node cdp.mjs <url|-> <script.js> [png]`.
- Deploy: `python3 scripts/stamp.py` → commit (no Claude co-author) →
  `grep -rEn "rg_[0-9a-f]{20,}" . --exclude-dir=raw --exclude-dir=.git` (empty) → `git push` →
  `gh api repos/aniketshevade/mumbai-trains-live/pages/builds/latest`. Ask before pushing unless told to deploy.
