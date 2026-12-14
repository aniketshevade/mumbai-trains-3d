# Mumbai trains, right now

A 3D map of every Mumbai suburban local and metro train, placed by the published timetables at the current time in India.

**Live:** https://aniketshevade.github.io/mumbai-trains-live/

Lines: Western, Central, Harbour, Trans-Harbour, Port (Uran), Metro 1, 2A, 2B, 3, 7/9 and Navi Mumbai Metro 1. The Vasai Road – Diva – Panvel line and the Monorail are drawn as track only.

## What it is and is not

- Train positions are worked out from timetables. They are **not GPS** and do not show delays, cancellations or blocks.
- Metro 2A, 2B, 3, 7/9 and Navi Mumbai Metro 1 publish headways only, so their trains are spaced evenly (marked ≈).
- Unofficial. Not affiliated with Indian Railways, Central Railway, Western Railway, MMRDA, MMRCL, MMOPL or CIDCO.

## Data and licences

| Data | Source | Licence |
|---|---|---|
| Suburban timetable, stations, track shapes | [TracksideTransport/Mumbai-Suburban-Rail-GTFS](https://github.com/TracksideTransport/Mumbai-Suburban-Rail-GTFS) (community feed built from Central and Western Railway public time tables) | ODbL 1.0 |
| Metro timetable, stations, track shapes | [reclaimchennai/India_GTFS](https://github.com/reclaimchennai/India_GTFS) (`maharashtra/mumbai/metro.zip`) | ODbL 1.0 |
| Vasai Road – Diva – Panvel track | OpenStreetMap, via the TracksideTransport extract | ODbL 1.0 |
| Base map | [OpenFreeMap](https://openfreemap.org), © OpenStreetMap contributors | ODbL 1.0 |

`data/network.json` and `data/trips.json` are a derived database of the above and are offered under the **Open Database License 1.0**. © OpenStreetMap contributors. The code (`index.html`, `app.js`, `style.css`, `scripts/`) is MIT.

Changes from the sources: each suburban train pattern is re-routed onto real OpenStreetMap tracks (left-hand running, main lines preferred over yards and sidings); 112 Western-line trips that repeated Harbour CSMT/Panvel – Goregaon trains with wrong stations were dropped; a train is marked fast when it passes a station of its own line without stopping.

## Rebuild the data

Put the source files in `raw/trackside/` (the feed's `gtfs/*.txt`, `data/line_stations.csv`, `data/vasai_roha_stations.csv`, `data/osm/rail_overpass.json.gz`) and the unzipped metro feed in `raw/metro/`, then:

```sh
python3 scripts/build.py
python3 -m http.server 8820
```
