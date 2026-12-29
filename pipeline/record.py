"""The fixed record (ficha) every thumbnail gets. One schema for every model.

`seen` is only what is visible. `read` is interpretation. Colour, exact text area and
face boxes are measured in code (measure.py), so the model is never asked for them.
Grades go from 0 (nothing) to 4 (dominates the image).
"""
POS = ["top_left", "top", "top_right", "left", "center", "right", "bottom_left", "bottom", "bottom_right", "full"]
G = {"type": "integer", "minimum": 0, "maximum": 4}
PCT = {"type": "integer", "minimum": 0, "maximum": 100}
S = {"type": "string"}


def enum(*v): return {"type": "string", "enum": list(v)}
def obj(**p): return {"type": "object", "properties": p, "required": list(p), "additionalProperties": False}
def arr(item, n): return {"type": "array", "items": item, "maxItems": n}


POSITION = enum(*POS)
SCHEMA = obj(
    seen=obj(
        text=arr(obj(literal=S, role=enum("headline", "label", "number", "ui", "logo", "background"), position=POSITION,
                     share=PCT, weight=G, case=enum("upper", "lower", "mixed"),
                     color=enum("white", "black", "gray", "red", "orange", "yellow", "green", "blue", "purple", "pink", "brown", "multi"),
                     backing=enum("none", "solid_box", "outline", "shadow", "highlight", "glow")), 6),
        dominant=obj(what=enum("text", "face", "person", "object", "graphic", "screen", "logo", "illustration", "scene"),
                     es=S, en=S, position=POSITION),
        importance=obj(text=PCT, people=PCT, objects=PCT, graphics=PCT, background=PCT),
        people=obj(count={"type": "integer", "minimum": 0, "maximum": 50},
                   main=arr(obj(framing=enum("face", "head_shoulders", "waist_up", "full_body", "hands_only", "from_behind"), position=POSITION, share=PCT,
                                expression=enum("neutral", "serious", "smile", "laugh", "surprise", "fear", "anger", "sad", "disgust", "doubt", "thinking", "tired", "talking", "hidden"),
                                looks_at=enum("camera", "text", "object", "person", "away", "hidden"), es=S, en=S), 3)),
        objects=arr(obj(es=S, en=S, position=POSITION, weight=G), 6),
        layout=obj(type=enum("centered", "text_left", "text_right", "text_top", "text_bottom", "text_fills", "split_two", "split_many", "grid", "lineup", "scene", "single_object", "collage", "around_center"),
                   density=G, empty_space=G, symmetry=G, depth=G),
        background=obj(type=enum("solid", "gradient", "real_place", "blurred", "pattern", "illustrated", "screen", "studio"), brightness=G, es=S, en=S),
        marks=arr(enum("arrow", "circle", "underline", "highlight", "crossed_out", "glow", "cutout_outline", "blur", "pixelated", "border", "torn_paper", "fire", "drips", "speech_bubble", "magnifier", "emoji"), 6)),
    read=obj(
        style=obj(photo=G, photo_montage=G, illustration=G, render_3d=G, handdrawn=G, interface=G, minimal=G, collage=G, meme=G, cinematic=G),
        mood=obj(drama=G, humor=G, curiosity=G, danger=G, joy=G, calm=G),
        hook=enum("question", "number", "claim", "before_after", "comparison", "secret", "warning", "how_to", "reaction", "object", "none"),
        es=S, en=S),
    search=obj(es=arr(S, 10), en=arr(S, 10)))

# What stands in for a record when Haiku could not read a picture: it is still found by its words, its colours and its title.
BLANK = {"seen": {"text": [], "dominant": {"what": "", "es": "", "en": "", "position": "center"}, "importance": {}, "people": {"count": 0, "main": []}, "objects": [],
                  "layout": {"type": "", "density": 2, "empty_space": 1, "symmetry": 1, "depth": 1}, "background": {"type": "", "brightness": 2, "es": "", "en": ""}, "marks": []},
         "read": {"style": {}, "mood": {}, "hook": "none", "es": "", "en": ""}, "search": {"es": [], "en": []}}

PROMPT = """You fill in a fixed record for one YouTube thumbnail, used by a designer to find visual references.

seen = only what is visible. Do not guess the video topic there.
- text: every readable text, most important first. Copy it literally: same language, spelling, case and punctuation, never translated or corrected. Join the lines of one block with a space. Skip unreadable tiny text. share = % of the image area that block covers. weight = 0 hairline to 4 extra heavy. backing = what sits behind or around the letters.
- dominant: the single element the eye goes to first. es/en = the same short description (max 8 words) in Spanish and English.
- importance: how attention is split; the five numbers add up to 100.
- people: count everyone visible, drawn people included. main = up to 3, most important first. es/en = clothes, gesture and pose, max 12 words, e.g. "man in black cap pointing at the text". Never say who a person is; a name printed on the image is only copied in text, like any other word.
- objects: concrete things, most important first, 1-4 words each. weight 0 barely visible, 4 dominates.
- layout: density 0 almost empty to 4 packed; empty_space 0 none to 4 most of the image; symmetry and depth 0-4.
- background: brightness 0 black to 4 white. marks: only graphic devices really present.
read = your interpretation. Grades 0 none, 1 slight, 2 clear, 3 strong, 4 defines the image. es/en = the visual idea in one short sentence.
search = up to 10 short terms someone would type to find this image (things, actions, style, look), Spanish in es and English in en. No colours unless they define the image.
Spanish must be natural and correctly accented. Answer only with the JSON."""
