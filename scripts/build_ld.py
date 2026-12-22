#!/usr/bin/env python3
"""Long-distance trains from open running records (raw/ir/trains_*.json, made by fetch_ir.py) -> data/longdist.json.

Each train is put on real OSM track (the same graph build.py routes locals on) from a platform at its Mumbai terminus,
through every station of its route inside the map, onto a platform at each halt. A platform is RailRadar's where known;
otherwise platformGuess, which only decides the track drawn and never reaches the app as a number.
Running against a one-way track or the way locals use it costs 25x or more, so a train keeps to its own direction's
line. Where it still shares a track with trains the other way, both get single-line sections. A train that starts in
Mumbai stands at its platform before departure, from when the previous train on that platform left (at most 30 min).
Coaches come from RailRadar's coach order (ENG-LPR-B1-...): each code becomes a texture kind cut from the user's sheets.

app.js merges the file into the suburban timetable at load. Runs build.py first: the two share tracks and sections.
"""
import collections, glob, heapq, json, math, os, sys

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import build  # noqa: E402

ROOT = build.ROOT
SRC = os.path.join(ROOT, 'raw', 'ir')
BOX = (72.74, 18.84, 73.52, 19.78)          # the map's maxBounds area
PARK_MAX, PARK_GAP = 1800, 240              # parked at most 30 min; a platform is free 4 min after its last departure
PREMIUM = ('Rajdhani', 'Shatabdi', 'Duronto', 'Tejas', 'Jan Shatabdi')


def secs(hhmm, day):
    h, m = map(int, hhmm.split(':'))
    return (int(day or 1) - 1) * 86400 + h * 3600 + m * 60


def short(t):
    """'Rajdhani', 'Vande Bharat', 'Punjab Mail', 'Gujarat SF': a map label, not RailRadar's full name."""
    import re
    if t['type'] in ('Rajdhani Express', 'Duronto Express', 'Shatabdi Express', 'Vande Bharat Express', 'Tejas Express',
                     'Humsafar Express', 'Garib Rath Express', 'Jan Shatabdi Express', 'Amrit Bharat Express'):
        return t['type'].replace(' Express', '')
    n = re.split(r'\s*-\s*', t['name'])[-1]
    n = re.sub(r'\b(Express|Exp|Superfast)\b', '', n)
    return re.sub(r'\s+', ' ', n).strip() or t['type']


def kinds(train):
    """Texture kind per car, front first, from RailRadar's coach order and the train's type."""
    ttype, name = train['type'], train['name']
    codes = [c for c in (train.get('coachPosition') or '').split('-') if c]
    if 'Vande Bharat' in ttype:
        n = len(codes) or 8
        return ['vb'] + ['vb_mid'] * (n - 2) + ['vb']
    if not codes:
        codes = ['ENG', 'LPR'] + ['S%d' % i for i in range(1, 9)] + ['B1', 'B2', 'B3', 'A1', 'GEN', 'GEN', 'LPR']
    liv = ('rajdhani' if 'Rajdhani' in ttype else 'duronto' if 'Duronto' in ttype else 'humsafar' if 'Humsafar' in ttype
           else 'tejas' if 'Tejas' in ttype else 'shatabdi' if 'Shatabdi' in ttype else 'antyodaya' if 'Antyodaya' in name
           else 'icf' if ttype == 'Passenger' else '')
    out = []
    for c in codes:
        k = c.rstrip('0123456789')
        if k == 'ENG':
            out.append('wap5' if any(p in ttype for p in PREMIUM) else 'wap7')
        elif k in ('LPR', 'SLRD', 'SLR', 'EOG', 'VP', 'SRD', 'EV', 'DL', 'LV', 'RA'):
            out.append('lhb_eog')
        elif liv == 'icf':
            out.append('icf_sl')
        elif liv in ('rajdhani', 'duronto', 'humsafar', 'tejas', 'antyodaya'):
            out.append(liv)
        elif k in ('C', 'E', 'K', 'EC', 'D') and liv == 'shatabdi':
            out.append('shatabdi')
        elif k in ('C', 'E', 'K', 'EC'):
            out.append('shatabdi')
        elif k in ('GEN', 'GS', 'UR', 'D', 'J'):
            out.append('lhb_gs')
        elif k == 'S':
            out.append('lhb_sl')
        elif k in ('A', 'H', 'HA', 'PC', 'HB'):
            out.append('lhb_2a')
        else:                                                # B, M (3E), G (Garib Rath), anything else
            out.append('lhb_3a')
    return out


class Router:
    def __init__(self, o):
        self.g, self.plat, self.use = o.graph, o.platforms, o.use      # the locals' tracks, and which way they use them

    def edge_cost(self, e, u):
        a, b, L, mult, main, owner, lane, dv = self.g.edges[e]
        m = mult * (0.75 if lane == 'express' else 0.9 if lane == 'fast' else 1.5 if lane == 'slow' else 1.0)
        if owner in ('HB', 'TH', 'PT'):
            m *= 2.5                                        # suburban-only lines
        if dv and (dv == 1) != (u == a):
            m *= 25.0
        there, back = (sum(self.use.get(k, {}).values()) for k in ((u, b if u == a else a), (b if u == a else a, u)))
        if back:
            m *= build.HEAD_ON if back > there else build.HEAD_ON_MAJOR
        return L * m

    def near_nodes(self, x, y, r, main_only=True):
        out = []
        cx, cy = int(x // self.g.CELL), int(y // self.g.CELL)
        k = int(r // self.g.CELL) + 1
        for gx in range(cx - k, cx + k + 1):
            for gy in range(cy - k, cy + k + 1):
                for e in self.g.grid.get((gx, gy), ()):
                    ed = self.g.edges[e]
                    if main_only and not ed[4]:
                        continue
                    for n in ed[:2]:
                        if math.dist(self.g.xy[n], (x, y)) <= r:
                            out.append(n)
        return set(out)

    def platform_nodes(self, x, y, pf):
        """Track nodes along the face of the platform numbered pf near (x, y); pf None: the nearest numbered one."""
        by = collections.defaultdict(set)                   # several stations' platforms share a number: take the
        for n in self.near_nodes(x, y, 600, main_only=False):   # one nearest the station point
            d, pid = self.plat.nearest(*self.g.xy[n], self.plat.FACE)
            if pid is not None and (pf in self.plat.nums(pid) if pf else self.plat.nums(pid)):
                by[pid].add(n)
        if not by:
            return set()
        best = min(by, key=lambda pid: min(math.dist(q, (x, y)) for q in self.plat.polys[pid]['xy']))
        return by[best]

    def path(self, src, targets, came=None):
        """Cheapest track path src -> any target, never reversing at a switch (state: node and where it came from)."""
        dist, prev, pq = {(src, came): 0.0}, {}, [(0.0, src, came)]
        while pq:
            d, u, pu = heapq.heappop(pq)
            if u in targets:
                st, p = (u, pu), [u]
                while st in prev:
                    st = prev[st]
                    p.append(st[0])
                return p[::-1]
            if d > dist[(u, pu)] or d > 1e6:
                continue
            for e in self.g.adj[u]:
                ed = self.g.edges[e]
                v = ed[1] if ed[0] == u else ed[0]
                if not self.g.turn_ok(pu, u, v):
                    continue
                nd = d + self.edge_cost(e, u)
                if nd < dist.get((v, u), 1e18):
                    dist[(v, u)], prev[(v, u)] = nd, (u, pu)
                    heapq.heappush(pq, (nd, v, u))
        return None


def remember(f):
    seen = {}

    def g(*a, **k):
        key = (*(frozenset(x) if isinstance(x, set) else x for x in a), *k.items())
        if key not in seen:
            seen[key] = f(*a, **k)
        v = seen[key]
        return v.copy() if v is not None else v
    return g


def inbox(s):
    return BOX[0] < s['station']['lng'] < BOX[2] and BOX[1] < s['station']['lat'] < BOX[3]


def main():
    o = build.main()
    R = Router(o)
    files = sorted(glob.glob(os.path.join(SRC, 'trains_*.json')))
    trains = [json.load(open(f))['data'] for f in files]
    trains.sort(key=lambda d: d['train']['number'])
    for k in ('near_nodes', 'platform_nodes', 'path'):       # hundreds of trains share a few dozen legs
        setattr(R, k, remember(getattr(R, k)))
    face = lambda s: s.get('platformGuess') or s.get('platform')
    out = {'line': {'id': 'LD', 'name': 'Long distance', 'color': '#9B2C2C', 'mode': 'ld', 'running': True,
                    'source': 'Indian Railways running records, 13 to 22 December 2026'},
           'stations': [], 'shapes': [], 'tpl': [], 'trips': [], 'services': [], 'calendar': {}, 'headsigns': []}
    st_ix, svc_ix, hs_ix, shape_ix = {}, {}, {}, {}
    tracks = []                                              # [[(lon, lat, km)]] per shape
    pf_deps = collections.defaultdict(list)                 # (station, platform) -> departure seconds
    plans = []
    for tr in trains:
        t, route = tr['train'], tr['route']
        run = []
        for s in route:                                     # the part of the route inside the map, from its start
            if inbox(s):
                run.append(s)
            elif run:
                break
        if len(run) < 2:
            print('ld: skip', t['number'], 'no route inside the map'); continue
        # route over real track, waypoint by waypoint
        pts = [build.xy(s['station']['lng'], s['station']['lat']) for s in run]
        first = run[0]
        start_set = R.platform_nodes(*pts[0], face(first) or None) or R.near_nodes(*pts[0], 250)
        if not start_set:
            print('ld: skip', t['number'], 'no track at', first['station']['code']); continue
        # stand at the buffer end of the platform: the start node farthest from where the train goes next
        nxt = pts[min(3, len(pts) - 1)]
        node = max(start_set, key=lambda n: math.dist(R.g.xy[n], nxt))
        nodes, reach = [node], {0: 0}
        ok = True
        for i in range(1, len(run)):
            s = run[i]
            tgt = (R.platform_nodes(*pts[i], face(s)) if s['isHalt'] else set()) or R.near_nodes(*pts[i], 150) \
                or R.near_nodes(*pts[i], 400)
            tgt.discard(nodes[-1])
            if not tgt:
                continue
            p = R.path(nodes[-1], tgt, nodes[-2] if len(nodes) > 1 else None)
            back = 0
            while p is None and back < 8 and len(reach) > 1:
                # the last leg ended on a track that cannot go on without reversing: undo it and come here direct
                j = max(k for k in reach if k < i)
                if j == 0:
                    break
                del reach[j]
                nodes = nodes[:reach[max(reach)] + 1]
                p = R.path(nodes[-1], tgt, nodes[-2] if len(nodes) > 1 else None)
                back += 1
            if p is None and s['isHalt']:                    # its platform unreachable without reversing: any track there
                p = R.path(nodes[-1], (R.near_nodes(*pts[i], 150) or R.near_nodes(*pts[i], 400)) - {nodes[-1]},
                           nodes[-2] if len(nodes) > 1 else None)
            if p is None:
                if s['isHalt'] or i == len(run) - 1:
                    print('ld:', t['number'], 'no path to', s['station']['code']); ok = False; break
                continue                                     # a station it only passes: drop it as a guide point
            nodes += p[1:]
            reach[i] = len(nodes) - 1
        if not ok or len(nodes) < 2:
            continue
        for a, b in zip(nodes, nodes[1:]):
            R.use.setdefault((a, b), collections.Counter())['LD', 'fast'] += 1
        xyk, km = [], 0.0
        for j, n in enumerate(nodes):
            if j:
                km += math.dist(R.g.xy[n], R.g.xy[nodes[j - 1]]) / 1000
            xyk.append((*R.g.xy[n], km))
        direct = sum(math.dist(pts[i], pts[i - 1]) for i in range(1, len(pts))) / 1000
        if km > 1.35 * direct + 1.5:
            print(f'ld: skip {t["number"]}: track path {km:.1f} km vs {direct:.1f} km between stations'); continue
        # stops: the start, each halt, and the last station inside the map
        t0 = secs(first['departure'], first.get('departureDay'))
        stops = []
        for i, s in enumerate(run):
            if i not in reach or not (i == 0 or s['isHalt'] or i == len(run) - 1):
                continue
            k = xyk[reach[i]][2]
            if i == 0 and route[0] is first:                # terminus: tail at the buffers, head at the platform's far end
                L = len(kinds(t)) * 0.0236
                near = [p[2] for p in xyk if p[2] < 1.2 and R.plat.nearest(p[0], p[1], R.plat.FACE)[1] is not None]
                k = max(L, max(near, default=0.0)) - L / 2   # app.js puts the head half a rake ahead of the stop point
            elif i == 0 or s['isHalt']:
                k = min(R.plat.centre_km(xyk, k), km)
            arr = s.get('arrival') and secs(s['arrival'], s.get('arrivalDay'))
            dep = s.get('departure') and secs(s['departure'], s.get('departureDay'))
            dep = dep if dep is not None else arr
            arr = arr if arr is not None else dep
            stops.append((s, k, arr - t0, dep - t0))
        kms = [x[1] for x in stops]
        if any(b < a for a, b in zip(kms, kms[1:])):        # keep km increasing (a platform centre past the next point)
            for j in range(1, len(kms)):
                kms[j] = max(kms[j], kms[j - 1])
        plans.append((t, route, first, stops, kms, nodes, xyk, t0))
        if route[0] is first:
            pf_deps[(first['station']['code'], face(first))].append(t0 % 86400)

    for t, route, first, stops, kms, nodes, xyk, t0 in plans:
        key = tuple(nodes)                                   # trains on the same tracks share one shape
        if key not in shape_ix:
            shape_ix[key] = len(out['shapes'])
            keep = [p[2] for p in build.simplify([(x, y, j) for j, (x, y, _) in enumerate(xyk)], 0.5)]   # within 0.5 m of OSM
            out['shapes'].append({'e': build.encode([nodes[j] for j in keep]), 'k': build.encode_km([nodes[j] for j in keep], [xyk[j][2] for j in keep]), 't': 1})
            tracks.append([(*n, xyk[j][2]) for j, n in enumerate(nodes)])
        sidx = shape_ix[key]
        loc = []
        for s, *_ in stops:
            code = s['station']['code']
            if code not in st_ix:
                st_ix[code] = len(out['stations'])
                out['stations'].append({'id': 'LD_' + code, 'code': code, 'name': s['station']['name'],
                                        'lon': s['station']['lng'], 'lat': s['station']['lat']})
            loc.append(st_ix[code])
        rel = [x[3] for x in stops]
        dwell = [max(0, x[3] - x[2]) for x in stops]
        dwell[0] = 0
        rel[-1] = stops[-1][2]                               # the last point: when it gets there
        out['tpl'].append([loc, rel, [round(k, 4) for k in kms], sidx, dwell])
        days = ''.join('1' if d in t['runDays'] else '0' for d in ('mon', 'tue', 'wed', 'thu', 'fri', 'sat', 'sun'))
        sid = 'LD_' + days
        if sid not in svc_ix:
            svc_ix[sid] = len(out['services']); out['services'].append(sid)
            out['calendar'][sid] = {'days': [int(c) for c in days], 'start': '20261201', 'end': '20271231'}
        dest = t['destination']['name']
        if dest not in hs_ix:
            hs_ix[dest] = len(out['headsigns']); out['headsigns'].append(dest)
        park = 0
        if route[0] is first:                                # starts in Mumbai: stand at the platform before leaving
            mine = t0 % 86400
            before = [d for d in pf_deps[(first['station']['code'], face(first))] if d != mine]
            gap = min(((mine - d) % 86400 for d in before), default=86400)
            park = int(max(300, min(PARK_MAX, gap - PARK_GAP)))
        pf = ','.join(s.get('platform') or '' for s, *_ in stops)
        out['trips'].append(['LD', svc_ix[sid], t['number'], hs_ix[dest], len(out['tpl']) - 1, t0 % 86400, 0, pf,
                             park, ','.join(kinds(t)), short(t), t['type'], t['name'], t['origin']['name'], t.get('late'), t.get('dayOffset', 0)])
    # single-line sections and flyovers of locals and long-distance trains together
    n = len(o.shapes)
    for sh in o.shapes:
        sh.pop('x', None); sh.pop('f', None)
    every = o.tracks + [(n + i, tr) for i, tr in enumerate(tracks)], o.shapes + out['shapes']
    build.single_lines(*every)
    build.flyovers(*every)
    net = json.load(open(os.path.join(build.OUT, 'network.json')))
    net['shapes'] = o.shapes
    json.dump(net, open(os.path.join(build.OUT, 'network.json'), 'w'), separators=(',', ':'))
    path = os.path.join(build.OUT, 'longdist.json')
    json.dump(out, open(path, 'w'), separators=(',', ':'))
    cars = collections.Counter(k for tr in out['trips'] for k in tr[9].split(','))
    print(f'ld: {len(out["trips"])} of {len(trains)} trains on track, {len(out["stations"])} stations,'
          f' {os.path.getsize(path) // 1024} KB; cars {dict(cars)}')


if __name__ == '__main__':
    main()
