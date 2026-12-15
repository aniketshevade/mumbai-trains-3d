# Mumbai Trains Live: state
Updated 2026-12-15 14:45 IST

## Goal
Live map of every Mumbai suburban local, metro, BEST/TMT/KDMT/VVMT bus and BOM/NMI aircraft, placed from timetables and
live feeds, on real tracks and roads, as refined 3D vehicles (user's sheets as liveries), smooth on phones.
Live: https://aniketshevade.github.io/mumbai-trains-live/ (push to main = deploy). Everything below is pushed (HEAD da531d8).

## Done (verified in Chrome unless noted)
- 3D vehicles: vehicles.js = one instanced three.js layer (API MTL.v3d.define/put/pick/project). Models from
  scripts/make_models.py (stdlib glb: EMU/metro cars, buses, A320/A321/737-8/widebody, ATR 72, helicopter; hi + _lo LODs).
  Trains from z12.3 with rake-sheet textures; buses from z14.5 (BEST, TMT sheet liveries; KDMT/VVMT plain);
  aircraft from z11.5 with airline liveries by callsign (IGO, AIC, AXB/IAD, AKJ, SEJ), real height capped at 0.35×camera
  height, drop line, gear when low; flat icons below z11.5. Checked Dadar, Andheri, Mulund bus, an IGO A321 on approach.
- Trains stop with the cab at the platform's far end (head = timetable km + half rake length).
- Elevated metros on a viaduct deck (ELEV in app.js: 11–13 m), Line 3 dashed tunnel line, trains translucent below ground.
- BEST buses move between sparse GPS fixes (~1 per 4 min) along their route line by trip_updates.pb predicted stop
  times; bus marker colours in a darker grade than every line (BEST #6F1530, TMT #1E4A2A, KDMT #6E4A0E, VVMT #13314F).
- Bus route lines follow OSM roads (scripts/road_graph.py + build_bus.py; 134 of 31,904 hops still straight).
- Bus stops on the map: neutral white/grey dots from z14 and names from z16.5, from data/bus_stops.json (10,047 stops:
  BEST 5,802, TMT 3,286, VVMT 769, KDMT 190). Agency toggles filter them with the route lines; clicking a stop opens
  the bus panel with its routes, highlights those route lines, and hides the irrelevant Follow button.
- Follow camera for trains, buses and aircraft (Follow buttons in each panel view).
- index.html links carry ?v=<commit> (scripts/stamp.py). Desktop 1440 and phone 390×844 screenshots checked.

## Unverified
- Aircraft on the BOM apron in 3D: none were in the feed during tests (relay serves adsb.lol/adsb.fi only).
- Phone UI only in desktop emulation, not a real phone.

## Verified this session (2026-12-15)
- Dadar (72.8432, 19.0190) frame rate at 1440×900 with **4× CPU throttle** (Chrome DevTools Protocol
  `Emulation.setCPUThrottlingRate`, rate 4), three 4-second rAF samples each:
  - z14: 60.1 / 59.8 / 59.1 → median **59.8 fps**
  - z16.5: 59.6 / 60.1 / 58.4 → median **59.6 fps** (1× control 60.1 fps)
  - z18: 60.2 / 60.1 / 59.4 → median **60.1 fps**
- Throttle verified: a fixed busy loop took 31 ms at 1× and 125 ms at 4×. Scene verified, not idle:
  `isStyleLoaded()` true, 92 layers, `areTilesLoaded()` true, `MTL.v3d.ready` true, no page errors,
  Dadar z18 screenshot shows 3D rakes and 3D buildings. Machine load ~2.9 at the start.
- No frame-rate fix made: all three zooms are above the ~50 fps target, so app.js draw() and bus.js draw were not
  profiled or changed. chrome-devtools MCP tools are not available in this session; CDP was driven from a fresh
  Chrome with a separate profile (scripts in /tmp: measure-fps.mjs, verify-fps.mjs, scene-check.mjs).
- User answers: leave the BEST double-decker model unused (no fleet numbers supplied); change Trans-Harbour's colour.
- TH colour changed from #E0A01F (ΔE 2.2 from M2B) to **#637300** in scripts/build.py and data/network.json (both edited
  directly; no data rebuild). ΔE 2000 from new TH: M2A 33.9, M2B 31.5, station yellow #ffd100 36.6, Central 25.3,
  nearest bus marker KDMT 22.3 (TMT 22.5) — all above the 20 used for bus markers. Verified in Chrome at 1440×900
  and 390×844: TH line and panel swatch render dark olive, distinct from the yellows; maxBounds unchanged
  [[72.4,18.55],[73.8,19.95]]; 0 page errors. Screenshots /tmp/th-desktop.png and /tmp/th-phone.png.
- Pushed with approval: deef881..da531d8; key scan clean, no Co-Authored-By lines. Pages build for da531d8 reached
  `built`; live `data/network.json` serves TH `#637300`. Untracked left alone: CLAUDE.md, prompts/, proxy/.gitignore.
- Bus stops verified in Chrome at 1440×900 and 390×844: source has 10,047 features, both layers present, filter follows
  agency toggles; clicking a stop (Veer Hutatma Bhai Kotwal Udyan (Plaza)) opened the panel with its single route 59 AS
  and no Follow button; 0 page errors. 4× throttle fps at Dadar: z14 60, z16.5 60.1, z18 60 (medians, 3 samples each).
  Screenshots /tmp/stops-desktop.png, /tmp/stops-phone.png, /tmp/stops-click.png.

## Next
1. Older open items: CSMT platform-track spreading (all Central/Harbour patterns funnel into 1–2 platform tracks);
   metro per-train times from ~/Knowgyan/mumbai-local-trains/mumbai-metro.csv; OpenSky times out from the Vercel relay.
2. Optional: shrink models (rail.glb 578 KB, air.glb 651 KB; quantize), put data/*.json behind the ?v= stamp too.

## Dead ends
- Python urllib to maps.reclaim.city gets 403; spoofing a UA was refused. Test feeds from the page instead.
- Overpass API 502/504 → roads come from OpenFreeMap z14 tiles (raw/roads/ cache), rail from the trackside extract.
- three r160 global build has no GLTFLoader → own glb parser in vehicles.js.
- Hidden in-app browser pane never fires map 'load' → test in real Chrome. map 'idle' never fires (constant setData).
- Mirroring rake textures flips "CR" → cab cars' right side stays mirrored; aircraft right side mirrored (no right view).

## Open questions
- DD model stays unused by user decision; NMMT sheet unused (no NMMT data in the GTFS).
- Substantiate the 2026 news reports that name DD routes (115, 138, 310, 332, 415, 123) with fleet numbers before
  ever enabling bus_t_dd.
- Should DECISIONS.md stay committed (public repo)? It was untracked before 63cf48a.

## Key files
- app.js: trains, map layers, viaducts, follow camera, picking. bus.js: buses (live plan + timetable). air.js: aircraft.
- vehicles.js: shared 3D layer. index.html / style.css: UI. proxy/: Vercel flight relay (separate deploy, needs OK).
- scripts/build.py (rail data), build_bus.py + road_graph.py (bus data), make_models.py (glb), preview_models.py (Blender
  render), make_rake_textures.py, make_vehicle_textures.py (raw/vehicle-sheets → assets/vehicles/*.jpg), stamp.py.
- raw/ (git-ignored): GTFS, OSM rail, rake-sheets, vehicle-sheets, roads tile cache. Session notes:
  ~/Library/Application Support/Claude/side-session-notes/local_c1c6e952-c106-44f7-9096-f6d63054b9ae/ (bus-roads.md).

## Commands
- Dev server: `python3 -m http.server 8820 --directory .` then http://localhost:8820/index.html?debug (window.__map,
  __air, __bus). Rail data `python3 scripts/build.py`; buses `python3 scripts/build_bus.py` (~40 s).
- Models `python3 scripts/make_models.py`; textures `../bin/python3 scripts/make_rake_textures.py`,
  `../bin/python3 scripts/make_vehicle_textures.py` (Pillow).
- Deploy: `python3 scripts/stamp.py` → commit → `grep -rEn "rg_[0-9a-f]{20,}" . --exclude-dir=raw` (must be empty) →
  ask the user → `git push` → check Pages build (`gh api repos/aniketshevade/mumbai-trains-live/pages/builds/latest`).
