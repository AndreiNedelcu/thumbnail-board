"""The one command: whatever is on the board and has no data yet gets measured, seen, read and sent. Nothing to do → it ends at once.

run.py                asks the database what is missing (tb2_todo) and does only that; the similar lists it touches are sent again
run.py --all          checks the whole board, not only what the database misses (first load, or after changing how something is worked out)
run.py --no-records   leaves out Haiku

Runs every few minutes from tick.sh. It can be cut at any moment: each picture is kept as soon as it is done.
"""
import argparse, fcntl, os, sys, tempfile, time
from pathlib import Path
from urllib.request import Request, urlopen

from pack import near
from store import MODELS, Store
from upload import Server, tables, update

IMAGES = Path(os.environ["TB_IMAGES"]) if os.environ.get("TB_IMAGES") else None     # a folder that already has <hash>.jpg


def log(*a): print(time.strftime("[%F %T]"), *a, flush=True)


def picture(server, hash, folder):
    """The file of a picture: the local copy if there is one, else from the public bucket."""
    if IMAGES and (IMAGES / f"{hash}.jpg").exists(): return IMAGES / f"{hash}.jpg"
    f = Path(folder) / f"{hash}.jpg"
    if not f.exists():
        with urlopen(Request(server.url.replace("/rest/v1/", f"/storage/v1/object/public/thumbnails/{hash}.jpg"), headers={"User-Agent": "thumbnail-board"}), timeout=60) as r: f.write_bytes(r.read())
    return f


def step(store, name, server, folder, work):
    """Does one step for the pictures that lack it. work(jobs) yields (hash, value, error)."""
    jobs = []
    for h in store.missing(name):
        try: jobs.append((h, picture(server, h, folder)))
        except Exception as e: store.fail(h, name, e); log("no picture", h[:12], e)
    done = 0
    for h, value, error in work(jobs) if jobs else ():
        if value is not None: store.put(h, name, value); done += 1
        elif error: store.fail(h, name, error); log(name, h[:12], error)
    if jobs: log(f"{name}: {done} of {len(jobs)}")
    return done


def main():
    a = argparse.ArgumentParser(); a.add_argument("--all", action="store_true"); a.add_argument("--no-records", action="store_true"); a = a.parse_args()
    store, server = Store(), Server()
    lock = open(store.folder / "run.lock", "w")
    try: fcntl.flock(lock, fcntl.LOCK_EX | fcntl.LOCK_NB)
    except BlockingIOError: return                                  # the previous run is still working
    near(store, server)
    if not a.all:
        waiting = store.waiting()                                   # what failed a moment ago waits for its turn
        if store.finished() and not [t for t in server.rpc("tb2_todo") if t["hash"] not in waiting]: return

    store.set_items(server.board())
    siglip = []                                                     # loaded once, and only if something needs it
    def load():
        if not siglip: import vectors; siglip.append(vectors.Siglip2())
        return siglip[0]
    with tempfile.TemporaryDirectory(prefix="thumbnails-") as folder:
        if store.missing("measure"): import measure; step(store, "measure", server, folder, measure.run)
        for m in MODELS:
            if store.missing(m):
                import vectors
                step(store, m, server, folder, lambda jobs: vectors.run(load() if m == "siglip2" else vectors.LOAD[m](), jobs))
        if not a.no_records and store.missing("record"): import fichas; step(store, "record", server, folder, fichas.run)
    words(store)
    n = update(store, tables(store, load, log), server, log)
    log("sent", n, "rows;", len(store.items()) - len(store.ready()), "thumbnails still waiting")


def words(store):
    """New words of the new records get their idea from Haiku. Without it they still answer for themselves."""
    import lexicon
    from words import Lexicon
    lex = Lexicon(store.rows("select word,idea from words"), store.rows("select idea,wider from wider"))
    found = lexicon.unknown([r for _, _, r in store.ready() if r], lex)
    if not found: return
    try:
        got = lexicon.learn(found, lex)
        lex = Lexicon([*lex.words.items(), *got.items()])
        more = lexicon.extend(sorted({t for t in got.values() if len(t) > 2 and t not in lex.wider and t not in lex.core}), lex) if got else {}
        groups = {g for ws in lex.wider.values() for g in ws}
        for t, (forms, _) in more.items(): got.update({w: t for w in forms if w not in lex.words and w not in got})
        with store.db:
            store.db.executemany("insert or replace into words values(?,?)", got.items())
            store.db.executemany("insert or replace into wider values(?,?)", [(t, ",".join(g for g in (lex.words.get(w, w) for w in wide) if g in groups and g != t)) for t, (_, wide) in more.items()])
        log("learnt", len(got), "words")
    except Exception as e: log("words left for the next run:", str(e)[:200])


if __name__ == "__main__":
    try: main()
    except Exception as e:
        t = e.__traceback__
        while t.tb_next: t = t.tb_next
        log("stopped:", type(e).__name__, str(e)[:300], f"({Path(t.tb_frame.f_code.co_filename).name}:{t.tb_lineno})"); sys.exit(1)
