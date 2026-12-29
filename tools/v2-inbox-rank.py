"""Ranks the inbox by his taste, on the Mac, with the pictures' vectors of the pipeline.

It learns from everything on the board, from what he approved in the inbox and from what he refused, and gives every open
candidate the chance that he keeps it. Nothing new to rank or to learn from: it ends at once, with the standard library only.

Usage: v2-inbox-rank.py [--api URL] [--all] [--dry-run]
pipeline/tick.sh calls it after the pipeline. The token comes from TB_AUTH_TOKEN, or from .local/access-token.txt of this checkout.
Vectors live in the pipeline's own store (TB_DATA).
"""
import argparse, hashlib, json, os, re, sys, tempfile
from collections import Counter
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path
from urllib.request import Request, urlopen

ROOT = Path(__file__).resolve().parent.parent
sys.path.insert(0, os.environ.get("TB_PIPELINE") or str(ROOT / "pipeline"))
MODELS = {"dinov2": 1.0, "csd": .3, "siglip2": .3}      # composition says most about what he approves; style and content steady it
CHANNEL = 1.0                                           # how much the channel's own record counts, in the same scale
SAME = .65                                              # above this two pictures are the same template (checked by eye on 49,000 pairs of one week)
FOLDS = 5


def api():
    if os.environ.get("TB_API_V2"): return os.environ["TB_API_V2"]
    if os.environ.get("SUPABASE_URL"): return os.environ["SUPABASE_URL"].rstrip("/") + "/functions/v1/board-v2"     # given by pipeline/tick.sh
    base = re.search(r"https://[^'\"]+/functions/v1", (ROOT / "app-config.js").read_text())
    return base[0] + "/board-v2"


def token():
    if os.environ.get("TB_AUTH_TOKEN"): return os.environ["TB_AUTH_TOKEN"]
    f = ROOT / ".local/access-token.txt"
    return f.read_text().strip() if f.exists() else ""


def call(url, body=None):
    r = Request(url, None if body is None else json.dumps(body).encode(), headers={"X-Auth-Token": token(), "Content-Type": "application/json", "User-Agent": "ThumbnailBoard/2.0"})
    with urlopen(r, timeout=120) as f: return json.load(f)


def picture(item, folder):
    """The bytes he would see: from YouTube if they are still the same (it costs our storage nothing), else our own copy."""
    out = Path(folder) / (item["hash"] + ".jpg")
    if item["url"].startswith("/local-images/"): return item["hash"], ROOT / ".local/images" / item["url"].rsplit("/", 1)[1]
    for url in (f"https://img.youtube.com/vi/{item['id'][:11]}/maxresdefault.jpg", item["url"]):
        try:
            with urlopen(Request(url, headers={"User-Agent": "Mozilla/5.0"}), timeout=30) as f: b = f.read()
        except Exception: continue
        if hashlib.sha256(b).hexdigest() == item["hash"]: out.write_bytes(b); return item["hash"], out
    return item["hash"], None


def complete(store, items):
    """Makes the vectors that are missing."""
    import vectors
    items = list({i["hash"]: i for i in items}.values())
    lack = {m: {i["hash"] for i in items} - {h for h, in store.rows(f"select hash from images where {m} is not null")} for m in MODELS}
    later = store.waiting()                             # could not be downloaded a moment ago: each failure waits longer
    todo = [i for i in items if any(i["hash"] in l for l in lack.values()) and i["hash"] not in later]
    if not todo: return
    with tempfile.TemporaryDirectory() as folder:
        with ThreadPoolExecutor(8) as pool: got = dict(pool.map(lambda i: picture(i, folder), todo))
        files = {h: p for h, p in got.items() if p}
        for h in got.keys() - files.keys(): store.fail(h, "dinov2", "the inbox could not get the picture")
        for m in MODELS:
            jobs = [(h, files[h]) for h in lack[m] if h in files]
            if not jobs: continue
            model = vectors.LOAD[m]()
            for h, v, error in vectors.run(model, jobs):
                if v is not None: store.put(h, m, v)
                else: store.fail(h, m, error)
            del model
    print(f"vectors: {len(files)} new pictures of {len(todo)}")


def weights(kept, no, items, own=0):
    """The same measure of a channel as the database. own = 1: without the item itself, to test honestly."""
    good, old, bad = Counter(i["channel"] for i in kept), Counter(i["channel"] for i in no if i["k"] == 0), Counter(i["channel"] for i in no if i["k"] == 1)
    out = []
    for i in items:
        c, mine = i["channel"], i.get("k") if own else None
        g, o, b = good[c] - (mine == 2 and i["liked"]), old[c] - (mine == 0 and not i["liked"]), bad[c] - (mine == 1 and not i["liked"])
        out.append((g + 1) / (g + .25 * o + b + 2))
    return out


def rank(store, kept, no, open_):
    """→ (chances of the open ones, how alike they are, report). Every score, also the ones used to test, comes from models that never saw that channel."""
    import warnings
    import numpy as np
    from sklearn.linear_model import LogisticRegression
    from sklearn.metrics import roc_auc_score
    warnings.filterwarnings("ignore")
    for i in kept: i["liked"] = True
    for i in no: i["liked"] = False
    train = kept + no
    y = np.array([i["liked"] for i in train]); k = np.array([i["k"] for i in train]); asked = ~y | (k == 2)      # shown to him in an inbox
    channels = sorted({i["channel"] for i in train}); fold = dict(zip(channels, np.random.default_rng(0).permutation(len(channels)) % FOLDS))
    f = np.array([fold[i["channel"]] for i in train]); fo = np.array([fold.get(i["channel"], -1) for i in open_])

    def share(rows):
        """Half says what he refuses, half what he keeps; his approvals weigh more as there are more of them."""
        w = np.zeros(len(y)); liked, hand, bad = rows & y & (k == 2), rows & y & (k == 1), rows & ~y; n = liked.sum(); a = .5 * n / (n + 18)
        if n: w[liked] = a / n
        if hand.any(): w[hand] = (1 - a) / hand.sum()
        w[bad] = np.where(k[bad] == 1, 1, .25); w[bad] /= w[bad].sum()
        return w * len(y)

    total, mine, S = np.zeros(len(y)), np.zeros(len(open_)), 0
    for m, weight in MODELS.items():
        X, O = store.matrix(m, [i["hash"] for i in train]), store.matrix(m, [i["hash"] for i in open_])
        test, each = np.zeros(len(y)), np.zeros((FOLDS, len(open_)))
        for n in range(FOLDS):
            rows = f != n; w = share(rows)
            model = LogisticRegression(C=.03, max_iter=300).fit(X[rows], y[rows], sample_weight=w[rows])
            test[~rows] = model.decision_function(X[~rows]); each[n] = model.decision_function(O)
        # A channel he already has an opinion about is judged by the model that did not see it; a new one by all of them.
        out = np.where(fo >= 0, each[np.maximum(fo, 0), np.arange(len(open_))], each.mean(0))
        c, s = test[~y].mean(), test[~y].std()
        total += weight * (test - c) / s; mine += weight * (out - c) / s
        S = S + {"dinov2": .36, "csd": .36, "siglip2": .25}[m] / .97 * (O @ O.T)
    total += CHANNEL * np.array(weights(kept, no, train, own=1)); mine += CHANNEL * np.array(weights(kept, no, open_))
    scale = LogisticRegression(C=1e3).fit(total[asked][:, None], y[asked])
    report = {"approved": int((y & asked).sum()), "refused": int((~y).sum()), "auc": round(float(roc_auc_score(y[asked], total[asked])), 3)}
    return scale.predict_proba(mine[:, None])[:, 1], S, report


def main():
    a = argparse.ArgumentParser(); a.add_argument("--api"); a.add_argument("--all", action="store_true"); a.add_argument("--dry-run", action="store_true"); a = a.parse_args()
    base = (a.api or api()).rstrip("/")
    d = call(base + "/inbox/rank" + ("?all=1" if a.all else ""))
    if not d["due"] and not a.all or not d.get("open"): print("nothing to rank"); return
    from store import Store
    store = Store(); complete(store, d["kept"] + d["no"] + d["open"])
    have = set.intersection(*({h for h, in store.rows(f"select hash from images where {m} is not null")} for m in MODELS))
    kept, no, open_ = ([i for i in d[x] if i["hash"] in have] for x in ("kept", "no", "open"))
    if len(kept) < 300 or len(no) < 100: print(f"not enough to learn from yet: {len(kept)} kept, {len(no)} refused with vectors"); return    # the pipeline is still filling
    if not open_: print("nothing to rank"); return
    p, S, report = rank(store, kept, no, open_)
    near = {open_[n]["id"]: [open_[int(j)]["id"] for j in (S[n] >= SAME).nonzero()[0] if j != n][:50] for n in range(len(open_))}
    print("ranked", len(open_), "good", int((p >= .03).sum()), report)
    if a.dry_run: return
    print(call(base + "/inbox/rank", {"scores": {i["id"]: round(float(v), 5) for i, v in zip(open_, p)}, "near": {i: v for i, v in near.items() if v}}))


if __name__ == "__main__": main()
