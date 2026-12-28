"""A small made-up board, as `upload.py --out` writes the real one, for the tests of the search: python pipeline/example.py tests/fixtures/search
To make again when pack.py changes what it writes."""
import json, sys, tempfile
from pathlib import Path

import numpy as np

import filters, pack, words
from store import Store

THINGS = "arrow face hand money logo phone fire car dog building circle highlight question map clock skull computer text person man woman".split()
QUALITIES = [*words.COLOURS, "big", "small", "surprise", "smile", "minimal", "dark", "close up", "point"]
LEARNT = {"helmet": ("casco", "cascos", "helmet"), "volcano": ("volcan", "volcano"), "torn jeans": ("vaqueros rotos", "torn jeans"), "sauna": ("sauna",), "swoosh": ("logotipo nike", "swoosh")}   # words with no kind, as Haiku gives them


def board(n=90, seed=3):
    rng = np.random.default_rng(seed); some = lambda of, k: [str(x) for x in rng.choice(of, min(k, len(of)), replace=False)]
    lex = words.Lexicon(); ideas = [*THINGS, *QUALITIES, *LEARNT]; ways = 24
    def look(): v = np.zeros(256); v[:ways] = rng.normal(size=ways); return v / np.linalg.norm(v)
    shape = {i: look() for i in ideas}; picks = [f"={k}:{p}" for k, ps in filters.PICKS.items() for p in ps]; records = []; seen = []
    for i in range(n):
        has = some(THINGS + list(LEARNT), 4) + some(QUALITIES, 3); keys = {k: float(rng.choice([.3, .4, .6, .7, .85, .95, 1])) for k in has}
        for a in has[:4]:
            for b in has[2:]:
                if a != b and rng.random() < .35: keys[words.pair(a, b)] = float(rng.choice([.7, .9, 1]))
        for w in some(["dead", "never", "free", "sin", "no", "excuses", *has], 3): keys['"' + words.fold(w).split()[0]] = float(rng.choice([.4, .7, 1]))
        if "text" not in has: keys["none+text"] = 1
        if not {"person", "man", "woman", "face"} & set(has): keys["none+person"] = 1
        channel = ["Vox", "Aperture", "Matt D'Avella", "Ono, Studio "][i % 4]; keys["@" + words.fold(channel)] = .9
        keys |= dict.fromkeys(some(picks, 5), 1); share = rng.dirichlet(np.ones(5))
        records.append({"id": f"example{i:04d}", "hash": f"{i:064x}", "about": f"Example {i}\n{channel}", "record": {"n": i}, "palette": [["%02x%02x%02x" % tuple(int(x) for x in rng.integers(0, 256, 3)), round(float(s), 3)] for s in share],
                        "design": "[" + ",".join(["1", *"0" * 255]) + "]", "keys": keys, "channel": channel}); seen.append(sum(shape[k] for k in has) + 2 * look())
    used = {k for r in records for k in r["keys"]}; pairs = [k for k in sorted(used) if "+" in k and k[0] not in '"@=' and all(p in shape for p in k.split("+")) and rng.random() < .5]
    shape = {k: v for k, v in shape.items() if k in used} | {k: sum(shape[p] for p in k.split("+")) + .5 * look() for k in sorted(pairs)}
    known = {w: (k, k in words.SEEN, "quality" if k in words.QUALITY else "thing" if k in lex.core else None) for w, k in lex.words.items() if k in used or k == "" or k in ("none+text", "none+person")} | {w: (k, False, None) for k, ws in LEARNT.items() for w in ws}
    return records, np.stack(seen), list(shape), np.stack(list(shape.values())), [{"word": w, "idea": k, "seen": s, "kind": kind} for w, (k, s, kind) in sorted(known.items())]


def rows(store, n=90):
    """→ (items, records, ideas, words, lists), as the pipeline makes them."""
    from index import exact, unit
    records, X, names, A, known = board(n); X, A = unit(X), unit(A); grid = pack.Grid(store, X, A)
    items = [{"id": r["id"], "video_id": r["id"], "hash": r["hash"], "title": r["about"].split("\n")[0], "channel": r.pop("channel"), "position": i} for i, r in enumerate(records)]
    for r, v in zip(records, grid.pictures(X)): r["look"] = exact(v)
    return items, records, [{"idea": k, "look": exact(v), "label": None, "rank": None, "shown": None} for k, v in zip(names, grid.ideas(A))], known, [{"item_id": r["id"], "ids": [records[j]["id"] for j in np.argsort(-(X @ X[i]), kind="stable") if j != i][:12 - i % 3]} for i, r in enumerate(records[:-1])]   # the last one, still without its list


if __name__ == "__main__":
    out = Path(sys.argv[1]); out.mkdir(parents=True, exist_ok=True)
    for f in out.iterdir(): f.unlink()
    with tempfile.TemporaryDirectory() as f:
        s = Store(f); items, records, ideas, known, lists = rows(s); files, now = pack.pack(s, records, ideas, known, lists)
    for name, data in {**files, "now.json": json.dumps(now).encode()}.items(): (out / name).write_bytes(data)
    for name, table in {"items": items, "tb2_records": records, "tb2_ideas": ideas, "tb2_words": known, "tb2_similar": lists}.items():
        (out / f"{name}.jsonl").write_text("".join(json.dumps(r, ensure_ascii=False, separators=(",", ":")) + "\n" for r in table))
