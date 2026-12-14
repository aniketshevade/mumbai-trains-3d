#!/usr/bin/env python3
"""Bake two community GTFS feeds into compact JSON for the map.

Inputs
  raw/trackside/  Mumbai Suburban Rail GTFS (github.com/TracksideTransport/Mumbai-Suburban-Rail-GTFS)
                  + line_stations.csv, vasai_roha_stations.csv, rail_overpass.json.gz (OSM, ODbL)
  raw/metro/      Mumbai Metro GTFS (github.com/reclaimchennai/India_GTFS, maharashtra/mumbai/metro.zip)
Outputs
  data/network.json  lines, stations, track shapes, calendars
  data/trips.json    {"tpl": [[stops], [secs from start], [km], shape], ...],
                      "trips": [[line, service, number, headsign, tpl, start, flags], ...]}  flags: 1 fast, 2 AC

Standard library only. Run: python3 scripts/build.py
"""
import csv, gzip, heapq, json, math, os, collections

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
RAW = os.path.join(ROOT, 'raw', 'trackside')
METRO_RAW = os.path.join(ROOT, 'raw', 'metro')
OUT = os.path.join(ROOT, 'data')

# Suburban lines. Colours: the feed's route colours (Wikipedia's Mumbai Suburban Railway module), amber/pink darkened a little.
RAIL_LINES = [
    {'id': 'WR', 'name': 'Western', 'color': '#EF4A27', 'routes': ['WR_WESTERN', 'WR_WESTERN_AC'], 'wiki': 'Western',
     'source': 'Western Railway time table 79, from 1 Sep 2026'},
    {'id': 'CR', 'name': 'Central', 'color': '#34B556', 'routes': ['CR_CENTRAL', 'CR_CENTRAL_AC'], 'wiki': 'Central',
     'source': 'Central Railway main line time table, from 5 Oct 2024 (AC list 16 Apr 2025)'},
    {'id': 'HB', 'name': 'Harbour', 'color': '#5664AE', 'routes': ['CR_HARBOUR', 'CR_HARBOUR_AC'], 'wiki': 'Harbour',
     'source': 'Central Railway Harbour time table, from 1 May 2026'},
    {'id': 'TH', 'name': 'Trans-Harbour', 'color': '#E0A01F', 'routes': ['CR_TRANSHARBOUR'], 'wiki': 'Trans-Harbour',
     'source': 'Central Railway Trans-Harbour time table, from 13 Jan 2024'},
    {'id': 'PT', 'name': 'Port (Uran)', 'color': '#E0528A', 'routes': ['CR_PORT'], 'wiki': 'Port',
     'source': 'Central Railway Port line time table, from 15 Dec 2025'},
]
ROUTE_LINE = {r: l['id'] for l in RAIL_LINES for r in l['routes']}
AC_ROUTES = {'WR_WESTERN_AC', 'CR_CENTRAL_AC', 'CR_HARBOUR_AC'}
METRO_LINES = {  # metro route_id -> display line
    'l1': ('M1', 'Metro 1 (Blue)'), '2a': ('M2A', 'Metro 2A (Yellow)'), '2b': ('M2B', 'Metro 2B (Yellow)'),
    'l3': ('M3', 'Metro 3 (Aqua)'), 'red': ('M7', 'Metro 7 / 9 (Red)'), 'nm1': ('NM1', 'Navi Mumbai Metro 1'),
    'mono': ('MONO', 'Monorail'),
}
VDP = {'id': 'VD', 'name': 'Vasai Road – Diva – Panvel', 'color': '#2E7F86', 'mode': 'rail', 'running': True,
       'note': 'MEMU times from m-indicator.online; shown as far as Pen.'}
MI_CSV = os.path.join(ROOT, 'raw', 'mindicator', 'mumbai-trains.csv')   # scraped from m-indicator.online, 14 Dec 2026
MI_ALIAS = {'JCH': 'JCNR', 'DTV': 'DTVL'}     # m-Indicator codes that differ from the railway codes used here
DAYS = ('monday', 'tuesday', 'wednesday', 'thursday', 'friday', 'saturday', 'sunday')

LAT0 = 19.1
KX = 111320 * math.cos(math.radians(LAT0))
KY = 110540


def rd(folder, name):
    with open(os.path.join(folder, name), newline='', encoding='utf-8') as f:
        return list(csv.DictReader(f))


def secs(t):
    h, m, s = (int(x) for x in t.split(':'))
    return h * 3600 + m * 60 + s


def xy(lon, lat):
    return lon * KX, lat * KY


def seg_proj(px, py, ax, ay, bx, by):
    dx, dy = bx - ax, by - ay
    L2 = dx * dx + dy * dy
    t = 0 if L2 == 0 else max(0, min(1, ((px - ax) * dx + (py - ay) * dy) / L2))
    return t, math.hypot(px - (ax + t * dx), py - (ay + t * dy))


def simplify(pts, tol):
    """Douglas-Peucker on [(x, y, payload)], keeps endpoints."""
    if len(pts) < 3:
        return pts
    keep = [False] * len(pts)
    keep[0] = keep[-1] = True
    stack = [(0, len(pts) - 1)]
    while stack:
        a, b = stack.pop()
        best, bi = -1, -1
        for i in range(a + 1, b):
            _, d = seg_proj(pts[i][0], pts[i][1], pts[a][0], pts[a][1], pts[b][0], pts[b][1])
            if d > best:
                best, bi = d, i
        if best > tol:
            keep[bi] = True
            stack += [(a, bi), (bi, b)]
    return [p for p, k in zip(pts, keep) if k]


def project_km(shape_xy, lon, lat):
    """(perpendicular metres, km along shape) of a point on a shape [(x, y, km)]."""
    px, py = xy(lon, lat)
    best = (1e18, 0.0)
    for i in range(len(shape_xy) - 1):
        a, b = shape_xy[i], shape_xy[i + 1]
        t, d = seg_proj(px, py, a[0], a[1], b[0], b[1])
        if d < best[0]:
            best = (d, a[2] + t * (b[2] - a[2]))
    return best


def smooth(pts, step=0.012, half=0.09):
    """Resample a (lon, lat, km) line every `step` km and take a moving average over +-`half` km.
    Removes the sideways jogs some source shapes have where routing hops between parallel tracks
    at a station; moves gentle curves by a few metres at most. km values are kept."""
    if len(pts) < 3 or pts[-1][2] - pts[0][2] < 4 * half:
        return pts
    out, j = [], 0
    k = pts[0][2]
    while k <= pts[-1][2]:
        while j < len(pts) - 2 and pts[j + 1][2] < k:
            j += 1
        a, b = pts[j], pts[j + 1]
        f = 0 if b[2] == a[2] else (k - a[2]) / (b[2] - a[2])
        out.append((a[0] + (b[0] - a[0]) * f, a[1] + (b[1] - a[1]) * f, k))
        k += step
    out.append(pts[-1])
    n, w = len(out), max(1, round(half / step))
    cx = [0.0] * (n + 1); cy = [0.0] * (n + 1)
    for i, q in enumerate(out):
        cx[i + 1] = cx[i] + q[0]; cy[i + 1] = cy[i] + q[1]
    res = []
    for i, q in enumerate(out):
        r = min(w, i, n - 1 - i)           # shrink the window at the ends so they stay put
        a, b = i - r, i + r + 1
        res.append(((cx[b] - cx[a]) / (b - a), (cy[b] - cy[a]) / (b - a), q[2]))
    return res


class RailGraph:
    """OSM railway=rail ways as a graph, for putting each train pattern on real tracks."""
    CELL = 60.0

    def __init__(self):
        data = json.load(gzip.open(os.path.join(RAW, 'rail_overpass.json.gz')))
        self.xy, self.edges, self.adj = {}, [], collections.defaultdict(list)
        self.grid = collections.defaultdict(list)
        for w in data['elements']:
            g = w.get('geometry')
            if not g:
                continue
            tags = w.get('tags', {})
            svc = tags.get('service')
            mult = 1.0 if not svc else 1.6 if svc == 'crossover' else 8.0
            if tags.get('usage') in ('industrial', 'freight') or 'Freight Corridor' in tags.get('name', ''):
                mult = max(mult, 8.0)
            keys = []
            for p in g:
                k = (round(p['lon'], 7), round(p['lat'], 7))
                self.xy[k] = xy(*k)
                keys.append(k)
            for a, b in zip(keys, keys[1:]):
                if a == b:
                    continue
                e = len(self.edges)
                ax, ay = self.xy[a]; bx, by = self.xy[b]
                self.edges.append((a, b, math.hypot(bx - ax, by - ay), mult, svc is None))
                self.adj[a].append(e); self.adj[b].append(e)
                for cx in range(int(min(ax, bx) // self.CELL), int(max(ax, bx) // self.CELL) + 1):
                    for cy in range(int(min(ay, by) // self.CELL), int(max(ay, by) // self.CELL) + 1):
                        self.grid[(cx, cy)].append(e)

    def route(self, pts, corridor=40.0):
        """Path over real tracks that follows a shape [(lon, lat, km)], preferring tracks on the left of the
        corridor centre (Indian Railways run on the left). Returns [(lon, lat, km)] or None."""
        sxy = [xy(lon, lat) for lon, lat, _ in pts]
        cand = {}
        for i in range(len(sxy) - 1):
            (ax, ay), (bx, by) = sxy[i], sxy[i + 1]
            for cx in range(int((min(ax, bx) - corridor) // self.CELL), int((max(ax, bx) + corridor) // self.CELL) + 1):
                for cy in range(int((min(ay, by) - corridor) // self.CELL), int((max(ay, by) + corridor) // self.CELL) + 1):
                    for e in self.grid.get((cx, cy), ()):
                        a, b = self.edges[e][0], self.edges[e][1]
                        mx = (self.xy[a][0] + self.xy[b][0]) / 2; my = (self.xy[a][1] + self.xy[b][1]) / 2
                        t, d = seg_proj(mx, my, ax, ay, bx, by)
                        if d <= corridor and (e not in cand or d < cand[e][0]):
                            side = (bx - ax) * (my - ay) - (by - ay) * (mx - ax)
                            cand[e] = (d, d if side >= 0 else -d, i)
        if not cand:
            return None
        # local corridor centre per shape segment: median lateral offset of nearby main tracks
        near = collections.defaultdict(list)
        for e, (d, sd, i) in cand.items():
            if self.edges[e][4] and d <= 30:
                near[i].append(sd)
        centre = {i: sorted(v)[len(v) // 2] for i, v in near.items()}
        cost = {}
        for e, (d, sd, i) in cand.items():
            L, mult = self.edges[e][2], self.edges[e][3]
            rel = sd - centre.get(i, 0.0)
            cost[e] = L * mult * (1.0 + (1.2 if rel < -0.8 else 0.0)) + L * 0.004 * d

        nodes = {n for e in cand for n in self.edges[e][:2]}

        def pick(x0, y0):
            best, bd = None, 1e18
            for n in nodes:
                d = math.hypot(self.xy[n][0] - x0, self.xy[n][1] - y0)
                if d < bd:
                    best, bd = n, d
            return best if bd < 120 else None

        a, b = pick(*sxy[0]), pick(*sxy[-1])
        if a is None or b is None:
            return None
        dist, prev, pq = {a: 0.0}, {}, [(0.0, a)]
        while pq:
            d, u = heapq.heappop(pq)
            if u == b:
                break
            if d > dist[u]:
                continue
            for e in self.adj[u]:
                if e not in cost:
                    continue
                v = self.edges[e][1] if self.edges[e][0] == u else self.edges[e][0]
                nd = d + cost[e]
                if nd < dist.get(v, 1e18):
                    dist[v], prev[v] = nd, u
                    heapq.heappush(pq, (nd, v))
        if b not in dist:
            return None
        path = [b]
        while path[-1] != a:
            path.append(prev[path[-1]])
        path.reverse()
        # reject detours: a real-track path should be about as long as the shape
        out, km = [], 0.0
        for j, n in enumerate(path):
            if j:
                km += math.dist(self.xy[n], self.xy[path[j - 1]]) / 1000
            out.append((n[0], n[1], km))
        span = pts[-1][2] - pts[0][2]
        if span > 0 and not (0.9 * span < km < 1.12 * span + 0.3):
            return None
        return out


def project_stops(shape_xy, stops_lonlat, orig_km):
    """km along shape_xy [(x, y, km)] for each stop, in order, near the expected distance from the previous stop."""
    out, prev_km, out_ok = [], None, 0.0
    for (lon, lat), ok in zip(stops_lonlat, orig_km):
        px, py = xy(lon, lat)
        lo = -1e9 if prev_km is None else prev_km - 0.05
        hi = 1e9 if prev_km is None else prev_km + (ok - out_ok) + 3.0
        best = (1e18, prev_km or 0.0)
        for i in range(len(shape_xy) - 1):
            a, b = shape_xy[i], shape_xy[i + 1]
            if b[2] < lo or a[2] > hi:
                continue
            t, d = seg_proj(px, py, a[0], a[1], b[0], b[1])
            if d < best[0]:
                best = (d, a[2] + t * (b[2] - a[2]))
        km = max(best[1], prev_km) if prev_km is not None else best[1]
        out.append(km)
        prev_km, out_ok = km, ok
    return out


def calendar_row(c):
    return {'days': [int(c[d]) for d in DAYS], 'start': c['start_date'], 'end': c['end_date']}


class Out:
    def __init__(self):
        self.lines, self.stations, self.st_index = [], [], {}
        self.shapes, self.shape_line = [], []
        self.tpls, self.tpl_index, self.trips = [], {}, []
        self.services, self.calendar, self.exceptions = [], {}, []
        self.headsigns, self.hs_index = [], {}

    def station(self, key, name, lon, lat, line):
        if key not in self.st_index:
            self.st_index[key] = len(self.stations)
            self.stations.append({'id': key, 'name': name, 'lon': round(lon, 5), 'lat': round(lat, 5), 'lines': []})
        s = self.stations[self.st_index[key]]
        if line not in s['lines']:
            s['lines'].append(line)
        return self.st_index[key]

    def shape(self, line, pts_lonlat_km, on_track=False):
        src = pts_lonlat_km if on_track else smooth(pts_lonlat_km)
        p = [(*xy(lon, lat), (lon, lat, km)) for lon, lat, km in src]
        s = simplify(p, 1.2 if on_track else 2.5)
        self.shapes.append({'c': [[round(q[2][0], 6), round(q[2][1], 6)] for q in s],
                            'd': [round(q[2][2], 4) for q in s], 't': 1 if on_track else 0})
        self.shape_line.append(line)
        return len(self.shapes) - 1, [(q[0], q[1], q[2][2]) for q in s]

    def service(self, sid):
        if sid not in self.services:
            self.services.append(sid)
        return self.services.index(sid)

    def headsign(self, h):
        if h not in self.hs_index:
            self.hs_index[h] = len(self.headsigns)
            self.headsigns.append(h)
        return self.hs_index[h]

    def template(self, stops, rel, km, shape):
        key = (tuple(stops), tuple(rel), shape)
        if key not in self.tpl_index:
            self.tpl_index[key] = len(self.tpls)
            self.tpls.append([stops, rel, [round(k, 3) for k in km], shape])
        return self.tpl_index[key]


def mindicator():
    """Rows of the m-indicator.online scrape, or [] when the file is absent."""
    if not os.path.exists(MI_CSV):
        return []
    with open(MI_CSV, newline='', encoding='utf-8') as f:
        return list(csv.DictReader(f))


def mi_code_fn():
    """Map an m-Indicator (line, code, name) to the station code used here: by code, else by station name."""
    stops = rd(RAW, 'stops.txt')
    codes = {s['stop_id'] for s in stops}
    norm = lambda n: ''.join(ch for ch in n.lower() if ch.isalpha())
    by_name = {norm(s['stop_name']): s['stop_id'] for s in stops}

    def f(line, code, name):
        if line == 'western' and code == 'DR':
            return 'DDR'                                    # m-Indicator codes both Dadars DR
        if code in codes:
            return code
        return by_name.get(norm(name), MI_ALIAS.get(code, code))
    return f


def mi_platforms(rows):
    """(train number, station code) -> most common platform; set of 15-car train numbers."""
    votes = collections.defaultdict(collections.Counter)
    car15 = set()
    for r in rows:
        if r['mode'] != 'suburban':
            continue
        if r['platform']:
            votes[(r['train_number'], MI_CODE(r['line'], r['station_code'], r['station_name']))][r['platform']] += 1
        if '15 CAR' in r['note'].upper():
            car15.add(r['train_number'])
    return {k: v.most_common(1)[0][0] for k, v in votes.items()}, car15


def suburban(o):
    stops = {s['stop_id']: s for s in rd(RAW, 'stops.txt')}
    trips = rd(RAW, 'trips.txt')
    for l in RAIL_LINES:
        o.lines.append({k: l[k] for k in ('id', 'name', 'color', 'source')} | {'mode': 'rail', 'running': True})

    raw_shapes = collections.defaultdict(list)
    for r in rd(RAW, 'shapes.txt'):
        raw_shapes[r['shape_id']].append((int(r['shape_pt_sequence']), float(r['shape_pt_lon']),
                                          float(r['shape_pt_lat']), float(r['shape_dist_traveled'])))
    shape_line = {t['shape_id']: ROUTE_LINE[t['route_id']] for t in trips}
    shape_idx, shape_xy, disp_xy = {}, {}, {}
    graph = RailGraph()
    routed_n = 0
    for sid in sorted(raw_shapes):
        pts = [(lon, lat, km) for _, lon, lat, km in sorted(raw_shapes[sid])]
        shape_xy[sid] = [(*xy(lon, lat), km) for lon, lat, km in pts]      # source geometry, for fast/slow
        routed = graph.route(pts)
        routed_n += routed is not None
        shape_idx[sid], disp_xy[sid] = o.shape(shape_line.get(sid), routed or pts, on_track=routed is not None)
    print(f'suburban: {routed_n}/{len(raw_shapes)} shapes put on real OSM tracks')

    st = collections.defaultdict(list)
    for r in rd(RAW, 'stop_times.txt'):
        st[r['trip_id']].append((int(r['stop_sequence']), r['stop_id'], secs(r['departure_time']),
                                 float(r['shape_dist_traveled'] or 0)))

    # Source-feed bug (msr-20261128.6): Harbour CSMT/Panvel-Goregaon trains printed in the WR sheet come out as
    # extra WR_WESTERN trips with wrong stations. Drop any WR trip whose number is also a Harbour trip.
    hb_numbers = {t['trip_short_name'] for t in trips if ROUTE_LINE[t['route_id']] == 'HB'}
    dupes = {t['trip_id'] for t in trips if ROUTE_LINE[t['route_id']] == 'WR' and t['trip_short_name'] in hb_numbers}
    print('suburban: dropped WR copies of Harbour trains:', len(dupes))

    # fast = runs past a station of its own line without stopping
    line_stations = collections.defaultdict(set)
    for r in rd(RAW, 'line_stations.csv'):
        line_stations[r['line']].add(r['station_code'])
    wiki = {l['id']: l['wiki'] for l in RAIL_LINES}
    near = {}

    def on_shape(sid, line):
        if (sid, line) not in near:
            found = []
            for code in line_stations[wiki[line]]:
                if code in stops:
                    d, km = project_km(shape_xy[sid], float(stops[code]['stop_lon']), float(stops[code]['stop_lat']))
                    if d < 250:
                        found.append((code, km))
            near[(sid, line)] = found
        return near[(sid, line)]

    for c in rd(RAW, 'calendar.txt'):
        o.calendar[c['service_id']] = calendar_row(c)
    o.exceptions += [[e['service_id'], e['date'], int(e['exception_type'])] for e in rd(RAW, 'calendar_dates.txt')]

    fast_n = collections.Counter()
    for t in trips:
        rows = sorted(st[t['trip_id']])
        if t['trip_id'] in dupes or len(rows) < 2:
            continue
        line = ROUTE_LINE[t['route_id']]
        codes = [r[1] for r in rows]
        k0, k1 = rows[0][3], rows[-1][3]
        fast = 1 if any(k0 + 0.3 < k < k1 - 0.3 and c not in codes for c, k in on_shape(t['shape_id'], line)) else 0
        fast_n[(line, fast)] += 1
        sidx = [o.station(c, stops[c]['stop_name'], float(stops[c]['stop_lon']), float(stops[c]['stop_lat']), line)
                for c in codes]
        start = rows[0][2]
        kms = project_stops(disp_xy[t['shape_id']], [(float(stops[c]['stop_lon']), float(stops[c]['stop_lat'])) for c in codes],
                            [r[3] for r in rows])
        tpl = o.template(sidx, [r[2] - start for r in rows], kms, shape_idx[t['shape_id']])
        ac = 2 if t['route_id'] in AC_ROUTES else 0
        num = t['trip_short_name']
        car15 = 4 if num in MI_15 else 0
        pf = ','.join(MI_PF.get((num, c), '') for c in codes)
        o.trips.append([line, o.service(t['service_id']), num, o.headsign(t['trip_headsign']),
                        tpl, start, fast | ac | car15, pf if pf.strip(',') else ''])
    with_pf = sum(1 for t in o.trips if t[7])
    print('suburban: trips', len(o.trips), 'fast/slow', dict(sorted(fast_n.items())), 'with platforms', with_pf)


def metro(o):
    routes = {r['route_id']: r for r in rd(METRO_RAW, 'routes.txt')}
    stops = {s['stop_id']: s for s in rd(METRO_RAW, 'stops.txt')}
    trips = rd(METRO_RAW, 'trips.txt')
    freqs = collections.defaultdict(list)
    for f in rd(METRO_RAW, 'frequencies.txt'):
        freqs[f['trip_id']].append((secs(f['start_time']), secs(f['end_time']), int(f['headway_secs'])))
    st = collections.defaultdict(list)
    for r in rd(METRO_RAW, 'stop_times.txt'):
        st[r['trip_id']].append((int(r['stop_sequence']), r['stop_id'], secs(r['departure_time'])))
    for c in rd(METRO_RAW, 'calendar.txt'):
        o.calendar['M_' + c['service_id']] = calendar_row(c)
    running = collections.Counter(t['route_id'] for t in trips if t['service_id'] != 'NONE')
    approx = {t['route_id'] for t in trips if t['trip_id'] in freqs}
    for rid, (lid, name) in METRO_LINES.items():
        line = {'id': lid, 'name': name, 'color': '#' + routes[rid]['route_color'], 'mode': 'metro',
                'running': bool(running[rid]), 'approx': rid in approx}
        if running[rid]:
            line['source'] = ('Operator headways, so train positions are approximate' if rid in approx
                              else 'Operator departure times')
        else:
            line['note'] = line['source'] = ('Suspended: services stopped in Sep 2025 for new trains and signalling; '
                                             'the metro feed lists no service days.')
        o.lines.append(line)

    raw_shapes = collections.defaultdict(list)
    for r in rd(METRO_RAW, 'shapes.txt'):
        raw_shapes[r['shape_id']].append((int(r['shape_pt_sequence']), float(r['shape_pt_lon']),
                                          float(r['shape_pt_lat'])))
    shape_line = {t['shape_id']: METRO_LINES[t['route_id']][0] for t in trips}
    shape_xy, shape_idx = {}, {}
    for sid, pts in raw_shapes.items():
        pts = sorted(pts)
        km, out = 0.0, []
        for i, (_, lon, lat) in enumerate(pts):
            if i:
                km += math.dist(xy(lon, lat), xy(pts[i - 1][1], pts[i - 1][2])) / 1000
            out.append((lon, lat, km))
        shape_idx[sid], shape_xy[sid] = o.shape(shape_line.get(sid), out)

    n = 0
    for t in trips:
        rows = sorted(st[t['trip_id']])
        if len(rows) < 2:
            continue
        lid = METRO_LINES[t['route_id']][0]
        sidx, kms = [], []
        for _, sid, _ in rows:
            s = stops[sid]
            parent = stops.get(s.get('parent_station') or '', s)
            sidx.append(o.station('m:' + parent['stop_id'], parent['stop_name'],
                                  float(parent['stop_lon']), float(parent['stop_lat']), lid))
            kms.append(project_km(shape_xy[t['shape_id']], float(s['stop_lon']), float(s['stop_lat']))[1])
        start = rows[0][2]
        tpl = o.template(sidx, [r[2] - start for r in rows], kms, shape_idx[t['shape_id']])
        svc, hs = o.service('M_' + t['service_id']), o.headsign(t['trip_headsign'])
        starts = []
        for a, b, h in freqs.get(t['trip_id'], []):
            starts += list(range(a, b, h))
        for s0 in (starts or [start]):
            o.trips.append([lid, svc, '', hs, tpl, s0, 0, ''])
            n += 1
    print('metro: trips', n, 'approx lines', sorted(METRO_LINES[r][0] for r in approx))


def vasai_line(o):
    data = json.load(gzip.open(os.path.join(RAW, 'rail_overpass.json.gz')))
    graph, coords = collections.defaultdict(list), {}
    for w in data['elements']:
        g = w.get('geometry')
        if not g:
            continue
        mult = 4 if w.get('tags', {}).get('service') else 1
        keys = []
        for p in g:
            k = (round(p['lon'], 7), round(p['lat'], 7))
            coords[k] = xy(*k)
            keys.append(k)
        for a, b in zip(keys, keys[1:]):
            d = math.dist(coords[a], coords[b]) * mult
            graph[a].append((b, d))
            graph[b].append((a, d))
    nodes = list(coords)
    sts = []
    for r in rd(RAW, 'vasai_roha_stations.csv'):
        if float(r['lat']) < 18.72:  # the OSM extract stops at 18.70 N; Pen is the last station inside it
            break
        sts.append(r)

    def nearest(lon, lat):
        px, py = xy(lon, lat)
        return min(nodes, key=lambda k: (coords[k][0] - px) ** 2 + (coords[k][1] - py) ** 2)

    def path(a, b):
        dist, prev, pq = {a: 0}, {}, [(0, a)]
        while pq:
            d, u = heapq.heappop(pq)
            if u == b:
                break
            if d > dist[u]:
                continue
            for v, w in graph[u]:
                if d + w < dist.get(v, 1e18):
                    dist[v], prev[v] = d + w, u
                    heapq.heappush(pq, (d + w, v))
        out = [b]
        while out[-1] != a:
            out.append(prev[out[-1]])
        return out[::-1]

    ends = [nearest(float(s['lon']), float(s['lat'])) for s in sts]
    line = []
    for a, b in zip(ends, ends[1:]):
        seg = path(a, b)
        line += seg if not line else seg[1:]
    km, pts = 0.0, []
    for i, k in enumerate(line):
        if i:
            km += math.dist(coords[k], coords[line[i - 1]]) / 1000
        pts.append((k[0], k[1], km))
    vd_idx, vd_xy = o.shape('VD', pts, on_track=True)
    vd_st = {}
    for s in sts:
        vd_st[s['station_code']] = (o.station(s['station_code'], s['name'], float(s['lon']), float(s['lat']), 'VD'),
                                    project_km(vd_xy, float(s['lon']), float(s['lat']))[1])
    o.lines.append(VDP | {'source': VDP['note']})
    # MEMU trips (m-Indicator 'diva' line): keep the stops on this track, Vasai Road ... Pen
    by_trip = collections.defaultdict(list)
    for r in MI_ROWS:
        if r['line'] == 'diva':
            by_trip[(r['train_id'], r['days'])].append(r)
    n = 0
    for (tid, days), rows in by_trip.items():
        rows.sort(key=lambda r: int(r['seq']))
        stops, t0 = [], None
        for r in rows:
            code = MI_ALIAS.get(r['station_code'], r['station_code'])
            if code not in vd_st:
                continue
            tm = int(r['time_min'])
            if t0 is not None and tm < t0:
                tm += 1440                                  # runs past midnight
            t0 = tm
            stops.append((code, tm * 60))
        if len(stops) < 2:
            continue
        kms = [vd_st[c][1] for c, _ in stops]
        if not (all(a <= b for a, b in zip(kms, kms[1:])) or all(a >= b for a, b in zip(kms, kms[1:]))):
            continue                                        # not a straight run along this track
        sid = 'MI_' + days
        if sid not in o.calendar:
            ds = {int(d) for d in days.split('-') if d != ''}
            o.calendar[sid] = {'days': [1 if ((i + 1) % 7) in ds else 0 for i in range(7)], 'start': '20261201', 'end': '20271231'}
        start = stops[0][1]
        tpl = o.template([vd_st[c][0] for c, _ in stops], [t - start for _, t in stops], kms, vd_idx)
        o.trips.append(['VD', o.service(sid), rows[0]['train_number'], o.headsign(rows[-1]['station_name']), tpl, start, 0, ''])
        n += 1
    print('Vasai-Diva-Panvel:', len(sts), 'stations,', n, 'MEMU trips from m-Indicator')


MI_ROWS, MI_PF, MI_15, MI_CODE = [], {}, set(), None


def main():
    global MI_ROWS, MI_PF, MI_15, MI_CODE
    os.makedirs(OUT, exist_ok=True)
    MI_ROWS = mindicator()
    MI_CODE = mi_code_fn()
    MI_PF, MI_15 = mi_platforms(MI_ROWS)
    print('m-Indicator rows', len(MI_ROWS), 'platform keys', len(MI_PF), '15-car trains', len(MI_15))
    o = Out()
    suburban(o)
    vasai_line(o)
    metro(o)
    order = [l['id'] for l in o.lines]
    for s in o.stations:
        s['lines'].sort(key=order.index)
    network = {
        'feeds': {'rail': rd(RAW, 'feed_info.txt')[0]['feed_version'],
                  'metro': rd(METRO_RAW, 'feed_info.txt')[0]['feed_version']},
        'lines': o.lines, 'stations': o.stations, 'shapes': o.shapes, 'shape_line': o.shape_line,
        'services': o.services, 'calendar': o.calendar, 'exceptions': o.exceptions, 'headsigns': o.headsigns,
    }
    o.trips.sort(key=lambda t: t[5])
    with open(os.path.join(OUT, 'network.json'), 'w') as f:
        json.dump(network, f, separators=(',', ':'))
    with open(os.path.join(OUT, 'trips.json'), 'w') as f:
        json.dump({'tpl': o.tpls, 'trips': o.trips}, f, separators=(',', ':'))
    print('templates', len(o.tpls), 'trips', len(o.trips), 'stations', len(o.stations), 'shapes', len(o.shapes))
    for n in ('network.json', 'trips.json'):
        print(n, os.path.getsize(os.path.join(OUT, n)) // 1024, 'KB')


if __name__ == '__main__':
    main()
