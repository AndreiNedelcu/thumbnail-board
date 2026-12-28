"""Sends to the database what changed since the last time, and nothing else.

upload.py --dry-run          says what it would send
upload.py --dry-run --out F  also writes it all in folder F (pipeline/local-db.mjs reads it)
upload.py                    sends it. SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY come from the environment
"""
import argparse, hashlib, json, os, time
from pathlib import Path
from urllib.error import HTTPError, URLError
from urllib.request import Request, urlopen

from pack import publish

KEY = {"tb2_records": "id", "tb2_similar": "item_id", "tb2_ideas": "idea", "tb2_words": "word"}
SIZE = {"tb2_records": 40, "tb2_similar": 200, "tb2_ideas": 500, "tb2_words": 1000}


class Server:
    def __init__(self):
        try: self.url, self.key = os.environ["SUPABASE_URL"].rstrip("/") + "/rest/v1/", os.environ["SUPABASE_SERVICE_ROLE_KEY"]
        except KeyError as e: raise SystemExit(f"{e.args[0]} is not in the environment")

    def call(self, path, body=None, method=None, prefer="return=minimal", tries=4):
        text = self.ask(self.url + path, None if body is None else json.dumps(body, ensure_ascii=False).encode(), method or ("GET" if body is None else "POST"), {"Content-Type": "application/json", "Prefer": prefer}, tries)
        return json.loads(text) if text else None

    def ask(self, url, body, method, headers, tries=4):
        path = url.split("/v1/")[-1]
        for n in range(tries):
            try:
                with urlopen(Request(url, body, method=method, headers={"apikey": self.key, "Authorization": f"Bearer {self.key}", **headers}), timeout=60) as f: return f.read()
            except HTTPError as e:
                if e.code < 500 and e.code != 429 or n == tries - 1: raise RuntimeError(f"{path.split('?')[0]}: {e.code} {e.read()[:300].decode(errors='replace')}")
            except (URLError, TimeoutError):
                if n == tries - 1: raise
            time.sleep(2 ** n)

    def rpc(self, name, **args): return self.call(f"rpc/{name}", args)

    # The files of a bucket (pack.py).
    def file(self, bucket, name, data, type, cache): self.ask(self.url.replace("/rest/", "/storage/") + f"object/{bucket}/{name}", data, "POST", {"Content-Type": type, "Cache-Control": cache, "x-upsert": "true"})
    def erase(self, bucket, name): self.ask(self.url.replace("/rest/", "/storage/") + f"object/{bucket}/{name}", None, "DELETE", {})
    def public(self, bucket, name):
        with urlopen(Request(self.url.replace("/rest/", "/storage/") + f"object/public/{bucket}/{name}", headers={"User-Agent": "thumbnail-board"}), timeout=60) as f: return f.read()

    def board(self):
        """Everything on the board, a page at a time (PostgREST gives 1,000 rows at most)."""
        out = []
        while True:
            page = self.call(f"tb2_board?select=id,video_id,hash,title,channel,position&hash=not.is.null&order=position.asc,id.asc&limit=1000&offset={len(out)}")
            out += page
            if len(page) < 1000: return out

    def put(self, table, rows):
        if table == "tb2_records": self.rpc("tb2_put_records", rows=rows)
        else: self.call(f"{table}?on_conflict={KEY[table]}", rows, prefer="resolution=merge-duplicates,return=minimal")

    def drop(self, table, keys):
        for k in range(0, len(keys), 100):
            values = ",".join('"' + x.replace("\\", "\\\\").replace('"', '\\"') + '"' for x in keys[k:k + 100])
            from urllib.parse import quote
            self.call(f"{table}?{KEY[table]}=in.({quote(values)})", method="DELETE")


def digest(row): return hashlib.sha1(json.dumps(row, sort_keys=True, ensure_ascii=False).encode()).hexdigest()


def send(store, tables, server=None, log=print):
    """tables: {name: rows}. Without a server it only counts. What was sent is noted batch by batch, so a cut goes on where it was."""
    total = 0
    for table, rows in tables.items():
        sent = dict(store.rows("select key,digest from sent where tab=?", table)); key = KEY[table]
        marks = {r[key]: digest(r) for r in rows}
        new = [r for r in rows if sent.get(r[key]) != marks[r[key]]]
        # An idea or a word nobody uses any more goes. Records and lists stay: a thumbnail can come back, and the board decides what is shown.
        old = [k for k in sent if k not in marks] if table in ("tb2_ideas", "tb2_words") else []
        log(f"{table}: {len(rows)} rows, {len(new)} to send ({sum(len(json.dumps(r, ensure_ascii=False)) for r in new) / 1e6:.1f} MB), {len(old)} to remove"); total += len(new) + len(old)
        if not server: continue
        for k in range(0, len(new), SIZE[table]):
            part = new[k:k + SIZE[table]]; server.put(table, part)
            with store.db: store.db.executemany("insert or replace into sent values(?,?,?)", [(table, r[key], marks[r[key]]) for r in part])
        if old:
            server.drop(table, old)
            with store.db: store.db.executemany("delete from sent where tab=? and key=?", [(table, k) for k in old])
    return total


def update(store, tables, server=None, log=print):
    """The database first, and then the files with the same that the page searches in by itself."""
    if server: store.begun()
    n = send(store, tables, server, log) + publish(store, server, tables["tb2_records"], tables["tb2_ideas"], tables["tb2_words"], tables["tb2_similar"], log)
    if server: store.finished(True)
    return n


def tables(store, load, log=print):
    import index, similar
    seen = store.ready(record=False); X = similar.signals(store, seen)
    designs = dict(zip((i["id"] for i, _, _ in seen), similar.designs(store, X)))
    records, ideas, words = index.build(store, store.ready(), designs, load, log)
    lists = [{"item_id": i, "ids": ids} for i, ids in similar.lists(X, seen).items()]
    return {"tb2_ideas": ideas, "tb2_words": words, "tb2_records": records, "tb2_similar": lists}


def main():
    a = argparse.ArgumentParser(); a.add_argument("--dry-run", action="store_true"); a.add_argument("--out", type=Path); a = a.parse_args()
    from pack import pack
    from store import Store
    from vectors import Siglip2
    s = Store(); server = None if a.dry_run else Server(); t = tables(s, Siglip2)
    if a.out:
        a.out.mkdir(parents=True, exist_ok=True)
        for name, rows in {**t, "items": s.items()}.items():
            with open(a.out / f"{name}.jsonl", "w") as f: f.writelines(json.dumps(r, ensure_ascii=False) + "\n" for r in rows)
        files, now = pack(s, t["tb2_records"], t["tb2_ideas"], t["tb2_words"], t["tb2_similar"])
        for name, data in {**files, "now.json": json.dumps(now).encode()}.items(): (a.out / name).write_bytes(data)
    n = update(s, t, server); print("would send" if a.dry_run else "sent", n, "rows")


if __name__ == "__main__": main()
