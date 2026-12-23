# Mumbai Trains Live: state
Updated 2026-12-23

## Goal
Live 3D map of Mumbai trains, metro, buses, ferries and aircraft, placed from timetables and live feeds on real tracks and roads, smooth on phones. Finish P0 (trains, buses, bridges and tunnels, aircraft, performance) before new features.
Live: https://aniketshevade.github.io/mumbai-trains-live/ runs a3b06ae, assets stamped 726ad57 (3D city, places, 591 long-distance trains, time bar, ride cameras, trips; released 23 Dec with the user's OK). Checked there in Chrome at 1280x715: city and Gateway drawn, live check of a real train through Loko, no failed files. The relay on Vercel was deployed on 22 Dec, without OpenSky.

## Done (verified)
- 3D city for the whole region (city.js, city-worker.js, scripts/build_city.py; data/city, 40 MB in 1,741 tiles loaded near the view): 1.88 million buildings, 2.15 million trees, lit windows, night roads. Seen at 1440x900: Fort, Marine Lines, Dadar, Matunga, Kalwa, Nerul by day; CSMT, Parel by night. Footprints are cut back 4.5 m from any track.
- Places (landmarks.js, data/landmarks.json): 30, of which 14 with hand-built models; card with nearest stations. The Sea Link stays the one in bridges.js.
- Long-distance trains (fetch_ir.py, build_ld.py): 591 of 594 on track (was 28), 25 to 41 on the map at a time, none as dots at five times of day. Card shows usual lateness; "Check where it is now" asks Loko (tried once on a real train, from localhost in Chrome).
- Time bar and ride bar (ride.js, setClock and setCam in app.js): scrub, 1/10/60/300 times, pause, back to now; Chase, Cab, Left, Right, Side, Orbit, Sky. A jump to 09:00 takes 125 ms. Aircraft and BEST buses show only at the real time.
- Trips (trips.js): journeys with changes, 11 ms; preview, saved items, share links (#train= #station= #place= #from=&to= and &t=), Surprise me.
- 390x844 and 1440x900 checked in the in-app browser. All four tests pass on this data.
- Trains drive along their tracks (app.js step/drive/takeRun): brake, queue, wait for a platform, catch up, turn round. Release vs now, 17 Dec timetable 09:00 to 09:15: dots 7,871 -> 81 train-seconds, trains turning into dots 168 -> 0, held 2,970 -> 6,852, overlaps and jumps 0.
- Routing: track used both ways 252 -> 31 km; km against one-way track 133 -> 47; linked turnarounds 557 -> 1,099.
- Chrome 1440x900: CSMT, Dadar (43 fps), Andheri, Wadala, Thane, Panvel. 390x844: follow into CSMT, change of ends, out again, 58 fps.
- Bus roads: crossroads lost in the map tiles are rebuilt (road_graph.py `_join_crossings`), data/bus.json rebuilt. Gaps 504 -> 66 (NMMT 41, BEST 12, TMT 12, VVMT 1); NMMT trips that vanish on a gap 5,755 -> 1,033 of 22,254 a day; km against one-ways in the BEST/TMT/KDMT/VVMT feed 36 -> 26. Seen in Chrome at Ulwe, 1440x900 and 390x844 (61 fps).
- Bus times (`even_times` in build_bus.py): 09:00 to 09:10, moves over 30 m in one second 1,988 -> 0; Chrome, 1,074 buses for 40 s, none over 60 m. Stop times between first and last move by up to 1 min for 73% of NMMT stops, up to 3 min for 96%; about 1,850 NMMT and 130 VVMT trips a day published faster than 60 km/h arrive 0.5 to 13 min late.
- Navi Mumbai flights (air.js, data/air_routes.json): route lookup knew 0 of the day's 149 NMI flights, now 61 by callsign; a BOM-bound 787 no longer lands at NMI; a flight that passes the airport before turning back still gets its landing. Seen in Chrome: real IGO2155 landed on 26, exit S8, to stand G15 (estimated part), 390x844 at 60 fps. Relay without OpenSky, live: 7.1 -> 0.6 to 1.1 s.
- Airport life at BOM and NMI (airside.js, apron.glb; behaviour after tiny-blr.notacp.workers.dev, which is GPL: none of its code or models): bridges dock, turnaround vehicles, pushback with tug, taxi with real wheelbases, bank, flare and gear, tyre smoke, aircraft and airfield lights, windsocks, airside traffic. Seen in Chrome: test flights at both airports by day, BOM and (empty) NMI by night, reduced motion holds vehicles and flashes still, 1440x900 and NMI at 390x844 (60 fps); real IGO5047 pushed back from V26. Busy BOM desktop 48 fps, 47 without airside.js. Test flights: closest on the ground 51 m BOM, 79 m NMI.
- Arrivals with missing or outdated routes: in 25 min of real traffic 4 BOM arrivals landed at NMI and jumped 16 km; now none, and IGO2064, on NMI's line, still lands there.
- Aircraft after a gap (air.js rejoin): three recordings of live traffic, about 55 min, released vs now: jumps 122 -> 0 (the largest was 12.8 km), half-second samples hung still in the air 4,685 -> 56 in the newest. They fly back onto their path at 4 degrees/s and up to 1.4x speed.
- Following an aircraft (one clock for model and camera, drawn every frame): landing BOM 27, shake 95th percentile 8.1 px -> 0; pushback, take-off roll, lift-off, a flight over hills and one rejoining after a gap, 47 to 60 fps at 1440x900; landings at BOM and NMI at 390x844, 58 to 59 fps. Touchdown/lift-off step 11 m -> 0.2 m. Wheel zoom holds. Buses and trains still follow smoothly. Phone "Stop following" is above the title bar.
- `node scripts/test_gaps.cjs` (real reports of 22 and 23 Dec), `node scripts/test_routes.cjs` (20 s), `node scripts/test_airside.cjs` and `python3 scripts/test_bus_roads.py` pass.

## Unverified
- The page with data/city missing; share sheet on a phone; cameras on buses and aircraft; fetch_city.py's footprints, heights and picture steps were not run again after being merged from the scripts used (land cover and the list of height tiles match exactly).
- Pinch zoom while following an aircraft (only the wheel was tried); physical phone; Vashi station close up (only its approach was viewed); a real NMI take-off on an estimated path; Navi Mumbai's 13 jet bridges are guesses (OSM has none).

## Next
0. Frame rate on the desktop: the live site gives 12 fps at the Gateway and 15 at Dadar in Chrome (1280x715, laptop load 4.7); Dadar was 43 on 17 Dec. The version before this one gave 12 against 11 on the same busy machine, so the city is not the known cause. First step: measure both versions with nothing else running. In a profile of a 73 ms frame, map sources took 14 ms, three.js layers 5, label placement 3. The first view also shows no trains or buses yet 10 s after opening.
1. Buses: the 66 gaps left (VVMT trips that touch a gap rose 6 -> 80, for seconds only); 142 + 218 hops against one-ways; then lanes, junctions, queues in bus.js. VVMT route 130: 24 trips stand still (all stops at one km) and its line is 101 km long.
2. Tunnel entrances and clearances (bridges.js); Sea Link, Coastal Road, Vashi, rail crossings.
3. Aircraft: some still hang for a second or two when a report has no speed or a landing is first estimated (56 half-second samples in 25 min). FlyItalyADSB, which Tiny BLR uses, might hear more; it needs a free key from the user, and its coverage here is untested. Most NMI flights are never heard (22 Dec 17:46 to 18:05: 4 due, 0 heard; IGO2155, due 18:20, was). Only a timetable would fill the airport; see Dead ends for sources ruled out. Refresh air_routes.json now and then (`scripts/build_air_routes.py --fetch`).
4. Performance: lazy-load bus.json (2.6 MB) and bus_stops.json (0.9 MB).
5. Trains left over: 0 to 2 stuck trains vanish per two hours; brief overlaps near Bandra; some run 5 to 20 km late; about 2,900 of 14,452 pattern stops off their timetable platform; 22538 has no path to Thane.

## Dead ends
- Closing bus gaps in the router (passing stops by, longer ways round): buses raced at over 80 km/h. The fault was in the graph.
- Hiding or holding trains frame by frame; a wider or narrower clearance in the client (the jams came from fouling margins in build.py).
- NMI timetable from AeroDataBox (terms: 7-day storage, no passing on) or the airport's own site (terms bar copying). OpenSky from the relay: it blocks cloud hosts on purpose; it heard no more of NMI anyway.
- Aircraft after a gap: fading the offset out, or one curve across the gap; both made aircraft crawl or turn on the spot when 13 km off.
- old physical.cjs and motion.cjs diagnostics call a removed function.
- MapLibre: negative extrusion heights clamp to 0, extrusions cannot slope, `within` ignores polygons. Overpass 406/502: use OSM /api/0.6/map. Frame rates from a hidden tab mean nothing.

## Open questions
- Source of ferries.csv? Delete branch railradar-test?

## Key files
- app.js: trains, follow, panel. bus.js: buses. bridges.js, vehicles.js: 3D. air.js: aircraft. airside.js: airport life. proxy/api/air.js: relay.
- scripts/build.py, build_ld.py: rail data. road_graph.py, build_bus.py, build_nmmt.py: buses. build_bridges.py: bridges, tunnels. build_airports.py: airports. make_models.py: 3D models.
- DECISIONS.md: why. Fuller earlier notes: `git show 6facf5d:STATE.md`.

## Commands
- Preview: `python3 -m http.server 8820 --directory .` then http://localhost:8820/index.html?debug&t=09:00. Hard-reload: app.js is cached under its old stamp.
- City: `raw/city/venv/bin/python scripts/fetch_city.py`, then `raw/city/venv/bin/python scripts/build_city.py` (about 70 s). Long-distance trains: `raw/city/venv/bin/python scripts/fetch_ir.py`, then build_ld.py.
- Rail data: `python3 scripts/build_ld.py` (runs build.py first). Bus data: `python3 scripts/build_bus.py`, then `python3 scripts/build_nmmt.py` (about 6 min together; NMMT line order changes per run unless PYTHONHASHSEED=0).
- Release, after approval: `python3 scripts/stamp.py`, commit, `grep -rEn "rg_[0-9a-f]{20,}" . --exclude-dir=raw --exclude-dir=.git` (must be empty), `git push`.
- Never commit .impeccable/, AGENTS.md, CLAUDE.md, prompts/vehicle-sheets.md, proxy/.gitignore. No AI co-author lines.
