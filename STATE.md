# Mumbai Trains Live: state
Updated 2026-12-22

## Goal
Live 3D map of Mumbai trains, metro, buses, ferries and aircraft, placed from timetables and live feeds on real tracks and roads, smooth on phones. Finish P0 (trains, buses, bridges and tunnels, aircraft, performance) before new features.
Live: https://aniketshevade.github.io/mumbai-trains-live/ runs 0d89939. Local main is ahead with the train work (6facf5d) and this handoff, not pushed.

## Done (verified)
- Trains drive along their tracks (app.js step/drive/takeRun): brake, queue, wait for a platform, catch up, turn round. Release vs now, 17 Dec timetable 09:00 to 09:15: dots 7,871 -> 81 train-seconds, trains turning into dots 168 -> 0, held 2,970 -> 6,852, overlaps and jumps 0.
- Routing: track used both ways 252 -> 31 km; km against one-way track 133 -> 47; linked turnarounds 557 -> 1,099.
- Chrome 1440x900: CSMT, Dadar (43 fps), Andheri, Wadala, Thane, Panvel. 390x844: follow into CSMT, change of ends, out again, 58 fps.
- `node scripts/test_routes.cjs` passes (6 s).

## Unverified
- Physical phone; Vashi station close up (only its approach was viewed); a real Navi Mumbai (NMI) flight on an estimated path; why OpenSky times out from the Vercel relay.

## Next
1. Buses: list the 504 road gaps in data/bus.json (`lines[i][2]`; NMMT 404, BEST 77, TMT 17, VVMT 5, KDMT 1) by stop pair and sort causes (missing road, bad stop snap, one-way) in scripts/road_graph.py `route_stops`. Then fix the largest cause and rebuild.
2. Buses against one-way streets (`contra` count printed by the builders), then lanes, junctions, queues in bus.js.
3. Tunnel entrances and clearances (bridges.js); Sea Link, Coastal Road, Vashi, rail crossings.
4. Aircraft: watch a real NMI arrival; relay timeout (proxy/api/air.js).
5. Performance: 60 fps on desktop, lazy-load bus.json (2.6 MB) and bus_stops.json (0.9 MB).
6. Trains left over: 0 to 2 stuck trains vanish per two hours; brief overlaps near Bandra; some run 5 to 20 km late; about 2,900 of 14,452 pattern stops off their timetable platform; 22538 has no path to Thane; phone "Stop following" button covers the title bar.

## Dead ends
- Hiding or holding trains frame by frame; a wider or narrower clearance in the client (the jams came from fouling margins in build.py).
- old physical.cjs and motion.cjs diagnostics call a removed function.
- MapLibre: negative extrusion heights clamp to 0, extrusions cannot slope, `within` ignores polygons. Overpass 406/502: use OSM /api/0.6/map. Frame rates from a hidden tab mean nothing.

## Open questions
- Push the train work? Needs the user's approval, as does any Vercel deploy. Source of ferries.csv? Delete branch railradar-test?

## Key files
- app.js: trains, follow, panel. bus.js: buses. bridges.js, vehicles.js: 3D. air.js: aircraft. proxy/api/air.js: relay.
- scripts/build.py, build_ld.py: rail data. road_graph.py, build_bus.py, build_nmmt.py: buses. build_bridges.py: bridges, tunnels.
- DECISIONS.md: why. Fuller earlier notes: `git show 6facf5d:STATE.md`.

## Commands
- Preview: `python3 -m http.server 8820 --directory .` then http://localhost:8820/index.html?debug&t=09:00. Hard-reload: app.js is cached under its old stamp.
- Rail data: `python3 scripts/build_ld.py` (runs build.py first). Bus data: `python3 scripts/build_bus.py`, then `python3 scripts/build_nmmt.py`.
- Release, after approval: `python3 scripts/stamp.py`, commit, `grep -rEn "rg_[0-9a-f]{20,}" . --exclude-dir=raw --exclude-dir=.git` (must be empty), `git push`.
- Never commit .impeccable/, AGENTS.md, CLAUDE.md, prompts/vehicle-sheets.md, proxy/.gitignore. No AI co-author lines.
