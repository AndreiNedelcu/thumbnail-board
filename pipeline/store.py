"""What the Mac has already worked out, in one SQLite file, keyed by the content of the picture.

A picture is processed once, whatever item shows it; if a video changes its thumbnail the new picture is a new row.
"""
import io, json, os, sqlite3, time
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
DATA = Path(os.environ.get("TB_DATA") or ROOT / ".local/pipeline")
MODELS = ("siglip2", "csd", "dinov2")

SCHEMA = """
create table if not exists items(id text primary key, video_id text not null, hash text not null, title text, channel text, position integer);
create table if not exists images(hash text primary key, measure text, record text, siglip2 blob, csd blob, dinov2 blob);
create table if not exists words(word text primary key, idea text not null);
create table if not exists wider(idea text primary key, wider text not null);
create table if not exists texts(text text primary key, vec blob not null);
create table if not exists kept(name text primary key, value blob not null);
create table if not exists sent(tab text, key text, digest text not null, primary key(tab, key));
create table if not exists failed(hash text, stage text, tries integer not null, next real not null, error text, primary key(hash, stage));
"""


class Store:
    def __init__(self, folder=DATA):
        self.folder = Path(folder); self.folder.mkdir(parents=True, exist_ok=True)
        self.db = sqlite3.connect(self.folder / "pipeline.db", check_same_thread=False)
        self.db.executescript(SCHEMA)

    def rows(self, sql, *args): return self.db.execute(sql, args).fetchall()

    # The board as the server has it now.
    def set_items(self, items):
        with self.db:
            self.db.execute("delete from items")
            self.db.executemany("insert into items values(:id,:video_id,:hash,:title,:channel,:position)", items)

    def items(self):
        return [dict(zip(("id", "video_id", "hash", "title", "channel", "position"), r))
                for r in self.rows("select id,video_id,hash,title,channel,position from items order by position,id")]

    # Pictures of the board that still lack one step, leaving out what failed a moment ago.
    def missing(self, step):
        return [h for h, in self.rows(f"""select distinct i.hash from items i left join images g on g.hash=i.hash
            left join failed f on f.hash=i.hash and f.stage=? where g.{step} is null and coalesce(f.next,0)<? order by i.position desc""", step, time.time())]

    def put(self, hash, step, value):
        if isinstance(value, (dict, list)): value = json.dumps(value, ensure_ascii=False, separators=(",", ":"))
        with self.db:
            self.db.execute(f"insert into images(hash,{step}) values(?,?) on conflict(hash) do update set {step}=excluded.{step}", (hash, value))
            self.db.execute("delete from failed where hash=? and stage=?", (hash, step))

    def fail(self, hash, step, error):
        """Wait longer after each failure: 10 minutes, 20, 40… up to a day."""
        with self.db:
            n = (self.rows("select tries from failed where hash=? and stage=?", hash, step) or [(0,)])[0][0]
            self.db.execute("insert or replace into failed values(?,?,?,?,?)", (hash, step, n + 1, time.time() + min(86400, 600 * 2 ** n), str(error)[:300]))

    def waiting(self):
        """Pictures whose failed step is still waiting for its next try."""
        return {h for h, in self.rows("select hash from failed where next>?", time.time())}

    def ready(self, record=True):
        """Items with everything done: (item, measure, record). The record is None when Haiku has failed with it three times, or if it is not asked for."""
        out = []
        for id, v, h, t, c, p, m, r in self.rows(f"""select i.id,i.video_id,i.hash,i.title,i.channel,i.position,g.measure,g.record from items i join images g on g.hash=i.hash
                left join failed f on f.hash=i.hash and f.stage='record'
                where g.measure is not null {'and (g.record is not null or f.tries>=3)' if record else ''} and g.siglip2 is not null and g.csd is not null and g.dinov2 is not null order by i.position,i.id"""):
            out.append(({"id": id, "video_id": v, "hash": h, "title": t, "channel": c, "position": p}, json.loads(m), json.loads(r) if r else None))
        return out

    def kept(self, name, make=None):
        """A number block that must stay the same from one run to the next, made the first time."""
        import numpy as np
        row = self.rows("select value from kept where name=?", name)
        if row: return np.load(io.BytesIO(row[0][0]))
        value = make(); b = io.BytesIO(); np.save(b, value)
        with self.db: self.db.execute("insert into kept values(?,?)", (name, b.getvalue()))
        return value

    def looks(self, value=None):
        """What is in the file `looks` of the search (pack.py): which pictures and ideas, in order, and the file itself."""
        if value:
            with self.db: self.db.execute("insert or replace into kept values('looks',?)", (json.dumps({k: value[k] for k in ("pictures", "ideas")} | {"name": value["file"][0]}).encode() + b"\n" + value["file"][1],))
            return value
        row = self.rows("select value from kept where name='looks'")
        if row: head, data = row[0][0].split(b"\n", 1); head = json.loads(head); return {**head, "file": (head["name"], data)}

    def sent(self, tab, key, digest):
        with self.db: self.db.execute("insert or replace into sent values(?,?,?)", (tab, key, digest))

    def begun(self): self.sent("run", "unfinished", "")
    def finished(self, now=False):
        """Whether the last sending got to its end; `now`, that this one has."""
        if now: self.unsent("run", "unfinished")
        return not self.rows("select 1 from sent where tab='run'")

    def unsent(self, tab, key):
        with self.db: self.db.execute("delete from sent where tab=? and key=?", (tab, key))

    def matrix(self, model, hashes):
        import numpy as np
        blob = dict(self.rows(f"select hash,{model} from images where {model} is not null"))
        X = np.stack([np.frombuffer(blob[h], np.float16) for h in hashes]).astype(np.float32)
        return X / np.linalg.norm(X, axis=1, keepdims=True)
