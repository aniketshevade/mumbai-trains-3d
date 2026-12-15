# Mumbai Trains Live: state
Updated 2026-12-15 18:10 IST

## Goal
Live map of every Mumbai local, metro, BEST/TMT/KDMT/VVMT/NMMT bus and BOM/NMI aircraft from timetables and live feeds,
on real tracks and roads, as refined 3D vehicles wearing the user's sheets, smooth on phones.
Live: https://aniketshevade.github.io/mumbai-trains-live/ (push to main = deploy). Pushed HEAD: 7255988 (Pages built 2026-12-15 evening).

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

- Bus fix (user: buses "go anywhere"): NMMT one road line per stop pattern (40% of trips were off their line → 0 bad
  templates now). BEST live plan never leaves its line (keeps on-line prefix, no straight stop-to-stop, glides along the
  line < 400 m, straight only < 60 m, else jumps). Measured 70 s in Chrome: no glides through buildings; 1,006 buses on
  line plans (was 872 + 76 straight), 303 wait at fix; NMMT max 31 m/s, no jumps.
- Airports (user: like https://tiny-blr.notacp.workers.dev/): scripts/build_airports.py → data/airports.json (OSM via
  Overpass, raw/airports/*.json). air.js draws grass, aprons, metric taxiways + letter signs, stands, jet bridges, runway
  edges/piano keys/aiming points, 3D terminals/hangars/buildings (+1 m, grown 1 m to enclose base copies). Seen at BOM
  z14.8–16 and NMI z14.6–16.4 (1280 wide) and NMI 390×844. 4×: BOM z15 56–59, T2 z16.5 56.6, NMI z15 55.6, Dadar 60.1.

- Aircraft at real altitude at every zoom; labels/ring at the on-screen 3D position; follow aims at the aircraft in
  the air and caps zoom-in so the camera stays above it (1,560 m plane: zoom stops at 14.6, plane at screen centre).
- Follow zoom: wheel/pinch about centre; camera moves via transform while a gesture runs or a finger is down (jumpTo
  stopped gestures). Tested desktop wheel in/out off-centre, phone (390x844, in-page touch events; CDP synthetic touch
  does not reach a background window) pinch 18 → 16.7 → 18.4 centred, one-finger orbit 17.5° per 100 px.
- Base 3D buildings > 340 m drawn at 8 m (OSM typos 900, 1,000, 1,582 m around Kandivali/Malad).

- 2026-12-15 evening (local commit, not pushed): one search for stations, bus stops and airports; NMMT dark disc under
  3D buses; KDMT row note "trips before 11:00 only" (both open feeds publish only 39–54 early trips).

## Known issues
- NMMT's white livery nearly vanishes on the pale map at z14.5–16.5 (no fix yet; bends the literal-sheet rule).
- OSM has no apron around BOM Terminal 2 and nothing north of NMI Terminal 1 (future phases), so those stay bare.
- Overpass flaky (502/504); build_airports.py retries mirrors and caches raw/airports/.
- Aircraft on the BOM apron in 3D (relay serves adsb.lol/adsb.fi only). Phone UI only in emulation.

## Next
1. Ground aircraft (user's main ask): no open feed hears BOM/NMI ground traffic (checked 18:30 IST: OpenSky 4 aircraft,
   adsb.lol 6, none on ground; OpenSky times out from Vercel; airplanes.live/adsb.one 403). Options put to user:
   estimate from heard arrivals, place from flight schedules, or a receiver near BOM feeding adsb.lol.
2. Ferries done (ferry.js, scripts/build_ferries.py, 13 routes); Monorail labelled suspended (no trains until it
   reopens; mumbai-monorail.csv ready when it does). Missing ferry jetties: Arnala, Navapur, Murbe, Karanja, Sassoon Dock.
3. Trees/car parks inside airports like Tiny BLR (OSM landuse=parking, natural=tree).
4. Done 2026-12-15 night (local): airports levelled (flatdem protocol), GTA mode (gta.js), 3D boats + bus shelters
   (sea.glb card boxes, cut-out WebP from raw/vehicle-sheets ferry_*.png, bus_shelter.png), data fetches versioned.
   Boats are box cards: fine from above, flat-looking from the side; true hull models would look better.
5. Terrain added (desktop 3D by default, phones flat + button). Terrarium includes sea-floor depths, so the sea surface
   sits a little below 0 m; not checked at the Sea Link or the harbour edge.
3. CSMT platform-track spreading; metro per-train times; OpenSky timeout on the relay; shrink glb models.

## Dead ends
- urllib to maps.reclaim.city → 403; UA spoofing refused. Test live feeds from the page.
- Overpass 502/504 → roads from OpenFreeMap z14 tiles (raw/roads/), rail from the trackside extract.
- three r160 global build lacks GLTFLoader → own glb parser. Hidden browser pane never fires map 'load'; 'idle' never
  fires → use real Chrome or CDP. Mirroring textures flips lettering → right sides of cabs/aircraft stay mirrored.

## Open questions
- BEST double-decker fleet numbers (news names routes 115, 138, 310, 332, 415, 123; unconfirmed).
- Should DECISIONS.md stay committed in the public repo?

## Key files
- app.js: trains, layers, viaducts, follow, picking, search. bus.js: buses, stops. air.js: aircraft, airports.
  ferry.js: ferries. vehicles.js: 3D layer.
- scripts/: build.py, build_bus.py + road_graph.py, build_nmmt.py, make_models.py, make_rake_textures.py,
  make_vehicle_textures.py, build_airports.py, stamp.py, preview_models.py. raw/ (git-ignored): sources, sheets, roads cache.

## Commands
- Dev: `python3 -m http.server 8820 --directory .` → http://localhost:8820/index.html?debug (window.__map/__air/__bus).
- Data: `python3 scripts/build.py`; `python3 scripts/build_bus.py` (~25 s) then `python3 scripts/build_nmmt.py` (appends:
  always run build_bus.py first); `python3 scripts/build_airports.py [--fetch]`.
- Models/textures: `python3 scripts/make_models.py`; `../bin/python3 scripts/make_vehicle_textures.py` (Pillow).
- Deploy: `python3 scripts/stamp.py` → commit → `grep -rEn "rg_[0-9a-f]{20,}" . --exclude-dir=raw` (empty) → ask user →
  `git push` → `gh api repos/aniketshevade/mumbai-trains-live/pages/builds/latest`.
