"""Similar = the same design, not the same topic. For every thumbnail, up to 60 others, best first and varied.

Six signals are compared one by one, each put on the same scale (how unusual a likeness is for this thumbnail), and added.
The weights come from marks by the owner and by blind judges. Many others do as well: these are half way between the best for the judges and the ones
of the lab, which keep more of what the owner marked. The record was tried too and added nothing.
Then each pick must look like the query without repeating what is already in the list.
"""
import json

import numpy as np
from scipy.ndimage import gaussian_filter
from skimage.color import rgb2lab

WEIGHTS = {"dinov2": .27, "text": .20, "csd": .17, "faces": .13, "palette": .12, "siglip2": .11}
SIZE, VARIETY, PER_CHANNEL, SAME = 60, .28, 2, .90
W, H = 16, 9


def unit(v):
    n = np.linalg.norm(v)
    return v / n if n > 0 else v


def near(value, steps, width):
    """A number as closeness to a few steps, so that near amounts look alike and far ones do not."""
    return unit(np.exp(-((value - np.array(steps)) ** 2) / (2 * width * width)))


def paint(grid, box, value):
    x, y, w, h = box; rows, cols = grid.shape
    grid[int(max(0, y) * rows):int(np.ceil(min(1, y + h) * rows)), int(max(0, x) * cols):int(np.ceil(min(1, x + w) * cols))] += value


def text_map(boxes):
    """Where the words are, how much they cover, how big the biggest is and how many blocks there are."""
    boxes = [b for b in boxes if b[1] >= .3]
    big = [b for b in boxes if b[5] >= .03]                       # tiny interface text does not define a design
    g = np.zeros((H * 4, W * 4))
    for b in big: paint(g, b[2:], min(b[5] / .12, 2.5))
    g = gaussian_filter(g.reshape(H, 4, W, 4).mean((1, 3)), .9)
    area = sum(b[4] * b[5] for b in big)
    return unit(np.concatenate([
        unit(g.ravel()) * (area > .002),
        near(area ** .5, [0, .15, .3, .45, .6, .8], .09) * .9,
        near(max([b[5] for b in boxes], default=0), [0, .08, .16, .25, .35, .5], .05) * .9,
        near(min(sum(b[5] >= .05 for b in boxes), 6), [0, 1, 2, 3, 4, 6], .7) * .45]))


def _anchors():
    """Evenly spread CIELAB colours, without the ones no screen can show."""
    a = np.array([[l, a, b] for l in (12, 35, 58, 82, 97) for a in (-60, -30, 0, 30, 60) for b in (-60, -30, 0, 30, 60, 85)], float)
    real = rgb2lab(np.stack(np.meshgrid(*[np.linspace(0, 1, 9)] * 3, indexing="ij"), -1).reshape(1, -1, 3))[0]
    return a[[np.min(((real - p) ** 2).sum(1)) < 400 for p in a]]


ANCHORS = _anchors()


def palette_vector(colours):
    v = np.zeros(len(ANCHORS))
    for l, a, b, share in colours:
        k = np.exp(-(((ANCHORS - [l, a, b]) * [.8, 1.1, 1.1]) ** 2).sum(1) / (2 * 16 ** 2))
        v += share ** .6 * unit(k) * (1 + min(np.hypot(a, b), 70) / 50)     # vivid colours define a design more than greys
    return unit(v)


def face_map(faces):
    g = np.zeros((H, W)); n = np.zeros(5); n[min(len(faces), 4)] = .8
    for f in faces: paint(g, f, 1)
    return unit(np.concatenate([unit(gaussian_filter(g, 1).ravel()), n]))


def signals(store, ready):
    hashes = [i["hash"] for i, _, _ in ready]
    X = {m: store.matrix(m, hashes) for m in ("csd", "dinov2", "siglip2")}
    for name, make in (("text", text_map), ("palette", palette_vector), ("faces", face_map)):
        X[name] = np.stack([make(m[name]) for _, m, _ in ready]).astype(np.float32)
    return X


def designs(store, X, size=256):
    """The same likeness in one short vector per picture, so that the database can say how alike any two are: the higher their product, the more.
    It keeps 17 of the 20 most alike. The space is fixed once for these weights: a new one would change every row."""
    def space():
        n = len(X["text"]); some = np.random.default_rng(0).permutation(n)[:400]
        scale = {k: (w / (X[k][some] @ X[k].T).std()) ** .5 for k, w in WEIGHTS.items()}
        V = np.linalg.svd(np.concatenate([scale[k] * X[k] for k in WEIGHTS], 1), full_matrices=False)[2][:size]
        return (V * np.concatenate([np.full(X[k].shape[1], scale[k]) for k in WEIGHTS])).astype(np.float32)
    name = "design " + json.dumps(WEIGHTS)
    with store.db: store.db.execute("delete from kept where name like 'design %' and name<>?", (name,))
    return np.concatenate([X[k] for k in WEIGHTS], 1) @ store.kept(name, space).T


def closeness(X, weights=WEIGHTS):
    """(design likeness, plain likeness to tell repeats) of every pair."""
    S = {k: X[k] @ X[k].T for k in X}
    n = len(next(iter(S.values()))); total = np.zeros((n, n), np.float32)
    for k, w in weights.items():
        s = S[k].copy(); np.fill_diagonal(s, np.nan)
        total += w * np.nan_to_num((s - np.nanmean(s, 1, keepdims=True)) / np.nanstd(s, 1, keepdims=True))
    alike = (.36 * S["csd"] + .36 * S["dinov2"] + .25 * S["siglip2"]) / .97
    return total, alike


def pick(q, total, alike, channels, videos, size=SIZE):
    score = total[q].copy(); score[q] = -9
    c = np.argsort(-score)[:size * 5]
    c = c[[videos[j] != videos[q] for j in c]]                    # the other thumbnails of the same A/B test are not a find
    s, A = (1 - VARIETY) * score[c] / score[c[0]], alike[np.ix_(c, c)]
    seen, open_, out, count = np.zeros(len(c)), np.ones(len(c), bool), [], {}
    while len(out) < size and open_.any():
        k = int(np.argmax(np.where(open_, s - VARIETY * seen, -np.inf))); open_[k] = False; j = int(c[k])
        if seen[k] > SAME or count.get(channels[j], 0) >= PER_CHANNEL * (1 + len(out) // 20): continue
        count[channels[j]] = count.get(channels[j], 0) + 1; out.append(j); seen = np.maximum(seen, A[k])
    return out


def lists(X, ready, size=SIZE):
    """{id: [ids]} for the whole board. It takes seconds, so it is always worked out whole and only what changed is sent."""
    total, alike = closeness(X)
    ids = [i["id"] for i, _, _ in ready]; channels = [i["channel"] or i["id"] for i, _, _ in ready]; videos = [i["video_id"] for i, _, _ in ready]
    return {ids[q]: [ids[j] for j in pick(q, total, alike, channels, videos, size)] for q in range(len(ids))}
