"""Makes everything in this folder: 1.png to 6.png, 1-small.png to 6-small.png and hoja.png.

    /Users/andreii/Developer/thumbnail-board/.local/lab/venv/bin/python build.py [number ...]

material.py  the glass, the satin cards, the light and the black square, on Reel Studio's measurements
logos.py     the six drawings, large          small.py   the same six for 16 and 32 px
"""
import sys
import numpy as np
from concurrent.futures import ProcessPoolExecutor
from PIL import Image, ImageDraw, ImageFont
import logos, small
from material import *

ORDER = ['te', 'cajon', 'abanico', 'pareja', 'rueda', 'muro']        # the order they are recommended in: 1 to 6
REEL = logos.REEL

def make(i):
    name = ORDER[i - 1]; p = Picture(Grid(2 * S)); logos.ALL[name](p)
    half = lambda m: m.reshape(S, 2, S, 2, -1).mean((1, 3)); p.c, p.a, p.g = half(p.c), half(p.a[..., None])[..., 0], Grid(S)
    p.image().save(f'{HERE}/{i}.png', optimize=True); small.draw(name).save(f'{HERE}/{i}-small.png', optimize=True); return i

def sheet():
    BIG, GAP, PAD, STRIP = 456, 40, 48, 96; cell = BIG + 24 + STRIP; W = PAD * 2 + BIG * 4 + GAP * 3; H = PAD * 2 + cell * 2 + 56
    im = Image.new('RGB', (W, H), (33, 33, 36)); d = ImageDraw.Draw(im); font = ImageFont.truetype('/System/Library/Fonts/SFNS.ttf', 30)
    def put(x, y, icon, mark, n=None):
        big = icon.resize((BIG, BIG), Image.LANCZOS); im.paste(big, (x, y), big); y += BIG + 24; left = 44 if n else 0
        if n: d.text((x + 14, y + STRIP / 2), str(n), font=font, fill=(235, 235, 238), anchor='mm')
        w = (BIG - left - 12) // 2 if n else (BIG - 12) // 2
        for k, ground in enumerate(((53, 54, 58), (222, 225, 230))):
            X = x + left + k * (w + 12); panel = Image.new('L', (w * 4, STRIP * 4)); ImageDraw.Draw(panel).rounded_rectangle((0, 0, w * 4 - 1, STRIP * 4 - 1), 64, fill=255); im.paste(ground, (X, y), panel.resize((w, STRIP), Image.LANCZOS))
            c = X + (w - 160) // 2
            for s, m in ((64, icon.resize((64, 64), Image.LANCZOS)), (32, small.shrink(mark, 32)), (16, small.shrink(mark, 16))): im.paste(m, (c, y + (STRIP - s) // 2), m); c += s + 24
    load = lambda f: Image.open(f).convert('RGBA'); put(PAD, (H - cell) // 2, load(f'{REEL}/icon.png'), load(f'{REEL}/small.png'))
    for i in range(1, 7): put(PAD + (BIG + GAP) * (1 + (i - 1) % 3), PAD + (i - 1) // 3 * (cell + 56), load(f'{HERE}/{i}.png'), load(f'{HERE}/{i}-small.png'), i)
    im.save(f'{HERE}/hoja.png', optimize=True); print('hoja', im.size)

if __name__ == '__main__':
    with ProcessPoolExecutor(6) as ex: list(ex.map(make, [int(a) for a in sys.argv[1:]] or range(1, 7)))
    sheet()
