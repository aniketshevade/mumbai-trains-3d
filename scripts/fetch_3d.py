#!/usr/bin/env python3
"""Downloads what the three.js city (city3d/) needs on top of scripts/fetch_city.py:
  raw/textures/<name>/{diff,nor,rough,ao}.jpg   30 surfaces from Poly Haven, 1k, CC0 (76 MB)
  raw/city/{land_use,water,land,infrastructure}.parquet   Overture Maps base theme, ODbL (13 MB)
A file that exists is skipped.   raw/city/venv/bin/python scripts/fetch_3d.py"""
import json, os, urllib.request
from concurrent.futures import ThreadPoolExecutor
import duckdb

ROOT = os.path.join(os.path.dirname(os.path.abspath(__file__)), '..')
W, S, E, N = 72.65, 18.60, 73.50, 19.70
RELEASE = 's3://overturemaps-us-west-2/release/2026-12-16.0'
TEXTURES = '''asphalt_02 asphalt_04 aerial_asphalt_01 concrete_wall_008 concrete_floor_worn_001 beige_wall_001 painted_plaster_wall
plastered_wall_04 worn_plaster_wall red_brick_03 corrugated_iron corrugated_iron_02 rusty_metal_02 clay_roof_tiles_02 roof_07
concrete_pavement pavement_02 cobblestone_floor_04 aerial_grass_rock leafy_grass brown_mud_leaves_01 coast_sand_01 aerial_beach_01
gravel_floor rock_wall_10 sandstone_blocks_05 castle_wall_slates bark_brown_02 red_laterite_soil_stones aerial_rocks_02'''.split()


def get(url):
    return urllib.request.urlopen(urllib.request.Request(url, headers={'User-Agent': 'city-texture-fetch/1.0'}), timeout=60).read()


def texture(name):
    d = f'{ROOT}/raw/textures/{name}'; os.makedirs(d, exist_ok=True)
    if len(os.listdir(d)) == 4: return
    files = json.loads(get(f'https://api.polyhaven.com/files/{name}'))
    for key, out in (('Diffuse', 'diff'), ('nor_gl', 'nor'), ('Rough', 'rough'), ('AO', 'ao')):
        b = get(files[key]['1k']['jpg']['url']); open(f'{d}/{out}.jpg', 'wb').write(b)


def layer(name):
    out = f'{ROOT}/raw/city/{name}.parquet'
    if os.path.exists(out): return
    c = duckdb.connect(); c.sql("install httpfs; load httpfs; set s3_region='us-west-2'; set memory_limit='1GB'; set threads=3")
    c.sql(f"""copy (select id, names.primary as name, subtype, class, level, source_tags, geometry from
        read_parquet('{RELEASE}/theme=base/type={name}/*', union_by_name=true)
        where bbox.xmin < {E} and bbox.xmax > {W} and bbox.ymin < {N} and bbox.ymax > {S}) to '{out}' (format parquet, compression zstd)""")


if __name__ == '__main__':
    with ThreadPoolExecutor(12) as ex:
        jobs = [ex.submit(texture, t) for t in TEXTURES] + [ex.submit(layer, l) for l in ('land_use', 'water', 'land', 'infrastructure')]
        for j in jobs: j.result()
    print('done')
