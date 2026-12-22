# Mumbai Trains Live · Claude handoff

## Update 2026-12-22: train continuity (local only, not committed, not pushed)

Supersedes "Start here" below. Production still runs 0d89939. Changed: `app.js`, `scripts/build.py`, `scripts/build_ld.py`, `scripts/test_routes.cjs`, `data/{network,trips,longdist,rails}.json`. New app.js and new data only work together.

- **Data build is now `python3 scripts/build_ld.py`** (runs build.py first, 35 to 75 s). Running build.py alone leaves network.json without the long-distance trains' track sections.
- **Tests:** `node scripts/test_routes.cjs` (6 s) covers a following train, a single line and the real 09:00 peak. The old `physical.cjs` and `motion.cjs` rely on a removed function and no longer run on this app.js.
- **Stale cache:** app.js is served as `?v=b67af99` until `scripts/stamp.py` runs, so hard-reload the local preview or you test old code.

| 17 Dec timetable, 09:00 to 09:15, one-second steps | Release | Now |
| --- | --- | --- |
| Train-seconds drawn as a dot | 7,871 | 81 |
| Trains that turn into a dot | 168 | 0 |
| Train-seconds held | 2,970 | 6,852 |
| Idle trains not drawn (seconds) | 4,026 | 3,795 |
| Backward steps, jumps, sampled overlaps | 0 | 0 |
| Trains over 500 m behind time at the end | 11 of 276 | 17 of 289 |

| Routing | Release | Now |
| --- | --- | --- |
| Track used in both directions | 252.1 km | 31.1 km |
| Trip-km against the busier direction | 6,508 | 812 |
| Pattern-km against one-way track | 133.4 | 47.2 |
| Arrivals that become the next departure (of 7,766) | 529 to 557 | 1,099 |
| network.json, gzipped | 580 KB | 299 KB |

Checked in Chrome at 1440x900: CSMT (18:30), Dadar (43 fps), Andheri, Wadala, Thane, Vashi approach, Panvel. At 390x844: followed a Harbour train into CSMT, through its change of ends and out again, 58 fps, no camera jump. Not checked on a physical phone.

**Left over in trains**
- Seven two-hour windows across the day (3 s steps) each still show 0 to 2 trains vanishing after 15 minutes stuck, up to 90 s of sampled overlap (mostly two trains near Bandra), and dots around Churchgate to Mumbai Central in quiet hours.
- A few trains run far behind the timetable (worst 5 to 20 km). The panel says this is the map's doing, not a reported delay.
- About 2,900 of 14,452 pattern stops do not use the timetable platform. Long-distance train 22538 has no path to Thane.
- Loading the page replays 8 minutes of movement (about 0.2 to 0.3 s on this Mac).
- On phones the "Stop following" button covers the title bar (not new).

**Next in P0, not started:** buses (504 gaps, one-way streets, lanes), tunnel entrances and clearances, a real Navi Mumbai arrival and the OpenSky timeout, first-load size (bus.json 2.6 MB).

---

**P0 first pass is live. Continue with train continuity during peak hours.** The user approved the last deployment. Future pushes to main and any Vercel deployment need fresh approval. The next task below is a recommendation, not a deployment request.

- Project at `/Users/aniketshevade/MyPythonProjects/myenv/mumbai-local-live`. Read local `CLAUDE.md`, `AGENTS.md` and `DECISIONS.md`. Older notes describe previous versions.
- [Production](https://aniketshevade.github.io/mumbai-trains-live/) runs [0d89939](https://github.com/aniketshevade/mumbai-trains-live/commit/0d89939), the asset stamp for [b67af99](https://github.com/aniketshevade/mumbai-trains-live/commit/b67af99). GitHub Pages succeeded. Published HTML and changed scripts and data matched local release files. Aircraft relay unchanged.
- At handoff, local main matches origin/main. Preserve existing edits to STATE.md. Leave .impeccable/, AGENTS.md, CLAUDE.md, prompts/vehicle-sheets.md and proxy/.gitignore untracked. Stage by filename.

## Start here

The user wants to follow a train through a busy station without seeing it jump tracks, disappear or pass through another train. At present a blocked moving train can become a selectable timetable dot. An idle train can vanish. Reducing those transitions while retaining physical separation is the highest-value next fix.

1. Reproduce a busy 09:00–09:15 IST interval. Trace a train through its first switch from 3D to a marker. Log trip, station, conflicting train and track positions. Inspect `app.js` functions `separate()`, `headAtPlatformEnd()` and `linkTurnarounds()`. Check Dadar and CSMT first. Verify whether the cause is route choice, berth assignment or a late hold.
2. Add one failing test to `scripts/test_routes.cjs` for that case. If a train enters an occupied section too early, hold it at the last safe position before the conflict and release it gradually. If geometry is wrong, fix the specific route in `scripts/build.py`. Preserve the intentional change of ends at Wadala.
3. Compare before and after on the same inputs. Aim for fewer marker seconds and idle omissions, zero sampled overlaps and zero dropped moving trains. Check for backward jumps, abrupt catch-up and broken follow handoffs. Watch the actual scene at 390×844 and 1440×900. Report residual failures.

## Reproduce the baseline

Run from project root. The site uses plain JavaScript, MapLibre GL 4.7.1, OpenFreeMap and three.js r160. Committed data works without rebuilding or obtaining API keys.

```sh
git status -sb
node scripts/test_routes.cjs
git diff --check
python3 -m http.server 8820 --bind 127.0.0.1 --directory .
```

Open [local morning preview](http://localhost:8820/index.html?debug&t=09:00). Debug exposes `window.__map`, `window.__air` and `MTL`. Use zoom 16 for individual cars. Offline suite passed with 242,330 bridge samples, six simulated approaches and two taxiway bends.

These extra diagnostics exist on this Mac only. They read project files from the current directory and depend on the current structure of app.js.

```sh
qa=/Users/aniketshevade/Documents/Codex/2026-12-17/fix-the-bridges-and-the-trains/work
node "$qa/physical.cjs" app.js 300
node "$qa/motion.cjs" app.js
```

| Test on 17 Dec 2026 timetable | Release baseline |
| --- | --- |
| Whole day, 5-minute snapshots | 56,478 train observations, 1,558 held, 835 idle omissions, 3 markers, 529 turnaround links. Zero moving omissions or detected near-parallel overlaps among rendered trains. |
| 09:00–09:15, one-second steps | 8,336 marker train-seconds, 2,906 held train-seconds. Across 247,989 consecutive non-marker comparisons, zero backward steps over 1 m or forward steps over 40 m. |

Five-minute jumps reset reservations. Continuous playback carries delays forward and reveals much more time spent as markers. Compare each test against its own baseline. Neither test proves every junction or platform is correct.

## What shipped and what remains

- **Rail.** All 367 suburban shapes and 12 active metro directions use OSM geometry. No fabricated joins or sideways metro offset. Cars follow the track at physical scale. The build still reported 252.1 km shared by opposing routes and 133.4 pattern-km against preferred direction. These are routing metrics, separate from visible collisions. Platform matches remain approximate. Long-distance coverage is a 28-train test set. Most train positions come from schedules.
- **Roads.** Bus queues follow bends. Missing links block interpolation. 504 gap entries remain, including 404 for NMMT. Some paths still run against one-way restrictions. Inspect `scripts/road_graph.py` and `bus.js`. Rebuild with `scripts/build_bus.py` before `scripts/build_nmmt.py` since NMMT appends to the shared dataset.
- **Structures.** `bridges.js` and `vehicles.js` handle deck width, multiple tracks, terrain and vehicle pitch. Vashi now has two rail tracks on one deck. There are 2,869 decks and 969 tunnel pieces. Clearances are estimated. Vehicles can switch to markers underground. Tunnel entrances still need modelling.
- **Airports.** `air.js` routes sparse ground reports along mapped taxiways and labels estimates. Watch a real Navi Mumbai arrival through touchdown and taxi. Receiver coverage is patchy and OpenSky has timed out via Vercel. Synthetic tests cannot confirm live coverage.
- **Performance.** Prior Dadar desktop checks reached roughly 28–35 fps under load. Recheck in a visible tab and on a physical phone. The 390×844 check used a desktop browser.

Python builders rely on ignored local `raw/` inputs, including `raw/metro/subway_overpass.json.gz`. Rebuild only affected datasets. Keep the user's vehicle sheets and map bounds. Keep RailRadar credentials in the repository secret. Follow AGENTS.md for the pre-push secret scan and release steps.

## Product direction after P0

Build an original, living Mumbai map for daily travel and city discovery. Use [Tiny BLR](https://tiny-blr.notacp.workers.dev/) for airport movement and [TrainRadar](https://trainradar.co.in/) for train-following ideas. Keep live reports, timetable positions and estimates visibly distinct.

First product experiment proposed in discussion: show events reachable in 45 minutes, the last train home and a Google Maps directions link. Measure repeat use and directions taps before testing clearly labelled venue sponsorships. These are ideas for discussion. No event, monetisation or routing integration shipped in P0.

---

# Historical notes before b67af99

The release, open issues and priorities above supersede this earlier snapshot.

# Mumbai Trains Live: state
Updated 2026-12-17

## Goal
Live 3D map of every Mumbai local, metro, BEST/TMT/KDMT/VVMT/NMMT bus, ferry, BOM/NMI aircraft and long-distance train,
placed from timetables and live feeds, on real tracks, roads, water and bridges, wearing the user's sheets, smooth on phones.
Live: https://aniketshevade.github.io/mumbai-trains-live/ (push to main = deploy). Pushed HEAD 6eb11cf, live checked. Clean tree
except deliberately untracked .impeccable/, CLAUDE.md, AGENTS.md, prompts/vehicle-sheets.md, proxy/.gitignore (never commit).

## Done (verified)
- Routing (scripts/build.py): one-way OSM tracks, m-Indicator platforms, no turn >60 deg at switches; 367/367 shapes on track.
- Long-distance test set: 28 RailRadar trains (data/longdist.json), textures from the user's sheets; 33 of 480 requests used.
- Station sheds filtered out of 'buildings-3d' by feature id, rest redrawn from 'bld-keep' (CSMT rails visible).
- Bridges: z14 road bridges + OSM rail bridges (scripts/build_bridges.py -> data/bridges.json), tile pieces joined, multi-track
  rail decks merged, three.js meshes from z14.4 (bridges.js); Sea Link towers/stays, Worli bowstring arches. Vashi level.
- Turnarounds: linkTurnarounds() reuses 1,827 of 4,704 arrivals as the next departure; cars true width from z15.6.
- Round 3 (7b3a85d): air.js estimated flight ends: take-off replay (1.5x until caught up) for planes first heard climbing;
  approach, landing roll, forward exit and smoothed Dijkstra taxi to a free stand for planes last heard descending; "(estimated)"
  in panel. Tested with injected planes only. sun.js sunlight mode (sun button, off by default): real sun azimuth/elevation
  drives MapLibre light, hillshade, three.js lights, shadows; dusk warm, night blue. Checked 12:30/17:45/18:15/20:30, phone 375x812.

## Unverified
- No real NMI flight watched with an estimated path. One ~60 deg ground twitch where a stand lead-in doubles back.
- Relay: OpenSky times out from Vercel (5 s timeout, proxy/api/air.js line 18) but answers the Mac in <1 s; adsb.lol/adsb.fi
  hear NMI flights only above ~2,000 m. Cause of the Vercel timeout (blocking vs slowness) not confirmed.
- Frame rate after rounds 2-3 (pane rAF throttled; synchronous _render 5-6.5 ms at Dadar z16). Cost of ~2,000 stay prisms.
- Turnaround follow hand-over not watched live; separate() still drops idle trains (44 of 152 daily drops at CSMT).
- 2 Harbour Goregaon<->Panvel shapes reverse at Bandra/Wadala; one WR opposite-direction overlap pair at 21:00.

## Next
1. Watch a real NMI arrival/departure on the live site; fix what looks wrong.
2. Relay: raise OpenSky timeout or add OpenSky credentials as Vercel env (ask user; proxy deploy is Vercel, ask before deploying).
3. Coastal Road beyond the arches (twin tunnels, promenade, sea wall).
4. RailRadar full bake (~447 requests left this month): workflow on main with cron (~15/day), responses out of public data/.
5. Lazy-load buses (bus.json 2.0 MB, bus_stops 0.9 MB) after first paint. Parked aircraft from heard landings.

## Dead ends
- Sinking sheds with negative heights: MapLibre clamps extrusion heights to 0 (flat roofs over rails).
- Fill-extrusion bridges cannot slope; route pieces in 4 km chunks jumped tracks; maps.reclaim.city 403;
  MapLibre 'within' ignores polygons; Overpass 406/502 (use OSM /api/0.6/map); fps from a hidden pane is meaningless.

## Open questions
- Source of ferries.csv. Keep DECISIONS.md public? Delete branch railradar-test? Use the WDP-4D sheet anywhere?

## Key files
- app.js: trains, timetable, separate(), linkTurnarounds, sheds, roads, ?debug&t=HH:MM.
- vehicles.js: three.js instanced vehicles, addStatic, setSun. bridges.js: bridge meshes, deckH, landmarks.
- air.js: aircraft from relay, estimated paths (estDeparture/estArrival/taxiRoute). sun.js: sunlight mode (?debug&sun=HH:MM).
- gta.js, bus.js, ferry.js; proxy/api/air.js (Vercel relay); scripts/build.py, build_ld.py, build_bridges.py, stamp.py.
- DECISIONS.md: why things are the way they are. AGENTS.md / CLAUDE.md: agent rules.

## Commands
- Dev: `python3 -m http.server 8820 --directory .` -> http://localhost:8820/index.html?debug
- Data: `python3 scripts/build.py`, `python3 scripts/build_ld.py`, `python3 scripts/build_bridges.py`.
- Deploy: commit (no AI co-author lines) -> `python3 scripts/stamp.py` -> commit stamp ->
  `grep -rEn "rg_[0-9a-f]{20,}" . --exclude-dir=raw --exclude-dir=.git` (must be empty) -> `git push` ->
  `gh api repos/aniketshevade/mumbai-trains-live/pages/builds/latest`. Ask before pushing unless told to deploy.
