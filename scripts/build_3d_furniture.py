"""Street furniture. Run from the root with raw/city/venv/bin/python -B scripts/build_3d_furniture.py.
Pass local OSM name lines, crossings and a land mask to Node so placement can use the actual city workers.
"""
import base64, collections, json, subprocess
from pathlib import Path

import numpy as np
import pyarrow.parquet as pq
import shapely
from PIL import Image
import airfield
from road_graph import decode_lines
from build_3d_roads import local, TILE, MX0, MY0


def crossings():
    table = pq.read_table('raw/city/roads.parquet', filters=[('subclass', '=', 'crosswalk')],
                          columns=['geometry'], use_threads=False)
    geom = shapely.from_wkb(table['geometry'].to_numpy())
    ll, ids = shapely.get_coordinates(geom, return_index=True)
    out = collections.defaultdict(list)
    if len(ll):
        for line in np.split(local(ll), np.flatnonzero(np.diff(ids)) + 1):
            x, y = np.floor(line / TILE + np.array([MX0, MY0]) * 16384).astype(int).T
            for i in range(x.min(), x.max() + 1):
                for j in range(y.min(), y.max() + 1):
                    out[f'{i}_{j}'].append(line.round(2).tolist())
    return out


def names(key):
    p = Path(f'raw/roads/14_{key}.pbf')
    if p.exists():
        for tags, extent, lines in decode_lines(p.read_bytes(), 'transportation_name'):
            if tags.get('class') not in ('trunk', 'primary', 'secondary', 'tertiary', 'minor'):
                continue
            name = tags.get('name:en') or tags.get('name')
            if name and not tags.get('brunnel') and not tags.get('layer'):
                for line in lines:
                    yield name, extent, line


if __name__ == '__main__':
    zebra = crossings()
    # A doorway next to a public road can still be inside the apron boundary.
    field = airfield.zone().buffer(.00006)
    shapely.prepare(field)
    uv = (np.arange(514) - .5) / 512
    with subprocess.Popen(['node', 'city3d/layers/furniture.bake.js'], stdin=subprocess.PIPE, text=True) as proc:
        for key in json.loads(Path('data/3d/roads/index.json').read_text())['tiles']:
            p = Path(f'data/3d/ground/s/{key}.webp')
            if not p.exists():
                continue
            mask = np.asarray(Image.open(p))[:, :, 0] > 137
            x, y = map(int, key.split('_'))
            lon = (x + uv) / 16384 * 360 - 180
            lat = np.degrees(np.arctan(np.sinh(np.pi * (1 - 2 * (y + uv) / 16384))))
            if field.intersects(shapely.box(lon[0], lat[-1], lon[-1], lat[0])):
                mask &= ~shapely.contains_xy(field, lon[None, :], lat[:, None])
            land = base64.b64encode(np.packbits(mask).tobytes()).decode()
            print(json.dumps([key, list(names(key)), zebra[key], land], ensure_ascii=False), file=proc.stdin)
        print('done', file=proc.stdin)
    if proc.returncode:
        raise SystemExit(proc.returncode)
