"""python -m unittest pipeline/test_pipeline.py (from the repository, with pipeline/requirements.txt installed). No model, no network."""
import gzip, json, sys, tempfile, unittest
from pathlib import Path

HERE = Path(__file__).resolve().parent; sys.path.insert(0, str(HERE))
import numpy as np

import example, filters, lexicon, pack, similar, upload, words
from store import Store

CASES = json.load(open(HERE / "cases.json"))
MEASURE = {"text": [["RUN", 1.0, .1, .1, .5, .3]], "faces": [[.6, .2, .2, .4]], "palette": [[53, 80, 67, .6], [97, 0, 0, .4]]}
PERSON = {"framing": "waist_up", "position": "right", "share": 30, "expression": "surprise", "looks_at": "camera", "es": "mujer con gorra negra señalando el texto", "en": "woman in black cap pointing at the text"}


def record(**seen):
    return {"seen": {"text": [{"literal": "RUN now", "role": "headline", "position": "left", "share": 15, "weight": 4, "case": "upper", "color": "white", "backing": "none"}],
                     "dominant": {"what": "graphic", "es": "flecha roja", "en": "red arrow", "position": "center"}, "importance": {"text": 40, "people": 40, "objects": 0, "graphics": 20, "background": 0},
                     "people": {"count": 1, "main": [PERSON]}, "objects": [], "layout": {"type": "text_left", "density": 1, "empty_space": 2, "symmetry": 1, "depth": 1},
                     "background": {"type": "solid", "brightness": 2, "es": "fondo rojo liso", "en": "plain red background"}, "marks": ["arrow"], **seen},
            "read": {"style": dict.fromkeys(("photo", "photo_montage", "illustration", "render_3d", "handdrawn", "interface", "minimal", "collage", "meme", "cinematic"), 0),
                     "mood": dict.fromkeys(("drama", "humor", "curiosity", "danger", "joy", "calm"), 0), "hook": "none", "es": "", "en": ""}, "search": {"es": [], "en": []}}


class Words(unittest.TestCase):
    lex = words.Lexicon()
    def keys(self, rec=None, title="", channel=""): return words.evidence({"title": title, "channel": channel}, MEASURE, rec or record(), self.lex)

    def test_the_same_reading_as_the_database(self):
        for text, want in CASES["fold"]: self.assertEqual(words.fold(text), want)
        for text, want in CASES["read"]: self.assertEqual([t for t in self.lex.read(text) if t], want)

    def test_things_that_go_together(self):
        k = self.keys()
        for key in ("arrow", "arrow+red", "woman", "surprise+woman", "point+text", "black+cap", "background+red", "left+text", "red", "person"): self.assertGreater(k.get(key, 0), .5, key)
        self.assertNotIn("black+woman", k)
        self.assertNotIn("black", k, "a black cap is not a black picture")

    def test_words_on_the_picture_and_about_the_video(self):
        k = self.keys(title="Women who run", channel="Vox")
        self.assertEqual(k['"run'], 1); self.assertEqual(k['"vox'], .5); self.assertEqual(k['"who'] if '"who' in k else 0, 0)
        only = record(people={"count": 0, "main": []}); self.assertNotIn("woman", self.keys(only, title="Women"))

    def test_what_is_said_not_to_be_there(self):
        k = self.keys(record(dominant={"what": "person", "es": "mujer sin gafas", "en": "woman without glasses", "position": "center"}))
        self.assertIn("woman", k); self.assertNotIn("glasses", k); self.assertNotIn("none+text", k)

    def test_two_who_look_at_each_other(self):
        other = {**PERSON, "looks_at": "person"}; two = lambda *main: self.keys(record(people={"count": 2, "main": list(main)})).get("face to face", 0)
        self.assertGreater(two(other, other), .8); self.assertLess(two(PERSON, other), .6); self.assertEqual(two(PERSON, PERSON), 0)

    def test_a_learnt_word_without_group(self):
        lex = words.Lexicon([("tuba", "tuba")], [("tuba", "")]); self.assertEqual(lex.wider["tuba"], [])

    def test_without_a_record(self):
        k = words.evidence({"title": "Fast cars", "channel": "Vox"}, MEASURE, None, self.lex)
        for key in ("red", '"run', '"vox', "car"): self.assertIn(key, k)

    def test_what_can_be_picked(self):
        pick = lambda rec=None, measure=MEASURE: filters.picks(measure, rec, words.evidence({"title": "", "channel": ""}, measure, rec, self.lex), self.lex)
        self.assertLessEqual({"people:one", "text:few", "layout:left", "tags:arrow", "tags:surprised", "tags:pointing"}, pick(record())); self.assertNotIn("people:large-face", pick(record()))
        self.assertIn("people:large-face", pick(record(), {**MEASURE, "faces": [[.1, .1, .4, .5]]})); self.assertIn("people:one", pick(None)); self.assertNotIn("text:none", pick(None))
        thing = lambda en, weight: pick(record(objects=[{"es": en, "en": en, "position": "center", "weight": weight}]))
        self.assertIn("tags:animal", thing("dog", 3)); self.assertNotIn("tags:animal", thing("dog", 1)); self.assertNotIn("tags:food", thing("computer chip", 4))
        empty = record(text=[], people={"count": 0, "main": []}); self.assertLessEqual({"people:none", "text:none"}, pick(empty, {"text": [], "faces": [], "palette": MEASURE["palette"]}))

    def test_the_site_offers_what_is_worked_out(self):
        import re
        site = (HERE.parent / "supabase/functions/board-v2/search.mjs").read_text(); offer = site[site.index("export const OFFER"):site.index("\n};\n")]
        for kind, names in filters.PICKS.items():
            said = re.search(rf"^  {kind}: \{{(.*?)\}}", offer, re.S | re.M).group(1); self.assertEqual(set(names), {a or b for a, b in re.findall(r"(?:'([^']+)'|(\w[\w-]*)): '", said)}, kind)

    def test_colour_is_area(self):
        self.assertAlmostEqual(words.share_of("red", MEASURE["palette"]), .6, 1)
        self.assertEqual(words.share_of("blue", MEASURE["palette"]), 0)


class Similar(unittest.TestCase):
    def test_one_vector_says_the_same_as_the_whole_likeness(self):
        rng = np.random.default_rng(0); X = {}
        for k in similar.WEIGHTS: V = rng.normal(size=(60, 12)); X[k] = (V / np.linalg.norm(V, axis=1, keepdims=True)).astype(np.float32)
        with tempfile.TemporaryDirectory() as f:
            s = Store(f); D = similar.designs(s, X); self.assertTrue(np.allclose(D, similar.designs(s, X)))
        got, want, off = D @ D.T, similar.closeness(X)[0], ~np.eye(60, dtype=bool)
        self.assertGreater(np.corrcoef(got[off], want[off])[0, 1], .95)

    def test_varied_and_never_itself(self):
        rng = np.random.default_rng(0); n = 80; total = rng.normal(size=(n, n)); alike = rng.uniform(0, .5, (n, n)); alike[3, 4] = alike[4, 3] = .99
        got = similar.pick(0, total, alike, [f"c{k // 4}" for k in range(n)], [f"v{k}" for k in range(n)], 10)
        self.assertEqual(len(got), len(set(got))); self.assertNotIn(0, got); self.assertFalse({3, 4} <= set(got))
        self.assertLessEqual(max(sum(k // 4 == c for k in got) for c in range(20)), 2)


class Upload(unittest.TestCase):
    def test_only_what_changed(self):
        class Fake:
            def __init__(s): s.got = []
            def put(s, table, rows): s.got.append((table, len(rows)))
            def drop(s, table, keys): s.got.append((table, keys))
        with tempfile.TemporaryDirectory() as f:
            s, quiet = Store(f), lambda *a: None; rows = [{"word": w, "idea": w} for w in "abc"]
            self.assertEqual(upload.send(s, {"tb2_words": rows}, None, quiet), 3)
            self.assertEqual(upload.send(s, {"tb2_words": rows}, Fake(), quiet), 3)
            self.assertEqual(upload.send(s, {"tb2_words": rows}, Fake(), quiet), 0)
            self.assertTrue(s.finished()); s.begun()
            self.assertFalse(Store(f).finished(), "a cut is seen by the next run"); s.finished(True); self.assertTrue(s.finished())
            rows[0]["idea"] = "z"; g = Fake(); self.assertEqual(upload.send(s, {"tb2_words": rows[:2]}, g, quiet), 2); self.assertEqual(g.got, [("tb2_words", 1), ("tb2_words", ["c"])])


class Pack(unittest.TestCase):
    """What the page searches in. That it says what the database says is tried in tests/v2-search-page.test.mjs, over pipeline/example.py."""
    def test_the_files_change_only_when_something_does(self):
        with tempfile.TemporaryDirectory() as f:
            s = Store(f); _, records, ideas, known, lists = example.rows(s); files, now = pack.pack(s, records, ideas, known, lists); self.assertEqual(set(files), set(now.values()))
            self.assertEqual(pack.pack(s, records, ideas, known, lists)[1], now)
            more = [*records, {**records[0], "id": "another0001", "hash": "f" * 64, "look": records[1]["look"]}]; again = pack.pack(s, more, ideas, known, lists)[1]
            self.assertEqual(again["looks"], now["looks"], "one more goes in the small file"); self.assertNotEqual(again["index"], now["index"])
            limit, pack.EXTRA = pack.EXTRA, 0
            try: self.assertNotEqual(pack.pack(s, more, ideas, known, lists)[1]["looks"], now["looks"], "and when there are many, in the other")
            finally: pack.EXTRA = limit

    def test_a_look_is_the_same_number_in_the_database(self):
        with tempfile.TemporaryDirectory() as f:
            s = Store(f); _, records, ideas, *_ = example.rows(s); grid = pack.Grid(s)
            for kind, rows in (("pictures", records), ("ideas", ideas)):
                said = np.array([json.loads(r["look"]) for r in rows]); self.assertTrue((np.float16(said) == grid.levels(kind, rows) * grid.steps[kind]).all())

    def test_first_the_files_and_then_the_word_that_they_are_there(self):
        class Fake:
            def __init__(s): s.kept, s.did = {}, []
            def file(s, bucket, name, data, type, cache): s.kept[name] = data; s.did.append((name, cache))
            def public(s, bucket, name): return s.kept[name]
            def erase(s, bucket, name): del s.kept[name]
            def rpc(s, name, files): assert name == "tb2_files_set" and all(f in s.kept for f in files.values()); s.did.append((name, files))
        with tempfile.TemporaryDirectory() as f:
            s, server, quiet = Store(f), Fake(), lambda *a: None; _, records, ideas, known, lists = example.rows(s); send = lambda some: pack.publish(s, server, some, ideas, known, lists, quiet)
            self.assertEqual(send(records), 3); self.assertEqual([c for _, c in server.did[:-1]], [pack.YEAR] * 3); self.assertEqual(server.did[-1][0], "tb2_files_set", "it is said when they are there"); self.assertEqual(send(records), 0); self.assertEqual(len(server.did), 4)
            for n in range(8): records[n]["palette"] = records[n + 9]["palette"]; self.assertEqual(send(records), 1)
            now = server.did[-1][1]; self.assertIn(now["index"], server.kept); self.assertIn(now["looks"], server.kept); self.assertEqual(len(server.kept), 9, "the three in use and six of the ones before")

    def test_what_a_visit_draws_first_is_asked_for_once_a_day(self):
        class Fake:
            now, asked = {"board": "b.bin", "index": "i.bin", "items": [{"id": "a", "h": "1", "l": 1}, {"id": "b", "h": "2"}], "words": [{"w": "x", "h": "3", "l": 1}]}, []
            def public(s, bucket, name):
                s.asked.append(name)
                if name == "i.bin": raise OSError()
                return gzip.compress(json.dumps(s.now).encode())
        with tempfile.TemporaryDirectory() as f:
            s, server = Store(f), Fake(); self.assertEqual(pack.near(s, server), 4); self.assertEqual(server.asked, ["now.bin", "b.bin", "i.bin", "w320/1.webp", "w320/3.webp", "w640/1.webp"])
            server.asked.clear(); self.assertEqual(pack.near(s, server), 0); self.assertEqual(server.asked, ["now.bin", "i.bin"], "and again what did not come")


class Kept(unittest.TestCase):
    def test_failures_wait_and_work_is_kept(self):
        with tempfile.TemporaryDirectory() as f:
            s = Store(f); s.set_items([{"id": "a", "video_id": "a", "hash": "h", "title": "", "channel": "", "position": 1}])
            self.assertEqual(s.missing("measure"), ["h"]); s.fail("h", "measure", "x"); self.assertEqual(s.missing("measure"), []); self.assertEqual(s.waiting(), {"h"})
            s.put("h", "measure", MEASURE); self.assertEqual(s.waiting(), set()); self.assertEqual(Store(f).missing("measure"), [])


if __name__ == "__main__": unittest.main()
