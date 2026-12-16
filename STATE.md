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

## Done 2026-12-16 evening (local, NOT pushed)
- Locals keep to OSM one-way tracks (railway:preferred_direction, x25): wrong-way running 492 km -> 62 km; Andheri 70 right
  / 4 wrong (OSM tags both Harbour tracks northbound). Stops prefer the m-Indicator platform (64% match). Overlap check 0 pairs.
- RailRadar test: 33 of 480 requests (4 boards + 29 trains), via branch railradar-test workflow artifact (no main commit).
  raw/railradar/*.json -> scripts/build_ld.py -> data/longdist.json (29 trains, 21 shapes, 395 KB): routed from the terminus
  platform RailRadar names, halts on named platforms, parked before departure (<=30 min, platform gap), coach order -> kinds.
  app.js merges it at load as line LD (mode 'ld'); ?debug&t=HH:MM clock for testing. Checked MMCT 17:05, CSMT 17:05/19:10.
- Long-distance textures from the user's 15 sheets: scripts/make_ld_textures.py -> assets/rakes/ld_*.webp (668 KB).
- Bridges from z14.4 are three.js meshes (bridges.js meshes(), vehicles.js addStatic): sloped deck, parapets, girder,
  octagonal columns + caps, within 2.8 km of view; extrusions further out. Dadar 386k verts after thinning.
- Roads from z15.8 at real width by class: asphalt, pavement, edge lines, dashed centre (app.js addRoadDetail).
- fps Dadar z16: desktop 60.2; 4x CPU 12.6 (live site 12.4). Phone 390x844 checked.

## Done 2026-12-16 night (local, NOT pushed)
- CSMT glitch: 6 shapes (4 Parel-bound CR, 2 Trans-Harbour) never got on track and drew smoothed GTFS lines across the
  CSMT/Byculla/Thane throats. Now: OSM gaps <4 m joined; failed shapes retried with a 220 m corridor, multi-start and
  any-track end (route_whole). 367/367 on track, 0 routes >3 m from a rail, 0 stretches >25 m off-parallel (gap.py check).
- On-track shapes kept within 0.3 m of OSM (was 1.2 m): rakes sit on their rails in curves. Shapes ship polyline-encoded
  ('e', decoded in app.js boot): network.json 2.9 MB -> 1.76 MB.

- CSMT still looked broken after 88a678f: OSM train-shed buildings (platform roofs) drawn as 3D blocks hid the rails while
  trains drew over the roofs. app.js now sinks any 3D building with >=3 rail samples (every 8 m) inside its outline
  (feature-state 'shed', checked on moveend + building tile load; 'idle' never fires while trains animate). OSM does have
  the CSMT platform tracks (checked: rails under PF 1-7). Checked top-down and pitched at CSMT, local only.

- V-shaped back-and-forth at switches: the route search let a path run past a crossover and reverse (2,606 reversals
  >60 deg in 348 shapes, 71 in long-distance). Search is now over (node, came-from) with no turn >60 deg (RailGraph.turn_ok;
  Vasai line and build_ld too). Now 0 except the 2 Harbour Goregaon-Panvel shapes, where OSM's Bandra/Wadala junctions
  join only by a reversal (allowed as a last try). Cost: wrong-way 61.7 -> 133 km, head-on 160 -> 252 km (those were
  bought by reversals); overlap check still 0-2 pairs. LD: 28/29 (22538 cannot reach Thane without reversing).

## Unverified
- fps with 4x CPU throttle never measured (60 fps desktop only). Panvel WDFC deck overlaps name board. One bare "PF" label seen.

## Next
1. RailRadar full bake: 447 requests left this month. Originating trains: CSMT 67, MMCT 27, LTT 86, BDTS 63 (boards in
   raw/railradar). Move the workflow to main with a cron (~15/day), cache responses as an artifact or in raw (not public
   data/), then build_ld.py. Arrivals: reuse returnTrain routes reversed to save requests. Encode shapes as polylines.
2. Parked aircraft, Tiny BLR style: landing heard → taxi to free OSM stand by terminal → parked till heard again
   (relay is stateless: new page sees only landings since open).
3. Load time: network.json 2.9 MB (encode shape coords as polylines), bus.json 2.0 MB, bus_stops 0.9 MB, urban 315 KB;
   lazy-load buses/stops after first paint; profile pick()/draw at 4x CPU. Optional: hide/lower WDFC viaducts.

## Dead ends
- maps.reclaim.city → 403. CDP synthetic touch misses background windows. MapLibre 'within' ignores polygons.
- queryTerrainElevation is relative to screen-centre height.
- road_graph.lonlat assumes z14: z12 bakes use build_sea.lonlat. KDMT feeds: only early-morning trips. Monorail suspended.
- Test Chrome caches index.html (Network.setCacheDisabled). Overpass: only overpass-api.de works (retry after 502).
- Rail bridges from z12 tiles were displaced (put WDFC over Panvel station): use OSM rail extract.

## Open questions: source of ferries.csv; keep DECISIONS.md public?

## Key files
- app.js: trains, separate(), trackPoint, follow, pick, addTrackDetail (rails/platforms/PF labels), terrain flatdem.
- vehicles.js: three.js layer, ground() + bridge lift by kind. bridges.js: MTL.deckH, curved decks.
- bus.js, gta.js (urban layer, GTA VI palette), air.js, ferry.js. scripts/build.py (Platforms, RailGraph, rails.json/platforms.json), build_bridges.py, build_urban.py, stamp.py.
- raw/ (git-ignored): feeds, OSM extracts, tiles, trackside/platforms_overpass.json.gz, vehicle sheets.

## Commands
- Dev: `python3 -m http.server 8820 --directory .` → http://localhost:8820/index.html?debug (__map/__app/__air/__bus).
- Data: `python3 scripts/build.py`; build_bus.py then build_nmmt.py; build_airports.py [--fetch]; build_ferries.py;
  build_sea.py then build_bridges.py; build_urban.py.
- Test: own Chrome `--remote-debugging-port=9333 --user-data-dir=<scratch>/chrome`; `node cdp.mjs <url|-> <script.js> [png]`.
- Deploy: `python3 scripts/stamp.py` → commit (no Claude co-author) →
  `grep -rEn "rg_[0-9a-f]{20,}" . --exclude-dir=raw --exclude-dir=.git` (empty) → `git push` →
  `gh api repos/aniketshevade/mumbai-trains-live/pages/builds/latest`. Ask before pushing unless told to deploy.
