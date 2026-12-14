#!/usr/bin/env python3
"""Cut 3D-car textures out of the rake asset sheets supplied by Aniket (raw/rake-sheets/{1,2,3}.webp).

For each rake type writes assets/rakes/<type>_{cab,mid,front,back}.png:
  cab   side of a driving car, cab end on the LEFT
  mid   side of an intermediate car
  front cab front;  back  gangway end
Boxes are pixel boxes on the 2000x1125 sheets, from roof line to wheel bottom (found with a foreground scan).
Half-coloured drawings (the big orthographic views) are completed by repeating their body section.
Metro lines without a side view on the sheets use the Line 1 drawing with its blue livery hue-shifted.

Needs Pillow:  ../bin/python3 scripts/make_rake_textures.py
"""
import colorsys, json, os
from PIL import Image

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
SHEETS = os.path.join(ROOT, 'raw', 'rake-sheets')
OUT = os.path.join(ROOT, 'assets', 'rakes')
SCALE = 2          # upsample so mipmaps keep the drawing's lines

sheet = {k: Image.open(os.path.join(SHEETS, f'{k}.webp')).convert('RGB') for k in ('1', '2', '3')}


def crop(s, box):
    im = sheet[s].crop(box)
    return im.resize((im.width * SCALE, im.height * SCALE), Image.LANCZOS)


def cab_and_mid(side, cab_frac):
    """Driving-car side as drawn; intermediate side = the drawing without its cab section."""
    mid = side.crop((int(side.width * cab_frac), 0, side.width, side.height))
    return side, mid


def complete_half(half, cab_px):
    """Half-coloured drawing (cab + part of the body) -> full cab car and mid car by repeating the body part."""
    body = half.crop((cab_px * SCALE, 0, half.width, half.height))
    cab = Image.new('RGB', (half.width + body.width, half.height))
    cab.paste(half, (0, 0)); cab.paste(body, (half.width, 0))      # repeat, not mirror, so lettering stays readable
    mid = Image.new('RGB', (body.width * 2, half.height))
    mid.paste(body, (0, 0)); mid.paste(body, (body.width, 0))
    return cab, mid


def hue_shift(im, target_hue_deg, min_sat=0.28):
    """Recolour saturated pixels (the livery) to a new hue; greys and blacks stay."""
    px = im.copy(); p = px.load()
    t = target_hue_deg / 360.0
    for y in range(px.height):
        for x in range(px.width):
            r, g, b = (c / 255 for c in p[x, y])
            h, l, s = colorsys.rgb_to_hls(r, g, b)
            if s > min_sat and 0.12 < l < 0.9:
                r, g, b = colorsys.hls_to_rgb(t, l, s)
                p[x, y] = (int(r * 255), int(g * 255), int(b * 255))
    return px


def main():
    os.makedirs(OUT, exist_ok=True)
    rakes = {}

    # sheet 1, small side elevations (roof line ~474, wheels 563)
    back_grey = crop('3', (1837, 387, 1938, 505))          # CR gangway end, grey
    rakes['siemens_wr'] = (*cab_and_mid(crop('1', (157, 475, 477, 564)), 0.16), crop('1', (67, 478, 143, 564)), back_grey)
    rakes['ac'] = (*cab_and_mid(crop('1', (643, 474, 867, 564)), 0.2), crop('1', (551, 479, 626, 564)), crop('1', (885, 476, 959, 564)))
    rakes['bombardier'] = (*cab_and_mid(crop('1', (1130, 474, 1456, 564)), 0.1), crop('1', (1040, 476, 1115, 564)), back_grey)
    retro_side = crop('1', (1619, 474, 1841, 564))
    rakes['medha'] = (retro_side, retro_side, crop('1', (1527, 478, 1603, 564)), crop('1', (1858, 478, 1933, 564)))

    # sheet 3, CR Siemens (coloured half left of the divider at x~1551)
    cab, mid = complete_half(crop('3', (1301, 380, 1549, 507)), 62)
    rakes['siemens_cr'] = (cab, mid, crop('3', (1155, 380, 1262, 507)), back_grey)

    # sheet 2, Metro Line 1 (coloured half left of the divider at x~1531); back end drawn as wireframe -> use front
    m1_front = crop('2', (1097, 370, 1192, 484))
    cab, mid = complete_half(crop('2', (1235, 370, 1529, 482)), 88)
    m1_back = Image.new('RGB', m1_front.size, (176, 190, 197))
    rakes['metro_l1'] = (cab, mid, m1_front, m1_back)
    for name, hue in (('metro_l3', 174), ('metro_beml', 42), ('metro_nm1', 285)):
        rakes[name] = tuple(hue_shift(im, hue) for im in rakes['metro_l1'])

    manifest = {}
    for name, ims in rakes.items():
        manifest[name] = {}
        for part, im in zip(('cab', 'mid', 'front', 'back'), ims):
            fn = f'{name}_{part}.png'
            im.save(os.path.join(OUT, fn), optimize=True)
            manifest[name][part] = fn
    json.dump(manifest, open(os.path.join(OUT, 'manifest.json'), 'w'), indent=1)
    print('wrote', len(rakes), 'rake types to', OUT)


if __name__ == '__main__':
    main()
