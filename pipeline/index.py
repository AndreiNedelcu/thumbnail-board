"""Everything the database needs to answer by itself, built from the store: one row per picture, per idea and per word."""
import json
from collections import Counter, defaultdict

import numpy as np
from skimage.color import lab2rgb

import lexicon
from words import COLOURS, SEEN, Lexicon, evidence, fold, pair

SIZE = 256                                      # of 1152: the directions in which the board's own pictures differ most


def hexes(palette):
    rgb = lab2rgb(np.array([[c[:3] for c in palette]]))[0]
    return [["%02x%02x%02x" % tuple(int(round(255 * v)) for v in p), round(c[3], 3)] for p, c in zip(rgb, palette)]


def vector(v): return "[" + ",".join(f"{x:.4f}" for x in v / np.linalg.norm(v)) + "]"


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


def build(store, ready, load, log=print):
    """→ (records, ideas, words) as the rows of the tables."""
    lex = Lexicon(store.rows("select word,idea from words"), store.rows("select idea,wider from wider"))
    keys = {i["id"]: evidence(i, m, r, lex) for i, m, r in ready}
    used = Counter(k for e in keys.values() for k in e if k[0] not in '"@')
    for e in keys.values():                                          # a pair of one single picture says no more than its two ideas
        for k in [k for k in e if "+" in k and k[0] not in '"@' and used[k] < 2]: del e[k]
    X = looks(store, [i["hash"] for i, _, _ in ready])
    records = [{"id": i["id"], "hash": i["hash"], "about": (i["title"] or "") + "\n" + (i["channel"] or ""), "record": r, "palette": hexes(m["palette"]), "look": vector(X[n]), "keys": keys[i["id"]]}
               for n, (i, m, r) in enumerate(ready)]

    book = phrasebook(ready, lex); texts = {}
    for k in used:
        if "+" in k and used[k] < 3: continue                      # a pair that is hardly there adds nothing to its two ideas
        said = [c.most_common(1)[0][0] for c in book[k].values() if c] if k in book else []
        if "+" in k:
            if said: texts[k] = said
        elif k in lex.known: texts[k] = [k, *said]
    V = text_looks(store, {t for ts in texts.values() for t in ts}, load)
    centre = store.kept("centre", lambda: np.mean([V[t] for ts in texts.values() for t in ts], 0))
    ideas = {k: {"idea": k, "look": vector(np.mean([V[t] for t in ts], 0) - centre), "label": None, "rank": None} for k, ts in texts.items()}
    for n, (k, label) in enumerate(offers(keys, ready, lex)):
        if k in ideas: ideas[k].update(label=label, rank=n)
    words = [{"word": w, "idea": k, "seen": k in SEEN} for w, k in lex.words.items() if k in used or k == "" or k in lex.core]
    log(f"index: {len(records)} pictures, {sum(map(len, keys.values()))} keys, {len(ideas)} ideas, {len(words)} words")
    return records, list(ideas.values()), words


# What the box can offer that is not a thing: how it is written there. Things take their name from the records.
OFFER = {
    "look": {"minimal": "minimalista", "illustration": "ilustración", "3d": "3D", "hand drawn": "dibujo a mano", "collage": "collage", "black and white": "blanco y negro", "screenshot": "captura de pantalla", "cinematic": "cinematográfico", "neon": "neón", "colorful": "colorido"},
    "layout": {"split": "pantalla dividida", "before and after": "antes y después", "comparison": "comparación", "close up": "primer plano", "big+text": "texto grande", "none+text": "sin texto", "grid": "cuadrícula", "crowd": "multitud"},
    "colour": {"background+" + c if "background" < c else c + "+background": "fondo " + n for c, n in (("yellow", "amarillo"), ("red", "rojo"), ("blue", "azul"), ("black", "negro"), ("white", "blanco"), ("green", "verde"), ("orange", "naranja"), ("purple", "morado"), ("pink", "rosa"))},
    "mark": {"arrow+red": "flecha roja", "arrow": "flecha", "circle": "círculo", "crossed out": "tachado", "glow": "brillo", "highlight": "resaltado", "pixelated": "pixelado", "torn paper": "papel rasgado", "speech bubble": "bocadillo", "magnifying glass": "lupa"},
    "person": {"person+surprise": "persona sorprendida", "person+point": "persona señalando", "camera+look": "mirando a cámara", "back": "de espaldas", "person+two": "dos personas", "doubt": "cara de duda", "laugh": "riendo"},
}
DULL = {"clothing", "clothes", "body", "body part", "furniture", "accessory", "accessories", "person", "color", "shape"}


def offers(keys, ready, lex, size=40):
    """[(idea, label)] to show when the search box opens: what this board has plenty of, taking turns between kinds."""
    strong = Counter(k for e in keys.values() for k, w in e.items() if w >= .7 and k[0] not in '"@')
    fits = lambda k: 10 <= strong[k] <= .3 * len(keys)
    things, names = Counter(), defaultdict(Counter)
    for r in (r for _, _, r in ready if r):
        for o in r["seen"]["objects"]:
            t = [x for x in lex.read(o["es"]) if x]
            if len(t) == 1 and o["weight"] >= 2:
                names[t[0]][o["es"].lower().strip(" .")] += 1
                if t[0] not in SEEN and not DULL & set(lex.wider.get(t[0], ())): things[t[0]] += 1
    kinds = [[(k, names[k].most_common(1)[0][0]) for k, n in things.most_common() if fits(k) and n >= 5]]
    kinds += [sorted(((k, l) for k, l in kind.items() if fits(k)), key=lambda x: -strong[x[0]]) for kind in OFFER.values()]
    out, taken = [], set()
    while any(kinds) and len(out) < size:
        for n in (0, 1, 0, 2, 3, 0, 4, 5):
            while kinds[n]:
                k, label = kinds[n].pop(0)
                if k not in taken: taken.add(k); out.append((k, label)); break
    return out[:size]
