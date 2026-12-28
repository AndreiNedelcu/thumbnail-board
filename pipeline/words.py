"""Turns a record and its measurements into what a search can hit: { key: how well it answers, 0 to 1 }.

Keys
  arrow        the idea, whatever the word or the language: flecha, flechas, arrow, arrows (ideas.txt, lexicon.json)
  arrow+red    two ideas that belong together: a red arrow, not an arrow and something red (alphabetical order)
  "dead        that very word, read on the picture or in the title or the channel
  @vox         everything of that channel
A colour alone is worth the area it covers, never a mention.
`fold` and the reading of phrases are the same in the database (tb2_fold, tb2_search): change both or neither.
"""
import json, re
from pathlib import Path

import numpy as np

from record import BLANK

HERE = Path(__file__).resolve().parent
COLOURS = ("red", "orange", "yellow", "green", "blue", "purple", "pink", "brown", "black", "white", "gray")
PEOPLE = ("man", "woman", "child", "person")
# Ideas that are only true when they are seen: the word SIMPLE on a picture does not make it minimal, nor WOMEN put a woman in it.
SEEN = {*COLOURS, *PEOPLE, *"baby crowd face hand two three none big small left right top bottom center back light dark colorful background text split look point hold up down minimal photo portrait montage collage cinematic illustration drawing cartoon blur glow border circle serious calm number question".split(), "3d", "hand drawn", "black and white", "close up"}
# Of the ideas chosen by hand, the ones that say how a thing is or what it does: "without a red arrow" takes away the red ones, "without arrow, red" does not.
QUALITY = {*COLOURS, *"big small left right top bottom center back up down light dark colorful plain look point hold aerial minimal surprise serious smile laugh fear anger sad disgust doubt think tired talk blur neon".split(), "black and white", "close up", "hand drawn", "3d"}
LONGEST = 4                                     # words in the longest phrase that is one idea
_FOLD = str.maketrans("áàäâãåéèëêíìïîóòöôõúùüûñç", "aaaaaaeeeeiiiiooooouuuunc", "’'")
_CUT = re.compile(r"[^a-z0-9$%€+#]+")


def fold(text): return _CUT.sub(" ", re.sub("['’]s\\b", "", (text or "").lower()).translate(_FOLD)).strip()


def pair(a, b): return "+".join(sorted((a, b)))


def ideas():
    """ideas.txt → ({word or phrase: idea}, {idea: [wider ideas]}). An empty idea is a word to skip."""
    words, wider = {}, {}
    for line in open(HERE / "ideas.txt"):
        line = line.strip()
        if not line or line[0] == "#": continue
        if line[0] == ">":
            for p in line[1:].split(","):
                p = p.strip(); a = next(t for t in sorted(set(words.values()), key=len, reverse=True) if p.startswith(t + " "))
                wider.setdefault(a, []).append(p[len(a) + 1:])
            continue
        term, _, rest = line.partition(":"); term = "" if term == "-" else term
        for w in ([term] if term else []) + rest.split(","): words.setdefault(fold(w), term)
    return words, wider


class Lexicon:
    """Every known word and its idea: ideas.txt first, then lexicon.json (made by lexicon.py), then what this Mac has learnt since."""
    def __init__(self, learnt=(), wider=()):
        core, self.wider = ideas(); self.core = set(core.values()) - {""}
        f = HERE / "lexicon.json"; more = json.load(open(f)) if f.exists() else {"words": {}, "wider": {}}
        self.words = {**{w: core.get(t, t) for w, t in {**dict(learnt), **more["words"]}.items()}, **core}; self.known = set(self.words.values()) - {""}
        for idea, w in [*more["wider"].items(), *((i, [x for x in w.split(",") if x]) for i, w in wider)]:
            if idea not in core: self.wider.setdefault(idea, [core.get(g, g) for g in w])

    def pieces(self, text):
        """Text → [(idea or None for a word that says nothing, how it was written)], the longest known phrase first."""
        w = fold(text).split(); out = []; i = 0
        while i < len(w):
            for k in range(min(LONGEST, len(w) - i), 0, -1):
                p = " ".join(w[i:i + k])
                if p in self.words or k == 1: out.append((self.words.get(p, p) or None, p)); break
            i += k
        return out

    def read(self, text): return [idea for idea, _ in self.pieces(text)]


# ---- colour ----------------------------------------------------------------------------------------------------------
HUE = {"red": (18, 42), "orange": (43, 72), "yellow": (73, 108), "green": (109, 188), "blue": (210, 300), "purple": (293, 330), "pink": (331, 378)}


def ramp(x, a, b): return min(1.0, max(0.0, (x - a) / (b - a)))


def share_of(colour, palette):
    """How much of the picture is this colour, 0 to 1."""
    total = 0.0
    for L, a, b, w in palette:
        c = float(np.hypot(a, b)); h = float(np.degrees(np.arctan2(b, a))) % 360
        if colour == "black": k = ramp(-L, -22, 0) * (c < 14)
        elif colour == "white": k = ramp(L, 82, 92) * (c < 10)
        elif colour == "gray": k = (28 < L < 80) * (c < 9)
        elif colour == "brown": k = (18 < L < 50) * (35 < h < 80) * (12 < c < 48)
        else:
            lo, hi = HUE[colour]; h = h if h >= lo or hi <= 360 else h + 360
            k = (lo <= h <= hi) * ramp(c, 24, 44) * (L > 16)
            if colour == "red": k *= ramp(c, 32, 52) * (L < 68)
            if colour == "orange": k *= ramp(c, 42, 58) * (L > 45)
            if colour == "yellow": k *= L > 58
        total += w * k
    return total


# ---- the record ------------------------------------------------------------------------------------------------------
GRADE = (0, .15, .5, .85, 1)
PLACES = {"left": ("left", "top_left", "bottom_left"), "right": ("right", "top_right", "bottom_right"), "top": ("top", "top_left", "top_right"), "bottom": ("bottom", "bottom_left", "bottom_right"), "center": ("center",)}
FEELING = {"surprise": "surprise", "serious": "serious", "smile": "smile", "laugh": "laugh", "fear": "fear", "anger": "anger", "sad": "sad", "disgust": "disgust", "doubt": "doubt", "thinking": "think", "tired": "tired", "talking": "talk"}
MARK = {"arrow": "arrow", "circle": "circle", "underline": "underline", "highlight": "highlight", "crossed_out": "crossed out", "glow": "glow", "cutout_outline": "outline", "blur": "blur", "pixelated": "pixelated",
        "border": "border", "torn_paper": "torn paper", "fire": "fire", "drips": "drip", "speech_bubble": "speech bubble", "magnifier": "magnifying glass", "emoji": "emoji"}


def evidence(item, measure, record, lex):
    out, graded = {}, {}; known = record is not None; record = record or BLANK; seen, read, find = record["seen"], record["read"], record["search"]

    def add(key, w):
        if w >= .1 and w > out.get(key, 0): out[key] = round(min(1, w), 2)

    def grade(key, w): graded[key] = max(w, graded.get(key, 0))            # measured, or judged from 0 to 4: it counts more than a mention

    def phrase(text, lang, w, bind=None):
        """Its ideas, and the pairs that go together in it. What it says is not there ("a man without glasses") is nothing."""
        pieces = lex.pieces(text); got = [t for t, _ in pieces]; bind = w if bind is None else bind
        for n in [n for n, t in enumerate(got) if t == "none"]:
            got[n] = None
            for k in range(n + 1, len(got)):
                if got[k]: got[k] = None; break
        if "arrow" in got: got = [None if t == "point" else t for t in got]     # an arrow always points: that is not somebody pointing
        for n, a in enumerate(got):
            if not a: continue
            if a in COLOURS:
                # The colour goes with its noun: before it in English, after it in Spanish ("gallina de goma amarilla").
                step, k = (1 if lang == "en" else -1), n
                for _ in range(3):
                    k += step
                    if not 0 <= k < len(got) or got[k] in COLOURS or got[k] is None and pieces[k][1] != "de": break
                    if got[k]: add(pair(a, got[k]), bind)
                continue
            add(a, w)
            for b in lex.wider.get(a, ()): add(b, w * .85)
            for b in got[n + 1:n + 5]:
                if b and b != a and b not in COLOURS:
                    add(pair(a, b), bind)
                    for x in lex.wider.get(a, ()): x != b and add(pair(x, b), bind * .85)
                    for x in lex.wider.get(b, ()): x != a and add(pair(x, a), bind * .85)

    both = lambda x, w, bind=None: [phrase(x[l], l, w, bind) for l in ("es", "en")]

    # What is seen
    both(seen["dominant"], 1)
    for o in seen["objects"]: both(o, (.3, .45, .7, .88, 1)[o["weight"]])
    people = seen["people"]
    for n, p in enumerate(people["main"]):
        size = .55 + .45 * ramp(p["share"], 2, 14); w = (1, .85, .7)[n] * size
        both(p, .85 * w, .95 * w)
        who = {t for l in ("es", "en") for t in lex.read(p[l]) if t in PEOPLE} | {"person"}
        tell = {FEELING[p["expression"]]: w} if p["expression"] in FEELING else {}
        if p["looks_at"] == "camera": tell["look"] = .6 * w; add(pair("camera", "look"), .9 * w)
        if p["framing"] == "from_behind": tell["back"] = w
        if p["framing"] == "hands_only": add("hand", w)
        if p["framing"] in ("face", "head_shoulders"): add("face", (.95 if p["framing"] == "face" else .75) * w)
        if p["framing"] == "face": add("close up", .5 + .45 * ramp(p["share"], 15, 45))
        for t, v in tell.items():
            add(t, v)
            for h in who | {"face"}: add(pair(h, t), v)
        for side, places in PLACES.items():
            if p["position"] in places:
                for h in who | {"face"}: add(pair(h, side), .9 * w)
        for h in who: add(h, w)
    facing = sorted((1, .85, .7)[n] for n, p in enumerate(people["main"]) if p["looks_at"] == "person")
    if facing and len(people["main"]) > 1: add("face to face", facing[0] if len(facing) > 1 else .55)
    count = max(people["count"], len(measure["faces"]))
    if count == 0 and known: add(pair("none", "person"), 1); add(pair("face", "none"), 1)
    for number, yes in (("two", count == 2), ("three", count == 3), ("crowd", count >= 6)):
        if yes: add(number, .8); add(pair(number, "person"), 1); add(pair("face", number), .8)

    if measure["faces"]:
        face = max(f[2] * f[3] for f in measure["faces"])
        add("face", .35 + .25 * ramp(face, .005, .05))                          # a face is a face, however small
        grade(pair("big", "face"), ramp(face, .06, .18))

    # The words on it
    boxes = [b for b in measure["text"] if b[1] >= .3]; big = [b for b in boxes if b[5] >= .03]
    area = sum(b[4] * b[5] for b in big); tall = max([b[5] for b in boxes], default=0)
    for t in seen["text"]:
        loud = {"headline": 1, "number": 1, "label": .85, "logo": .85, "ui": .6, "background": .6}[t["role"]]
        w = loud * (.6 + .4 * ramp(t["share"], 1, 10))
        for x in fold(t["literal"]).split():
            add('"' + x, w)
            if x.strip("$€%+#") != x: add('"' + x.strip("$€%+#"), w)
        for x in lex.read(t["literal"]):
            if x and x not in SEEN: add(x, .45 * w)
        if t["role"] != "background" and t["share"] >= 2:
            size = .55 + .45 * ramp(t["share"], 2, 15)
            for side, places in PLACES.items():
                if t["position"] in places: add(pair("text", side), size)
            if t["color"] in COLOURS: add(pair("text", t["color"]), size)
            if t["backing"] == "solid_box": add("box", .6 * size); add(pair("box", "text"), size)
            if t["backing"] == "highlight": add(pair("highlight", "text"), size)
        if t["role"] == "logo": add("logo", .8)
    # Somebody who points, points at the text when that is where it is.
    for n, p in enumerate(people["main"]):
        got = lex.read(p["en"])
        if "point" in got and "camera" not in got:
            way = {"top" if t == "up" else t for t in got} & set(PLACES)
            there = {side for t in seen["text"] if t["share"] >= 3 and t["role"] != "background" for side, places in PLACES.items() if t["position"] in places}
            add(pair("point", "text"), (.85 if way & there else .3 if way or not there else .55) * (1, .85, .7)[n])
    for b in boxes:
        if b[1] >= .5:
            for x in fold(b[0]).split():
                if len(x) > 1: add('"' + x, .35 + .55 * ramp(b[5], .03, .14))
    add("text", .35 + .65 * ramp(area, .01, .12) if big else .3 if seen["text"] else 0)
    if not boxes and not seen["text"]: add(pair("none", "text"), 1)
    elif area < .004: add(pair("none", "text"), .5)
    grade(pair("big", "text"), .45 * ramp(tall, .12, .36) + .55 * ramp(area, .08, .36))
    grade(pair("small", "text"), .8 if big and tall < .1 else 0)

    # Colour and background, by area
    P = measure["palette"]; share = {c: share_of(c, P) for c in COLOURS}
    for c, s in share.items():
        if s >= .07: add(c, .25 + .75 * ramp(s, .07, .5) ** .8)
    back = seen["background"]; flat = back["type"] in ("solid", "gradient", "pattern", "studio")
    both(back, .6, .85)
    for c in {t for l in ("es", "en") for t in lex.read(back[l]) if t in COLOURS}:
        out.pop(pair("background", c), None)
        add(pair("background", c), (1 if flat else .7) * (.25 + .75 * ramp(share[c], .05, .3)))
    grey = sum(w * (1 - ramp(np.hypot(a, b), 4, 10)) for L, a, b, w in P); grade("black and white", ramp(grey, .85, .97))
    vivid = {c for c in ("red", "orange", "yellow", "green", "blue", "purple", "pink") if share[c] >= .05}; grade("colorful", (0, 0, 0, .6, .85, 1, 1, 1)[len(vivid)])
    level = sum(L * w for L, a, b, w in P)
    grade("dark", ramp(-level, -38, -12)); grade("light", ramp(level, 62, 88))
    add(pair("background", "dark"), (1, .75, 0, 0, 0)[back["brightness"]]); add(pair("background", "light"), (0, 0, 0, .75, 1)[back["brightness"]])
    if back["type"] == "blurred": add("blur", .7); add(pair("background", "blur"), 1)
    if back["type"] == "gradient": add("gradient", .8); add(pair("background", "gradient"), 1)

    # Marks, layout and style
    for m in seen["marks"]:
        add(MARK[m], .85)
        for x in lex.wider.get(MARK[m], ()): add(x, .7)
    L = seen["layout"]
    if L["type"] == "split_two": add("split", .85); add("comparison", .45)
    if L["type"] == "split_many": add("split", .6)
    if L["type"] == "grid": add("grid", 1)
    if L["type"] == "lineup": add("line", .8)
    if L["empty_space"] >= 3: add(pair("big", "space"), .8)
    g = {**dict.fromkeys(("photo", "photo_montage", "illustration", "render_3d", "handdrawn", "interface", "minimal", "collage", "meme", "cinematic"), 0), **{k: GRADE[v] for k, v in read["style"].items()}}
    if known:
        grade("illustration", max(g["illustration"], .5 * g["handdrawn"])); grade("hand drawn", g["handdrawn"]); grade("drawing", max(g["handdrawn"], .75 * g["illustration"])); add("cartoon", .5 * g["illustration"])
        grade("3d", g["render_3d"]); add("interface", g["interface"]); grade("montage", .9 * g["photo_montage"]); grade("photo", .8 * g["photo"]); grade("collage", max(g["collage"], .9 * (L["type"] == "collage"))); grade("meme", g["meme"]); grade("cinematic", g["cinematic"])
    if g["interface"] >= .5 and (back["type"] == "screen" or seen["dominant"]["what"] == "screen"): add("screenshot", g["interface"])
    # Minimal is what the eye finds, not a topic: hardly anything in it, a lot of air and few words.
    calm = .45 * g["minimal"] + .2 * ramp(L["empty_space"], 0, 3) + .2 * ramp(-L["density"], -3, -1) + .15 * ramp(-len(seen["objects"]) - len(seen["text"]), -7, -2)
    grade("minimal", calm if calm >= .6 and L["density"] <= 2 else 0)

    # What it means
    for k, t in (("drama", "drama"), ("humor", "humor"), ("curiosity", "curiosity"), ("danger", "danger"), ("joy", "joy"), ("calm", "calm")): add(t, .85 * GRADE[read["mood"].get(k, 0)])
    hook = {"question": ("question", .9), "number": ("number", .8), "before_after": ("before and after", 1), "comparison": ("comparison", 1), "secret": ("secret", .8), "warning": ("warning", .8)}.get(read["hook"])
    if hook: add(*hook)
    if hook and hook[0] == "before and after": add("comparison", .85)
    both(read, .4, 0)
    for l in ("es", "en"):
        for t in find[l]: phrase(t, l, .7)

    # The video itself: it answers, but after whatever is in the picture
    for text, w in ((item["title"], .3), (item["channel"], .5)):
        for x in fold(text).split():
            if lex.words.get(x) != "": add('"' + x, w)
        for x in lex.read(text):
            if x in lex.known and x not in SEEN: add(x, w)
    if fold(item["channel"]): out["@" + fold(item["channel"])] = .9
    for k, w in graded.items():
        w = max(w, .6 * out.pop(k, 0))
        if w >= .1: out[k] = round(min(1, w), 2)
    return out
