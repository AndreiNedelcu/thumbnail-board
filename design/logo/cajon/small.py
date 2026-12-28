"""The same six for 16 and 32 px: other drawings, simpler, with thicker edges and no square, as Reel Studio's favicon."""
import sys
import numpy as np
from material import *
from logos import flat, fit, pill, funnel, rise, spot, sig, REEL

BOX = dict(wide=972, tall=972)
GLASS = dict(see=0, glow=0, line=.85, rim=.56, lit=(), body=(.16, .10), white=(.82, .86), warmth=1.2)      # a mid grey outline: it shows on a dark tab and on a light one

def te(p):
    cam = Camera(1500, (512, 512)); w = lambda q: turn(q, yaw=26)
    stem, bar = fit([pill(cam, 270, 600, (30, 130, -120), w), flat(cam, 800, 400, (0, -150, 60), r=100, world=w)], **BOX)
    p.solid(stem, (.54, .62), rim=.68); p.glass(bar, beam=funnel(bar, stem, .34, .40), **{**GLASS, 'white': (.70, .76), 'rim': .50})

def cajon(p):
    cam = Camera(900, (512, 620), (0, -560)); c = lambda z, w=600, h=356: flat(cam, w, h, (0, 0, z), pitch=22, r=84)
    mid, f = fit([c(-390), c(70, 600, 384)], **BOX)
    p.solid(mid, (.52, .60), rim=.70); p.glass(f, beam=rise(f, [(-.2, .66), (.0, .62), (.18, .52), (.34, .47), (.5, .57), (.66, .78), (.84, .99), (1, 1.1), (1.2, 1.2)], .035), embers=(spot(f, .73, .34, 100, 100, 1.25),), **GLASS)

def abanico(p):
    R = 82
    def leaf(a, k, w=600, h=360):
        q = np.array([(0, -h), (w, -h), (w, 0), (0, 0)], float) * k + np.array([-R, R]) * k; t = np.radians(a); return np.stack([q[:, 0] * np.cos(t) - q[:, 1] * np.sin(t), q[:, 0] * np.sin(t) + q[:, 1] * np.cos(t)], 1), R * k
    a, b, f = fit([leaf(-62, .96), leaf(-31, .98), leaf(0, 1)], **BOX)
    p.solid(a, (.40, .36), rim=.5, shade=((b, .3, 60),)); p.solid(b, (.60, .66), rim=.74)
    p.glass(f, beam=lambda g: (lambda u, v: sig((curve(clamp(u, -.2, 1.2), [(-.2, .84), (0, .74), (.2, .62), (.42, .48), (.62, .24), (.8, .0), (1, -.2), (1.2, -.3)]) - v) / .035))(*inside(f, g)), embers=(spot(f, 1, .46, 62, 100),), **GLASS)

def pareja(p, A=40):
    g = p.g; cam = Camera(900, (512, 512)); W = 860
    a, b = fit([flat(cam, W, W * .66, yaw=-A, r=104), flat(cam, W, W * .66, yaw=A, r=104)], **BOX)
    right = smooth(-1.2, 1.2, (g.x - 512) * g.s)
    p.solid(a, lambda u, v: mix(.62, .72, v) * mix(.76, 1, smooth(.46, .66, u)), rim=.76); before = p.c.copy(), p.a.copy(), p.light.copy()
    p.c[:], p.a[:], p.light[:] = 0, 0, 0; L = Picture(g, bare=True); L.solid(a, (.9, .9)); p.light = L.light
    p.glass(b, blur=20, gain=1.5, mag=.86, embers=((512, 512, 60, 260, 1.05),), **{**GLASS, 'see': 1})
    for n, v in zip(('c', 'a', 'light'), before): k = right[..., None] if v.ndim == 3 else right; setattr(p, n, v * k + getattr(p, n) * (1 - k))

def rueda(p, st=50, yaw=24):
    cam = Camera(1100, (512, 512)); h = 290; R = (h / 2 + 8) / np.tan(np.radians(st / 2)); w = lambda q: turn(q, yaw=yaw)
    c = lambda a, W=570, H=h, r=80, k=0: flat(cam, W, H, (0, (R + k) * np.sin(np.radians(a)), (R + k) * np.cos(np.radians(a)) - R), pitch=-a, r=r, world=w)
    u, d, f = fit([c(-st), c(st), c(0, 720, 372, 96, 90)], **BOX)
    p.solid(u, (.42, .46), rim=.56); p.solid(d, (.68, .60), rim=.70)
    p.glass(f, beam=rise(f, [(-.2, 1.3), (.0, 1.06), (.2, .82), (.38, .58), (.50, .52), (.63, .58), (.82, .84), (1, 1.06), (1.2, 1.3)], .035), embers=(spot(f, 1, .40, 62, 90),), **GLASS)

def muro(p, yaw=26):
    cam = Camera(1050, (478, 512)); w = lambda q: turn(q, yaw=yaw)
    a, b, f = fit([flat(cam, 380, 250, (-170, -140, 0), r=70, world=w), flat(cam, 380, 250, (-170, 140, 0), r=70, world=w), flat(cam, 560, 340, (90, 0, 190), r=96, world=w)], **BOX)
    p.solid(a, (.38, .42), rim=.52); p.solid(b, (.60, .68), rim=.76)
    p.glass(f, beam=rise(f, [(-.2, .42), (.0, .47), (.2, .55), (.4, .63), (.6, .78), (.8, 1.), (1, 1.15), (1.2, 1.2)], .035), embers=(spot(f, 1, .42, 62, 90),), **GLASS)

ALL = {'te': te, 'cajon': cajon, 'abanico': abanico, 'pareja': pareja, 'rueda': rueda, 'muro': muro}
def draw(name, size=64, over=8):
    p = Picture(Grid(size * over), bare=True, k=2.4); ALL[name](p); f = lambda m: m.reshape(size, over, size, over, -1).mean((1, 3))
    a = f(p.a[..., None]); c = f(p.c * p.a[..., None]) / np.maximum(a, 1e-6); return Image.fromarray((np.concatenate([clamp(c), a], 2) * 255 + .5).astype('uint8'), 'RGBA')
def shrink(im, s):
    """Averages on premultiplied colours, so no dark or light fringe appears."""
    a = np.asarray(im, float) / 255; a[..., :3] *= a[..., 3:]; n = im.size[0] // s; a = a.reshape(s, n, s, n, 4).mean((1, 3)); a[..., :3] /= np.maximum(a[..., 3:], 1e-6); return Image.fromarray((clamp(a) * 255 + .5).astype('uint8'), 'RGBA')

if __name__ == '__main__':
    ims = [Image.open(f'{REEL}/small.png').convert('RGBA')] + [draw(n) for n in ALL]; Z = 250
    o = Image.new('RGB', (len(ims) * (Z + 16) + 16, 3 * Z + 420), (53, 54, 58)); o.paste((222, 225, 230), (0, o.size[1] // 2, o.size[0], o.size[1])); H = o.size[1] // 2
    for j in (0, 1):
        for i, m in enumerate(ims):
            X, Y = 16 + i * (Z + 16), j * H + 16; b = m.resize((192, 192), 0); o.paste(b, (X, Y), b)
            for k, s in enumerate((32, 16)): t = shrink(m, s); o.paste(t, (X + 200, Y + k * 44), t); t = t.resize((s * 6 if s == 32 else 128,) * 2, 0); o.paste(t, (X + (0 if s == 32 else 0), Y + (200 if s == 32 else 400)), t)
    o.save(sys.argv[1])
