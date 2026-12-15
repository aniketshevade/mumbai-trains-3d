# Mumbai Trains Live: state
Updated 2026-12-15 17:15 IST

## Goal
Live map of every Mumbai local, metro, BEST/TMT/KDMT/VVMT/NMMT bus and BOM/NMI aircraft from timetables and live feeds,
on real tracks and roads, as refined 3D vehicles wearing the user's sheets, smooth on phones.
Live: https://aniketshevade.github.io/mumbai-trains-live/ (push to main = deploy). Pushed HEAD: 41ab65c.

## Done (verified in Chrome, pushed)
- vehicles.js: instanced three.js layer (MTL.v3d.define/put/pick/project), models from scripts/make_models.py. Trains
  from z12.3 (rake sheets), buses from z14.5 (BEST, TMT sheets; KDMT/VVMT plain), aircraft from z11.5 (liveries by
  callsign IGO/AIC/AXB/IAD/AKJ/SEJ, height capped at 0.35×camera height, drop line, gear when low).
- Trains stop with the cab at the platform's far end; elevated metros on viaduct decks (ELEV in app.js); Line 3 in tunnel.
- BEST buses move between GPS fixes along road-following route lines (road_graph.py) by trip_updates.pb predictions.
- Follow camera for trains, buses and aircraft. Bus stops layer (dots z14, names z16.5; click → its routes).
- Trans-Harbour recoloured to #637300. User chose: keep the BEST double-decker model unused.
- 4× CPU throttle at Dadar 1440×900 over CDP: z14 59.8, z16.5 59.6, z18 60.1 fps. ?v=<commit> stamping (stamp.py).

## Done this session (verified in a CDP Chrome on localhost, committed, NOT pushed)
- NMMT buses: scripts/build_nmmt.py merges NMMT from croyla/mumbai-gtfs gtfs_compat.zip (MIT-0, checked via gh api)
  into data/bus.json + data/bus_stops.json; honest UA 'nmmt-build/1.0'. bus.js AG NMMT #584C4C (user chose dark warm
  grey from a 3-option swatch; no dark colour clears lines ≥ 20 and operators ≥ 24; see DECISIONS).
- bus_nmmt boxes in make_vehicle_textures.py → assets/vehicles/bus_nmmt_{l,r,f,b,t}.jpg (other textures byte-identical).
- Seen at 1440×900 and 390×844: 42 NMMT buses near Vashi z16, 923 in Navi Mumbai z13, labels show, textures load (200).
- 4× CPU throttle (confirmed 18→75 ms busy loop): Dadar z14 59.5, z16.5 59.6, z18 57.3; Vashi z14 59.9, z16.5 60.1;
  Navi Mumbai z12.5 60.0 fps. No schedRunning change needed.
- About text, README (sources table), DECISIONS updated for NMMT.

## Known issues
- NMMT's white livery: from z14.5 (dots hidden) to ~z16.5 the white roof almost vanishes on the pale basemap; only the
  route label (from z15.2) marks it. Between z14.5 and z15.2 NMMT buses are close to invisible. Not fixed: needs a call
  on how far to bend the "use the sheet literally" rule (e.g. stronger shadow/outline, or keep dots under bodies).
- NMMT route labels are dark grey, close to basemap label grey.
- Aircraft on the BOM apron in 3D (relay serves adsb.lol/adsb.fi only). Phone UI only in emulation.
- chrome-devtools MCP profile is held by an older session's Chrome (pid 96127); used own Chrome on CDP port 9333 with
  a scratch profile instead (node driver, not in repo).

## Next
1. Push (ask user first): `git push` → `gh api repos/aniketshevade/mumbai-trains-live/pages/builds/latest`.
2. Decide NMMT visibility fix (see Known issues).
3. CSMT platform-track spreading; metro per-train times (~/Knowgyan/mumbai-local-trains/mumbai-metro.csv);
   OpenSky timeout on the Vercel relay; shrink glb models (rail 578 KB, air 651 KB); data/*.json behind ?v=.

## Dead ends
- urllib to maps.reclaim.city → 403; UA spoofing refused. Test live feeds from the page.
- Overpass 502/504 → roads from OpenFreeMap z14 tiles (raw/roads/), rail from the trackside extract.
- three r160 global build lacks GLTFLoader → own glb parser. Hidden browser pane never fires map 'load'; 'idle' never
  fires → use real Chrome or CDP. Mirroring textures flips lettering → right sides of cabs/aircraft stay mirrored.

## Open questions
- BEST double-decker fleet numbers (news names routes 115, 138, 310, 332, 415, 123; unconfirmed).
- Should DECISIONS.md stay committed in the public repo?

## Key files
- app.js: trains, layers, viaducts, follow, picking. bus.js: buses, stops. air.js: aircraft. vehicles.js: 3D layer.
- scripts/: build.py, build_bus.py + road_graph.py, build_nmmt.py, make_models.py, make_rake_textures.py,
  make_vehicle_textures.py, stamp.py, preview_models.py. raw/ (git-ignored): sources, sheets, roads cache.

## Commands
- Dev: `python3 -m http.server 8820 --directory .` → http://localhost:8820/index.html?debug (window.__map/__air/__bus).
- Data: `python3 scripts/build.py`; `python3 scripts/build_bus.py` (~40 s) then `python3 scripts/build_nmmt.py`.
- Models/textures: `python3 scripts/make_models.py`; `../bin/python3 scripts/make_vehicle_textures.py` (Pillow).
- Deploy: `python3 scripts/stamp.py` → commit → `grep -rEn "rg_[0-9a-f]{20,}" . --exclude-dir=raw` (empty) → ask user →
  `git push` → `gh api repos/aniketshevade/mumbai-trains-live/pages/builds/latest`.
