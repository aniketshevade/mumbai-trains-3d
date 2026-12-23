"""Where the city's still life is: data/3d/life/spots.json for city3d/layers/life.js. Local metres (x east, z south).

boats [x, z, yaw, type 0 trawler 1 small boat 2 ship at anchor]; cranes [x, z, yaw]; crowds [x, z, kind 0 beach
1 cricket and football 2 station front]; stands [x, z] (autos and taxis wait); markets [x, z, radius].
Sources: data/sea.json, data/network.json stations, Overture land, land_use and water (raw/city)."""
import json, math, os
import numpy as np, pyarrow.parquet as pq, shapely
from PIL import Image, ImageDraw

ROOT = os.path.join(os.path.dirname(os.path.abspath(__file__)), '..')
RAW, OUT = os.path.join(ROOT, 'raw/city'), os.path.join(ROOT, 'data/3d/life')
RAD = math.pi / 180
WORLD = 40075016.686 * math.cos(19.08 * RAD)
MY = lambda lat: (1 - np.arcsinh(np.tan(np.radians(lat))) / math.pi) / 2
X = lambda lon: ((np.asarray(lon) - 72.87) / 360) * WORLD
Z = lambda lat: (MY(lat) - MY(19.08)) * WORLD
rng = np.random.default_rng(5)


def decode(s, f):
    pts, i, la, lo = [], 0, 0, 0
    while i < len(s):
        for k in (0, 1):
            r = sh = 0
            while True:
                b = ord(s[i]) - 63; i += 1; r |= (b & 31) << sh; sh += 5
                if b < 32: break
            d = ~(r >> 1) if r & 1 else r >> 1
            if k == 0: la += d
            else: lo += d
        pts.append((lo / f, la / f))
    return np.array(pts)


def polys(name, keep):
    t = pq.read_table(f'{RAW}/{name}.parquet', columns=['class', 'geometry'])
    cls = t['class'].to_pylist(); g = shapely.from_wkb(t['geometry'].to_numpy(zero_copy_only=False))
    return [(c, p) for c, q in zip(cls, g) if c in keep for p in shapely.get_parts(q) if p.geom_type == 'Polygon']


# water: the sea and creeks, about 6 m a pixel over the city
W0, E0, S0, N0, PX = 72.72, 73.08, 18.82, 19.30, 6000
w, h = PX, int(PX * (N0 - S0) / (E0 - W0) / math.cos(19.08 * RAD))
im = Image.new('1', (w, h)); d = ImageDraw.Draw(im)
px = lambda p: [((x - W0) / (E0 - W0) * w, (N0 - y) / (N0 - S0) * h) for x, y in p]
for rings in json.load(open(f'{ROOT}/data/sea.json')):
    for k, r in enumerate(rings): d.polygon(px(decode(r, 1e5)), fill=0 if k else 1)
t = pq.read_table(f'{RAW}/water.parquet', columns=['geometry'])
for p in shapely.get_parts(shapely.from_wkb(t['geometry'].to_numpy(zero_copy_only=False))):
    if p.geom_type == 'Polygon': d.polygon(px(shapely.get_coordinates(p.exterior)), fill=1)
SEA = np.asarray(im)


def wet(lon, lat, m=0):                                        # water here and m metres around
    r = max(0, int(m / 6))
    i, j = int((lon - W0) / (E0 - W0) * w), int((N0 - lat) / (N0 - S0) * h)
    return 0 <= i - r and i + r < w and 0 <= j - r and j + r < h and bool(SEA[j - r:j + r + 1:max(1, r), i - r:i + r + 1:max(1, r)].all())


def scatter(lon, lat, radius, count, clear, gap):
    out = []
    for _ in range(count * 60):
        a, q = rng.random() * 6.283, math.sqrt(rng.random()) * radius
        x, y = lon + math.cos(a) * q / 105200, lat + math.sin(a) * q / 110700
        if wet(x, y, clear) and all(math.hypot((x - u) * 105200, (y - v) * 110700) > gap for u, v in out): out.append((x, y))
        if len(out) >= count: break
    return out


boats = []
# fishing harbours and koliwadas: trawlers and small boats drawn up close together
for lon, lat, r, big, small in [(72.8262, 18.9122, 260, 60, 25), (72.8490, 18.9560, 450, 34, 20), (72.8103, 19.1420, 420, 45, 40), (72.8140, 19.0215, 300, 12, 30),
                                (72.7905, 19.1430, 500, 18, 25), (72.8155, 19.0425, 300, 6, 18), (72.9440, 19.0050, 700, 4, 22), (72.8215, 18.9140, 320, 0, 26),
                                (72.7860, 19.2320, 600, 12, 20), (72.9370, 18.8780, 700, 20, 15), (72.9550, 19.1350, 600, 0, 20)]:
    head = rng.random() * 360
    for kind, n, gap in ((0, big, 13), (1, small, 8)):
        for x, y in scatter(lon, lat, r, n, 9 if kind == 0 else 5, gap): boats.append((x, y, head + rng.normal(0, 14), kind))
# ships waiting in the harbour and off JNPT
for lon, lat, r, n in [(72.885, 18.925, 2600, 14), (72.900, 18.975, 1800, 7), (72.870, 18.880, 2500, 9)]:
    head = 20 + rng.random() * 40
    for x, y in scatter(lon, lat, r, n, 160, 420): boats.append((x, y, head + rng.normal(0, 8), 2))

cranes = []                                                    # quay cranes on the waterside of Mumbai Port and JNPT
for lon, lat, r, n in [(72.8455, 18.9400, 900, 14), (72.8480, 18.9600, 800, 8), (72.9500, 18.9480, 1300, 22), (72.9420, 18.9350, 900, 10)]:
    got = []
    for _ in range(9000):
        a, q = rng.random() * 6.283, math.sqrt(rng.random()) * r
        x, y = lon + math.cos(a) * q / 105200, lat + math.sin(a) * q / 110700
        if wet(x, y): continue
        side = [b for b in range(0, 360, 45) if wet(x + math.sin(b * RAD) * 24 / 105200, y + math.cos(b * RAD) * 24 / 110700)]
        if side and len(side) <= 4 and all(math.hypot((x - u) * 105200, (y - v) * 110700) > 75 for u, v, _ in got):
            got.append((x, y, side[len(side) // 2]))
        if len(got) >= n: break
    cranes += got

crowds, stands, markets = [], [], []


def inside(p, n, out, kind):
    x0, y0, x1, y1 = p.bounds; k = 0
    for _ in range(n * 5):
        x, y = x0 + rng.random() * (x1 - x0), y0 + rng.random() * (y1 - y0)
        if p.contains(shapely.Point(x, y)) and not wet(x, y):
            out.append((x, y, kind)); k += 1
            if k >= n: break


for _, p in polys('land', {'beach'}): inside(p, int(min(900, p.area * 105200 * 110700 / 320)), crowds, 0)
for c, p in polys('land_use', {'pitch', 'playground', 'recreation_ground'}):
    a = p.area * 105200 * 110700
    if a > 900: inside(p, int(min(160, a / (260 if c == 'pitch' else 700))), crowds, 1)
net = json.load(open(f'{ROOT}/data/network.json'))
for s in net['stations']:
    lon, lat = s['lon'], s['lat']; stands.append((lon, lat))
    for _ in range(46):
        a, q = rng.random() * 6.283, 18 + rng.random() * 90
        x, y = lon + math.cos(a) * q / 105200, lat + math.sin(a) * q / 110700
        if not wet(x, y): crowds.append((x, y, 2))
# market streets: stalls line whatever road runs inside these circles
for lon, lat, r in [(72.8420, 19.0195, 380), (72.8345, 19.0625, 420), (72.8348, 18.9480, 420), (72.8310, 18.9560, 500), (72.8420, 19.0860, 300),
                    (72.8460, 19.1195, 350), (72.8490, 19.0440, 380), (72.8560, 19.2305, 350), (72.9080, 19.0870, 350), (72.9560, 19.1850, 400),
                    (72.8370, 18.9930, 300), (72.8790, 19.0725, 350), (72.8440, 19.1860, 300), (72.9980, 19.0770, 350)]:
    markets.append((lon, lat, r))

m1 = lambda v: round(float(v), 1)
data = {'boats': [[m1(X(a)), m1(Z(b)), round(float(c)) % 360, k] for a, b, c, k in boats],
        'cranes': [[m1(X(a)), m1(Z(b)), int(c)] for a, b, c in cranes],
        'crowds': [[m1(X(a)), m1(Z(b)), k] for a, b, k in crowds],
        'stands': [[m1(X(a)), m1(Z(b))] for a, b in stands],
        'markets': [[m1(X(a)), m1(Z(b)), r] for a, b, r in markets]}
os.makedirs(OUT, exist_ok=True)
json.dump(data, open(f'{OUT}/spots.json', 'w'), separators=(',', ':'))
print({k: len(v) for k, v in data.items()}, os.path.getsize(f'{OUT}/spots.json') // 1000, 'KB')
