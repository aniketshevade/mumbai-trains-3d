#!/usr/bin/env python3
"""Cut bus and aircraft textures out of the vehicle reference sheets (raw/vehicle-sheets/*.png, supplied by Aniket).

Each sheet holds orthographic views. A rough box per view (fractions of the sheet) is tightened to the drawing:
pixels darker than the outlines' threshold, with full-width ground lines dropped. Then:
  buses     side views cut from the roof line (not the roof pods) to the wheel bottoms, nose-to-tail along the body
            (mirrors excluded); front and rear cut to the body's width; top view cut to the body.
  aircraft  side view from nose tip to tail and ground to fin tip; top view nose up, wingtip to wingtip.
The models (scripts/make_models.py, *_t variants) project these straight on, so no per-model UV work is needed.
Writes assets/vehicles/<sheet>_<view>.jpg and assets/vehicles/manifest.json.

    ../bin/python3 scripts/make_vehicle_textures.py      (needs Pillow)
"""
import json, os
from PIL import Image

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
SRC = os.path.join(ROOT, 'raw', 'vehicle-sheets')
OUT = os.path.join(ROOT, 'assets', 'vehicles')

# rough boxes in a 2000 x 1125 frame (the sheets are 2720 x 1530), label text left outside
BUS = {
    'bus_best': {'l': (60, 140, 1140, 478), 'r': (90, 590, 1170, 925), 'f': (1215, 145, 1540, 478), 'b': (1605, 145, 1925, 478), 't': (1200, 660, 1935, 880)},
    'bus_best_dd': {'l': (70, 150, 1045, 568), 'r': (85, 630, 1060, 1048), 'f': (1165, 150, 1465, 568), 'b': (1575, 150, 1870, 568), 't': (1115, 725, 1925, 985)},
    'bus_tmt': {'l': (60, 150, 1180, 448), 'r': (80, 505, 1185, 795), 'f': (1250, 500, 1560, 795), 'b': (1625, 500, 1930, 795), 't': (65, 840, 1160, 1068)},
    'bus_nmmt': {'l': (50, 200, 1075, 520), 'r': (60, 590, 1080, 918), 'f': (1185, 205, 1485, 520), 'b': (1600, 205, 1900, 520), 't': (1130, 630, 1930, 910)},
}
AIR = {
    'a320_indigo': {'s': (835, 230, 1930, 615), 't': (50, 220, 865, 1010)},
    'a321_indigo': {'s': (795, 700, 1925, 1025), 't': (65, 150, 965, 1055)},
    'a320_airindia': {'s': (930, 195, 1930, 528), 't': (65, 185, 885, 985)},
    'a320_aixexpress': {'s': (985, 240, 1950, 572), 't': (145, 130, 875, 745)},
    'a320_akasa': {'s': (865, 160, 1940, 512), 't': (40, 180, 860, 1025)},
    'b738_spicejet': {'s': (820, 175, 1940, 540), 't': (30, 175, 835, 1025)},
}
# boats and the bus shelter: cut-outs (transparent background) for box models whose faces show the silhouette
CUT = {
    'ferry_catamaran': {'t': (680, 240, 1320, 475), 'l': (60, 595, 685, 880), 'f': (730, 595, 975, 880), 'b': (1025, 595, 1270, 880), 'r': (1320, 595, 1945, 880)},
    'ferry_boat': {'l': (70, 195, 980, 455), 'r': (1020, 195, 1930, 455), 't': (70, 630, 980, 965), 'f': (1040, 655, 1465, 925), 'b': (1505, 655, 1930, 925)},
    'ferry_roro': {'t': (635, 210, 1365, 455), 'l': (35, 625, 705, 905), 'f': (735, 625, 975, 905), 'b': (1025, 625, 1265, 905), 'r': (1295, 625, 1965, 905)},
    'ferry_taxi': {'t': (70, 200, 960, 500), 'f': (1095, 170, 1450, 485), 'b': (1530, 170, 1885, 485), 'l': (70, 615, 975, 955), 'r': (1025, 615, 1930, 955)},
    'ferry_launch': {'t': (70, 180, 955, 465), 'f': (1095, 100, 1440, 465), 'b': (1535, 100, 1885, 465), 'l': (60, 595, 980, 975), 'r': (1020, 595, 1945, 975)},
    'bus_shelter': {'t': (720, 160, 1280, 470), 'l': (35, 655, 350, 975), 'f': (360, 655, 1000, 975), 'b': (1000, 655, 1640, 975), 'r': (1650, 655, 1965, 975)},
}
DARK = 170          # outline pixels are darker than this in every channel's minimum


def cutout(c):
    """RGBA copy with the white background (flood-filled from the border, so white paint inside the outline stays)
    made transparent."""
    c = c.convert('RGBA')
    px, W, H = c.load(), c.width, c.height
    bg = lambda p: min(p[:3]) > 232 and max(p[:3]) - min(p[:3]) < 14
    seen = bytearray(W * H)
    stack = [(x, y) for x in range(W) for y in (0, H - 1)] + [(x, y) for y in range(H) for x in (0, W - 1)]
    while stack:
        x, y = stack.pop()
        i = y * W + x
        if seen[i] or not bg(px[x, y]): continue
        seen[i] = 1
        px[x, y] = (255, 255, 255, 0)
        if x > 0: stack.append((x - 1, y))
        if x < W - 1: stack.append((x + 1, y))
        if y > 0: stack.append((x, y - 1))
        if y < H - 1: stack.append((x, y + 1))
    return c


def mask_box(im, box):
    """Tight box of the drawing inside a rough box, ignoring rows that are mostly line (ground lines)."""
    sx, sy = im.width / 2000, im.height / 1125
    x0, y0, x1, y1 = int(box[0] * sx), int(box[1] * sy), int(box[2] * sx), int(box[3] * sy)
    px = im.load()
    allrows = {y: [x for x in range(x0, x1) if min(px[x, y]) < DARK] for y in range(y0, y1)}
    cov = {y: len(xs) / (x1 - x0) for y, xs in allrows.items()}
    # a ground line is a long row with sparse rows just above and below it (a body row has full rows around it)
    thin = lambda y: cov[y] > 0.5 and cov.get(y - 4, 0) < 0.35 and cov.get(y + 4, 0) < 0.35
    rows = {y: xs for y, xs in allrows.items() if xs and not thin(y)}
    ys = sorted(rows)
    return (min(min(rows[y]) for y in ys), ys[0], max(max(rows[y]) for y in ys) + 1, ys[-1] + 1), rows


def largest_part(im, box, step=3):
    """Box of the largest connected drawing inside box (drops labels and bits of neighbouring views)."""
    px = im.load()
    x0, y0, x1, y1 = box
    W, H = (x1 - x0) // step + 1, (y1 - y0) // step + 1
    cell = [[any(min(px[min(x1 - 1, x0 + i * step + a), min(y1 - 1, y0 + j * step + b)]) < DARK for a in range(step) for b in range(step))
             for i in range(W)] for j in range(H)]
    seen, best = [[False] * W for _ in range(H)], None
    for j in range(H):
        for i in range(W):
            if not cell[j][i] or seen[j][i]: continue
            stack, n, bb = [(j, i)], 0, [i, j, i, j]
            seen[j][i] = True
            while stack:
                cj, ci = stack.pop(); n += 1
                bb = [min(bb[0], ci), min(bb[1], cj), max(bb[2], ci), max(bb[3], cj)]
                for dj in (-1, 0, 1):
                    for di in (-1, 0, 1):
                        nj, ni = cj + dj, ci + di
                        if 0 <= nj < H and 0 <= ni < W and cell[nj][ni] and not seen[nj][ni]:
                            seen[nj][ni] = True; stack.append((nj, ni))
            if not best or n > best[0]: best = (n, bb)
    bb = best[1]
    return (x0 + bb[0] * step, y0 + bb[1] * step, min(x1, x0 + (bb[2] + 1) * step), min(y1, y0 + (bb[3] + 1) * step))


def extent_at_row(rows, y_frac, box):
    ys = sorted(rows)
    y = ys[min(len(ys) - 1, int(len(ys) * y_frac))]
    return min(rows[y]), max(rows[y]) + 1


def top_at_col(im, box, x):
    px = im.load()
    for y in range(box[1], box[3]):
        if min(px[x, y]) < DARK: return y
    return box[1]


def save(im, box, name, width):
    c = im.crop(box)
    h = max(8, round(c.height * width / c.width))
    c.resize((width, h), Image.LANCZOS).save(os.path.join(OUT, name), quality=85, optimize=True, progressive=True)
    return name


def main():
    os.makedirs(OUT, exist_ok=True)
    man = {}
    for sheet, views in BUS.items():
        im = Image.open(os.path.join(SRC, sheet + '.png')).convert('RGB')
        out = {}
        for v, box in views.items():
            b, rows = mask_box(im, box)
            if v in 'lr':                      # body length at 65% height (below the mirrors), roof line near each end
                x0, x1 = extent_at_row(rows, 0.65, b)
                top = min(top_at_col(im, b, int(x0 + (x1 - x0) * f)) for f in (0.06, 0.94))
                out[v] = save(im, (x0, top, x1, b[3]), f'{sheet}_{v}.jpg', 1024)
            elif v in 'fb':                    # body width at the bumper, roof line beside the destination board
                x0, x1 = extent_at_row(rows, 0.78, b)
                top = top_at_col(im, b, int(x0 + (x1 - x0) * 0.1))
                out[v] = save(im, (x0, top, x1, b[3]), f'{sheet}_{v}.jpg', 256)
            else:                              # top view: length along the middle row, width across the middle column
                x0, x1 = extent_at_row(rows, 0.5, b)
                xm = (x0 + x1) // 2
                px = im.load()
                ys = [y for y in range(b[1], b[3]) if min(px[xm, y]) < DARK]
                out[v] = save(im, (x0, ys[0], x1, ys[-1] + 1), f'{sheet}_{v}.jpg', 1024)
        man[sheet] = out
    for sheet, views in AIR.items():
        im = Image.open(os.path.join(SRC, sheet + '.png')).convert('RGB')
        out = {}
        for v, box in views.items():
            b, _ = mask_box(im, box)
            b = largest_part(im, b)
            if v == 't':                       # symmetric about the nose: a neighbouring view can only intrude on the right
                px = im.load()
                y = next(y for y in range(b[1], b[3]) if any(min(px[x, y]) < DARK for x in range(b[0], b[2])))
                xs = [x for x in range(b[0], b[2]) if min(px[x, y]) < DARK]
                cx = (xs[0] + xs[-1]) / 2
                b = (b[0], b[1], int(round(2 * cx - b[0])), b[3])
            out[v] = save(im, b, f'{sheet}_{v}.jpg', 1024)
        man[sheet] = out
    for sheet, views in CUT.items():
        im = Image.open(os.path.join(SRC, sheet + '.png')).convert('RGB')
        out = {}
        for v, box in views.items():
            b, _ = mask_box(im, box)
            c = cutout(im.crop(b))
            w = 384 if sheet == 'bus_shelter' and v in 'lr' else 256 if v in 'fb' and not sheet.startswith('bus_') else 1024
            c = c.resize((w, max(8, round(c.height * w / c.width))), Image.LANCZOS)
            name = f'{sheet}_{v}.webp'
            c.save(os.path.join(OUT, name), quality=82, method=6)
            out[v] = [name, c.width, c.height]
        man[sheet] = out
    json.dump(man, open(os.path.join(OUT, 'manifest.json'), 'w'), indent=1)
    print('wrote', sum(len(v) for v in man.values()), 'textures to', OUT)


if __name__ == '__main__':
    main()
