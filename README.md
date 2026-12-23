# Mumbai trains, buses and flights, right now

A 3D map of every Mumbai suburban local and metro train, placed by the published timetables at the current time in India; BEST buses from their live GPS feed and TMT, KDMT, VVMT and NMMT buses from their timetables; and the aircraft at Mumbai (BOM) and Navi Mumbai (NMI) airports, live from open ADS-B networks.

**Live:** https://aniketshevade.github.io/mumbai-trains-live/

**Preview of the new 3D city (work in progress):** https://aniketshevade.github.io/mumbai-trains-3d/?view=3d

Lines: Western, Central, Harbour, Trans-Harbour, Port (Uran), Metro 1, 2A, 2B, 3, 7/9 and Navi Mumbai Metro 1. The Vasai Road – Diva – Panvel line and the Monorail are drawn as track only.

## What it is and is not

- Train positions, and TMT, KDMT, VVMT and NMMT bus positions, are worked out from timetables. They are **not GPS** and do not show delays, cancellations or blocks. The bus feeds mark only a trip's first and last stop time as exact; the times between are evened out so that no bus jumps or goes over 60 km/h, and a trip published faster than that arrives late.
- BEST buses are live GPS positions, refreshed every 15 seconds. Aircraft are transponder positions heard by volunteer receivers, drawn about 45 seconds behind; aircraft that no receiver hears do not appear.
- No receiver here hears aircraft on the ground. Stands, pushbacks and taxiing are estimated (marked ≈); a heard take-off is drawn some minutes late, from its stand, until it catches up. Tugs, jet bridge movements, service vehicles and airside traffic are illustrative, and Navi Mumbai's jet bridges are guesses, as OpenStreetMap has none.
- Metro 2A, 2B, 3, 7/9 and Navi Mumbai Metro 1 publish headways only, so their trains are spaced evenly (marked ≈).
- Unofficial. Not affiliated with Indian Railways, Central Railway, Western Railway, MMRDA, MMRCL, MMOPL, CIDCO, BEST, TMT, KDMT, VVMT, NMMT, AAI or the airport operators.

## Data and licences

| Data | Source | Licence |
|---|---|---|
| Suburban timetable, stations, track shapes | [TracksideTransport/Mumbai-Suburban-Rail-GTFS](https://github.com/TracksideTransport/Mumbai-Suburban-Rail-GTFS) (community feed built from Central and Western Railway public time tables) | ODbL 1.0 |
| Metro timetable, stations, track shapes | [reclaimchennai/India_GTFS](https://github.com/reclaimchennai/India_GTFS) (`maharashtra/mumbai/metro.zip`) | ODbL 1.0 |
| Vasai Road – Diva – Panvel track | OpenStreetMap, via the TracksideTransport extract | ODbL 1.0 |
| Base map | [OpenFreeMap](https://openfreemap.org), © OpenStreetMap contributors | ODbL 1.0 |
| Terrain and hill shading | [Terrain tiles on AWS Open Data](https://registry.opendata.aws/terrain-tiles/) (Terrarium; SRTM and other public elevation data) | per source, attribution required |
| Bus routes, stops, TMT/KDMT/VVMT timetables | [reclaimchennai/India_GTFS](https://github.com/reclaimchennai/India_GTFS) `maharashtra/mumbai/bus.zip`, from [croyla/mumbai-gtfs](https://github.com/croyla/mumbai-gtfs) | MIT-0 |
| NMMT routes, stops, timetables | [croyla/mumbai-gtfs](https://github.com/croyla/mumbai-gtfs) `gtfs_compat.zip` (reclaim.city's bundle has no NMMT) | MIT-0 |
| Bus route lines (roads) | OpenStreetMap roads via OpenFreeMap z14 vector tiles | ODbL 1.0 |
| BEST live bus positions | reclaim.city GTFS-Realtime feed (`maps.reclaim.city/mumbai/rt/vehicle_positions.pb`) | as published |
| Aircraft positions | [adsb.lol](https://adsb.lol) (ODbL), [adsb.fi](https://adsb.fi), via the relay in `proxy/` | per source |
| Flight routes | [adsbdb.com](https://www.adsbdb.com) | as published |
| Navi Mumbai flight routes | [vradarserver/standing-data](https://github.com/vradarserver/standing-data), baked by `scripts/build_air_routes.py` into `data/air_routes.json` | CC0 1.0 |
| Airport weather (METAR) | [aviationweather.gov](https://aviationweather.gov) | public domain |
| Ferries: sailings, frequency, fares | `ferries.csv` compiled list (Knowgyan/mumbai-local-trains), baked by `scripts/build_ferries.py`; jetties and paths from OpenStreetMap | as published / ODbL 1.0 |
| Airports: runways, taxiways, stands, gates, terminals, buildings, service roads | OpenStreetMap via Overpass and the OSM API, baked by `scripts/build_airports.py` into `data/airports.json` | ODbL 1.0 |

`data/network.json`, `data/trips.json` and `data/bus.json` are a derived database of the above and are offered under the **Open Database License 1.0**. © OpenStreetMap contributors. The code (`index.html`, `app.js`, `style.css`, `scripts/`) is MIT.

Changes from the sources: each suburban train pattern is re-routed onto real OpenStreetMap tracks (left-hand running, main lines preferred over yards and sidings); 112 Western-line trips that repeated Harbour CSMT/Panvel – Goregaon trains with wrong stations were dropped; a train is marked fast when it passes a station of its own line without stopping. Bus route lines are rebuilt on OpenStreetMap roads (each stop snapped to its road, each stop-to-stop hop routed with one-ways kept) in place of the feed's near-straight shapes; stops whose feed position is far off their route are passed by.

## Rebuild the data

Put the source files in `raw/trackside/` (the feed's `gtfs/*.txt`, `data/line_stations.csv`, `data/vasai_roha_stations.csv`, `data/osm/rail_overpass.json.gz`) and the unzipped metro feed in `raw/metro/`, then:

```sh
python3 scripts/build.py
python3 scripts/build_bus.py   # needs the unzipped bus feed in raw/bus/; first run downloads ~16 MB of road tiles to raw/roads/
python3 -m http.server 8820
```

The flight relay (`proxy/`) is a separate Vercel project; see `proxy/README.md`.
