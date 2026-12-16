#!/usr/bin/env python3
"""Cut long-distance coach and locomotive textures out of the sheets supplied by Aniket (raw/ld-sheets/*.webp).

Writes assets/rakes/ld_<kind>_{cab,mid,front,back}.png and adds them to assets/rakes/manifest.json, the same layout
make_rake_textures.py uses (side drawings with the cab on the LEFT). Boxes are pixel boxes on the 2000x1125 sheets, from
roof line to wheel bottom. Locomotives are drawn cab-left already; coaches have no cab, so their cab and mid textures
are the same side drawing.

Needs Pillow:  ../bin/python3 scripts/make_ld_textures.py [--preview out.png]
"""
import json, os, sys
from PIL import Image, ImageOps

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
SHEETS = os.path.join(ROOT, 'raw', 'ld-sheets')
OUT = os.path.join(ROOT, 'assets', 'rakes')
H = 160                                  # texture height in px; width keeps the drawing's aspect

# kind: (sheet, side box, front box, back box or None)
KINDS = {
    'wap5':      ('wap5',         (140, 408, 1500, 686), (1662, 405, 1884, 690), (1662, 790, 1884, 1075)),
    'wap7':      ('wap7',         (100, 410, 1525, 683), (1660, 378, 1915, 685), (1658, 760, 1915, 1068)),
    'wdp4d':     ('wdp4d',        (90, 395, 1590, 688), (1683, 395, 1912, 688), (1683, 768, 1912, 1060)),
    'lhb_sl':    ('lhb_sl',       (62, 378, 1632, 683), (1700, 378, 1940, 683), (1700, 758, 1940, 1062)),
    'lhb_3a':    ('lhb_3a',       (135, 312, 1862, 553), (655, 878, 860, 1086), (1140, 878, 1345, 1086)),
    'lhb_2a':    ('lhb_2a',       (50, 406, 1645, 685), (1700, 406, 1940, 685), (1700, 786, 1940, 1065)),
    'lhb_gs':    ('gs_eog',       (100, 212, 1305, 360), (1522, 212, 1660, 360), (1522, 390, 1660, 538)),
    'lhb_eog':   ('gs_eog',       (100, 768, 1305, 912), (1520, 765, 1660, 912), (1520, 945, 1660, 1090)),
    'rajdhani':  ('rajdhani',     (65, 376, 1635, 665), (1705, 376, 1940, 665), (1705, 756, 1940, 1046)),
    'duronto':   ('duronto',      (95, 392, 1600, 672), (1668, 390, 1915, 672), (1660, 765, 1922, 1046)),
    'shatabdi':  ('shatabdi',     (165, 296, 1835, 530), (712, 862, 920, 1086), (1078, 862, 1288, 1086)),
    'humsafar':  ('humsafar',     (115, 155, 1555, 437), (1650, 140, 1880, 450), (1650, 585, 1880, 880)),
    'antyodaya': ('antyodaya',    (125, 160, 1520, 425), (1645, 160, 1875, 440), None),
    'icf_sl':    ('icf_sl',       (130, 158, 1525, 440), (1645, 160, 1878, 445), (1645, 588, 1878, 878)),
    'tejas':     ('tejas',        (125, 183, 1518, 440), (1640, 180, 1855, 445), (1640, 585, 1855, 865)),
    'vb':        ('vande_bharat', (125, 150, 1500, 365), (1676, 150, 1855, 360), (1676, 470, 1855, 705)),
    'vb_mid':    ('vande_bharat', (125, 440, 1500, 655), None, (1676, 470, 1855, 705)),
}


def cut(im, box):
    c = im.crop(box)
    return c.resize((max(1, round(c.width * H / c.height)), H), Image.LANCZOS)


def main():
    sheets = {}
    man_path = os.path.join(OUT, 'manifest.json')
    man = json.load(open(man_path))
    preview = []
    for kind, (sheet, side, front, back) in KINDS.items():
        im = sheets.setdefault(sheet, Image.open(os.path.join(SHEETS, sheet + '.webp')).convert('RGB'))
        s = cut(im, side)
        f = cut(im, front) if front else None
        b = cut(im, back) if back else f
        f = f or b
        name = f'ld_{kind}'
        save = lambda im, part: im.save(os.path.join(OUT, f'{name}_{part}.webp'), 'WEBP', quality=86, method=6)
        save(s, 'side'); save(f, 'front')                   # one side drawing serves as cab and mid; WebP keeps it small
        if back:
            save(b, 'back')
        man[name] = {'cab': f'{name}_side.webp', 'mid': f'{name}_side.webp', 'front': f'{name}_front.webp',
                     'back': f'{name}_back.webp' if back else f'{name}_front.webp'}
        preview.append((kind, s, f, b))
    json.dump(man, open(man_path, 'w'), indent=1)
    print('ld textures:', len(KINDS))
    if '--preview' in sys.argv:
        W = 1300
        rows = [(k, s.resize((W - 260, H)), f.resize((110, H)), b.resize((110, H))) for k, s, f, b in preview]
        sheet = Image.new('RGB', (W, (H + 6) * len(rows)), 'white')
        for i, (k, s, f, b) in enumerate(rows):
            y = i * (H + 6)
            sheet.paste(s, (0, y)); sheet.paste(f, (W - 250, y)); sheet.paste(b, (W - 130, y))
        sheet.save(sys.argv[sys.argv.index('--preview') + 1])


main()
