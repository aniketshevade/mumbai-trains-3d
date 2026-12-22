#!/usr/bin/env python3
"""Bake the two airports (BOM, NMI) from OpenStreetMap into data/airports.json.

OpenFreeMap's tiles carry only runways, taxiways and aprons, and miss most of Navi Mumbai's newer airport. OSM itself
maps every taxiway with its letter, the stands, gates, jet bridges, terminals and buildings, so this script fetches them
once from Overpass (raw/airports/<id>.json, git-ignored) and keeps what lies inside each aerodrome boundary.

Feature property k is the kind: aerodrome, grass, water, apron, runway, taxiway, taxiway_area, stopway, terminal,
hangar, building, jet_bridge, gate, stand, tower, windsock, service_road (airside roads: near the taxiways and not
public, never across a runway; from the OSM map API, raw/airports/<id>_roads.json). Polygons carry h (height, m); lines carry w (width, m);
labels carry ref or name. Coordinates rounded to 5 decimals (about 1 m).

    python3 scripts/build_airports.py            (uses raw/airports/*.json when present)
    python3 scripts/build_airports.py --fetch    (download again)
"""
import json, math, os, sys, time, urllib.parse, urllib.request
import xml.etree.ElementTree as ET

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
RAW = os.path.join(ROOT, 'raw', 'airports')
OUT = os.path.join(ROOT, 'data', 'airports.json')
BBOX = {'BOM': (19.07, 72.84, 19.112, 72.892), 'NMI': (18.955, 73.03, 19.015, 73.105)}
MIRRORS = ('https://overpass-api.de/api/interpreter', 'https://maps.mail.ru/osm/tools/overpass/api/interpreter')
UA = {'User-Agent': 'mumbai-trains-live-build/1.0'}
DEFAULT_H = {'terminal': 24, 'hangar': 18, 'tower': 42, 'building': 7}
# Ground height the map levels each aerodrome to (property e): OSM ele, else this. NMI: median of the Terrarium z13
# samples inside its boundary (3 m); the elevation survey predates the airport, so its p90 (23 m) is the old hill.
ELE_FALLBACK = {'NMI': 3.0}


def fetch(a):
    s, w, n, e = BBOX[a]
    b = f'{s},{w},{n},{e}'
    q = (f'[out:json][timeout:150];(way["aeroway"]({b});node["aeroway"~"^(gate|parking_position|windsock)$"]({b});'
         f'relation["aeroway"]({b});way["building"]({b});relation["building"]({b});way["man_made"="tower"]({b});'
         f'way["landuse"~"^(grass|meadow)$"]({b});way["natural"~"^(water|wetland|scrub|grassland)$"]({b}););out geom;')
    for attempt in range(4):
        for ep in MIRRORS:
            try:
                req = urllib.request.Request(ep, data=urllib.parse.urlencode({'data': q}).encode(), headers=UA)
                raw = urllib.request.urlopen(req, timeout=200).read()
                if raw[:1] == b'{':
                    os.makedirs(RAW, exist_ok=True)
                    open(os.path.join(RAW, a + '.json'), 'wb').write(raw)
                    return
            except Exception as ex:
                print(f'  {a}: {ep}: {ex}')
        time.sleep(20)
    sys.exit(f'{a}: Overpass unavailable')


def fetch_roads(a):
    """Service roads from the OSM map API in small tiles (Overpass often refuses): {way id: [access, coordinates]}."""
    s, w, n, e = BBOX[a]
    nx, ny = math.ceil((e - w) / 0.0158), math.ceil((n - s) / 0.0110)
    nodes, ways = {}, {}
    for i in range(nx):
        for j in range(ny):
            box = ','.join(f'{v:.5f}' for v in (w + (e - w) * i / nx, s + (n - s) * j / ny, w + (e - w) * (i + 1) / nx, s + (n - s) * (j + 1) / ny))
            req = urllib.request.Request(f'https://api.openstreetmap.org/api/0.6/map?bbox={box}', headers=UA)
            read_osm(urllib.request.urlopen(req, timeout=60), nodes, ways)
    save_roads(a, nodes, ways)


def read_osm(f, nodes, ways):
    root = ET.parse(f).getroot()
    for n in root.iter('node'):
        nodes[n.get('id')] = [round(float(n.get('lon')), 5), round(float(n.get('lat')), 5)]
    for w in root.iter('way'):
        t = {x.get('k'): x.get('v') for x in w.iter('tag')}
        if t.get('highway') == 'service' and t.get('service') is None and not t.get('tunnel') and not t.get('bridge'):
            ways[w.get('id')] = [t.get('access') or '', [x.get('ref') for x in w.iter('nd')]]


def save_roads(a, nodes, ways):
    out = {i: [acc, [nodes[r] for r in refs if r in nodes]] for i, (acc, refs) in sorted(ways.items())}
    json.dump(out, open(os.path.join(RAW, a + '_roads.json'), 'w'), separators=(',', ':'))


def seg_dist(p, a, b):
    ux, uy, px, py = (b[0] - a[0]) * KX, (b[1] - a[1]) * KY, (p[0] - a[0]) * KX, (p[1] - a[1]) * KY
    k = max(0.0, min(1.0, (px * ux + py * uy) / ((ux * ux + uy * uy) or 1)))
    return math.hypot(px - k * ux, py - k * uy)


def airside_roads(a, lines, runways, within):
    """Roads closed to the public whose points lie mostly within 90 m of a taxiway or stand, cut 60 m short of runways."""
    taxi = [p for l in lines for p in l]
    out = []
    for acc, line in json.load(open(os.path.join(RAW, a + '_roads.json'))).values():
        if acc not in ('no', 'private') or len(line) < 2 or not within(line[len(line) // 2]):
            continue
        near = [min(math.hypot((p[0] - q[0]) * KX, (p[1] - q[1]) * KY) for q in taxi) < 90 for p in line]
        if sum(near) < len(near) / 2:
            continue
        cur = []
        for p in line + [None]:
            if p and min(seg_dist(p, u, v) for r in runways for u, v in zip(r, r[1:])) > 60:
                cur.append(p)
                continue
            if len(cur) > 1:
                out.append(cur)
            cur = []
    return out


def ring(geom):
    return [[round(p['lon'], 5), round(p['lat'], 5)] for p in geom]


def closed(r):
    return len(r) >= 4 and r[0] == r[-1]


def inside(pt, poly):
    x, y, c = pt[0], pt[1], False
    for r in poly:
        for (x1, y1), (x2, y2) in zip(r, r[1:]):
            if (y1 > y) != (y2 > y) and x < (x2 - x1) * (y - y1) / (y2 - y1) + x1:
                c = not c
    return c


def centroid(r):
    return [sum(p[0] for p in r) / len(r), sum(p[1] for p in r) / len(r)]


def num(v):
    try:
        return float(str(v).split()[0].replace(',', '.').rstrip('m'))
    except (TypeError, ValueError):
        return None


def height(t, kind):
    # The base map draws the same OSM buildings at height, else levels x 3.66, else 5 m, and MapLibre 4.7 cannot hide
    # polygons inside an area ('within' takes points and lines only). So ours stand 1 m taller on a footprint grown by
    # GROW_M (grow()), and the base building sits hidden inside it.
    h = num(t.get('height')) or (num(t.get('building:levels')) or 0) * 3.66 or DEFAULT_H.get(kind, 7)
    return round(max(3.0, min(h, 80.0)) + 1, 1)


GROW_M = 1.0
KX, KY = 105270.0, 110540.0          # metres per degree at 19° N


def grow(r, d=GROW_M):
    """Offset a closed ring outward by d metres (mitred, mitre capped at 3 d)."""
    pts = r[:-1]
    n = len(pts)
    area = sum(pts[i][0] * pts[(i + 1) % n][1] - pts[(i + 1) % n][0] * pts[i][1] for i in range(n))
    sgn = 1 if area > 0 else -1                       # counter-clockwise: outward normal of (dx, dy) is (dy, -dx)
    def normal(a, b):
        dx, dy = (b[0] - a[0]) * KX, (b[1] - a[1]) * KY
        L = (dx * dx + dy * dy) ** 0.5 or 1
        return sgn * dy / L, -sgn * dx / L
    out = []
    for i in range(n):
        n1, n2 = normal(pts[i - 1], pts[i]), normal(pts[i], pts[(i + 1) % n])
        mx, my = n1[0] + n2[0], n1[1] + n2[1]
        dot = n1[0] * n2[0] + n1[1] * n2[1]
        k = min(d / max(0.11, (1 + dot) / 2) ** 0.5, 3 * d) / max(1e-9, (mx * mx + my * my) ** 0.5)
        out.append([round(pts[i][0] + mx * k / KX, 6), round(pts[i][1] + my * k / KY, 6)])
    return out + [out[0]]


def polygons(e):
    """Outer rings of a way or a multipolygon relation (inner rings kept as holes when they close)."""
    if e['type'] == 'way':
        r = ring(e.get('geometry', []))
        return [[r]] if closed(r) else []
    parts = {'outer': [], 'inner': []}
    for m in e.get('members', []):
        if m.get('type') == 'way' and m.get('geometry'):
            parts['inner' if m.get('role') == 'inner' else 'outer'].append(ring(m['geometry']))
    outs, inns = join(parts['outer']), join(parts['inner'])
    return [[o] + [i for i in inns if inside(i[0], [o])] for o in outs]


def join(ways):
    """Chain open member ways end to end into closed rings (multipolygons are often split across many ways)."""
    rings, open_ = [w for w in ways if closed(w)], [list(w) for w in ways if not closed(w)]
    while open_:
        cur = open_.pop()
        grew = True
        while grew and not closed(cur):
            grew = False
            for i, w in enumerate(open_):
                if w[0] == cur[-1]: cur += w[1:]
                elif w[-1] == cur[-1]: cur += w[::-1][1:]
                elif w[-1] == cur[0]: cur = w[:-1] + cur
                elif w[0] == cur[0]: cur = w[::-1][:-1] + cur
                else: continue
                open_.pop(i); grew = True; break
        if closed(cur):
            rings.append(cur)
    return rings


def main():
    feats = []
    for a in BBOX:
        path = os.path.join(RAW, a + '.json')
        if '--fetch' in sys.argv or not os.path.exists(path):
            print(f'{a}: fetching from Overpass'); fetch(a)
        els = json.load(open(path))['elements']
        ad = next(e for e in els if e.get('tags', {}).get('aeroway') == 'aerodrome')
        bound = [p for p in polygons(ad)]
        within = lambda pt: any(inside(pt, poly) for poly in bound)
        ele = num(ad['tags'].get('ele')) or ELE_FALLBACK.get(a, 0.0)
        for poly in bound:
            feats.append({'type': 'Feature', 'properties': {'k': 'aerodrome', 'a': a, 'e': ele}, 'geometry': {'type': 'Polygon', 'coordinates': poly}})
        counts = {}
        def add(kind, geom, **props):
            counts[kind] = counts.get(kind, 0) + 1
            feats.append({'type': 'Feature', 'properties': {'k': kind, 'a': a, **{k: v for k, v in props.items() if v not in (None, '')}}, 'geometry': geom})
        for e in els:
            t = e.get('tags', {})
            av = t.get('aeroway')
            if e['type'] == 'node':
                pt = [round(e['lon'], 5), round(e['lat'], 5)]
                if not within(pt):
                    continue
                if av == 'gate':
                    add('gate', {'type': 'Point', 'coordinates': pt}, ref=t.get('ref'))
                elif av == 'parking_position':
                    add('stand', {'type': 'Point', 'coordinates': pt}, ref=t.get('ref'))
                elif av == 'windsock':
                    add('windsock', {'type': 'Point', 'coordinates': pt})
                continue
            if e is ad:
                continue
            if e['type'] == 'way':
                line = ring(e.get('geometry', []))
                if len(line) < 2 or not within(centroid(line)):
                    continue
                area = closed(line) and t.get('area') != 'no'
                if av in ('runway', 'taxiway', 'stopway') and not (closed(line) and t.get('area') == 'yes'):
                    w = num(t.get('width')) or (45 if av != 'taxiway' else None)     # runways: ICAO code E minimum
                    add(av, {'type': 'LineString', 'coordinates': line}, ref=t.get('ref'), w=w)
                    continue
                if av == 'parking_position' and not area:
                    add('stand', {'type': 'LineString', 'coordinates': line}, ref=t.get('ref'))
                    continue
                if av == 'jet_bridge' and not area:
                    add('jet_bridge', {'type': 'LineString', 'coordinates': line})
                    continue
            # areas (ways and multipolygon relations)
            for poly in polygons(e):
                if not within(centroid(poly[0])):
                    continue
                g = {'type': 'Polygon', 'coordinates': poly}
                big = {'type': 'Polygon', 'coordinates': [grow(poly[0])] + poly[1:]}     # extruded: covers the base copy
                if av in ('runway', 'stopway'):
                    add(av + '_area', g)
                elif av == 'taxiway':
                    add('taxiway_area', g)
                elif av == 'apron':
                    add('apron', g, name=t.get('name'))
                elif av == 'jet_bridge':
                    add('jet_bridge_area', g, h=5)
                elif av == 'helipad':
                    add('apron', g)
                elif av in ('terminal', 'hangar') or t.get('building') in ('terminal', 'hangar', 'airport_terminal'):
                    kind = 'hangar' if (av == 'hangar' or t.get('building') == 'hangar') else 'terminal'
                    add(kind, big, h=height(t, kind), name=t.get('name'))
                elif av in ('tower', 'control_tower') or t.get('tower:type') == 'aircraft_control':
                    add('tower', big, h=height(t, 'tower'), name='Tower')
                elif 'building' in t:
                    add('building', big, h=height(t, 'building'), name=t.get('name'))
                elif t.get('landuse') in ('grass', 'meadow') or t.get('natural') in ('grassland', 'scrub'):
                    add('grass', g)
                elif t.get('natural') in ('water', 'wetland'):
                    add('water', g)
        if '--fetch' in sys.argv or not os.path.exists(os.path.join(RAW, a + '_roads.json')):
            print(f'{a}: fetching airside roads'); fetch_roads(a)
        mine = [f for f in feats if f['properties']['a'] == a and f['geometry']['type'] == 'LineString']
        for line in airside_roads(a, [f['geometry']['coordinates'] for f in mine if f['properties']['k'] in ('taxiway', 'stand')],
                                  [f['geometry']['coordinates'] for f in mine if f['properties']['k'] == 'runway'], within):
            add('service_road', {'type': 'LineString', 'coordinates': line})
        print(f'{a}: ' + ', '.join(f'{k} {v}' for k, v in sorted(counts.items())))
    json.dump({'type': 'FeatureCollection', 'features': feats}, open(OUT, 'w'), separators=(',', ':'))
    print(f'wrote {OUT}: {len(feats)} features, {os.path.getsize(OUT) / 1e3:.0f} KB')


if __name__ == '__main__':
    main()
