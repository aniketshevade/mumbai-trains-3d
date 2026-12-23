#!/usr/bin/env python3
"""The ground of the three.js city (city3d/layers/ground.js): what colour the land is, what it is made of, where the water is.
Sources in raw/city: s2.npy (Sentinel-2 true colour, 10 m), wc.npy (ESA WorldCover, 10 m), land_use / water / land /
infrastructure .parquet (Overture Maps), and data/airports.json.
  data/3d/ground/c/{x}_{y}.webp  258 px (1 px border round a zoom 14 tile): ground colour, never any water in it
  data/3d/ground/s/{x}_{y}.webp  514 px, lossless: R signed metres to water, sign(d) sqrt(|d|/600) (land +), G class id x 8,
                                 B kind of the nearest water x 8
  data/3d/ground/over_c.webp     the whole region at 64 px a tile; where there is water, the water's own tone
  data/3d/ground/over_s.webp     the same: R signed distance (range 6000 m), G built-up share, B water kind x 8
  data/3d/ground/index.json      the tiles that exist (the rest is open sea)
    raw/city/venv/bin/python scripts/build_3d_ground.py [x_y ...]     (tiles given: only those, no overview)"""
import json, math, multiprocessing, os, sys, time
import numpy as np, pyarrow.parquet as pq, shapely
from PIL import Image, ImageDraw
from rasterio.warp import transform as warp

ROOT = os.path.join(os.path.dirname(os.path.abspath(__file__)), '..')
RAW, OUT = f'{ROOT}/raw/city', f'{ROOT}/data/3d/ground'
H = json.load(open(f'{ROOT}/data/3d/height.json'))
X0, Y0 = H['x0'], H['y0']
NX, NY = (H['nx'] - 1) // H['step'], (H['ny'] - 1) // H['step']
N, M = 512, 136                                    # surface pixels a tile, margin for distances (600 m)
NC = 192
OV = 64                                            # overview pixels a tile
TILE = 40075016.686 * math.cos(math.radians(19.08)) / 2 ** 14
PX = TILE / N                                      # 4.5 m
R_NEAR, R_FAR = 600.0, 6000.0
UX0, UY1 = 252020, 2179990                         # north-west corner of s2.npy, UTM 43N
WC0 = (72.65, 19.70)
t0 = time.time()
say = lambda *a: print(f'{time.time() - t0:5.0f}s', *a, flush=True)

# classes (G of the surface map; ground.js has the same list)
NATURAL, CITY, GREEN, FOREST, SOIL, SAND, MUD, ROCK, PAVED, PITCH, MAIDAN, SALT, RAIL, ASPHALT, FARM, MANGROVE = range(16)
SEA, CREEK, LAKE, POOL, PAN = 1, 2, 3, 4, 5        # water kinds
TONE = np.array([(130, 116, 84), (152, 138, 119), (98, 112, 58), (70, 84, 48), (156, 122, 90), (196, 170, 128), (108, 94, 72), (134, 122, 106),
                 (158, 151, 140), (96, 122, 56), (166, 128, 90), (186, 180, 166), (116, 100, 84), (94, 93, 92), (142, 120, 84), (56, 72, 44)], np.float32)
PULL = np.array([.3, .7, .45, .3, .45, .75, .5, .4, .65, .8, .8, .65, .6, .8, .3, .4], np.float32)
WC_CLASS = {10: FOREST, 20: NATURAL, 30: NATURAL, 40: FARM, 50: CITY, 60: SOIL, 80: NATURAL, 90: MUD, 95: MANGROVE}


def merc_px(c):                                    # lon, lat -> surface pixels from the region's north-west corner
    s = np.radians(c[:, 1]); n = 2 ** 14
    return np.c_[((c[:, 0] + 180) / 360 * n - X0) * N, ((1 - np.arcsinh(np.tan(s)) / math.pi) / 2 * n - Y0) * N]


def lonlat(px, py):
    n = 2 ** 14
    return (X0 + px / N) / n * 360 - 180, np.degrees(np.arctan(np.sinh(np.pi * (1 - 2 * (Y0 + py / N) / n))))


def hsh(s):
    h = 2166136261
    for ch in s.encode(): h = (h ^ ch) * 16777619 & 0xFFFFFFFF
    return h


def read(name, cols=('id', 'subtype', 'class', 'geometry')):
    t = pq.read_table(f'{RAW}/{name}.parquet', columns=list(cols))
    g = shapely.from_wkb(t['geometry'].to_numpy(zero_copy_only=False))
    return t, shapely.transform(g, merc_px)


def polys(g):
    for p in shapely.get_parts(g):
        if p.geom_type == 'Polygon' and not p.is_empty: yield p
        elif p.geom_type in ('MultiPolygon', 'GeometryCollection'): yield from polys(p)


# ---------- the shapes, once: (painter's order, value, geometry in pixels) ----------
def shapes():
    water, land = [], []                           # water: (order, kind, poly); land: (-area, class, poly)
    t, g = read('water')
    for sub, cl, geom, tags in zip(t['subtype'].to_pylist(), t['class'].to_pylist(), g, pq.read_table(f'{RAW}/water.parquet', columns=['source_tags'])['source_tags'].to_pylist()):
        tags = dict(tags or [])
        if tags.get('tunnel') or cl in ('waterfall', 'spring', 'cape', 'bay', 'shoal', 'stream', 'ditch'): continue
        kind = SEA if cl == 'ocean' else POOL if cl == 'swimming_pool' else PAN if cl == 'salt_pond' else LAKE if cl in ('lake', 'reservoir', 'pond', 'water', 'basin', 'fishpond', 'oxbow', 'dock', 'wastewater') else CREEK
        if geom.geom_type in ('LineString', 'MultiLineString'):
            w = {'river': 14, 'canal': 10, 'tidal_channel': 10, 'drain': 7}.get(cl, 6)
            geom = geom.buffer(w / 2 / PX, quad_segs=2)
        for p in polys(geom):
            if kind == PAN: land.append((-p.area, SALT, p))          # salt pans are dry this time of year, bunds and crust
            else: water.append(({SEA: 0, CREEK: 1, LAKE: 2, POOL: 3}[kind], kind, p))

    t, g = read('land_use')
    tags = pq.read_table(f'{RAW}/land_use.parquet', columns=['source_tags'])['source_tags'].to_pylist()
    table = {'residential': CITY, 'industrial': CITY, 'commercial': CITY, 'retail': CITY, 'works': CITY, 'garages': CITY, 'construction': SOIL, 'landfill': SOIL, 'brownfield': SOIL,
             'park': GREEN, 'garden': GREEN, 'grass': GREEN, 'meadow': GREEN, 'cemetery': GREEN, 'grave_yard': GREEN, 'golf_course': GREEN, 'fairway': PITCH, 'green': PITCH, 'tee': PITCH,
             'bunker': SAND, 'stadium': GREEN, 'recreation_ground': MAIDAN, 'playground': MAIDAN, 'schoolyard': MAIDAN, 'farmland': FARM, 'farmyard': SOIL, 'orchard': FOREST,
             'railway': RAIL, 'quarry': ROCK, 'salt_pond': SALT, 'pedestrian': PAVED, 'plaza': PAVED, 'religious': PAVED, 'theme_park': PAVED, 'water_park': PAVED, 'zoo': GREEN, 'dog_park': GREEN}
    for i, cl, geom, tg in zip(t['id'].to_pylist(), t['class'].to_pylist(), g, tags):
        for p in polys(geom):
            c = table.get(cl)
            if cl == 'pitch':
                sport = dict(tg or []).get('sport', ''); r = hsh(i) % 10; m2 = p.area * PX * PX
                if sport.startswith('cricket'): c = MAIDAN if r < 3 else PITCH
                elif sport in ('basketball', 'volleyball', 'skateboard', 'multi'): c = PAVED
                elif sport == 'tennis': c = MAIDAN if r < 5 else PAVED if r < 8 else PITCH
                else: c = PITCH if r < 6 else MAIDAN
                if sport.startswith('cricket') and m2 > 4000:        # the strip in the middle
                    q = p.centroid; land.append((-1.0, SOIL, shapely.box(q.x - 1.8 / PX, q.y - 11 / PX, q.x + 1.8 / PX, q.y + 11 / PX)))
            if c is not None: land.append((-p.area, c, p))

    t, g = read('land')
    for sub, cl, geom in zip(t['subtype'].to_pylist(), t['class'].to_pylist(), g):
        c = {'forest': FOREST, 'wetland': MUD, 'sand': SAND, 'rock': ROCK, 'reef': ROCK}.get(sub)
        if cl == 'grass': c = GREEN
        if cl == 'cliff': c, geom = ROCK, geom.buffer(5 / PX, quad_segs=2)
        if c is None: continue
        for p in polys(geom): land.append((-p.area, c, p))

    t, g = read('infrastructure')
    piers = []
    for sub, cl, geom in zip(t['subtype'].to_pylist(), t['class'].to_pylist(), g):
        line = geom.geom_type in ('LineString', 'MultiLineString'); area = geom.geom_type in ('Polygon', 'MultiPolygon')
        if sub == 'pier':
            if line: geom = geom.buffer(3.5 / PX, quad_segs=2)
            if line or area: piers += list(polys(geom))
        elif cl in ('dam', 'breakwater') and (line or area):
            piers += list(polys(geom.buffer(5 / PX, quad_segs=2) if line else geom))
        elif cl in ('parking', 'apron', 'platform', 'bus_station') and area:
            for p in polys(geom): land.append((-p.area, ASPHALT if cl == 'parking' else PAVED, p))
    for f in json.load(open(f'{ROOT}/data/airports.json'))['features']:
        k, co, kind = f['properties']['k'], f['geometry']['coordinates'], f['geometry']['type']
        if kind == 'Polygon':
            p = shapely.polygons(merc_px(np.array(co[0])))
            c = {'grass': GREEN, 'apron': PAVED}.get(k)
            if k == 'aerodrome': land.append((-p.area, SOIL if p.area * PX * PX > 5e6 else PAVED, p))     # the dry grass and earth of an airfield
            elif c is not None: land.append((-p.area * .5, c, p))
        elif kind == 'LineString' and k in ('runway', 'taxiway', 'stopway', 'service_road', 'stand'):
            w = {'runway': 55, 'stopway': 55, 'taxiway': 24, 'service_road': 7, 'stand': 30}[k]
            for p in polys(shapely.LineString(merc_px(np.array(co))).buffer(w / 2 / PX, quad_segs=2)): land.append((-1.0 - w / 100, ASPHALT, p))
    water.sort(key=lambda a: a[0]); land.sort(key=lambda a: a[0])
    return water, land, piers


def draw(d, poly, value, ox, oy, k=1.0):
    d.polygon(((np.asarray(poly.exterior.coords) - (ox, oy)) * k).ravel().tolist(), fill=value)


def paint(im, poly, value, ox, oy, k=1.0):
    if not poly.interiors: draw(ImageDraw.Draw(im), poly, value, ox, oy, k); return
    mk = Image.new('L', im.size); d = ImageDraw.Draw(mk); draw(d, poly, 255, ox, oy, k)
    for r in poly.interiors: d.polygon(((np.asarray(r.coords) - (ox, oy)) * k).ravel().tolist(), fill=0)
    im.paste(value, mask=mk)


def edt(feat, K):
    """Distance in pixels to the nearest True pixel, no further than K."""
    h, w = feat.shape; far = 1 << 20
    row = np.arange(h, dtype=np.int32)[:, None]
    up = row - np.maximum.accumulate(np.where(feat, row, -far), 0)
    dn = np.minimum.accumulate(np.where(feat, row, far)[::-1], 0)[::-1] - row
    g = np.minimum(np.minimum(up, dn), K).astype(np.float32) ** 2
    best = g.copy()
    for k in range(1, K + 1):
        kk = float(k * k)
        if kk >= best.max(): break
        np.minimum(best[:, k:], g[:, :-k] + kk, out=best[:, k:]); np.minimum(best[:, :-k], g[:, k:] + kk, out=best[:, :-k])
    return np.minimum(np.sqrt(best), K)


def enc_near(d):
    # past 40 m inland nothing looks different, and away from the shore a coarser step is enough: the file halves
    return coarse(enc(np.minimum(d, 40), R_NEAR))


def coarse(e):
    return np.where(np.abs(e.astype(int) - 128) > 20, (e.astype(int) + 2) // 4 * 4, e).astype(np.uint8)


def hard_shore(cls, d, kind):
    """A built-up sea front is a wall with paving behind it: the bare or dry ground the 10 m land cover sees there
    (tetrapods, stone, promenade) must not read as a beach. Mapped beaches are SAND and stay."""
    S = cls.shape[0]
    built = np.isin(cls, (CITY, PAVED, ASPHALT, RAIL)).astype(np.float32)
    urban = np.asarray(Image.fromarray(built).resize((S // 16, S // 16), Image.BOX).resize((S, S), Image.BILINEAR)) > .18
    cls[(kind == SEA) & (d > -8) & (d < 25) & urban & np.isin(cls, (NATURAL, SOIL, FARM))] = PAVED


def signed(cov, K):
    """Signed distance in pixels from a water coverage image: + on land, - in water."""
    w = cov >= .5
    if w.all(): return np.full(cov.shape, -float(K), np.float32)
    if not w.any(): d = np.full(cov.shape, float(K), np.float32)
    else: d = np.where(w, -(edt(~w, K) - .5), edt(w, K) - .5).astype(np.float32)
    mix = (cov > .02) & (cov < .98); d[mix] = .5 - cov[mix]
    return d


def enc(d, R):
    return np.clip(np.round(128 + 127 * np.sign(d) * np.sqrt(np.minimum(np.abs(d) / R, 1))), 1, 255).astype(np.uint8)


S2 = WC = None
WATER = LAND = PIERS = WTREE = LTREE = PTREE = None


def tile(key):
    tx, ty = key
    ox, oy = tx * N - M, ty * N - M; S = N + 2 * M
    box = shapely.box(ox, oy, ox + S, oy + S)
    # ---------- water: coverage at twice the size, and its kind ----------
    wim = Image.new('L', (S * 2, S * 2)); kim = Image.new('L', (S, S))
    for i in np.sort(WTREE.query(box, predicate='intersects')):
        _, kind, p = WATER[i]
        paint(wim, p, 255, ox, oy, 2); paint(kim, p, kind, ox, oy)
    for i in PTREE.query(box, predicate='intersects'):
        paint(wim, PIERS[i], 0, ox, oy, 2)
    cov = np.asarray(wim).reshape(S, 2, S, 2).mean((1, 3), dtype=np.float32) / 255
    kind = np.array(kim)
    # WorldCover's water where no map polygon says so, but only inland: the coast has been built out since 2021
    lon, lat = lonlat(ox + np.arange(S) + .5, oy + np.arange(S) + .5)
    fx = np.clip((lon - WC0[0]) * 12000 - .5, 0, WC.shape[1] - 1.001); fy = np.clip((WC0[1] - lat) * 12000 - .5, 0, WC.shape[0] - 1.001)
    ix, iy = fx.astype(int), fy.astype(int); ax, ay = (fx - ix)[None, :], (fy - iy)[:, None]
    block = np.asarray(WC[iy.min():iy.max() + 2, ix.min():ix.max() + 2]); ix -= ix.min(); iy -= iy.min()
    corners = [(block[np.ix_(iy + j, ix + i)], ((ay if j else 1 - ay) * (ax if i else 1 - ax)).astype(np.float32)) for j in (0, 1) for i in (0, 1)]
    wcw = sum(w * (c == 80) for c, w in corners)
    sea = (kind == SEA)
    near_sea = edt(sea, 70) < 70 if sea.any() else sea
    add = (wcw > .5) & ~near_sea & (cov < .5)
    if add.any():
        air = Image.new('L', (S, S))
        for i in LTREE.query(box, predicate='intersects'):
            if LAND[i][1] in (ASPHALT, PAVED, RAIL, CITY, SOIL, SALT): paint(air, LAND[i][2], 1, ox, oy)
        add &= np.asarray(air) == 0
        cov[add] = wcw[add]; kind[add] = LAKE
    d = signed(cov, M - 1) * PX
    if d.max() <= -R_NEAR + PX: return None                 # open sea
    # ---------- classes ----------
    base = np.zeros((S, S), np.uint8); top = np.zeros((S, S), np.float32)
    codes = np.zeros(256, np.uint8)
    for k, v in WC_CLASS.items(): codes[k] = v
    present = np.unique(codes[np.unique(block)])
    for c in present:
        w = sum(w * (codes[cc] == c) for cc, w in corners)
        better = w > top; base[better] = c; top[better] = w[better]
    cim = Image.fromarray(base)
    for i in np.sort(LTREE.query(box, predicate='intersects')):
        _, c, p = LAND[i]; paint(cim, p, int(c), ox, oy)
    cls = np.array(cim)
    cls[(cls == MUD) & (base == MANGROVE)] = MANGROVE
    # trees on open ground: the land under and among them is grass or bare earth, not paving
    tree = sum(w * (cc == 10) for cc, w in corners).astype(np.float32)
    around = np.asarray(Image.fromarray(tree).resize((S // 10, S // 10), Image.BOX).resize((S, S), Image.BILINEAR))
    open_ = (cls == CITY) | (cls == PAVED)
    cls[open_ & (around > .3)] = SOIL
    cls[open_ & ((tree > .5) | (around > .55))] = GREEN
    for i in PTREE.query(box, predicate='intersects'):
        im = Image.fromarray(cls); paint(im, PIERS[i], PAVED, ox, oy); cls = np.array(im)
    for _ in range(5):                                       # the water's kind spills onto the shore, for filtering
        for ax_, s in ((0, 1), (0, -1), (1, 1), (1, -1)):
            kind = np.where(kind == 0, np.roll(kind, s, ax_), kind)
    hard_shore(cls, d, kind)
    a, b = M - 1, M + N + 1
    surf = np.dstack([enc_near(d[a:b, a:b]), cls[a:b, a:b] * 8, np.where(kind[a:b, a:b] == 0, SEA, kind[a:b, a:b]) * 8]).astype(np.uint8)

    # ---------- colour ----------
    n = NC + 2
    u = (np.arange(n) - .5) / NC * N                         # surface pixels inside the tile
    g = np.linspace(u[0], u[-1], 9); gx, gy = np.meshgrid(tx * N + g, ty * N + g)
    glon, glat = lonlat(gx, gy); ux, uy = warp('EPSG:4326', 'EPSG:32643', glon.ravel(), glat.ravel())
    t = (u - u[0]) / (u[-1] - u[0]) * 8; i = np.minimum(t.astype(int), 7); f = t - i
    def fine(v):
        v = np.array(v).reshape(9, 9)
        r = v[i] * (1 - f)[:, None] + v[i + 1] * f[:, None]
        return r[:, i] * (1 - f) + r[:, i + 1] * f
    sx = np.clip((fine(ux) - UX0) / 10 - .5, 0, S2.shape[1] - 1.001); sy = np.clip((UY1 - fine(uy)) / 10 - .5, 0, S2.shape[0] - 1.001)
    jx, jy = sx.astype(int), sy.astype(int); qx, qy = (sx - jx)[..., None].astype(np.float32), (sy - jy)[..., None].astype(np.float32)
    s00, s01, s10, s11 = (S2[jy + q, jx + p].astype(np.float32) for q, p in ((0, 0), (0, 1), (1, 0), (1, 1)))
    rgb = (s00 * (1 - qx) + s01 * qx) * (1 - qy) + (s10 * (1 - qx) + s11 * qx) * qy
    nodata = (np.minimum(np.minimum(s00.max(-1), s01.max(-1)), np.minimum(s10.max(-1), s11.max(-1))) < 4)
    # off with the haze, up with the light: the picture was taken through blue air
    rgb = np.clip((rgb - (8, 12, 20)) * (1.62, 1.55, 1.5), 0, 255).astype(np.float32)
    lum = rgb @ np.array([.3, .59, .11], np.float32)
    rgb = lum[..., None] + (rgb - lum[..., None]) * .9
    pick = np.clip((u + M - .0).astype(int), 0, S - 1)
    c = cls[np.ix_(pick, pick)]; wet = d[np.ix_(pick, pick)] < 3
    tone = TONE[c]; pull = PULL[c].copy()
    pull[nodata] = 1; pull[wet] = 1
    tone = np.where((wet & ~np.isin(c, (SAND, PAVED, ROCK)))[..., None], np.array((108, 100, 82), np.float32), tone)
    shade = np.clip((lum + 30) / (np.median(lum) + 30), .55, 1.5)
    shade = 1 + (shade - 1) * .55; shade[nodata | wet] = 1
    rgb = rgb * (1 - pull[..., None]) + tone * shade[..., None] * pull[..., None]
    col = np.clip(rgb, 0, 255).astype(np.uint8)
    Image.fromarray(col).save(f'{OUT}/c/{tx + X0}_{ty + Y0}.webp', quality=64, method=5)
    Image.fromarray(surf).save(f'{OUT}/s/{tx + X0}_{ty + Y0}.webp', lossless=True, quality=100, method=6)
    # ---------- this tile's piece of the overview ----------
    inner = slice(M, M + N); k = N // OV
    small = lambda a: a[inner, inner].reshape(OV, k, OV, k).mean((1, 3), dtype=np.float32)
    ocol = np.asarray(Image.fromarray(col[1:-1, 1:-1]).resize((OV, OV), Image.BOX))
    okind = kind[inner, inner][k // 2::k, k // 2::k]
    return tx, ty, ocol, small(cov), small((cls == CITY) | (cls == PAVED)), okind


def water_tone(wcov):
    """The sea's own large-scale colour from the satellite: browns off the creeks, deeper blue offshore."""
    w, h = NX * OV, NY * OV
    lon, lat = lonlat((np.arange(w // 8) + .5) * 64, np.zeros(w // 8))[0], lonlat(np.zeros(h // 8), (np.arange(h // 8) + .5) * 64)[1]
    gl, gt = np.meshgrid(lon, lat); ux, uy = warp('EPSG:4326', 'EPSG:32643', gl.ravel(), gt.ravel())
    jx = np.clip(((np.array(ux) - UX0) / 10).astype(int), 0, S2.shape[1] - 1); jy = np.clip(((UY1 - np.array(uy)) / 10).astype(int), 0, S2.shape[0] - 1)
    c = S2[jy, jx].astype(np.float32).reshape(h // 8, w // 8, 3)
    wt = np.asarray(Image.fromarray(wcov).resize((w // 8, h // 8), Image.BOX)) * (c.max(-1) > 3)
    def low(a): return np.asarray(Image.fromarray(a.astype(np.float32)).resize((NX, NY), Image.BOX).resize((NX * 2, NY * 2), Image.BILINEAR).resize((NX, NY), Image.BOX).resize((w, h), Image.BICUBIC))
    den = low(wt); out = np.dstack([low(c[..., i] * wt) / np.maximum(den, 1e-3) for i in range(3)])
    out[den < .02] = (80, 108, 100)
    return np.clip((out - (6, 8, 12)) * 1.25, 0, 255)


def main():
    global S2, WC, WATER, LAND, PIERS, WTREE, LTREE, PTREE
    only = [tuple(int(v) for v in a.split('_')) for a in sys.argv[1:]]
    os.makedirs(f'{OUT}/c', exist_ok=True); os.makedirs(f'{OUT}/s', exist_ok=True)
    S2 = np.load(f'{RAW}/s2.npy', mmap_mode='r'); WC = np.load(f'{RAW}/wc.npy', mmap_mode='r')
    WATER, LAND, PIERS = shapes(); say('shapes', len(WATER), len(LAND), len(PIERS))
    WTREE = shapely.STRtree([a[2] for a in WATER]); LTREE = shapely.STRtree([a[2] for a in LAND]); PTREE = shapely.STRtree(PIERS)
    jobs = [(x - X0, y - Y0) for x, y in only] or [(x, y) for y in range(NY) for x in range(NX)]
    w, h = NX * OV, NY * OV
    ocol = np.zeros((h, w, 3), np.uint8); wcov = np.ones((h, w), np.float32); city = np.zeros((h, w), np.float32); okind = np.full((h, w), SEA, np.uint8)
    done = []
    with multiprocessing.get_context('fork').Pool(6) as pool:
        for q, r in enumerate(pool.imap_unordered(tile, jobs, 4)):
            if q % 250 == 0: say(q, 'of', len(jobs))
            if not r: continue
            tx, ty, col, wc_, ci, kd = r; s = np.s_[ty * OV:(ty + 1) * OV, tx * OV:(tx + 1) * OV]
            ocol[s], wcov[s], city[s], okind[s] = col, wc_, ci, np.where(kd == 0, SEA, kd)
            done.append(f'{tx + X0}_{ty + Y0}')
    say(len(done), 'tiles with land')
    if only: return
    d = signed(wcov, int(R_FAR / (TILE / OV))) * (TILE / OV); say('region distances')
    tone = water_tone(wcov)
    wet = wcov[..., None]
    out = (ocol * (1 - wet) + tone * wet).astype(np.uint8)
    Image.fromarray(out).save(f'{OUT}/over_c.webp', quality=80, method=5)
    Image.fromarray(np.dstack([enc(np.minimum(d, 60), R_FAR) // 2 * 2, np.clip(city * 255 / 16, 0, 15).astype(np.uint8) * 16, okind * 8])).save(f'{OUT}/over_s.webp', lossless=True, method=4)
    json.dump({'x0': X0, 'y0': Y0, 'nx': NX, 'ny': NY, 'tiles': sorted(done)}, open(f'{OUT}/index.json', 'w'), separators=(',', ':'))
    size = lambda d: sum(os.path.getsize(os.path.join(a, f)) for a, _, fs in os.walk(d) for f in fs)
    say('done', round(size(OUT) / 1e6, 1), 'MB; colour', round(size(f'{OUT}/c') / 1e6, 1), 'surface', round(size(f'{OUT}/s') / 1e6, 1))


if __name__ == '__main__':
    main()
