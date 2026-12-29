"""Everything the database needs to answer by itself, built from the store: one row per picture, per idea and per word."""
import json
from collections import Counter, defaultdict

import numpy as np
from skimage.color import lab2rgb

import lexicon
from filters import picks
from pack import Grid
from words import COLOURS, QUALITY, SEEN, Lexicon, evidence, fold, pair

SIZE = 256                                      # of 1152: the directions in which the board's own pictures differ most


def hexes(palette):
    rgb = lab2rgb(np.array([[c[:3] for c in palette]]))[0]
    return [["%02x%02x%02x" % tuple(int(round(255 * v)) for v in p), round(c[3], 3)] for p, c in zip(rgb, palette)]


def numbers(v): return "[" + ",".join(f"{x:.4f}" for x in v) + "]"
def exact(v): return "[" + ",".join(f"{x:.5g}" for x in v) + "]"      # enough for a half-precision number to come back the same
def unit(v): return v / np.linalg.norm(v, axis=-1, keepdims=True)


def looks(store, hashes):
    """The pictures in the small space. The space is fixed once: a new one would change every row."""
    X = store.matrix("siglip2", hashes)
    B = store.kept("basis", lambda: np.linalg.svd(X, full_matrices=False)[2][:SIZE].astype(np.float32))
    return X @ B.T


def text_looks(store, texts, load):
    """{text: vector} in the same space. `load` gives the model and is only called for texts never seen."""
    have = {t for t, in store.rows("select text from texts")}; new = sorted(set(texts) - have)
    if new:
        V = load().texts(new) @ store.kept("basis").T
        with store.db: store.db.executemany("insert into texts values(?,?)", [(t, v.astype(np.float32).tobytes()) for t, v in zip(new, V)])
    got = {t: np.frombuffer(v, np.float32) for t, v in store.rows("select text,vec from texts")}
    return {t: got[t] for t in texts}


def phrasebook(ready, lex):
    """How the records write each idea and each pair, in both languages: {idea: {language: Counter of phrases}}."""
    book = defaultdict(lambda: {"es": Counter(), "en": Counter()})
    for r in (r for _, _, r in ready if r):
        for lang, text in lexicon.said(r):
            w = fold(text).split()
            if len(w) > 6: continue
            got = [x for x in lex.read(text) if x]
            if len(got) == 1: book[got[0]][lang][" ".join(w)] += 1
            elif len(got) == 2 and got[0] != got[1]: book[pair(*got)][lang][" ".join(w)] += 1
    return book


def build(store, ready, designs, load, log=print):
    """→ (records, ideas, words) as the rows of the tables. `designs`: {id: vector} from similar.py."""
    lex = Lexicon(store.rows("select word,idea from words"), store.rows("select idea,wider from wider"))
    keys = {i["id"]: evidence(i, m, r, lex) for i, m, r in ready}
    used = Counter(k for e in keys.values() for k in e if k[0] not in '"@')
    for e in keys.values():                                          # a pair of one single picture says no more than its two ideas
        for k in [k for k in e if "+" in k and k[0] not in '"@' and used[k] < 2]: del e[k]
    X = looks(store, [i["hash"] for i, _, _ in ready])

    book = phrasebook(ready, lex); texts = {}
    for k in used:
        if "+" in k and used[k] < 3: continue                      # a pair that is hardly there adds nothing to its two ideas
        said = [c.most_common(1)[0][0] for c in book[k].values() if c] if k in book else []
        if "+" in k:
            if said: texts[k] = said
        elif k in lex.known: texts[k] = [k, *said]
    V = text_looks(store, {t for ts in texts.values() for t in ts}, load)
    centre = store.kept("centre", lambda: np.mean([V[t] for ts in texts.values() for t in ts], 0))
    target = {k: np.mean([V[t] for t in ts], 0) - centre for k, ts in texts.items()}
    A = unit(np.stack(list(target.values()))); grid = Grid(store, unit(X), A); seen, wanted = grid.pictures(unit(X)), grid.ideas(A)
    records = [{"id": i["id"], "hash": i["hash"], "about": (i["title"] or "") + "\n" + (i["channel"] or ""), "record": r, "palette": hexes(m["palette"]), "look": exact(seen[n]), "design": numbers(designs[i["id"]]),
                "keys": {**keys[i["id"]], **dict.fromkeys(sorted("=" + p for p in picks(m, r, keys[i["id"]], lex)), 1)}}
               for n, (i, m, r) in enumerate(ready)]
    ideas = {k: {"idea": k, "look": exact(v), "label": None, "rank": None, "shown": None} for k, v in zip(target, wanted)}
    offered = offers(keys, ready, lex, ideas)
    for n, ((k, label), shown) in enumerate(zip(offered, best([k for k, _ in offered], ready, keys, X, target))): ideas[k].update(label=label, rank=n, shown=shown)
    words = [{"word": w, "idea": k, "seen": k in SEEN, "kind": "quality" if k in QUALITY else "thing" if k in lex.core else None} for w, k in lex.words.items() if k in used or k == "" or k in lex.core]
    log(f"index: {len(records)} pictures, {sum(map(len, keys.values()))} keys, {len(ideas)} ideas, {len(words)} words")
    return records, list(ideas.values()), words


# What the box can offer that is not a thing: how it is written there. Things take their name from the records. The colours have their own buttons.
OFFER = {
    "look": {"minimal": "Minimal", "illustration": "Illustration", "black and white": "Black and white", "hand drawn": "Hand drawn", "3d": "3D", "collage": "Collage", "screenshot": "Screenshot", "neon": "Neon", "cinematic": "Cinematic"},
    "layout": {"split": "Split in two", "before and after": "Before and after", "close up": "Close-up", "big+text": "Big text", "none+text": "No text", "aerial": "From above", "comparison": "Comparison", "grid": "Grid", "crowd": "Crowd"},
    "mark": {"arrow+red": "Red arrow", "circle": "Circle", "crossed out": "Crossed out", "highlight": "Highlight", "glow": "Glow", "torn paper": "Torn paper", "speech bubble": "Speech bubble", "magnifying glass": "Magnifying glass", "pixelated": "Pixelated"},
    "person": {"person+surprise": "Surprised person", "person+point": "Person pointing", "back": "From behind", "face to face": "Face to face", "laugh": "Laughing", "person+two": "Two people"},
}
DULL = {"clothing", "clothes", "body", "body part", "furniture", "accessory", "accessories", "person", "color", "shape"}


def offers(keys, ready, lex, known, size=24):
    """[(idea, label)] to show when the search box opens: what this board has plenty of, taking turns between kinds."""
    strong = Counter(k for e in keys.values() for k, w in e.items() if w >= .7 and k[0] not in '"@')
    fits = lambda k: k in known and strong[k] >= 10
    things, names = Counter(), defaultdict(Counter)
    for r in (r for _, _, r in ready if r):
        for o in r["seen"]["objects"]:
            t = [x for x in lex.read(o["en"]) if x]
            if len(t) == 1 and o["weight"] >= 2:
                names[t[0]][o["en"].strip(" .")] += 1
                if t[0] not in SEEN and not DULL & set(lex.wider.get(t[0], ())): things[t[0]] += 1
    kinds = [[(k, name[0].upper() + name[1:]) for k, n in things.most_common() if fits(k) and n >= 5 for name in [names[k].most_common(1)[0][0]]]]
    kinds += [[(k, l) for k, l in kind.items() if fits(k)] for kind in OFFER.values()]
    out, taken = [], set()
    while any(kinds) and len(out) < size:
        for n in (0, 1, 2, 0, 3, 4):
            while kinds[n]:
                k, label = kinds[n].pop(0)
                if k not in taken: taken.add(k); out.append((k, label)); break
    return out[:size]


def best(offered, ready, keys, X, target, size=5):
    """For each idea, the pictures that show it best: it is clearly there and it looks like it. The first ones never repeat."""
    U = X / np.linalg.norm(X, axis=1, keepdims=True); used = set()
    for k in offered:
        s = U @ target[k]; s = (s - s.mean()) / s.std() / 4 + [keys[i["id"]].get(k, -9) for i, _, _ in ready]
        ids = [ready[n][0]["id"] for n in np.argsort(-s)[:size * 6] if s[n] > 0]
        ids = ([i for i in ids if i not in used] or ids)[:size]; used.update(ids[:1]); yield ids
