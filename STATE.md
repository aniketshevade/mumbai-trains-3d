# Mumbai Trains Live: state
Updated 2026-12-15 20:15 IST

## Goal
Live 3D map of every Mumbai local, metro, BEST/TMT/KDMT/VVMT/NMMT bus, ferry and BOM/NMI aircraft from timetables and
live feeds, on real tracks, roads and water, wearing the user's sheets, smooth on phones.
Live: https://aniketshevade.github.io/mumbai-trains-live/ (push to main = deploy). Pushed HEAD: ea4da47 (Pages built).

## Done (verified in a CDP Chrome on localhost, pushed)
- NMMT buses (croyla compat feed, one road line per stop pattern) with sheet liveries and a dark #584C4C disc under them.
- BEST live buses never leave their route line (on-line plan prefix; glide along line < 400 m, straight < 60 m, else jump).
- Airports from OSM (scripts/build_airports.py → data/airports.json): taxiways + letters, stands, 3D terminals; both
  aerodromes levelled in the terrain via the flatdem:// protocol (BOM 11 m OSM ele, NMI 3 m DEM median).
- Aircraft at real altitude; labels at their on-screen 3D spot; follow aims at the plane and caps zoom-in.
- Follow: wheel/pinch zoom about the vehicle (jumpTo no longer cancels gestures); one-finger orbit ignores multi-touch.
- Search: stations, bus stops (operators listed), airports. KDMT row "trips before 11:00 only". Monorail "suspended".
- Ferries (ferry.js, scripts/build_ferries.py): 13 routes, headway-spaced; 3D card-box boats (5 types) from z12.5.
- Bus shelters (card boxes) at stops from z16.5. GTA mode (gta.js). Terrain: hill shading always; 3D on desktop only.
- Base buildings > 340 m drawn at 8 m (OSM typos). Data files fetched with ?v= (MTL.asset).
- 4× CPU: Dadar z16.5 60 fps without 3D terrain, 24 with it; desktop unthrottled 58.7 with terrain.

## Changed 2026-12-15 evening (uncommitted, not pushed, no stamp.py run)
- Live BEST buses drawn only on a road: fix snapped to own route line (<150 m) else nearest bus line (<40 m) else hidden
  (bus.js snapFix/snapAny; 31 of 1,538 hidden). Scheduled buses: 39.6 km of 26,849 km lines still straight hops (NMMT 13AC 826 m).
- Sea levelled to 0 m in flatdem from data/sea.json (scripts/build_sea.py, OSM ocean polygons, z12): fixes terrain spikes in
  the sea and on shore roads (Malabar Hill/Chowpatty checked). No bus line runs in the sea except on bridges (Atal Setu, Vashi).
- GTA on by default (only an explicit switch-off is stored). Zoomed out: sand land until z10.5, green from z13; forests drawn from z6.

## Changed 2026-12-16
- RailRadar long-distance panel removed (app.js, index.html, style.css); no key handling left.
- 3D bridges: bridges.js + data/bridges.json (scripts/build_bridges.py reads the z12 tiles cached in raw/sea by build_sea.py).
  60 fps at Dadar z16 in a CDP Chrome (software GL, desktop). Not checked on a phone or with 4x CPU throttle.

## Unverified
- Live site not clicked through after ea4da47. Real-phone pinch (only in-page synthetic touch tested).
- Underground Line 3 x-ray cars with terrain; sea surface near the Sea Link with Terrarium bathymetry.
- fps after boats/shelters; ferries on phone layout; Mora jetty position (Nominatim matched a road).

## Next
1. User decision pending: parked/taxiing aircraft (no open feed hears BOM/NMI ground traffic; OpenSky times out on
   the Vercel relay, airplanes.live/adsb.one 403). Options: estimate from heard landings to OSM stands, place from
   flight schedules (needs a source), or a receiver near BOM feeding adsb.lol.
2. Boats look flat from the side: real hull shapes in scripts/make_models.py if the user wants.
3. Missing ferry jetties (Arnala, Navapur, Murbe, Karanja, Sassoon Dock); CSMT platform spreading; shrink glb models.

## Dead ends
- urllib to maps.reclaim.city → 403. CDP synthetic touch (Input.*) does not reach a background window: use in-page
  TouchEvent/PointerEvent. chrome-devtools MCP profile held by an older session's Chrome: run own Chrome on port 9333.
- MapLibre 4.7 'within' does not filter polygons: airport buildings drawn +1 m on grown footprints instead.
- queryTerrainElevation is relative to the screen-centre height, not sea level.
- KDMT: both open feeds publish only 39–54 early-morning trips. Monorail suspended since 20 Sep 2025 (no restart before 2027).

## Open questions
- Ground aircraft approach (above). Source of ferries.csv (credited as a compiled list). Keep DECISIONS.md public?

## Key files
- app.js: trains, terrain + flatdem, follow camera, search, layers. vehicles.js: three.js layer, ground(), MTL.asset.
- bus.js: buses, stops, shelters. air.js: aircraft, airports. ferry.js: ferries. gta.js: GTA mode.
- scripts/: build.py, build_bus.py + road_graph.py, build_nmmt.py, build_airports.py, build_ferries.py,
  make_models.py (rail/road/air/sea.glb), make_vehicle_textures.py (sheets → assets/vehicles), stamp.py.
- raw/ (git-ignored): feeds, OSM extracts, raw/vehicle-sheets/*.png (user sheets). prompts/vehicle-sheets.md.

## Commands
- Dev: `python3 -m http.server 8820 --directory .` → http://localhost:8820/index.html?debug (window.__map/__air/__bus).
- Data: `python3 scripts/build.py`; `python3 scripts/build_bus.py` then `python3 scripts/build_nmmt.py` (appends);
  `python3 scripts/build_airports.py [--fetch]`; `python3 scripts/build_ferries.py`.
- Assets: `python3 scripts/make_models.py`; `../bin/python3 scripts/make_vehicle_textures.py` (Pillow, ~45 s).
- Test: own Chrome `--remote-debugging-port=9333 --user-data-dir=<scratch>` + a small CDP node script.
- Deploy: `python3 scripts/stamp.py` → commit → `grep -rEn "rg_[0-9a-f]{20,}" . --exclude-dir=raw` (empty) → ask user →
  `git push` → `gh api repos/aniketshevade/mumbai-trains-live/pages/builds/latest`.
