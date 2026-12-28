"""Draws the three logo options of Thumbnail Board, in the material of Reel Studio's logo: grey pieces under a white
light, one frosted pane in front, black ground.

Every piece is painted as its own layer of a real Icon Composer document (icons/*.icon) with the automatic glass off,
as in Reel Studio's: Icon Composer's own glass adds dark outlines that the family does not have. The documents are then
rendered with Apple's ictool. The small mark is another drawing, flat, for 16 px.

Run: python design/logo/build.py   (needs numpy and Pillow, and Xcode for ictool; without Xcode it skips the renders)
"""
import json, os, shutil, subprocess, sys
import numpy as np
from PIL import Image

HERE = os.path.dirname(os.path.abspath(__file__))
ICTOOL = os.environ.get('ICTOOL', '/Applications/Xcode.app/Contents/Applications/Icon Composer.app/Contents/Executables/ictool')
S = 1024          # the canvas of an icon
SS = 2            # samples a side for each pixel

clamp = lambda v, a=0., b=1.: np.clip(v, a, b)
def smooth(a, b, v):
    t = clamp((v - a) / (b - a)); return t * t * (3 - 2 * t)
def mix(a, b, t): return a + (b - a) * t
def rgb(*v): return np.array(v, float)


# ---------- shapes: depth inside the outline (positive inside) and the outward normal ----------
class Shape:
    """A convex polygon, points clockwise on the screen, with round corners."""
    def __init__(self, pts, r):
        self.pts, self.r = np.array(pts, float), r
        p = self.pts; self.box = p[:, 0].min(), p[:, 1].min(), p[:, 0].max(), p[:, 1].max()
        n = len(p); lines = []
        for i in range(n):                                   # move every side inwards by the radius
            a, b = p[i], p[(i + 1) % n]; d = (b - a) / np.hypot(*(b - a)); nrm = np.array([d[1], -d[0]])
            lines.append((a - nrm * r, d))
        q = []
        for i in range(n):
            (a, u), (b, v) = lines[i - 1], lines[i]
            t = np.linalg.solve(np.array([u, -v]).T, b - a)[0]; q.append(a + u * t)
        self.core = np.array(q)

    def __call__(self, x, y):
        q, n = self.core, len(self.core); best = np.full(x.shape, 1e9); bx = np.zeros_like(x); by = np.zeros_like(x); inside = np.ones(x.shape, bool)
        for i in range(n):
            a, e = q[i], q[(i + 1) % n] - q[i]
            t = clamp(((x - a[0]) * e[0] + (y - a[1]) * e[1]) / (e @ e)); dx, dy = x - a[0] - e[0] * t, y - a[1] - e[1] * t
            d = np.hypot(dx, dy); near = d < best; best = np.where(near, d, best); bx = np.where(near, dx, bx); by = np.where(near, dy, by)
            inside &= (e[0] * (y - a[1]) - e[1] * (x - a[0])) > 0
        sign = np.where(inside, -1, 1); l = np.maximum(best, 1e-6)
        return self.r - sign * best, bx / l * sign, by / l * sign


def rect(x, y, w, h, r): return Shape([(x, y), (x + w, y), (x + w, y + h), (x, y + h)], r)
def quad(top, bottom, y0, y1, r): return Shape([(top[0], y0), (top[1], y0), (bottom[1], y1), (bottom[0], y1)], r)


# ---------- the material ----------
def lobe(nx, ny, deg, tight):
    """How much an edge faces a light that comes from `deg` (0 = right, 90 = down, on the screen)."""
    a = np.radians(deg); return clamp(nx * np.cos(a) + ny * np.sin(a)) ** tight


def solid(shape, x, y, tone, dark=None, fade=None):
    """A grey piece. tone = (top, bottom); dark = (x0, y0, x1, y1, how much): the shade of what stands in front."""
    d, nx, ny = shape(x, y); x0, y0, x1, y1 = shape.box; v = clamp((y - y0) / (y1 - y0))
    g = mix(tone[0], tone[1], smooth(0, 1, v))
    if dark: g = g * (1 - dark[4] * smooth(0, 1, ((x - dark[0]) * (dark[2] - dark[0]) + (y - dark[1]) * (dark[3] - dark[1])) / ((dark[2] - dark[0]) ** 2 + (dark[3] - dark[1]) ** 2)))
    lit = .30 + .70 * lobe(nx, ny, 235, 1.2) + .28 * lobe(nx, ny, 60, 2)
    top = max(tone)
    g = g - top * .13 * np.exp(-((d - 15) / 9) ** 2)                      # the edge bends the light: a darker band inside
    g = g + (1.06 - g) * clamp(lit * (.80 * np.exp(-(d / 3.2) ** 2) + .30 * np.exp(-(np.maximum(d, 0) / 9) ** 1.4))) * (.45 + .55 * top)
    c = np.repeat(g[..., None], 3, 2) * rgb(1, 1, 1.004)
    return c, clamp(d * SCALE + .5)


def pane(shape, x, y, light, warm, lights=((205, 1.6, 1.), (62, 2.4, .9)), body=(.205, .105)):
    """The frosted piece. `light` = 0..1, the lit thing behind it, already out of focus; `warm` = where the light splits."""
    d, nx, ny = shape(x, y); x0, y0, x1, y1 = shape.box; v = clamp((y - y0) / (y1 - y0))
    c = np.repeat(mix(body[0], body[1], v)[..., None], 3, 2)
    white = mix(rgb(.70, .705, .71), rgb(.84, .845, .85), v[..., None])
    c = c + (warm[..., None] * rgb(.60, .36, .13)) + clamp(warm - .55)[..., None] * rgb(.30, .55, .62)
    c = mix(c, white, light[..., None])
    lit = sum(k * lobe(nx, ny, a, t) for a, t, k in lights) + .10
    c = c * (1 - .30 * np.exp(-((d - 20) / 10) ** 2) * lit)[..., None]
    rim = clamp(lit * (.95 * np.exp(-(d / 2.6) ** 2) + .50 * np.exp(-(np.maximum(d, 0) / 11) ** 1.3)))
    c = c + (rgb(1, 1, 1) - c) * rim[..., None]
    cover = clamp(d * SCALE + .5)
    glow = clamp(lit * .42 * np.exp(np.minimum(d, 0) / 9)) * smooth(-30, -18, d) * (1 - cover)
    a = cover + glow; c = np.where(a[..., None] > 0, (c * cover[..., None] + glow[..., None]) / np.maximum(a, 1e-6)[..., None], 0)
    return c, a


def soft(v, w): return 1 / (1 + np.exp(-clamp(v / w, -30, 30)))


# ---------- the options ----------
def line(t, pts):
    """A smooth curve through (t, value) points, flat beyond both ends."""
    px, py = np.array(pts, float).T; i = np.clip(np.searchsorted(px, t) - 1, 0, len(px) - 2); h = px[i + 1] - px[i]; f = clamp((t - px[i]) / h)
    m = np.zeros(len(py)); m[1:-1] = (py[2:] - py[:-2]) / (px[2:] - px[:-2])
    return (2 * f ** 3 - 3 * f * f + 1) * py[i] + (f ** 3 - 2 * f * f + f) * h * m[i] + (3 * f * f - 2 * f ** 3) * py[i + 1] + (f ** 3 - f * f) * h * m[i + 1]


def play(shape, x, y, reach):
    """The light of a play button that comes in from the left, as in Reel Studio's pane."""
    x0, y0, x1, y1 = shape.box; h = y1 - y0; v = (y - y0) / h
    edge = x0 + line(v, [(0, .0), (.10, .07), (.22, .30), (.33, .68), (.41, .93), (.5, 1.03), (.59, .93), (.67, .68), (.78, .30), (.90, .07), (1, .0)]) * reach
    return edge - x


def ember(x, y, cx, cy, w, h):
    """The warm light at the far edge: cream in the middle, amber around."""
    r = np.sqrt(((x - cx) / w) ** 2 + ((y - cy) / h) ** 2); return .95 * np.exp(-r ** 2.4)


def bento():
    """One big 16:9 over a row of small ones: the board, and the one that stands out."""
    front, w, h = rect(172, 200, 680, 383, 88), 326, 184
    left, right = rect(172, 611, w, h, 58), rect(526, 611, w, h, 58)
    def paint_front(x, y):
        u = play(front, x, y, 312)
        return pane(front, x, y, soft(u, 13 + 9 * smooth(300, 480, x)), ember(x, y, 858, 392, 38, 100) + .34 * np.exp(-((u + 26) / 17) ** 2) * smooth(330, 195, x))
    return [('left', lambda x, y: solid(left, x, y, (.60, .80), (0, 690, 0, 611, .16))),
            ('right', lambda x, y: solid(right, x, y, (.30, .42), (0, 690, 0, 611, .22))),
            ('front', paint_front)]


def mosaic():
    """The wall, six pieces, and one that comes forward."""
    w, h, g = 288, 162, 24; x0, y0 = (S - 2 * w - g) / 2, (S - 3 * h - 2 * g) / 2
    tones = {(0, 0): (.46, .56), (1, 0): (.24, .31), (0, 1): (.68, .78), (0, 2): (.36, .46), (1, 2): (.17, .24)}
    cells = {k: rect(x0 + k[0] * (w + g), y0 + k[1] * (h + g), w, h, 50) for k in tones}
    front = rect(384, 366, 520, 292, 76)
    def tiles(x, y):
        c = np.zeros(x.shape + (3,)); a = np.zeros(x.shape)
        for k, s in cells.items():
            q, m = solid(s, x, y, tones[k], (480, 0, 384, 0, .35) if k == (0, 1) else None); c = mix(c, q, m[..., None]); a = np.maximum(a, m)
        return c, a
    def paint_front(x, y):
        u = play(front, x, y, 262)
        return pane(front, x, y, soft(u, 12 + 9 * smooth(480, 640, x)), ember(x, y, 910, 512, 36, 82) + .3 * np.exp(-((u + 22) / 15) ** 2) * smooth(500, 400, x))
    return [('tiles', tiles), ('front', paint_front)]


def stack():
    """Reel Studio's three layers, lying down: 16:9 pieces one behind the other."""
    front, mid, back = rect(176, 412, 672, 378, 84), rect(244, 312, 536, 300, 72), rect(322, 226, 380, 240, 62)
    def paint_front(x, y):
        edge = line(x, [(150, 800), (240, 770), (380, 628), (440, 582), (490, 570), (540, 582), (600, 626), (730, 716), (880, 760)]); h = y - edge
        return pane(front, x, y, soft(h, 14 + 8 * smooth(680, 570, y)), ember(x, y, 854, 560, 40, 92) + .32 * np.exp(-((h + 24) / 16) ** 2) * smooth(330, 200, x))
    return [('back', lambda x, y: solid(back, x, y, (.36, .48), (0, 244, 0, 330, .75))),
            ('middle', lambda x, y: solid(mid, x, y, (.68, .80), (0, 340, 0, 430, .22))),
            ('front', paint_front)]


OPTIONS = {'bento': bento, 'mosaic': mosaic, 'stack': stack}


# ---------- pictures ----------
def grid(size, view=(0, 0, S)):
    global SCALE
    n = size * SS; SCALE = n / view[2]
    v = (np.arange(n) + .5) / SCALE; return np.meshgrid(v + view[0], v + view[1])
def shrink(c, a):
    n = a.shape[0] // SS; f = lambda m: m.reshape(n, SS, n, SS, -1).mean((1, 3))
    al = f(a[..., None]); return f(c * a[..., None]) / np.maximum(al, 1e-6), al[..., 0]
def picture(c, a):
    rng = np.random.default_rng(7); noise = rng.random(a.shape)[..., None]      # hides the bands of the dark tones
    out = np.concatenate([clamp(c) * 255 + noise, a[..., None] * 255 + .5], 2); return Image.fromarray(np.minimum(out, 255).astype('uint8'), 'RGBA')
def ground(x, y): return np.repeat((mix(.19, .012, smooth(0, .68, y / S) ** .8))[..., None], 3, 2)
def over(layers, x, y, c, a):
    for _, f in layers:
        q, m = f(x, y); m = clamp(m); t = m + a * (1 - m)
        c = np.where(t[..., None] > 0, (q * m[..., None] + c * (a * (1 - m))[..., None]) / np.maximum(t, 1e-6)[..., None], 0); a = t
    return c, a
def squircle(x, y): return clamp((1 - ((np.abs(x / S * 2 - 1)) ** 5 + (np.abs(y / S * 2 - 1)) ** 5) ** .2) * S / 2 * SCALE + .5)


def on_ground(name, size):
    x, y = grid(size); return picture(*shrink(*over(OPTIONS[name](), x, y, ground(x, y), np.ones(x.shape))))
def loose(name, size, view):
    x, y = grid(size, view); return picture(*shrink(*over(OPTIONS[name](), x, y, np.zeros(x.shape + (3,)), np.zeros(x.shape))))


# ---------- the small marks: another drawing, on the pixels of a 16 px square ----------
# One pane, dark with a light edge, so it holds on a light tab and on a dark one; two greys that do too.
EDGE, DARK, LIT, G1, G2 = '#c9cacd', '#1b1b1d', '#ffffff', '#9a9b9f', '#737478'
def small(body): return f'<svg xmlns="http://www.w3.org/2000/svg" width="16" height="16" viewBox="0 0 16 16">{body}</svg>\n'
def box(x, y, w, h, r, fill): return f'<rect x="{x}" y="{y}" width="{w}" height="{h}" rx="{r}" fill="{fill}"/>'
def glass(x, y, w, h, r): return box(x, y, w, h, r, EDGE) + box(x + 1, y + 1, w - 2, h - 2, r - 1, DARK)
def beam(x, y, h, reach): return f'<path fill="{LIT}" d="M{x} {y + .4}c1 0 1.3.3 2 .7l{reach - 2.6} {h / 2 - 1.6:g}q.8.5 0 1l-{reach - 2.6} {h / 2 - 1.6:g}c-.7.4-1 .7-2 .7z"/>'
SMALL = {
    'bento': small(box(0, 11, 7.5, 4, 1.2, G1) + box(8.5, 11, 7.5, 4, 1.2, G2) + glass(0, 1, 16, 9, 2.5) + beam(1, 2, 7, 6)),
    'mosaic': small(box(0, 1, 7, 4, 1.2, G1) + box(8, 1, 7, 4, 1.2, G2) + box(0, 6, 7, 4, 1.2, G1) + box(0, 11, 7, 4, 1.2, G2) + box(8, 11, 7, 4, 1.2, G2) + glass(4, 4, 12, 8, 2.2) + beam(5, 5, 6, 5)),
    'stack': small(box(4, 1, 8, 5, 1.5, G2) + box(2, 3, 12, 6, 1.5, G1) + glass(0, 5, 16, 10, 2.5) + f'<path fill="{LIT}" d="M2 13 6 8.6q1-1 2 0L12.500 13z"/>'),
}


# ---------- the files ----------
VIEW = {'bento': (156, 141, 712), 'mosaic': (196, 151, 722), 'stack': (160, 156, 704)}   # the pieces on nothing, in a square
RIM = None
def base(x, y):
    c = ground(x, y)
    if RIM is not None: n = SS * S // RIM.shape[0]; c = c - np.kron(RIM, np.ones((n, n)))[..., None]
    return clamp(c), np.ones(x.shape)
def measure_rim(doc):
    """Icon Composer always lights the rim of the square, and the family's has none: how much, to take it away first."""
    global RIM
    out = f'{doc}.png'; export(doc, out, 'Default', S); x, y = grid(S); want = shrink(ground(x, y), np.ones(x.shape))[0][..., 1]
    got = np.asarray(Image.open(out).convert('RGBA'), float) / 255; os.remove(out)
    RIM = clamp((got[..., 1] - want) * (got[..., 3] > .98)) * (np.hypot(*np.meshgrid(*[np.linspace(-1, 1, S)] * 2)) > .8)
def export(doc, out, look, size, extra=()):
    subprocess.run([ICTOOL, doc, '--export-image', '--output-file', out, '--platform', 'iOS', '--rendition', look, '--width', str(size), '--height', str(size), '--scale', '1', *extra], check=True, stdout=subprocess.DEVNULL)


def document(name):
    out = f'{HERE}/icons/{name}.icon'; shutil.rmtree(out, ignore_errors=True); os.makedirs(f'{out}/Assets')
    x, y = grid(S); layers = [('base', base)] + OPTIONS[name]()
    for n, f in layers: picture(*shrink(*f(x, y))).save(f'{out}/Assets/{n}.png', optimize=True)
    hide = {'hidden-specializations': [{'value': False}, {'appearance': 'tinted', 'value': True}]}
    groups = [{'layers': [{'image-name': f'{n}.png', 'name': n, 'glass': False, **(hide if n == 'base' else {})}], 'shadow': {'kind': 'none', 'opacity': 0},
               'translucency': {'enabled': False, 'value': .5}, 'specular': False} for n, _ in reversed(layers)]
    black = {'solid': 'extended-gray:0.05000,1.00000'}
    json.dump({'fill-specializations': [{'value': black}, {'appearance': 'dark', 'value': black}], 'groups': groups, 'supported-platforms': {'squares': ['iOS', 'macOS']}},
              open(f'{out}/icon.json', 'w'), indent=2)
    return out


def main():
    for name in sys.argv[1:] or OPTIONS:
        doc = document(name)
        if os.path.exists(ICTOOL) and RIM is None: measure_rim(doc); document(name)
        out = f'{HERE}/{name}'; os.makedirs(out, exist_ok=True)
        loose(name, 512, VIEW[name]).save(f'{out}/mark.png', optimize=True)
        on_ground(name, 180).convert('RGB').save(f'{out}/apple-touch-icon.png', optimize=True)
        open(f'{out}/small.svg', 'w').write(SMALL[name])
        if os.path.exists(ICTOOL):
            for look, rendition, extra in (('icon', 'Default', []), ('clear', 'ClearLight', []), ('tinted', 'TintedDark', ['--tint-color', '0.6', '--tint-strength', '0.8'])):
                export(doc, f'{out}/{look}.png', rendition, 512, extra)
        print(name)


if __name__ == '__main__': main()
