#!/usr/bin/env python3
"""Bake the Mumbai-region bus GTFS (BEST, TMT, KDMT, VVMT) into small files for the map.

Input: raw/bus/*.txt, the unzipped mumbai/bus.zip from reclaimchennai/India_GTFS (source croyla/mumbai-gtfs, MIT-0).
Output:
  data/bus.json         routes, route lines (encoded polylines) and the timetable of the agencies with no live feed
  data/bus_stops.json   stop names and each route's stop list, loaded only when a bus is opened

BEST buses are drawn from the live GPS feed (GTFS-Realtime) in the browser, so only their routes are baked here.
TMT, KDMT and VVMT have no live feed: their buses are placed from this timetable.

The GTFS shapes run nearly straight from stop to stop, through blocks. Each route line is rebuilt instead on the OSM road
network (road_graph.py: OpenFreeMap z14 tiles, cached in raw/roads/): every stop snaps to the road beside it and every
stop-to-stop hop follows the roads, one-ways respected. A hop with no sane road path is marked as a gap.
"""
import csv, json, math, os, statistics, sys, time
from collections import defaultdict

import road_graph

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
RAW = os.path.join(ROOT, 'raw', 'bus')
OUT = os.path.join(ROOT, 'data')
SCHEDULED = {'TMT', 'KDMT', 'VVMT'}        # no live feed: place by timetable
KX = 111320 * math.cos(math.radians(19.1)); KY = 110540
TOP_KMH = 60               # no timetable bus is asked to go faster than this from stop to stop
SIMPLIFY_M = 0.35          # road lines: Douglas-Peucker tolerance, small enough to stay on the carriageway


def rows(name):
    with open(os.path.join(RAW, name), newline='', encoding='utf-8') as f:
        yield from csv.DictReader(f)


def secs(hms):
    h, m, s = (int(x) for x in hms.split(':'))
    return h * 3600 + m * 60 + s


def simplify(pts, tol):
    """Douglas-Peucker on lon/lat points, tolerance in metres."""
    if len(pts) < 3:
        return pts
    xy = [(p[0] * KX, p[1] * KY) for p in pts]
    keep = [False] * len(pts); keep[0] = keep[-1] = True
    stack = [(0, len(pts) - 1)]
    while stack:
        a, b = stack.pop()
        ax, ay = xy[a]; bx, by = xy[b]
        dx, dy = bx - ax, by - ay; L = math.hypot(dx, dy) or 1e-9
        best, bi = -1, -1
        for i in range(a + 1, b):
            d = abs((xy[i][0] - ax) * dy - (xy[i][1] - ay) * dx) / L
            if d > best:
                best, bi = d, i
        if best > tol:
            keep[bi] = True; stack += [(a, bi), (bi, b)]
    return [p for p, k in zip(pts, keep) if k]


def simplify_keep(pts, keep, tol):
    """Douglas-Peucker between consecutive kept indexes (the stops), so every stop stays a vertex; repeated points go.
    Returns the points and each kept index's place among them."""
    out, at = [pts[keep[0]]], [0]
    for a, b in zip(keep, keep[1:]):
        if b > a:
            for p in simplify(pts[a:b + 1], tol)[1:]:
                if p != out[-1]:
                    out.append(p)
        at.append(len(out) - 1)
    return out, at


def encode(pts):
    """Google encoded polyline, precision 5, points as (lon, lat)."""
    out, plat, plon = [], 0, 0
    for lon, lat in pts:
        ilat, ilon = round(lat * 1e5), round(lon * 1e5)
        for v in (ilat - plat, ilon - plon):
            v = ~(v << 1) if v < 0 else v << 1
            while v >= 0x20:
                out.append(chr((0x20 | (v & 0x1f)) + 63)); v >>= 5
            out.append(chr(v + 63))
        plat, plon = ilat, ilon
    return ''.join(out)


def cumulative_km(pts):
    d = [0.0]
    for (x0, y0), (x1, y1) in zip(pts, pts[1:]):
        d.append(d[-1] + math.hypot((x1 - x0) * KX, (y1 - y0) * KY) / 1000)
    return d


def project(pts, dkm, lon, lat, from_km):
    """km along the line of the point nearest (lon, lat), not far behind from_km; and the distance in metres."""
    px, py = lon * KX, lat * KY
    best = (1e18, 0.0)
    for i in range(len(pts) - 1):
        if dkm[i + 1] < from_km - 0.05:
            continue
        ax, ay = pts[i][0] * KX, pts[i][1] * KY; bx, by = pts[i + 1][0] * KX, pts[i + 1][1] * KY
        dx, dy = bx - ax, by - ay; L2 = dx * dx + dy * dy or 1e-9
        f = max(0.0, min(1.0, ((px - ax) * dx + (py - ay) * dy) / L2))
        d2 = (ax + dx * f - px) ** 2 + (ay + dy * f - py) ** 2
        if d2 < best[0]:
            best = (d2, dkm[i] + (dkm[i + 1] - dkm[i]) * f)
    return best[1], math.sqrt(best[0])


def even_times(km, rel):
    """Seconds after the first stop at which a timetable bus passes each stop, given its km there and the published times.

    The feeds give whole minutes and mark only the first and last stop as exact (timepoint 1), so up to ten stops share a
    minute and the bus would jump between them. The times between are moved towards an even speed, only as far as it
    takes to keep every hop under TOP_KMH. A trip published faster than that from end to end arrives late instead."""
    pace = 3600 / TOP_KMH                                 # seconds per km at top speed
    way = km[-1] - km[0]
    if way <= 0:                                          # every stop at one point of a broken line: nothing to drive
        return rel
    total = max(rel[-1], way * pace)
    even = [total * (k - km[0]) / way for k in km]
    mix = 0.0                                             # 0 keeps the published times, 1 is one speed throughout
    for i in range(len(km) - 1):
        need, given, fair = (km[i + 1] - km[i]) * pace, rel[i + 1] - rel[i], even[i + 1] - even[i]
        if given < need:
            mix = max(mix, min(1.0, (need - given) / ((fair - given) or 1.0)))
    return [round(r + (e - r) * mix) for r, e in zip(rel, even)]


def main():
    if not os.path.exists(os.path.join(RAW, 'routes.txt')):
        sys.exit('raw/bus/*.txt missing: unzip maharashtra/mumbai/bus.zip from reclaimchennai/India_GTFS into raw/bus/')

    agencies = {r['agency_id']: r['agency_name'] for r in rows('agency.txt')}
    routes, route_idx = [], {}
    for r in rows('routes.txt'):
        route_idx[r['route_id']] = len(routes)
        long = r['route_long_name'].replace(' (UP)', '').replace(' (DOWN)', '').strip()
        routes.append([r['agency_id'], r['route_short_name'].strip(), long, r['route_id']])

    trips, shape_routes, first_trip, shape_trip = {}, defaultdict(set), {}, {}
    for t in rows('trips.txt'):
        ri = route_idx[t['route_id']]
        trips[t['trip_id']] = (ri, t['shape_id'])
        shape_routes[t['shape_id']].add(ri)
        first_trip.setdefault(ri, t['trip_id'])
        shape_trip.setdefault(t['shape_id'], t['trip_id'])
    print(f'{len(routes)} routes, {len(trips)} trips, {len(shape_routes)} shapes')

    # stop times: the scheduled agencies' trips in full, and one trip per route and per shape for its stop list
    stops = {s['stop_id']: (s['stop_name'].strip(), float(s['stop_lon']), float(s['stop_lat'])) for s in rows('stops.txt')}
    want_list = set(first_trip.values()) | set(shape_trip.values())
    st = defaultdict(list)
    for r in rows('stop_times.txt'):
        tid = r['trip_id']
        if tid not in trips:
            continue
        ag = routes[trips[tid][0]][0]
        if ag in SCHEDULED or tid in want_list:
            st[tid].append((int(r['stop_sequence']), r['stop_id'], secs(r['arrival_time'] or r['departure_time'])))

    # route lines: each shape's stops (from its first trip), joined along the roads
    seqs = {sid: [s for _, s, _ in sorted(st[tid])] for sid, tid in shape_trip.items() if len(st.get(tid, ())) >= 2}
    shape_ids = sorted(seqs)
    shape_idx = {sid: i for i, sid in enumerate(shape_ids)}
    t0 = time.time()
    hops = {(stops[a][1:], stops[b][1:]) for seq in seqs.values() for a, b in zip(seq, seq[1:])}
    roads = road_graph.Roads(road_graph.fetch_tiles(road_graph.tiles_for(hops)))
    roads.index_edges()
    print(f'roads: {len(roads.xy):,} nodes, {roads.crossings:,} crossroads and {roads.joined:,} road ends rejoined ({time.time() - t0:.0f} s)')
    cache = {'snap': {}, 'hop': {}}
    stats = {'road': 0, 'same': 0, 'fallback': 0, 'fallback_m': 0.0, 'fallback_pairs': set(), 'contra': 0, 'contra_m': 0.0,
             'contra_last': 0, 'misplaced': set(), 'spikes': 0, 'snap_m': []}
    shapes, shape_km, lines, npts, road_km, straight_km = [], [], [], 0, 0.0, 0.0
    for sid in shape_ids:
        seq = seqs[sid]
        pts, at, gaps = roads.route_stops([(s, stops[s][1], stops[s][2]) for s in seq], cache, stats)
        pts = [(round(lon * 1e5) / 1e5, round(lat * 1e5) / 1e5) for lon, lat in pts]   # as the page decodes them
        simp, at = simplify_keep(pts, at, SIMPLIFY_M)
        dkm = cumulative_km(simp)
        shapes.append(simp); shape_km.append([round(dkm[k], 3) for k in at]); npts += len(simp)
        road_km += dkm[-1]; straight_km += cumulative_km([stops[s][1:] for s in seq])[-1]
        lines.append([sorted(shape_routes[sid]), encode(simp), [at[i] for i in gaps]])
    sm = sorted(stats['snap_m'])
    print(f'route lines: {len(lines)} lines, {npts:,} points, {road_km:,.0f} km on roads vs {straight_km:,.0f} km stop to stop '
          f'({time.time() - t0:.0f} s)')
    print(f'  hops: {stats["road"]:,} on roads, {stats["fallback"]:,} gaps ({len(stats["fallback_pairs"]):,} distinct stop '
          f'pairs, {stats["fallback_m"] / 1000:.1f} km), {stats["same"]:,} repeated stops, {stats["spikes"]:,} spikes at stops cut')
    print(f'  {stats["contra"]:,} hops run against a one-way for {stats["contra_m"] / 1000:.1f} km in all ({stats["contra_last"]:,} '
          f'with no legal sane path); stop to road median {statistics.median(sm):.0f} m, p90 {sm[int(len(sm) * 0.9)]:.0f} m; '
          f'misplaced stops passed by: {", ".join(sorted(stats["misplaced"])) or "none"}')

    # stop lists per route (from its first trip), and the stop table, for the bus view
    stop_ids, stop_index = [], {}
    def sidx(sid):
        if sid not in stop_index:
            stop_index[sid] = len(stop_ids); stop_ids.append(sid)
        return stop_index[sid]
    route_stops = {}
    for ri, tid in first_trip.items():
        seq = sorted(st.get(tid, []))
        route_stops[ri] = [sidx(sid) for _, sid, _ in seq]

    # timetable of the scheduled agencies: templates (line, km of each stop, seconds after the first stop) + trips
    tpls, tpl_key, sched, far, seen_far = [], {}, [], 0, set()
    kms_cache = {}
    for tid, (ri, sh) in trips.items():
        if routes[ri][0] not in SCHEDULED or tid not in st or sh not in shape_idx:
            continue
        seq = sorted(st[tid])
        if len(seq) < 2:
            continue
        si = shape_idx[sh]; pts = shapes[si]
        if si not in kms_cache:
            kms_cache[si] = cumulative_km(pts)
        dkm = kms_cache[si]
        if dkm[-1] < 0.5:                      # a broken, near-empty line: cannot place this bus
            continue
        if [sid for _, sid, _ in seq] == seqs[sh]:
            km = shape_km[si]                  # the stops the line was routed through: their km is known exactly
        else:
            km, prev = [], 0.0
            for _, sid, _ in seq:
                k, dist = project(pts, dkm, stops[sid][1], stops[sid][2], prev)
                if dist > 400 and (si, sid) not in seen_far:
                    far += 1; seen_far.add((si, sid))
                k = max(k, prev); km.append(round(k, 3)); prev = k
        t0 = seq[0][2]
        rel = [s - t0 for _, _, s in seq]
        if rel[-1] <= 0:
            continue
        rel = even_times(km, rel)
        key = (si, tuple(km), tuple(rel))
        if key not in tpl_key:
            tpl_key[key] = len(tpls); tpls.append([si, km, rel, [sidx(sid) for _, sid, _ in seq]])
        sched.append([tpl_key[key], ri, t0])
    sched.sort(key=lambda x: x[2])
    print(f'scheduled trips: {len(sched)} on {len(tpls)} templates; stop/line pairs more than 400 m apart: {far}')

    bus = {
        'agencies': {k: v for k, v in agencies.items()},
        'scheduled': sorted(SCHEDULED),
        'routes': routes,              # [agency, number, "From to To", GTFS route_id]
        'lines': lines,                # [[route indexes], encoded polyline]
        'tpl': tpls,                   # [line index, [km], [seconds after first stop, see even_times], [stop indexes]]
        'trips': sched,                # [template, route index, first-stop time in seconds after midnight]
    }
    detail = {
        'stops': [[stops[s][0], round(stops[s][1], 5), round(stops[s][2], 5)] for s in stop_ids],
        'ids': stop_ids,
        'route_stops': [route_stops.get(ri, []) for ri in range(len(routes))],
    }
    for name, obj in (('bus.json', bus), ('bus_stops.json', detail)):
        path = os.path.join(OUT, name)
        with open(path, 'w', encoding='utf-8') as f:
            json.dump(obj, f, separators=(',', ':'), ensure_ascii=False)
        print(f'{name}: {os.path.getsize(path) / 1e6:.2f} MB')


if __name__ == '__main__':
    main()
