"""Street furniture. Run from the root with raw/city/venv/bin/python -B scripts/build_3d_furniture.py.
Pass local OSM name lines, crossings and a land mask to Node so placement can use the actual city workers.
"""
import base64, collections, json, subprocess
from pathlib import Path

import numpy as np
import pyarrow.parquet as pq
import shapely
from PIL import Image, UnidentifiedImageError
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
    with subprocess.Popen(['node', 'city3d/layers/furniture.bake.js'], stdin=subprocess.PIPE, text=True) as proc:
        pending = collections.deque(json.loads(Path('data/3d/roads/index.json').read_text())['tiles'])
        retry = set()
        while pending:
            key = pending.popleft()
            p = Path(f'data/3d/ground/s/{key}.webp')
            if not p.exists():
                continue
            try:
                mask = np.asarray(Image.open(p))[:, :, 0] > 137
            except UnidentifiedImageError:  # ground bake replacing this tile
                if key in retry:
                    raise
                retry.add(key)
                pending.append(key)
                continue
            land = base64.b64encode(np.packbits(mask).tobytes()).decode()
            print(json.dumps([key, list(names(key)), zebra[key], land], ensure_ascii=False), file=proc.stdin)
    if proc.returncode:
        raise SystemExit(proc.returncode)
