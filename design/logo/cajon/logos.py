"""The six logos of Thumbnail Board, large. Each one is a function that places its cards and lights them.

python logos.py out.png size name ...     a quick look, beside Reel Studio's
"""
import sys
import numpy as np
from concurrent.futures import ProcessPoolExecutor
from PIL import Image
from material import *

REEL = f'{HERE}/../reel-studio'
sig = lambda v: 1 / (1 + np.exp(-clamp(v, -30, 30)))


# ---------- placing ----------
def flat(cam, w, h, at=(0, 0, 0), yaw=0, pitch=0, roll=0, r=60, world=None):
    p = turn(np.array([(-w / 2, -h / 2, 0), (w / 2, -h / 2, 0), (w / 2, h / 2, 0), (-w / 2, h / 2, 0)]), yaw, pitch, roll) + np.array(at, float)
    q, k = cam(world(p) if world else p); return q, r * k
def fit(cards, wide=None, tall=None, at=(512, 512)):
    """Scales and centres the whole drawing: the box of its outlines, corners included, is exactly this."""
    b = np.array([Shape(*c).box for c in cards]); lo, hi = b[:, :2].min(0), b[:, 2:].max(0)
    s = min(wide / (hi - lo)[0] if wide else 9, tall / (hi - lo)[1] if tall else 9); o = np.array(at) - (lo + hi) / 2 * s
    out = [Shape(q * s + o, np.asarray(r) * s) for q, r in cards]; fit.s, fit.o = s, o; return out


# ---------- light inside a pane ----------
def rise(s, pts, soft=.05):
    """Light that comes up from the bottom edge: pts = (across, height of its border), 0..1."""
    return lambda g: (lambda u, v: sig((v - curve(clamp(u, -.2, 1.2), pts)) / soft))(*inside(s, g))
def spot(s, g_u, g_v, w, h, k=.95):
    """A warm light at a place of the pane."""
    p = s.pts; a = p[0] + (p[1] - p[0]) * g_u; b = p[3] + (p[2] - p[3]) * g_u; q = a + (b - a) * g_v; return (q[0], q[1], w, h, k)


def pill(cam, w, h, at, world, r=None):
    """A card so turned that it is only a pill: its box on the screen, with straight sides."""
    q, k = flat(cam, w, h, at, world=world, r=1); x0, y0, x1, y1 = q[:, 0].min(), q[:, 1].min(), q[:, 0].max(), q[:, 1].max(); y1 = q[2:, 1].mean()
    return np.array([(x0, y0), (x1, y0), (x1, y1), (x0, y1)]), (x1 - x0) / 2
def funnel(s, stem, left, right, soft=.034):
    """Light that comes in at the bottom, as wide as the stem and right above it, leans to the middle and opens towards the top edge."""
    p = s.pts; k = np.hypot(*(p[2] - p[1])) / np.hypot(*(p[3] - p[0]))
    def at(x): t = (x - p[3][0]) / (p[2][0] - p[3][0]); return t / (t + (1 - t) / k)          # place on the bottom edge, in its perspective
    a, b = at(stem.box[0]), at(stem.box[2]); mid, half = (a + b) / 2, (b - a) / 2 * .92
    side = lambda w: [(-.3, w * 1.02), (.0, w), (.16, w * .90), (.34, max(w * .53, half * 1.55)), (.5, half * 1.32), (.74, half * 1.02), (1.3, half)]
    def f(g):
        u, v = inside(s, g); v = clamp(v, -.3, 1.3); m = mid + (.45 - mid) * smooth(1, .1, v); return sig((np.where(u < m, curve(v, side(left)), curve(v, side(right))) - np.abs(u - m)) / soft)
    return f


# ---------- the T: a wide pane on its stem, and the light inside draws the letter again ----------
def te(p):
    cam = Camera(1050, (512, 512)); w = lambda q: turn(q, yaw=33)
    back, stem, bar = fit([pill(cam, 218, 560, (52, 88, -430), w), pill(cam, 226, 610, (52, 104, -190), w), flat(cam, 740, 336, (0, -150, 60), r=88, world=w)], tall=748, at=(512, 512))
    p.solid(back, (.46, .42), bevel=9, shade=((stem, .55, 90),)); p.solid(stem, (.62, .85))
    p.glass(bar, see=0, beam=funnel(bar, stem, .42, .50), embers=(spot(bar, 1, .56, 34, 74),))


# ---------- the drawer: wide cards one behind the other, and the front one shows a picture ----------
def cajon(p):
    cam = Camera(900, (512, 620), (0, -560)); c = lambda z, w=600: flat(cam, w, w * 9 / 16, (0, 0, z), pitch=22, r=80)
    back, mid, f = fit([c(-590), c(-275), c(70)], wide=736)
    p.solid(back, (.40, .36), bevel=9, shade=((mid, .5, 80),)); p.solid(mid, (.62, .80))
    p.glass(f, see=0, beam=rise(f, [(-.2, .62), (.0, .61), (.18, .53), (.34, .49), (.5, .575), (.66, .765), (.84, .97), (1, 1.08), (1.2, 1.2)], .05), embers=(spot(f, .745, .335, 56, 56, 1.2),))


# ---------- the wall: the collection standing in perspective, and one picture that comes forward ----------
def muro(p, yaw=29):
    cam = Camera(1050, (478, 512)); w = lambda q: turn(q, yaw=yaw); gx, gy, tw, th = 306, 190, 280, 164
    T = {(0, 0): .36, (1, 0): .46, (0, 1): .52, (1, 1): .40, (0, 2): .86, (1, 2): .60}
    s = fit([flat(cam, 520, 292, (112, 0, 190), r=82, world=w)] + [flat(cam, tw, th, ((i - .5) * gx, (j - 1) * gy, 0), r=50, world=w) for i, j in T], wide=768)
    f = s[0]
    for c, t in zip(s[1:], T.values()): p.solid(c, (t * .82, t), bevel=9, shade=((f, .5, 70),))
    p.glass(f, see=0, beam=rise(f, [(-.2, .42), (.0, .47), (.2, .56), (.4, .63), (.6, .76), (.8, .96), (1, 1.1), (1.2, 1.2)], .055), embers=(spot(f, 1, .42, 32, 72),))


# ---------- the pair: two equal cards cross, and each is seen in the other ----------
def pareja(p, A=46):
    g = p.g; cam = Camera(1000, (512, 512)); W = 880
    a, b = fit([flat(cam, W, W * 9 / 16, yaw=-A, r=104), flat(cam, W, W * 9 / 16, yaw=A, r=104)], wide=764)
    right = smooth(-1.2, 1.2, (g.x - 512) * g.s); q = Picture(g, bare=True); q.glass(b, see=0); p.put(q.c, q.a * right)
    p.solid(a, lambda u, v: mix(.62, .88, v) * mix(.66, 1, smooth(.42, .78, u))); before = p.c.copy(), p.a.copy(), p.light.copy()
    p.glass(b, blur=26, gain=1.3, embers=((514, 512, 24, 900, 1.),))
    for n, v in zip(('c', 'a', 'light'), before): k = right[..., None] if v.ndim == 3 else right; setattr(p, n, v * k + getattr(p, n) * (1 - k))


# ---------- the wheel: the collection turns, and the one in front is the one you get ----------
def rueda(p, st=45, yaw=30):
    cam = Camera(1000, (512, 512)); h = 262; R = (h / 2 + 8) / np.tan(np.radians(st / 2)); w = lambda q: turn(q, yaw=yaw)
    c = lambda a, W=590, H=h, r=72, k=0: flat(cam, W, H, (0, (R + k) * np.sin(np.radians(a)), (R + k) * np.cos(np.radians(a)) - R), pitch=-a, r=r, world=w)
    u, d, f = fit([c(-st), c(st), c(0, 720, 344, 90, 90)], wide=742)
    p.solid(u, (.40, .56), shade=((f, .45, 60),)); p.solid(d, (.86, .70), shade=((f, .20, 46),))
    p.glass(f, see=0, beam=rise(f, [(-.2, 1.2), (.0, 1.0), (.2, .80), (.38, .62), (.50, .575), (.63, .62), (.82, .82), (1, 1.0), (1.2, 1.2)], .052), embers=(spot(f, 1, .44, 34, 76),))


# ---------- the fan: wide cards opened in the hand ----------
def abanico(p, angles=((-60, .95), (-30, .975), (0, 1))):
    R = 82                                          # all of them turn around the centre of the same round corner, so nothing sticks out there
    def leaf(a, k, w=600, h=338):
        q = np.array([(0, -h), (w, -h), (w, 0), (0, 0)], float) * k + np.array([-R, R]) * k; t = np.radians(a); return np.stack([q[:, 0] * np.cos(t) - q[:, 1] * np.sin(t), q[:, 0] * np.sin(t) + q[:, 1] * np.cos(t)], 1), R * k
    *s, f = fit([leaf(*a) for a in angles], wide=764)
    p.solid(s[0], (.46, .38), shade=((s[1], .5, 90),)); p.solid(s[1], (.60, .84))
    p.glass(f, see=0, beam=lambda g: (lambda u, v: sig((curve(clamp(u, -.2, 1.2), [(-.2, .84), (0, .74), (.2, .61), (.42, .50), (.62, .28), (.8, .06), (1, -.12), (1.2, -.2)]) - v) / .05))(*inside(f, g)), embers=(spot(f, 1, .46, 36, 84),))


ALL = {'te': te, 'cajon': cajon, 'abanico': abanico, 'pareja': pareja, 'rueda': rueda, 'muro': muro}
def render(a): p = Picture(Grid(a[1])); a[0](p); return p.image()
def look(names, size, out, cols=4):
    rs = Image.open(f'{REEL}/icon.png').convert('RGBA')
    with ProcessPoolExecutor(8) as ex: ims = [rs.resize((size, size), 3)] + list(ex.map(render, [(ALL[n], size) for n in names]))
    G = 24; rows = -(-len(ims) // cols); H = size + 70; im = Image.new('RGB', (cols * (size + G) + G, rows * (H + G) + G), (26, 26, 28))
    for i, m in enumerate(ims):
        x, y = G + i % cols * (size + G), G + i // cols * (H + G); im.paste(m, (x, y), m); X = x
        for s in (64, 32, 16): t = m.resize((s, s), 1); im.paste(t, (X, y + size + 6), t); X += s + 12
    im.save(out)
if __name__ == '__main__': look(sys.argv[3:] or list(ALL), int(sys.argv[2]), sys.argv[1])
