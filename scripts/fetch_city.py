#!/usr/bin/env python3
"""Downloads what build_city.py needs into raw/city (about 1.5 GB read, half an hour): building footprints and roads from
Overture Maps, building heights from Google Open Buildings 2.5D Temporal, a cloud-free Sentinel-2 picture and ESA WorldCover.
All of it is open data that needs no key. A part whose file exists is skipped.

    raw/city/venv/bin/python scripts/fetch_city.py       (needs duckdb, rasterio, numpy)
"""
import glob, json, os, time, urllib.request
from concurrent.futures import ThreadPoolExecutor
import duckdb, numpy as np, rasterio
from rasterio.enums import Resampling
from rasterio.windows import from_bounds

RAW = os.path.join(os.path.dirname(os.path.abspath(__file__)), '../raw/city')
W, S, E, N = 72.65, 18.60, 73.50, 19.70
X0, Y0, X1, Y1 = 252020, 2057230, 342790, 2179990            # the same area in UTM 43N
OVERTURE = 's3://overturemaps-us-west-2/release/2026-12-16.0'
HEIGHTS = 'https://storage.googleapis.com/open-buildings-temporal-data/'
os.environ.update(GDAL_DISABLE_READDIR_ON_OPEN='EMPTY_DIR', AWS_NO_SIGN_REQUEST='YES', GDAL_HTTP_MULTIRANGE='YES', GDAL_HTTP_MERGE_CONSECUTIVE_RANGES='YES',
                  GDAL_HTTP_MAX_RETRY='5', GDAL_HTTP_RETRY_DELAY='2', GDAL_CACHEMAX='256')


def get(url, body=None):
    r = urllib.request.Request(url, body and json.dumps(body).encode(), {'Content-Type': 'application/json'})
    return json.load(urllib.request.urlopen(r, timeout=60))


def overture():
    c = duckdb.connect(); c.sql("install httpfs; load httpfs; set s3_region='us-west-2'; set memory_limit='4GB'; set threads=6; set preserve_insertion_order=false")
    box = f'bbox.xmin between {W} and {E} and bbox.ymin between {S} and {N}'
    for out, cols, path, more in (
            ('building', 'id, names.primary as name, subtype, class, height, num_floors, is_underground, geometry', 'theme=buildings/type=building', ''),
            ('roads', 'class, subclass, geometry', 'theme=transportation/type=segment', " and subtype = 'road'")):
        if not os.path.exists(f'{RAW}/{out}.parquet'):
            c.sql(f"copy (select {cols} from read_parquet('{OVERTURE}/{path}/*', hive_partitioning=1) where {box}{more}) to '{RAW}/{out}.parquet' (format parquet, compression zstd)")


def height_tiles():
    """{(west, south, east, north): [urls]} of the 2023 rasters that touch the area."""
    names = [o['name'] for o in get('https://storage.googleapis.com/storage/v1/b/open-buildings-temporal-data/o?maxResults=1000&fields=items(name)&prefix=v1/manifests/')['items']]
    out = {}
    for n in names:
        if '32643_2023' not in n: continue
        m = get(HEIGHTS + n)
        for s in (s for t in m['tilesets'] for s in t['sources']):
            a, d = s['affineTransform'], s['dimensions']; x, y = a['translateX'], a['translateY']
            b = (x, y + a['scaleY'] * d['height'], x + a['scaleX'] * d['width'], y)
            if b[0] < X1 and b[2] > X0 and b[1] < Y1 and b[3] > Y0: out.setdefault(b, []).append(f"{m['uriPrefix']}{s['uris'][0]}")
    return out


def heights():
    os.makedirs(f'{RAW}/h', exist_ok=True)

    def one(job):
        b, urls = job; f = f'{RAW}/h/{int(b[0])}_{int(b[3])}.npy'; out = None
        if os.path.exists(f): return
        for u in urls:
            for k in range(3):
                try:
                    with rasterio.open('/vsicurl/' + u.replace('gs://', 'https://storage.googleapis.com/')) as r: h = r.read(2, out_shape=(3125, 3125), resampling=Resampling.nearest)
                    break
                except rasterio.errors.RasterioError:
                    if k == 2: raise
                    time.sleep(2)
            h = np.where(h < 0, 0, np.nan_to_num(h)); out = h if out is None else np.maximum(out, h)
        np.save(f, (np.clip(out, 0, 250) * 4).astype(np.uint16))
    with ThreadPoolExecutor(8) as ex: list(ex.map(one, height_tiles().items()))


def picture():
    if os.path.exists(f'{RAW}/s2.npy'): return
    found = get('https://earth-search.aws.element84.com/v1/search', {'collections': ['sentinel-2-l2a'], 'bbox': [72.8, 18.7, 73.3, 19.5], 'limit': 100,
                'datetime': '2026-10-20T00:00:00Z/2026-12-20T00:00:00Z', 'query': {'eo:cloud_cover': {'lt': 3}}})['features']
    jobs = []
    for g in ('MGRS-43QBA', 'MGRS-43QBB', 'MGRS-43QCA', 'MGRS-43QCB'):      # the three clearest days of each square
        days = {}
        for f in sorted((f for f in found if f['properties'].get('grid:code') == g), key=lambda f: f['properties']['eo:cloud_cover']):
            if len(days) < 3: days.setdefault(f['id'].split('_')[2], f['assets']['visual']['href'])
        jobs += enumerate(days.values())
    w, h = (X1 - X0) // 10, (Y1 - Y0) // 10; stack = np.zeros((3, h, w, 3), np.uint8)

    def one(job):
        k, u = job
        with rasterio.open('/vsicurl/' + u) as r:
            b = r.bounds; x0, x1, y0, y1 = max(X0, b.left), min(X1, b.right), max(Y0, b.bottom), min(Y1, b.top)
            a = r.read(window=from_bounds(x0, y0, x1, y1, r.transform).round_offsets().round_lengths()).transpose(1, 2, 0)
        c, ro = int((x0 - X0) // 10), int((Y1 - y1) // 10); s = stack[k, ro:ro + a.shape[0], c:c + a.shape[1]]; a = a[:s.shape[0], :s.shape[1]]; m = a.any(2); s[m] = a[m]
    with ThreadPoolExecutor(6) as ex: list(ex.map(one, jobs))
    seen = stack.any(3); out = np.zeros((h, w, 3), np.uint8)
    for r in range(0, h, 512):
        s = stack[:, r:r + 512].astype(np.float32); s[~seen[:, r:r + 512]] = np.nan; out[r:r + 512] = np.nan_to_num(np.nanmedian(s, 0)).astype(np.uint8)
    np.save(f'{RAW}/s2.npy', out)


def land_cover():
    with rasterio.open('/vsicurl/https://esa-worldcover.s3.eu-central-1.amazonaws.com/v200/2021/map/ESA_WorldCover_10m_2021_v200_N18E072_Map.tif') as r:
        return r.read(1, window=from_bounds(W, S, E, N, r.transform).round_offsets().round_lengths())


if __name__ == '__main__':
    os.makedirs(RAW, exist_ok=True)
    overture(); heights(); picture()
    if not os.path.exists(f'{RAW}/wc.npy'): np.save(f'{RAW}/wc.npy', land_cover())
    print('raw/city has', len(glob.glob(f'{RAW}/h/*.npy')), 'height tiles')
