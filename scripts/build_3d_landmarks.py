#!/usr/bin/env python3
"""Landmarks of the 3D city (city3d/layers/landmarks.js).
  data/3d/landmarks.json      [{id, name, lon, lat, rot, h, far, clear: [[lon, lat, r]]}]  the buildings layer leaves out
                              the plain buildings whose centroid falls in a clear circle
  data/3d/landmarks/fp.json   {id: {part: [[x, z], ...]}}  the real footprints the models are built on, local metres
                              (x east, z south) from the landmark's lon, lat
    raw/city/venv/bin/python scripts/build_3d_landmarks.py"""
import gzip, json, math, os, sys
import numpy as np
import pyarrow.parquet as pq
from shapely import wkb
from shapely.geometry import Polygon, Point

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from road_graph import decode_lines

ROOT = os.path.join(os.path.dirname(os.path.abspath(__file__)), '..')
R = math.radians
WORLD = 40075016.686 * math.cos(R(19.08))
mx = lambda lon: (lon + 180) / 360
my = lambda lat: (1 - math.asinh(math.tan(R(lat))) / math.pi) / 2
def local(lon, lat, o): return [round((mx(lon) - mx(o[0])) * WORLD, 2), round((my(lat) - my(o[1])) * WORLD, 2)]
KY = 111320.0; KX = KY * math.cos(R(19.0))
def metres(a, b): return math.hypot((a[0] - b[0]) * KX, (a[1] - b[1]) * KY)

# id, name, height, seen from afar, {part: (lon, lat) inside or beside the footprint}, anchor part
L = []
def add(i, name, h, parts, far=0, **more): L.append(dict(id=i, name=name, h=h, far=far, parts=parts, **more))
add('gateway', 'Gateway of India', 28, {'main': (72.834562, 18.921963)}, 1)
add('taj', 'Taj Mahal Palace and Tower', 78, {'palace': (72.833135, 18.921879)}, 1, osm={'tower': (72.83312, 18.92247)})
add('csmt', 'Chhatrapati Shivaji Maharaj Terminus', 57, {'main': (72.836532, 18.939956), 'station': (72.835477, 18.941311)}, 1,
    osm={'shed1': (72.835094, 18.941368), 'shed2': (72.835401, 18.941569), 'shed3': (72.83582, 18.942046)})
add('bmc', 'BMC headquarters', 72, {'main': (72.834283, 18.940672)}, 1)
add('rajabai', 'Rajabai Clock Tower and University of Mumbai', 85, {'tower': (72.830036, 18.929664), 'library': (72.830189, 18.929726), 'hall': (72.830209, 18.928903)}, 1)
add('highcourt', 'Bombay High Court', 54, {'main': (72.830411, 18.931108)}, 1)
add('oldsec', 'Old Secretariat (City Civil Court)', 30, {'main': (72.830305, 18.927617), 'back': (72.830488, 18.92762)})
add('pwd', 'Public Works Department', 26, {'main': (72.830626, 18.932167)})
add('cto', 'Central Telegraph Office', 22, {'main': (72.830614, 18.933016)})
add('museum', 'CSMVS museum', 42, {'main': (72.832663, 18.926889)}, 1)
add('gpo', 'General Post Office', 55, {'main': (72.837222, 18.938923)}, 1)
add('townhall', 'Asiatic Society Town Hall', 22, {'main': (72.836129, 18.931831)})
add('flora', 'Flora Fountain', 11, {}, at=(72.83164, 18.93246))
add('churchgate', 'Western Railway headquarters', 45, {'main': (72.828395, 18.933573)}, 1)
add('eros', 'Eros Cinema', 34, {'main': (72.82788, 18.932001)})
add('regal', 'Regal Cinema', 18, {'main': (72.832509, 18.924594)})
add('airindia', 'Air India building', 106, {'main': (72.822106, 18.928789)}, 1)
add('express', 'Express Towers', 106, {'main': (72.82214, 18.928103)}, 1)
add('oberoi', 'The Oberoi and Trident', 117, {'oberoi': (72.820583, 18.926993), 'trident': (72.82108, 18.927628)}, 1)
add('ncpa', 'National Centre for the Performing Arts', 24, {'bhabha': (72.819917, 18.925039), 'tata': (72.819192, 18.925373)})
add('wtc', 'World Trade Centre, Cuffe Parade', 150, {'main': (72.81735, 18.914442)}, 1)
add('hajiali', 'Haji Ali Dargah', 27, {'compound': (72.808899, 18.982752), 'a': (72.808802, 18.982777), 'b': (72.808988, 18.982814), 'c': (72.808996, 18.982987)}, 1)
add('mahalaxmi', 'Mahalaxmi Temple', 24, {'main': (72.806039, 18.977373)})
add('antilia', 'Antilia', 172, {'main': (72.809599, 18.96808)}, 1)
add('siddhivinayak', 'Siddhivinayak Temple', 42, {'main': (72.830403, 19.016882)})
add('worldone', 'World One, Lodha Park towers', 285, {'one': (72.826459, 19.002313), 'view': (72.826621, 19.003258), 'crest': (72.82749, 19.00241), 'trump': (72.82857, 19.00514)}, 1)
add('palais', 'Palais Royale', 300, {'main': (72.82039, 18.999215)}, 1)
add('mountmary', 'Mount Mary Basilica', 40, {'main': (72.822645, 19.046575)}, 1)
add('bandrafort', 'Bandra Fort', 10, {'main': (72.818441, 19.041884)})
add('worlifort', 'Worli Fort', 11, {'main': (72.816839, 19.023741)})
add('wankhede', 'Wankhede Stadium', 58, {'main': (72.825777, 18.938907)}, 1)
add('brabourne', 'Brabourne Stadium', 30, {'north': (72.824562, 18.932733), 'east': (72.825578, 18.931922), 'south': (72.824582, 18.931424)}, 1)
add('dypatil', 'DY Patil Stadium', 52, {'main': (73.026766, 19.042261)}, 1)
add('pagoda', 'Global Vipassana Pagoda', 96, {'main': (72.805951, 19.228193), 's1': (72.806218, 19.228831), 's2': (72.80562, 19.227493)}, 1)
add('iskcon', 'ISKCON Temple, Juhu', 36, {'main': (72.82679, 19.113053)})
add('t2', 'Airport Terminal 2', 42, {'main': (72.874347, 19.097777)}, 1)
add('nmia', 'Navi Mumbai International Airport terminal', 40, {'main': (73.053524, 18.988471)}, 1)
add('bkc_jio', 'Jio World Centre', 30, {'hall': (72.867498, 19.063586), 'nmacc': (72.867115, 19.06517)}, 1)
add('bkc_bdb', 'Bharat Diamond Bourse', 40, {'main': (72.864455, 19.065092)}, 1)
add('bkc_nse', 'National Stock Exchange', 42, {'main': (72.859878, 19.060286)}, 1)
add('vashi', 'Vashi station and IT park', 44, {'main': (72.998792, 19.063278)}, 1)
add('planetarium', 'Nehru Planetarium', 24, {'main': (72.814776, 18.990091)})

# Chaitya Bhoomi, Bandra station, the racecourse stands, Powai and Elephanta (city3d/layers/landmarks.west.js)
add('chaitya', 'Chaitya Bhoomi', 18, {'main': (72.833937, 19.025065)})
add('bandrastn', 'Bandra station', 22, {'main': (72.840158, 19.055026)}, 1)
add('racestands', 'Mahalaxmi Racecourse grandstands', 18, {'main': (72.819122, 18.981467), 'east': (72.821256, 18.981607)}, 1)
add('powai', 'Hiranandani Gardens, Powai', 118, {'torino': (72.910704, 19.113288), 'avalon': (72.909828, 19.113465), 'verona': (72.90945, 19.11403),
    'heights': (72.909803, 19.115118), 'classic': (72.910268, 19.115415), 'gate': (72.909445, 19.114911)}, 1)
add('elejetty', 'Elephanta jetty and the stepped path', 8, {}, 1, at=(72.930374, 18.966714))
add('elecave', 'Elephanta Caves, main cave', 16, {}, at=(72.931316, 18.963479))

# metres above the sea, as city3d/geo.js groundHeight reads data/3d/height.bin
G = json.load(open(f'{ROOT}/data/3d/height.json'))
_b = np.frombuffer(gzip.decompress(open(f'{ROOT}/data/3d/height.bin', 'rb').read()), np.uint8).astype(np.uint16)
H = (np.cumsum((_b[:_b.size // 2] | _b[_b.size // 2:] << 8).reshape(G['ny'], G['nx']), axis=1, dtype=np.int64) & 65535) / 10
def ground(lon, lat):
    u, v = (mx(lon) * 2 ** 14 - G['x0']) * G['step'], (my(lat) * 2 ** 14 - G['y0']) * G['step']
    i, j = math.floor(u), math.floor(v); f, g = u - i, v - j
    at = lambda i, j: float(H[min(G['ny'] - 1, max(0, j)), min(G['nx'] - 1, max(0, i))])
    a, d = at(i, j), at(i + 1, j + 1)
    return a + (at(i + 1, j) - a) * f + (d - at(i + 1, j)) * g if f > g else a + (at(i, j + 1) - a) * g + (d - at(i, j + 1)) * f

def elephanta_lines():                                   # the pier and footpaths of OpenStreetMap, from the z14 road tile
    x, y = int(mx(72.931) * 2 ** 14), int(my(18.968) * 2 ** 14)
    for tags, ext, lines in decode_lines(open(f'{ROOT}/raw/roads/14_{x}_{y}.pbf', 'rb').read()):
        if tags.get('class') not in ('path', 'pier'): continue
        for l in lines:
            yield tags, [((x + a / ext) / 2 ** 14 * 360 - 180, math.degrees(math.atan(math.sinh(math.pi * (1 - 2 * (y + b / ext) / 2 ** 14))))) for a, b in l]
def path_from(start, sub=None):                          # the line that begins (or ends) at start
    for tags, l in elephanta_lines():
        if sub and tags.get('subclass') != sub: continue
        if metres(l[0], start) < 4: return l
        if metres(l[-1], start) < 4: return l[::-1]
    raise SystemExit(f'no path at {start}')
def with_height(l, o, step):                             # points every `step` metres as [x, z, ground above the origin's]
    y0, out = ground(*o), []
    for a, b in zip(l, l[1:]):
        n = max(1, round(metres(a, b) / step))
        for k in range(n + (b == l[-1])):
            p = (a[0] + (b[0] - a[0]) * k / n, a[1] + (b[1] - a[1]) * k / n)
            out.append(local(*p, o) + [round(ground(*p) - y0, 2)])
    return out

def poly(g): return max(g.geoms, key=lambda a: a.area) if hasattr(g, 'geoms') else g
def ring(p, o):
    p = p.simplify(0.000004)                                       # ~40 cm
    pts = [local(x, y, o) for x, y in p.exterior.coords[:-1]]
    return pts

def main():
    T = pq.read_table(f'{ROOT}/raw/city/building.parquet', filters=[('x0', '>', 72.75), ('x0', '<', 73.1), ('y0', '>', 18.85), ('y0', '<', 19.35)],
                      columns=['id', 'geometry', 'x0', 'x1', 'y0', 'y1'])
    X0, X1, Y0, Y1 = (T[k].to_numpy() for k in ('x0', 'x1', 'y0', 'y1'))
    ids = T['id'].to_pylist(); geo = T['geometry']
    parts = pq.read_table(f'{ROOT}/raw/city/building_part.parquet').to_pylist()
    osm = []
    for f in ('gate', 'csmt'):
        d = json.load(open(f'{ROOT}/raw/city/osm/{f}.json')); N = {e['id']: (e['lon'], e['lat']) for e in d['elements'] if e['type'] == 'node'}
        for e in d['elements']:
            if e['type'] == 'way' and 'building:part' in e.get('tags', {}): osm.append(Polygon([N[n] for n in e['nodes']]))
    cache = {}
    def G(i):
        if i not in cache: cache[i] = poly(wkb.loads(geo[int(i)].as_py()))
        return cache[i]
    def near(lon, lat, m):
        d = m / KY
        return np.nonzero((X1 > lon - d) & (X0 < lon + d) & (Y1 > lat - d) & (Y0 < lat + d))[0]
    def pick(lon, lat):
        pt = Point(lon, lat); idx = near(lon, lat, 40)
        hit = [i for i in idx if G(i).contains(pt)]
        if hit: return min(hit, key=lambda i: G(i).area)
        i = min(idx, key=lambda i: metres((G(i).centroid.x, G(i).centroid.y), (lon, lat)))
        assert metres((G(i).centroid.x, G(i).centroid.y), (lon, lat)) < 30, (lon, lat)
        return i
    out, fps = [], {}
    for l in L:
        chosen = {k: pick(*p) for k, p in l['parts'].items()}
        if chosen:
            main_ = G(chosen[next(iter(chosen))]); o = (round(main_.centroid.x, 6), round(main_.centroid.y, 6))
        else: o = l['at']
        fp = {k: ring(G(i), o) for k, i in chosen.items()}
        for k, p in l.get('osm', {}).items():
            q = min(osm, key=lambda g: metres((g.centroid.x, g.centroid.y), p)); fp[k] = ring(q, o)
        if l['id'] == 'taj':                                       # the palace stands clear of the tower wing
            tw = min(osm, key=lambda g: metres((g.centroid.x, g.centroid.y), l['osm']['tower']))
            fp['palace'] = ring(poly(G(chosen['palace']).difference(tw.buffer(0.000004))), o)
        if l['id'] == 'hajiali':                                   # the causeway, as OpenStreetMap draws it
            d = json.load(open(f'{ROOT}/raw/city/osm/haji.json')); N = {e['id']: (e['lon'], e['lat']) for e in d['elements'] if e['type'] == 'node'}
            w = next(e for e in d['elements'] if e['type'] == 'way' and e.get('tags', {}).get('name') == 'Haji Ali Causeway')
            fp['way'] = [local(*N[n], o) for n in w['nodes']]
        if l['id'] == 'chaitya':                                   # the compound gate OpenStreetMap marks, where the path comes in
            fp['gate'] = [local(72.833924, 19.025336, o)]
        if l['id'] == 'powai':                                     # each tower stands on its own ground
            fp['lift'] = {k: round(ground(G(i).centroid.x, G(i).centroid.y) - ground(*o), 2) for k, i in chosen.items()}
        if l['id'] == 'elejetty':                                  # jetty head, the walk ashore, and the stairs up to the caves
            fp['head'] = [local(*p, o) for p in path_from((72.93098, 18.972436), None)]
            fp['walk'] = with_height(path_from((72.930958, 18.972406), 'footway'), o, 8)
            fp['stairs'] = with_height(path_from((72.930374, 18.966714), 'steps'), o, 4)
        if l['id'] == 'elecave':                                   # ground round the cave front: rows north (+) to south
            y0 = ground(*o); dx, dz = 1 / KX, 1 / KY
            fp['ground'] = [[round(ground(o[0] + x * dx, o[1] - z * dz) - y0, 2) for x in range(-24, 25, 6)] for z in range(-18, 31, 6)]
        # what the buildings layer must leave out: each replaced building, and the small ones standing inside its outline
        gone = set(int(i) for i in chosen.values())
        for i in list(chosen.values()):
            g = G(i)
            for j in near(g.centroid.x, g.centroid.y, 400):
                if G(j).area < g.area and g.contains(G(j).centroid): gone.add(int(j))
        if l['id'] == 'flora': gone = set()
        cents = [G(i).centroid for i in gone] + [wkb.loads(p['geometry']).centroid for p in parts if p['building_id'] in {ids[i] for i in gone}]
        shapes = [G(i) for i in gone]
        clear = []
        for n, c in enumerate(cents):
            own = shapes[n] if n < len(shapes) else None
            want = 4.0
            if own is not None:
                co = list(own.exterior.coords)[:-1]; vm = (sum(a for a, b in co) / len(co), sum(b for a, b in co) / len(co))
                want = max(4.0, metres(vm, (c.x, c.y)) + 2)
            others = [metres((G(j).centroid.x, G(j).centroid.y), (c.x, c.y)) for j in near(c.x, c.y, want + 40) if int(j) not in gone]
            r = min([want] + [d - 0.5 for d in others])
            clear.append([round(c.x, 6), round(c.y, 6), round(max(1.0, r), 1)])
        out.append(dict(id=l['id'], name=l['name'], lon=o[0], lat=o[1], rot=0, h=l['h'], far=l['far'], clear=clear))
        fps[l['id']] = fp
        print(f"{l['id']:14} {o}  " + ', '.join(f'{k}:{len(v)}' for k, v in fp.items()) + f'  clear {len(clear)}')
    for l in out:                                                  # no trees in these: metres east and south of the landmark, radius
        if l['id'] == 'elejetty': l['open'] = [[p[0], p[1], 6] for p in fps['elejetty']['stairs'][::2]]
        if l['id'] == 'elecave': l['open'] = [[0, 2, 17], [0, -16, 17], [0, -34, 13]]
    json.dump(out, open(f'{ROOT}/data/3d/landmarks.json', 'w'), separators=(',', ':'))
    json.dump(fps, open(f'{ROOT}/data/3d/landmarks/fp.json', 'w'), separators=(',', ':'))

main()
