"""The material of Reel Studio's logo, as a small renderer: satin grey cards and frosted glass panes standing in real
perspective on the same black square.

Cards are projected with a pinhole camera; their corners stay round on the screen, so a card seen almost edge-on turns
into a pill, as in Reel Studio's. The widths and strengths of every edge come from the light measured for that logo
(reel-studio-light.json, copied from its capas-luz.json). The glass really sees what stands behind it: the picture
behind is magnified, bent at the rim and blurred.
"""
import json, os
import numpy as np
from PIL import Image
from scipy.ndimage import gaussian_filter, map_coordinates
from scipy.spatial import cKDTree

HERE = os.path.dirname(os.path.abspath(__file__))
S = 1024
_L = json.load(open(f'{HERE}/reel-studio-light.json'))
_BG = np.array(_L['bg']) / 255
_SQ = np.array(_L['sq']) * S / 740

clamp = lambda v, a=0., b=1.: np.clip(v, a, b)
def smooth(a, b, v):
    t = clamp((v - a) / (b - a)); return t * t * (3 - 2 * t)
def mix(a, b, t): return a + (b - a) * t


# ---------- camera ----------
class Camera:
    """Looks along -z. A point at z = 0 keeps its size; z > 0 is nearer."""
    def __init__(self, dist=1500, at=(512, 512), eye=(0, 0)): self.d, self.at, self.eye = dist, at, eye
    def __call__(self, p):
        p = np.asarray(p, float); k = self.d / (self.d - p[..., 2])
        return np.stack([self.at[0] + self.eye[0] + (p[..., 0] - self.eye[0]) * k, self.at[1] + self.eye[1] + (p[..., 1] - self.eye[1]) * k], -1), k


def turn(p, yaw=0, pitch=0, roll=0):
    """yaw > 0 brings the left side nearer; pitch > 0 brings the bottom nearer; roll turns clockwise. Screen axes: y down."""
    p = np.asarray(p, float); a, b, c = np.radians([yaw, pitch, roll]); x, y, z = p[..., 0], p[..., 1], p[..., 2]
    x, y = x * np.cos(c) - y * np.sin(c), x * np.sin(c) + y * np.cos(c)
    y, z = y * np.cos(b) - z * np.sin(b), y * np.sin(b) + z * np.cos(b)
    x, z = x * np.cos(a) + z * np.sin(a), -x * np.sin(a) + z * np.cos(a)
    return np.stack([x, y, z], -1)


# ---------- shapes ----------
class Shape:
    """A convex outline with round corners, points clockwise on the screen."""
    def __init__(self, pts, r):
        p = np.array(pts, float); n = len(p); r = np.array([r] * n if np.isscalar(r) else r, float)
        if np.sum(p[:, 0] * np.roll(p[:, 1], -1) - np.roll(p[:, 0], -1) * p[:, 1]) < 0: p, r = p[[1, 0, 3, 2]], r[[1, 0, 3, 2]]     # seen from the back
        u = [(p[i - 1] - p[i]) / np.hypot(*(p[i - 1] - p[i])) for i in range(n)]
        v = [(p[(i + 1) % n] - p[i]) / np.hypot(*(p[(i + 1) % n] - p[i])) for i in range(n)]
        half = np.array([np.arccos(clamp(u[i] @ v[i], -1, 1)) / 2 for i in range(n)])
        side = [np.hypot(*(p[(i + 1) % n] - p[i])) for i in range(n)]
        for _ in range(60):                                        # corners that do not fit shrink until they do: a pill
            t = r / np.tan(half); f = np.ones(n)
            for i in range(n):
                j = (i + 1) % n; k = side[i] * .9995 / max(t[i] + t[j], 1e-9)
                if k < 1: f[i] = min(f[i], k); f[j] = min(f[j], k)
            if f.min() > .99999: break
            r = r * f
        t = r / np.tan(half); self.r = r; self.pts = p
        out, nrm, self.corner = [], [], []
        STEP = .35
        for i in range(n):
            m = u[i] + v[i]; m /= np.hypot(*m); o = p[i] + m * r[i] / np.sin(half[i]); s, e = p[i] + u[i] * t[i], p[i] + v[i] * t[i]
            a0 = np.arctan2(*(s - o)[::-1]); a1 = np.arctan2(*(e - o)[::-1]); a1 += 2 * np.pi * (a1 < a0)
            k = max(2, int(r[i] * (a1 - a0) / STEP)); a = np.linspace(a0, a1, k, endpoint=False); d = np.stack([np.cos(a), np.sin(a)], 1)
            self.corner.append(sum(map(len, out)) + k // 2); out.append(o + d * r[i]); nrm.append(d)
            j = (i + 1) % n; s2 = p[j] + u[j] * t[j]; w = s2 - e; l = np.hypot(*w); k = max(1, int(l / STEP)); f = np.arange(k)[:, None] / k
            out.append(e + w * f); nrm.append(np.repeat([[v[i][1], -v[i][0]]], k, 0))
        self.line, self.nrm = np.concatenate(out), np.concatenate(nrm)
        seg = np.hypot(*(np.roll(self.line, -1, 0) - self.line).T); self.arc = np.concatenate([[0], np.cumsum(seg)[:-1]]); self.length = seg.sum()
        self.tree = cKDTree(self.line); self.box = (*self.line.min(0), *self.line.max(0)); self.mid = p.mean(0)

    def at(self, g):
        """depth (inside > 0), outward normal, place along the outline."""
        if getattr(self, '_g', None) is g: return self._v
        q = np.stack([g.x.ravel(), g.y.ravel()], 1); dist, i = self.tree.query(q, workers=2); w = q - self.line[i]
        d = -np.einsum('ij,ij->i', w, self.nrm[i]); far = np.abs(d) < dist * .6; d = np.where(far, np.sign(d + 1e-9) * dist, d)
        f = lambda v: v.reshape(g.x.shape); self._g, self._v = g, (f(d), f(self.nrm[i, 0]), f(self.nrm[i, 1]), f(self.arc[i])); return self._v

    def lit(self, g, corner, before, after, shift=0):
        """1 at a corner, fading along the outline to both sides (px)."""
        a = self.at(g)[3] - self.arc[self.corner[corner]] - shift; a = (a + self.length / 2) % self.length - self.length / 2
        return np.where(a < 0, smooth(-before, 0, a), smooth(after, 0, a))


def card(cam, w, h, at=(0, 0, 0), yaw=0, pitch=0, roll=0, r=60, world=None):
    """A wide card. world: an extra function on its corners, for groups that turn together."""
    p = turn(np.array([(-w / 2, -h / 2, 0), (w / 2, -h / 2, 0), (w / 2, h / 2, 0), (-w / 2, h / 2, 0)]), yaw, pitch, roll) + np.array(at, float)
    if world: p = world(p)
    q, k = cam(p); s = Shape(q, r * k); s.k = k.mean(); return s


# ---------- the picture ----------
class Grid:
    def __init__(self, size, view=(0, 0, S)):
        self.n, self.s = size, size / view[2]; v = (np.arange(size) + .5) / self.s; self.x, self.y = np.meshgrid(v + view[0], v + view[1]); self.view = view
    def blur(self, m, sigma): return gaussian_filter(m, [sigma * self.s] * 2 + [0] * (m.ndim - 2), mode='nearest', truncate=3.2)
    def sample(self, m, x, y):
        c = [(y - self.view[1]) * self.s - .5, (x - self.view[0]) * self.s - .5]; return map_coordinates(m, c, order=1, mode='nearest')
    def cover(self, d): return clamp(d * self.s + .5)


def ground(g):
    v = clamp(g.y / S * 74, 0, 73.999); i = v.astype(int); b = mix(_BG[i], _BG[np.minimum(i + 1, len(_BG) - 1)], v - i); return np.repeat(b[..., None], 3, 2)
def square(g):
    a = np.arctan2(g.y - S / 2, g.x - S / 2) % (2 * np.pi); r = np.interp(a / (2 * np.pi) * len(_SQ), np.arange(len(_SQ) + 1), np.append(_SQ, _SQ[0]))
    return clamp((r - np.hypot(g.x - S / 2, g.y - S / 2)) * g.s + .5)


class Picture:
    def __init__(self, g, bare=False, k=1.):
        self.k = k                                # how thick the edges are: 1, or more in the small drawings
        self.g = g; self.c = np.zeros(g.x.shape + (3,)) if bare else ground(g); self.a = np.zeros(g.x.shape) if bare else np.ones(g.x.shape)
        self.light = np.zeros(g.x.shape)          # how bright the pieces are, for the glass that looks at them
    def put(self, c, a, light=None):
        t = a + self.a * (1 - a); m = np.maximum(t, 1e-6)[..., None]
        self.c = np.where(t[..., None] > 1e-6, (c * a[..., None] + self.c * (self.a * (1 - a))[..., None]) / m, 0); self.a = t
        if light is not None: self.light = self.light * (1 - a) + light * a

    # ---- a satin grey card ----
    def solid(self, s, tone, rim=None, bevel=10., shade=(), rimlight=None, side=None):
        """tone = (top, bottom) or a function of (u, v) in the box; shade = ((front shape, how much, how far), ...)."""
        bevel = bevel * self.k; g = self.g; d, nx, ny, _ = s.at(g); x0, y0, x1, y1 = s.box; v = clamp((g.y - y0) / (y1 - y0)); u = clamp((g.x - x0) / (x1 - x0))
        b = tone(u, v) if callable(tone) else mix(tone[0], tone[1], smooth(-.1, 1.05, v))
        for f, k, w in shade: b = b * (1 - k * smooth(w, -10, -f.at(g)[0]))
        up = clamp(-.62 * nx - .78 * ny) ** .8                                      # the edge that looks up and left
        if rimlight is not None: up = np.maximum(up * .35, rimlight)
        top = np.max(b); rim = mix(top, 1, .62) if rim is None else rim
        prof = smooth(bevel * 1.25, bevel * .45, d)                                 # a lit bevel with a soft inner end
        dip = np.exp(-((d - bevel * 1.55) / (bevel * .55)) ** 2) * .045 * up        # and a breath of shade under it
        b = b * (1 - dip) + (rim - b) * prof * (.10 + .84 * up)
        b = b * (1 - .10 * smooth(2.2, 0, d) * (1 - up)) + (1 - b) * .22 * smooth(2.4, .3, d) * up
        self.put(np.repeat(clamp(b)[..., None], 3, 2), g.cover(d), clamp(b))
        return self

    # ---- a frosted pane ----
    def glass(self, s, blur=26, mag=1.0, bend=0., gain=1., beam=None, beam_blur=None, embers=(), lit=None, body=(.205, .11), white=(.76, .81), warmth=1., line=.16, see=1., glow=1., shift=(0, 0), under=None, rim=1.):
        g = self.g; d, nx, ny, _ = s.at(g); x0, y0, x1, y1 = s.box; v = clamp((g.y - y0) / (y1 - y0)); D = np.maximum(d, 0)
        # what stands behind, through the thickness of the glass
        push = bend * np.exp(-D / 22); X = s.mid[0] + (g.x - s.mid[0]) / mag + nx * push - shift[0]; Y = s.mid[1] + (g.y - s.mid[1]) / mag + ny * push - shift[1]
        m = np.zeros(g.x.shape)
        if see: m = clamp(g.sample(g.blur(self.light, blur), X, Y) * gain / white[1]) * see
        if beam is not None:
            q = beam(g)
            if beam_blur: q = g.blur(q, beam_blur)
            m = 1 - (1 - m) * (1 - q)
        m = smooth(0, 1, clamp(m)) * .5 + clamp(m) * .5
        b = np.repeat(mix(body[0], body[1], smooth(0, 1, v))[..., None], 3, 2)
        if under: b = mix(b, mix(*under[1], v)[..., None], under[0](g)[..., None])                         # a second, dull thing behind: no colour of its own
        k = (warmth * (.27 * np.exp(-(D / 52) ** 1.6)))[..., None] * np.array([-1., -.12, 1.05])     # light splits near the rim; warmth may be a map
        w = np.repeat(mix(white[0], white[1], v)[..., None], 3, 2) * np.array([1, 1.004, 1.008])
        M = np.maximum(m, 1e-5)[..., None]; c = mix(b, w, M ** np.exp(k * 1.05))
        for e in embers:                                                            # (x, y, wide, high, strength): cream, then amber, as measured
            r = np.exp(-np.sqrt(((g.x - e[0]) / e[2]) ** 2 + ((g.y - e[1]) / e[3]) ** 2) ** 1.9)[..., None]
            peak = np.array([.745, .675, .555]) * max(e[4], 1); c = mix(c, np.maximum(c * np.array([1.13, 1.03, .86]), peak), min(e[4], 1) * r ** np.array([.95, 1.24, 1.55]))
        L = np.zeros(g.x.shape); up = s.arc[s.corner[2]] - s.arc[s.corner[1]]                # the lower corner lights only half of its side
        for (corner, before, after, k, *sh) in (lit if lit is not None else ((0, 330, 260, 1.), (2, min(330, up * .56), 330, .9))): L = np.maximum(L, k * s.lit(g, corner, before, after, *sh))
        K = self.k; band = clamp(1 - np.maximum(D - 7 * K, 0) / (27 * K)) ** 1.55 * L
        c = c + (np.array([.90, .90, .905]) - c) * (band * .93)[..., None] * (np.array([.90, .90, .905]) > c)
        c = c + (np.array([.93, .93, .93]) - c) * (clamp(1 - np.maximum(D - 4 * K, 0) / (20 * K)) ** 1.7 * m * (.22 + .30 * clamp(-.8 * nx - .4 * ny)))[..., None]
        edge = (smooth(2.3, .2, d) if K == 1 else smooth(16 * K, 7 * K, d)) * clamp(line + .75 * L); c = c + (rim - c) * edge[..., None]
        cover = g.cover(d); o = np.maximum(-d, 0); halo = (.30 * clamp(1 - o / 19) ** 1.6 + .15 * np.exp(-o / 2.6)) * L ** 1.3 * (1 - cover) * glow
        a = cover + halo; q = np.where(a[..., None] > 0, (c * cover[..., None] + .97 * halo[..., None]) / np.maximum(a, 1e-6)[..., None], 0)
        self.put(q, a, clamp(m * .8 + .15)); return self

    def image(self, rounded=True):
        a = self.a * square(self.g) if rounded else self.a; rng = np.random.default_rng(7); noise = rng.random(a.shape)[..., None]
        out = np.concatenate([clamp(self.c) * 255 + noise * .999, a[..., None] * 255 + .5], 2); return Image.fromarray(np.minimum(out, 255).astype('uint8'), 'RGBA')


# ---------- light that bends inside a pane ----------
def curve(t, pts):
    """A smooth line through (t, value) points."""
    px, py = np.array(pts, float).T; i = np.clip(np.searchsorted(px, t) - 1, 0, len(px) - 2); h = px[i + 1] - px[i]; f = clamp((t - px[i]) / h)
    m = np.zeros(len(py)); m[1:-1] = (py[2:] - py[:-2]) / (px[2:] - px[:-2])
    return (2 * f ** 3 - 3 * f * f + 1) * py[i] + (f ** 3 - 2 * f * f + f) * h * m[i] + (3 * f * f - 2 * f ** 3) * py[i + 1] + (f ** 3 - f * f) * h * m[i + 1]
def inside(s, g):
    """Where a point lies in a four-sided pane: u to the right, v down, 0..1, in its own perspective."""
    p = s.pts; A, b = [], []
    for (x, y), (u, v) in zip(p, [(0, 0), (1, 0), (1, 1), (0, 1)]): A += [[x, y, 1, 0, 0, 0, -u * x, -u * y], [0, 0, 0, x, y, 1, -v * x, -v * y]]; b += [u, v]
    h = np.linalg.solve(np.array(A), np.array(b)); w = h[6] * g.x + h[7] * g.y + 1
    return (h[0] * g.x + h[1] * g.y + h[2]) / w, (h[3] * g.x + h[4] * g.y + h[5]) / w
