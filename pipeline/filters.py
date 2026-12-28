"""What can be picked in the filters of the site, for each picture. They travel with its other keys, as `=kind:pick`; how each one is
written, and in what order, is in supabase/functions/board-v2/search.mjs (the tests compare both). Every rule was looked at over the whole board."""

SIDE = {"left": "left", "top_left": "left", "bottom_left": "left", "right": "right", "top_right": "right", "bottom_right": "right", "top": "top", "bottom": "bottom", "center": "middle", "full": "middle"}

# The words offered as tags: the key of the index that says it, and from how much on. They cover what the old tags said, and find two to four times more.
WORDS = {"arrow": .5, "circle": .6, "highlight": .6, "crossed out": .6, "torn paper": .6, "glow": .7, "fire": .6, "question": .6, "logo": .7, "money": .6, "chart": .6, "map": .6, "phone": .6, "computer": .7,
         "hand": .7, "clock": .6, "person+point": .5}
# Groups: only what the record names among the objects, without the words that are often something else (a computer chip, a wax seal).
GROUPS, UNSURE = ("food", "vehicle", "animal", "building"), {"chip", "slice", "fillet", "roll", "spread", "seal", "column"}
NAME = {"crossed out": "crossed-out", "torn paper": "torn-paper", "person+point": "pointing"}

PICKS = {
    "people": ["none", "one", "several", "large-face"],
    "text": ["none", "few", "some", "many"],
    "layout": ["left", "right", "top", "middle", "bottom", "versus", "row", "around", "space"],
    "style": ["photo", "montage", "illustration", "3d", "hand-drawn", "minimal", "collage", "interface", "cinematic", "black-and-white"],
    "tags": [NAME.get(k, k) for k in WORDS] + [*GROUPS, "number", "surprised", "smiling", "crowd"],
}


def picks(measure, record, keys, lex):
    """→ {"people:one", "layout:left", …}. `keys`: what words.evidence says of it; `lex`: the words."""
    has = lambda k, t: keys.get(k, 0) >= t; out = {"tags:" + NAME.get(k, k) for k, t in WORDS.items() if has(k, t)}
    faces = measure["faces"]; face = max((f[2] * f[3] for f in faces), default=0)
    if face >= .12: out.add("people:large-face")
    if has("none+text", .3): out.add("text:none")
    if has("minimal", .6): out.add("style:minimal")
    if has("black and white", .85): out.add("style:black-and-white")
    if not record:
        if faces: out.add("people:one" if len(faces) == 1 else "people:several")
        return out
    seen, style = record["seen"], record["read"]["style"]; people, layout = seen["people"], seen["layout"]

    count = max(people["count"], len(faces)); out.add("people:" + ("none", "one", "several")[min(count, 2)])
    if count >= 6: out.add("tags:crowd")
    for o in [seen["dominant"], *(o for o in seen["objects"] if o["weight"] >= 2)]:
        for t in {t for l in ("es", "en") for t in lex.read(o[l]) if t} - UNSURE: out |= {"tags:" + g for g in GROUPS if g == t or g in lex.wider.get(t, ())}
    faces_say = {p["expression"] for p in people["main"]}
    if "surprise" in faces_say: out.add("tags:surprised")
    if faces_say & {"smile", "laugh"}: out.add("tags:smiling")

    written = [t for t in seen["text"] if t["role"] not in ("ui", "logo", "background")] or seen["text"]
    if written and "text:none" not in out:
        n = sum(len(t["literal"].split()) for t in written); out.add("text:" + ("few" if n <= 3 else "some" if n <= 6 else "many"))
        out.add("layout:" + SIDE[written[0]["position"]])                    # the main one goes first in the record
        if any(t["share"] >= 3 and any(c.isdigit() for c in t["literal"]) for t in written): out.add("tags:number")
    if layout["type"] in ("split_two", "split_many") and record["read"]["hook"] in ("before_after", "comparison"): out.add("layout:versus")     # split_two alone is said of any picture with two parts
    if layout["type"] == "lineup": out.add("layout:row")
    if layout["type"] == "around_center": out.add("layout:around")
    if layout["empty_space"] >= 2 and layout["density"] <= 1: out.add("layout:space")

    for name, k, least in (("photo", "photo", 4), ("montage", "photo_montage", 4), ("illustration", "illustration", 3), ("3d", "render_3d", 3), ("hand-drawn", "handdrawn", 3), ("collage", "collage", 2),
                           ("interface", "interface", 3), ("cinematic", "cinematic", 3)):
        if style.get(k, 0) >= least: out.add("style:" + name)
    return out
