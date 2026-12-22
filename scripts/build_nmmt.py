#!/usr/bin/env python3
"""Add Navi Mumbai Municipal Transport to the baked bus data.

Input: the croyla/mumbai-gtfs compatibility feed, the only bundled feed with NMMT (498 routes, 22k trips,
1,921 stops). Its GTFS has no shapes.txt, so each route line is derived from its stop sequence and rebuilt on
the OSM road network exactly as build_bus.py does; the result is then merged into data/bus.json and
data/bus_stops.json with all indexes offset, so the browser needs no extra dataset.

    python3 scripts/build_nmmt.py

Run after scripts/build_bus.py. The extracted NMMT-only GTFS is kept in raw/bus_nmmt/ (git-ignored).
"""
import csv, io, json, os, statistics, time, urllib.request, zipfile
from collections import defaultdict

import road_graph
from build_bus import KX, KY, SIMPLIFY_M, cumulative_km, encode, even_times, project, secs, simplify_keep

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
RAW = os.path.join(ROOT, 'raw', 'bus_nmmt')
OUT = os.path.join(ROOT, 'data')
ZIP_URL = 'https://raw.githubusercontent.com/croyla/mumbai-gtfs/main/gtfs_compat.zip'
FILES = ('agency.txt', 'calendar.txt', 'routes.txt', 'stops.txt', 'trips.txt', 'stop_times.txt')


def unpack():
    """Keep only NMMT rows from the compat feed, with their trips, stop times and stops."""
    if os.path.exists(os.path.join(RAW, 'routes.txt')):
        return
    print(f'NMMT: downloading {ZIP_URL}')
    payload = urllib.request.urlopen(urllib.request.Request(ZIP_URL, headers={'User-Agent': 'nmmt-build/1.0'}), timeout=180).read()
    with zipfile.ZipFile(io.BytesIO(payload)) as z:
        table = {f: list(csv.DictReader(io.StringIO(z.read(f).decode('utf-8-sig')))) for f in FILES}
    nmmt_routes = {r['route_id'] for r in table['routes.txt'] if r['agency_id'] == 'NMMT'}
    nmmt_trips = {t['trip_id'] for t in table['trips.txt'] if t['route_id'] in nmmt_routes}
    keep_stops = {s['stop_id'] for s in table['stop_times.txt'] if s['trip_id'] in nmmt_trips}
    subsets = {
        'agency.txt': [r for r in table['agency.txt'] if r['agency_id'] == 'NMMT'],
        'calendar.txt': table['calendar.txt'],
        'routes.txt': [r for r in table['routes.txt'] if r['route_id'] in nmmt_routes],
        'trips.txt': [t for t in table['trips.txt'] if t['route_id'] in nmmt_routes],
        'stop_times.txt': [s for s in table['stop_times.txt'] if s['trip_id'] in nmmt_trips],
        'stops.txt': [s for s in table['stops.txt'] if s['stop_id'] in keep_stops],
    }
    os.makedirs(RAW, exist_ok=True)
    for name, rows in subsets.items():
        with open(os.path.join(RAW, name), 'w', newline='', encoding='utf-8') as f:
            w = csv.DictWriter(f, fieldnames=rows[0].keys())
            w.writeheader(); w.writerows(rows)
        print(f'  raw/bus_nmmt/{name}: {len(rows):,} rows')
    with open(os.path.join(RAW, 'SOURCE.txt'), 'w') as f:
        f.write(f'{ZIP_URL}\nMIT-0, via croyla/mumbai-gtfs; filtered to NMMT by scripts/build_nmmt.py\n')


def rows(name):
    with open(os.path.join(RAW, name), newline='', encoding='utf-8') as f:
        yield from csv.DictReader(f)


def main():
    unpack()
    routes, route_idx = [], {}
    for r in rows('routes.txt'):
        route_idx[r['route_id']] = len(routes)
        routes.append(['NMMT', r['route_short_name'].strip(),
                       r['route_long_name'].replace(' (UP)', '').replace(' (DOWN)', '').strip(), r['route_id']])
    stops = {s['stop_id']: (s['stop_name'].strip(), float(s['stop_lon']), float(s['stop_lat'])) for s in rows('stops.txt')}
    trip_route = {t['trip_id']: route_idx[t['route_id']] for t in rows('trips.txt')}
    st = defaultdict(list)
    for r in rows('stop_times.txt'):
        if r['trip_id'] in trip_route:
            st[r['trip_id']].append((int(r['stop_sequence']), r['stop_id'], secs(r['arrival_time'] or r['departure_time'])))
    trips = [(tid, ri, sorted(seq)) for tid, ri in trip_route.items() if len(st.get(tid, ())) >= 2 for seq in [st[tid]]]
    by_route = defaultdict(list)
    for tid, ri, seq in trips:
        by_route[ri].append((tid, seq))
    print(f'NMMT: {len(routes)} routes, {len(trips)} trips, {len(stops)} stops')

    # One line per distinct stop pattern, on roads. The compat feed merges both directions (and short workings) into
    # one route, so a line per route left 40% of trips with stops that were not on their line (placed at km 0).
    patterns = defaultdict(set)
    for ri, options in by_route.items():
        for _, seq in options:
            patterns[ri].add(tuple(s for _, s, _ in seq))
    seqs = {ri: list(max(p, key=len)) for ri, p in patterns.items()}       # longest pattern: the route's stop list
    t0 = time.time()
    hops = {(stops[a][1:], stops[b][1:]) for ps in patterns.values() for seq in ps for a, b in zip(seq, seq[1:])}
    roads = road_graph.Roads(road_graph.fetch_tiles(road_graph.tiles_for(hops)))
    roads.index_edges()
    print(f'  roads: {len(roads.xy):,} nodes, {time.time() - t0:.0f} s')
    stats = {'road': 0, 'same': 0, 'fallback': 0, 'fallback_m': 0.0, 'fallback_pairs': set(), 'contra': 0,
             'contra_m': 0.0, 'contra_last': 0, 'misplaced': set(), 'spikes': 0, 'snap_m': []}
    lines, line_of = [], {}             # line_of[(ri, pattern)] = (line index, km of each stop in the pattern)
    cache = {'snap': {}, 'hop': {}}
    for ri in range(len(routes)):
        for pat in sorted(patterns.get(ri, ()), key=len, reverse=True):
            if len(pat) < 2:
                continue
            pts, at, gaps = roads.route_stops([(s, stops[s][1], stops[s][2]) for s in pat], cache, stats)
            pts = [(round(lon * 1e5) / 1e5, round(lat * 1e5) / 1e5) for lon, lat in pts]
            simp, at = simplify_keep(pts, at, SIMPLIFY_M)
            dkm = cumulative_km(simp)
            line_of[(ri, pat)] = (len(lines), [round(dkm[at[k]], 3) for k in range(len(pat))])
            lines.append([[ri], encode(simp), [at[i] for i in gaps]])
    sm = sorted(stats['snap_m'])
    print(f'  lines: {len(lines)}, stop-to-road median {statistics.median(sm):.0f} m, '
          f'{stats["fallback"]:,} gaps ({len(stats["fallback_pairs"])} stop pairs, {stats["fallback_m"] / 1000:.1f} km), {stats["contra"]:,} against one-ways')

    # Dedicated stop indexes; ids already carry an NMMT_ prefix and cannot collide with the existing feed.
    stop_ids, stop_index = [], {}
    def sidx(sid):
        if sid not in stop_index:
            stop_index[sid] = len(stop_ids); stop_ids.append(sid)
        return stop_index[sid]
    route_stops = {ri: [sidx(s) for s in seqs.get(ri, [])] for ri in range(len(routes))}

    # One template per distinct route/stop pattern and timing; trips share templates where schedules repeat.
    tpls, tpl_key, sched = [], {}, []
    for tid, ri, seq in trips:
        pat = tuple(sid for _, sid, _ in seq)
        rel = [s - seq[0][2] for _, _, s in seq]
        if rel[-1] <= 0 or (ri, pat) not in line_of:
            continue
        li, km = line_of[(ri, pat)]
        rel = even_times(km, rel)
        key = (li, tuple(rel))
        if key not in tpl_key:
            tpl_key[key] = len(tpls)
            tpls.append([li, km, rel, [sidx(sid) for sid in pat]])
        sched.append([tpl_key[key], ri, seq[0][2]])
    sched.sort(key=lambda x: x[2])
    print(f'  {len(sched)} trips on {len(tpls)} templates')

    # Merge with the existing baked bus data, offsetting every local index.
    bus_path = os.path.join(OUT, 'bus.json')
    detail_path = os.path.join(OUT, 'bus_stops.json')
    bus, detail = json.load(open(bus_path, encoding='utf-8')), json.load(open(detail_path, encoding='utf-8'))
    br, bl, bt, bs = len(bus['routes']), len(bus['lines']), len(bus['tpl']), len(detail['stops'])
    bus['agencies']['NMMT'] = next((r['agency_name'] for r in rows('agency.txt')), 'Navi Mumbai Municipal Transport')
    if 'NMMT' not in bus['scheduled']:
        bus['scheduled'].append('NMMT')
    bus['routes'].extend(routes)
    bus['lines'].extend([[sorted(ri + br for ri in rs), enc, gaps] for rs, enc, gaps in lines])
    bus['tpl'].extend([[li + bl, km, rel, [s + bs for s in stops_at]] for li, km, rel, stops_at in tpls])
    bus['trips'].extend([[ti + bt, ri + br, t0] for ti, ri, t0 in sched])
    detail['stops'].extend([[stop_name, lon, lat] for stop_name, lon, lat in (stops[s] for s in stop_ids)])
    detail['ids'].extend(stop_ids)
    detail['route_stops'].extend([[s + bs for s in route_stops.get(ri, [])] for ri in range(len(routes))])
    for path, obj in ((bus_path, bus), (detail_path, detail)):
        with open(path, 'w', encoding='utf-8') as f:
            json.dump(obj, f, separators=(',', ':'), ensure_ascii=False)
        print(f'  {os.path.basename(path)}: {os.path.getsize(path) / 1e6:.2f} MB')


if __name__ == '__main__':
    main()
