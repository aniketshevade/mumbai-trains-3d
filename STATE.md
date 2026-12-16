# Mumbai Trains Live: state
Updated 2026-12-16 (late night, round 3)

## Goal
Live 3D map of every Mumbai local, metro, BEST/TMT/KDMT/VVMT/NMMT bus, ferry, BOM/NMI aircraft and long-distance train,
placed from timetables and live feeds, on real tracks, roads, water and bridges, wearing the user's sheets, smooth on phones.
Live: https://aniketshevade.github.io/mumbai-trains-live/ (push to main = deploy). Pushed HEAD: b37adee (live, round 2 bridges). Local changes since: uncommitted air.js, vehicles.js, sun.js (new), index.html, style.css, DECISIONS.md.

## Done (verified)
- Routing (scripts/build.py RailGraph): one-way OSM tracks (railway:preferred_direction, x25); m-Indicator platform
  preference at stops; OSM gaps <4 m joined; failed shapes retried wider (route_whole, 220 m corridor, any-track ends);
  search over (node, came-from) with no turn >60 deg = no V reversals at switches (2,606 -> 0 except 2 shapes below).
  367/367 shapes on track, 0 routes >3 m from a rail (gap.py), overlap check 0-2 pairs at 7 times of day.
- Shapes within 0.3 m of OSM, polyline-encoded ('e', decoded at boot): network.json 1.73 MB (was 2.9).
- RailRadar test: 33 of 480 requests used (4 boards + 29 trains) via branch railradar-test (workflow artifact, no main
  commit). raw/railradar -> scripts/build_ld.py -> data/longdist.json (28 trains, 351 KB), line LD merged at load:
  terminus platform from RailRadar, halts on named platforms, parked <=30 min before departure, coach order -> textures.
- Long-distance textures from the user's 15 sheets: scripts/make_ld_textures.py -> assets/rakes/ld_*.webp (668 KB);
  grey placeholder until a texture loads; loco lettering reads right on both sides.
- Bridges from z14.4: three.js meshes (bridges.js meshes() via vehicles.js addStatic): sloped deck, parapets, girder,
  octagonal columns + caps, within 2.8 km, thinned (Dadar 386k verts); extrusions further out.
- Roads from z15.8 at real width (app.js addRoadDetail): asphalt, pavement, edge + dashed centre lines, not GTA-recoloured.
- Station sheds (deployed f9b430d): merged OpenFreeMap features holding a shed filtered out of 'buildings-3d' by id, their other
  outlines redrawn from 'bld-keep' (one per tile holding its centre). CSMT rails visible; Masjid 18 -> 421 buildings.
- Bridges (deployed f9b430d): road bridges from z14 tiles (raw/roads +948 tiles), deck = asphalt width + 1.7 m pavements, painted
  asphalt/edge lines; rail decks ballast + rails; base road lines filtered off bridges from z13; ground rails cut along rail
  bridges (offDecks). Tilak bridge checked. Cars true width from z15.6.
- Turnarounds (deployed f9b430d): linkTurnarounds() joins 1,827 of 4,704 arrivals to the next departure from the same platform
  (no other stop in between, <=30 min); follow hands over. ?debug MTL.dbgOverlap(sec) -> trains hidden 0-4 at any time.
- fps Dadar z16: desktop ~60; 4x CPU 12.6 (live baseline 12.4). Phone 390x844 checked.

## Unverified
- Uncommitted round 3: estimated NMI/BOM take-offs and landings (air.js estDeparture/estArrival/taxiRoute, checked with injected
  test planes via ?debug __air.ingest: runway 08/26 picked, glide 1,200-2,000 fpm, air turns <=10 deg/s, taxi to stands G14/22/23
  along S6 etc.; one ~60 deg twitch where a stand lead-in doubles back). Not yet seen with a real NMI flight. Sunlight mode
  (sun.js) checked at 12:30, 17:45, 18:15, 20:30, phone 375x812, off restores default light.
- Relay: OpenSky times out from Vercel (5 s), works from the Mac; adsb.lol/adsb.fi hear NMI flights only above ~2,000 m.
- Round 2, deployed 85f45f7 (bridges.js, build_bridges.py, data/bridges.json): joined bridge pieces (Vashi level, side view checked),
  merged multi-track rail decks (82), Sea Link towers/stays + Worli bowstring arches (checked in pane). Coastal Road beyond
  the arches (twin tunnels, promenade, sea wall) not modelled. Frame-rate cost of ~2,000 stay prisms not measured.
- Frame rate after this round: pane rAF throttled (2.7 fps even at z12); synchronous _render+gl.finish 5-6.5 ms at Dadar z16.
- Turnaround hand-over while following not watched live; trains still popping where separate() drops idle ones (44 of 152
  drops across a day are at CSMT, mostly 'wait' trains with no linked arrival).
- Live CSMT throat not re-shot after 2bbda31 (checked locally). Shed sinking checked only at CSMT.
- 2 Harbour Goregaon<->Panvel shapes keep a reversal at Bandra/Wadala (OSM junction joins only that way).
- Cost of no-reversal rule: wrong-way 61.7 -> 133 km, head-on 160 -> 252 km (drawn offset left); not inspected visually.
- One WR opposite-direction overlap pair at 21:00 in the overlap check.

## Next
1. RailRadar full bake: ~447 requests left this month. Originating trains: CSMT 67, MMCT 27, LTT 86, BDTS 63 (boards in
   raw/railradar). Put the workflow on main with a cron (~15/day), keep responses out of public data/, then build_ld.py.
   Arrivals: reverse returnTrain routes to save requests. Encode LD shapes as polylines.
2. 22538 LTT->Thane: no path without reversing (left out).
3. Parked aircraft, Tiny BLR style. 4. Load: bus.json 2.0 MB, bus_stops 0.9 MB; lazy-load buses after first paint.

## Dead ends
- Route pieces (4 km chunks): pieces ended on dead-end/opposite tracks, joins jumped across tracks. Replaced by route_whole.
- Fill-extrusion bridges cannot slope (steps); used meshes. 'idle' never fires while trains animate.
- maps.reclaim.city 403; MapLibre 'within' ignores polygons; zsh needs eval to split $var; fps 0.2 = test window hidden.

## Open questions
- Source of ferries.csv. Keep DECISIONS.md public? Delete branch railradar-test? Use WDP-4D sheet anywhere?

## Key files
- app.js: trains, separate(), locate (tp[4] dwell), mergeLongDistance, addRoadDetail, addTrackDetail, sheds, ?debug&t=HH:MM.
- vehicles.js (addStatic, setSun, texture placeholder), bridges.js (meshes, deckH), gta.js, sun.js, bus.js, air.js (estimated paths), ferry.js.
- scripts/build.py, build_ld.py, make_ld_textures.py, fetch_railradar.py, build_bridges.py, stamp.py.
- .github/workflows/railradar.yml exists only on branch railradar-test.

## Commands
- Dev: `python3 -m http.server 8820 --directory .` -> http://localhost:8820/index.html?debug (add &t=17:05 for a time).
- Data: `python3 scripts/build.py` then `python3 scripts/build_ld.py`; textures `../bin/python3 scripts/make_ld_textures.py`.
- Test: own Chrome `--remote-debugging-port=9333`; scratchpad cdp.mjs / cdpt.mjs (CPU=4), gap.py, vturn.py, overlap3.js.
- Deploy: `python3 scripts/stamp.py` -> commit (no Claude co-author) ->
  `grep -rEn "rg_[0-9a-f]{20,}" . --exclude-dir=raw --exclude-dir=.git` (empty) -> `git push` ->
  `gh api repos/aniketshevade/mumbai-trains-live/pages/builds/latest`. Ask before pushing unless told to deploy.
