# Mumbai Trains Live: state
Updated 2026-12-16 (afternoon)

## Goal
Live 3D map of every Mumbai local, metro, BEST/TMT/KDMT/VVMT/NMMT bus, ferry and BOM/NMI aircraft from timetables and
live feeds, on real tracks, roads, water and bridges, wearing the user's sheets, smooth on phones.
Live: https://aniketshevade.github.io/mumbai-trains-live/ (push to main = deploy). Pushed HEAD: dbb4eca (Pages built, live site checked at Dadar).

## Done 2026-12-16 afternoon (pushed in dbb4eca, live)
- Clicks: GTA mode made stations/stops unclickable (fixed); hover popup no longer eats clicks; follow has on-map Stop
  button, double-click exit, click-another-to-switch. Verified with CDP real mouse events (scratchpad inter2.mjs).
- Trains: platform-aware routing + stops centred on OSM platforms (build.py Platforms); separate() removes overlaps
  (7 sample times: 3–12 pairs before, 0–1 after); metro ±2 m by direction; bridge lift only by kind.
- Rails/ballast/sleepers + 3D platforms (data/rails.json, data/platforms.json from build.py).
- Buses: left-lane offset, queueing; shelters at kerb facing road; stop names z15, deduped.
- Terrain knee + median. GTA VI look: green ground, lavender urban (scripts/build_urban.py → data/urban.json).
- Checked: Kurla, Nerul, Dadar z16–17.8, zoomed-out z10.2, phone 390x844; 60 fps at Dadar z16 desktop.

## Not done (user asked, still open)
1. Long-distance Indian Railways trains from timetable (no source chosen yet; datameet 2016 is stale; needs user OK on source).
2. Airport schedules → parked aircraft at stands (BOM/NMI; Adani sites or AeroDataBox key; needs source decision).
3. Load-time audit: data sizes network.json 2.9 MB, bus.json 2.0 MB, bus_stops 0.9 MB, urban 315 KB, rails 177 KB.
4. Not looked at: Marine Lines close-up after bridge fix, 4x-CPU fps, terrain spikes area the user saw (unknown spot).

## Limits (known, told to user)
- Bridge heights estimated from length (no OSM clearance); chained flyovers look tall; non-bridge approach ramps stay
  flat; a vehicle under a bridge heading the same way is lifted too. Only motorway bridge base lines are hidden.
- ~40 km of 26,849 km timetable bus lines are straight hops (worst NMMT 13AC, 826 m at Belapur).

## Dead ends
- urllib to maps.reclaim.city → 403. CDP synthetic touch does not reach a background window.
- MapLibre 4.7 'within' does not filter polygons. queryTerrainElevation is relative to screen-centre height.
- road_graph.lonlat assumes z14: z12 bakes use build_sea.lonlat. KDMT feeds: only early-morning trips. Monorail suspended.
- Test Chrome caches index.html: disable cache over CDP (Network.setCacheDisabled).

## Open questions
- Source of ferries.csv. Keep DECISIONS.md public?

## Key files
- app.js: trains, terrain + flatdem (sea, airports), follow, search. vehicles.js: three.js layer, ground() + bridge lift.
- bus.js (snapFix/snapAny), bridges.js (MTL.deckH), gta.js, air.js, ferry.js.
- scripts/: build.py, build_bus.py + road_graph.py, build_nmmt.py, build_airports.py, build_ferries.py, build_sea.py,
  build_bridges.py, make_models.py, make_vehicle_textures.py, stamp.py.
- raw/ (git-ignored): feeds, OSM extracts, tiles (raw/roads, raw/sea), vehicle sheets.

## Commands
- Dev: `python3 -m http.server 8820 --directory .` → http://localhost:8820/index.html?debug (__map/__air/__bus).
- Data: build.py; build_bus.py then build_nmmt.py; build_airports.py [--fetch]; build_ferries.py;
  build_sea.py then build_bridges.py (all `python3 scripts/…`).
- Test: own Chrome `--remote-debugging-port=9333 --user-data-dir=<scratch>` + small CDP node script.
- Deploy: `python3 scripts/stamp.py` → commit (no Claude co-author) →
  `grep -rEn "rg_[0-9a-f]{20,}" . --exclude-dir=raw` (empty) → `git push` →
  `gh api repos/aniketshevade/mumbai-trains-live/pages/builds/latest`. Ask before pushing unless told to deploy.
