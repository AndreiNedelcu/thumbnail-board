"""The whole search in a few files, for the page to answer by itself (web/search/search.js): no way to the database, no cold start.

index   what each picture answers to, the words and the colours. Another one every time something changes, some 0.8 MB
looks   how the pictures and the ideas look, some 1.8 MB. It stays as it is while what is new fits in the index
similar what each picture is like, 0.2 MB: what he waits for when he opens one, so it comes before the others

All are gzip, named by their content and never change. `now.bin` says which ones are in use, and which one has the list of the board: the server writes it
(supabase/functions/board-v2/publish.mjs). The numbers of the looks are the very ones of the database (`Grid`), so that both put the pictures in the same order.
"""
import gzip, hashlib, json, struct, time

import numpy as np

BUCKET, NOW, EXTRA = "search", "now.bin", 400    # so many ideas and pictures out of `looks`, and it is made again
YEAR = "max-age=31536000, immutable"


class Grid:
    """Looks in whole steps. A step is a power of two, that a half-precision number holds exactly, and finer where the pictures differ most.
    It is fixed once, like the space of the looks: another one would change every row."""
    def __init__(self, store, X=None, A=None):
        def make():
            m = X.mean(0); wide, long = (X - m).std(0), np.sqrt((A ** 2).mean(0)); step = lambda size, by: np.round(np.log2(size / np.maximum(by / by.mean(), .02)))
            return np.stack([m, step(.008, long), step(.012, wide)]).astype(np.float64)
        self.centre, of_pictures, of_ideas = store.kept("grid", make); self.steps = {"pictures": 2.0 ** of_pictures, "ideas": 2.0 ** of_ideas}

    def pictures(self, X): return np.round((X - self.centre) / self.steps["pictures"]) * self.steps["pictures"]
    def ideas(self, A): return np.round(A / self.steps["ideas"]) * self.steps["ideas"]
    def levels(self, kind, rows): return np.round(np.array([json.loads(r["look"]) for r in rows]).reshape(-1, len(self.centre)) / self.steps[kind]).astype(np.int32)


def planes(a):
    """Whole numbers of two bytes: first all the low ones, then all the high ones, nearly always 0."""
    a = np.asarray(a, np.uint16).ravel(); return (a & 255).astype(np.uint8).tobytes() + (a >> 8).astype(np.uint8).tobytes()


def signed(a): return planes(np.where(a < 0, -2 * a - 1, 2 * a).T)      # one direction after another: its numbers are alike


def bundle(head, **parts):
    """→ (name, bytes). A line of JSON with the size of each part, and the parts."""
    parts = {k: v.encode() if isinstance(v, str) else bytes(v) for k, v in parts.items()}
    first = json.dumps({**head, "parts": {k: len(v) for k, v in parts.items()}}, ensure_ascii=False, separators=(",", ":")).encode()
    return named(struct.pack("<I", len(first)) + first + b"".join(parts.values()))


def named(data): data = gzip.compress(data, 9, mtime=0); return hashlib.sha256(data).hexdigest()[:20] + ".bin", data


def alike(lists):
    """The lists of /similar → (name, bytes): the same number of places for each one, and in each place which picture."""
    lists = sorted(lists, key=lambda r: r["item_id"]); ids = list(dict.fromkeys([r["item_id"] for r in lists] + sorted(i for r in lists for i in r["ids"])))
    at = {i: n for n, i in enumerate(ids)}; each = max((len(r["ids"]) for r in lists), default=0); assert len(ids) < 65535
    return bundle({"lists": len(lists), "each": each}, ids="\n".join(ids), alike=planes([[at[i] for i in r["ids"]] + [65535] * (each - len(r["ids"])) for r in lists]))      # 65535: nobody


def pack(store, records, ideas, words, lists):
    """The rows of the database → { name: bytes } of each file, and the names: { index, looks, similar }."""
    grid = Grid(store); records = sorted(records, key=lambda r: r["id"]); ideas = sorted(ideas, key=lambda i: i["idea"])
    P, A = grid.levels("pictures", records), grid.levels("ideas", ideas)
    marks = [r["hash"] + hashlib.sha1(p.tobytes()).hexdigest() for r, p in zip(records, P)], [i["idea"] + "\n" + hashlib.sha1(a.tobytes()).hexdigest() for i, a in zip(ideas, A)]

    def looks():
        return {"pictures": marks[0], "ideas": marks[1], "file": bundle({"pictures": len(P), "ideas": len(A)}, pictures=signed(P), ideas=signed(A))}
    kept = store.looks(); base = kept or looks()
    rows = [{m: n for n, m in enumerate(base[k])} for k in ("pictures", "ideas")]
    if sum(m not in r for ms, r in zip(marks, rows) for m in ms) > EXTRA: base = looks(); rows = [{m: n for n, m in enumerate(base[k])} for k in ("pictures", "ideas")]
    if base is not kept: store.looks(base)
    def place(ms, known, levels):                                   # where the look of each one is: in `looks`, or after it, here
        new = [n for n, m in enumerate(ms) if m not in known]; at = {**known, **{ms[n]: len(known) + k for k, n in enumerate(new)}}
        return [at[m] for m in ms], levels[new]
    pictures, more_pictures = place(marks[0], rows[0], P); where, more_ideas = place(marks[1], rows[1], A)

    keys = sorted({k for r in records for k in r["keys"]}); number = {k: n for n, k in enumerate(keys)}
    weights = sorted({w for r in records for w in r["keys"].values()}); level = {w: n for n, w in enumerate(weights)}; assert len(weights) < 256
    posts = [[] for _ in keys]
    for n, r in enumerate(records):
        for k, w in r["keys"].items(): posts[number[k]].append((n, level[w]))
    jumps = [n - before for p in posts for (n, _), before in zip(p, [0, *(m for m, _ in p)])]
    look = np.zeros(len(keys), np.int64)
    for i, n in zip(ideas, where): look[number[i["idea"]]] = n + 1   # an idea has a look when some picture answers to it
    assert max(len(records), len(base["ideas"]) + len(more_ideas) + 1) < 65536
    kind = {None: "", "thing": "t", "quality": "q"}
    name, data = bundle(
        {"looks": base["file"][0], "weights": weights, "steps": {k: [int(x) for x in np.log2(s)] for k, s in grid.steps.items()}, "more": [len(more_pictures), len(more_ideas)]},
        ids="\n".join(r["id"] for r in records), tones="\n".join("".join(f"{h}{round(s * 1000):03x}" for h, s in r["palette"]) for r in records), keys="\n".join(keys),
        words="\n".join(f"{w['word']}\t{w['idea']}\t{'s' if w['seen'] else ''}{kind[w['kind']]}" for w in sorted(words, key=lambda w: w["word"])),
        counts=planes([len(p) for p in posts]), items=planes(jumps), levels=np.array([w for p in posts for _, w in p], np.uint8).tobytes(),
        picture=planes(pictures), idea=planes(look), pictures=signed(more_pictures), ideas=signed(more_ideas))
    near = alike(lists); return {name: data, base["file"][0]: base["file"][1], near[0]: near[1]}, {"index": name, "looks": base["file"][0], "similar": near[0]}


def publish(store, server, records, ideas, words, lists, log=print):
    """Leaves the files in the bucket, and only then says so: the database has `now.bin` written again (tb2_files_set). Without a server it only counts."""
    files, now = pack(store, records, ideas, words, lists); sent = dict(store.rows("select key,digest from sent where tab=?", BUCKET))
    new = {n: d for n, d in files.items() if n not in sent}
    log(f"search: {', '.join(f'{k} {len(files[n]) / 1e6:.2f} MB' for k, n in now.items())}; {len(new)} to send")
    if not server or sent.get(NOW) == json.dumps(now): return len(new)
    for name, data in new.items():
        server.file(BUCKET, name, data, "application/octet-stream", YEAR); store.sent(BUCKET, name, "")
    for name in files:                                              # asked for once from here, the CDN near the owner has it when he comes
        if hashlib.sha256(server.public(BUCKET, name)).hexdigest()[:20] != name[:20]: store.unsent(BUCKET, name); raise RuntimeError(f"{name} did not arrive whole")
    server.rpc("tb2_files_set", files=now); store.sent(BUCKET, NOW, json.dumps(now))
    # The ones before stay for a page that is opening with them; the older ones go.
    old = [n for n, in store.rows("select key from sent where tab=? and key<>? order by rowid desc", BUCKET, NOW) if n not in files]
    for name in old[6:]: server.erase(BUCKET, name); store.unsent(BUCKET, name)
    return len(new)


def near(store, server):
    """Asks for what a visit draws first, so that the CDN near the owner has it when he comes: what nobody has asked for there takes a second or two more.
    `now.bin` every time, that changes; the rest once a day."""
    try: now = json.loads(gzip.decompress(server.public(BUCKET, NOW)))
    except Exception: return 0                                      # not there yet, or no connection
    first = [("thumbnails", f"w{w}/{x['h']}.webp") for w, some in ((320, now["items"] + now["words"]), (640, now["items"])) for x in some if x.get("l")]
    day = time.strftime("%F"); had = {k for k, in store.rows("select key from sent where tab='near' and digest=?", day)}; done = 0
    for bucket, name in [(BUCKET, now[k]) for k in ("board", "similar", "index", "looks") if k in now] + first:
        if name in had: continue
        try: server.public(bucket, name)
        except Exception: continue
        store.sent("near", name, day); had.add(name); done += 1
    with store.db: store.db.execute("delete from sent where tab='near' and digest<>?", (day,))
    return done
