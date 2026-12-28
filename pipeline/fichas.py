"""Haiku through Claude Code (`claude -p`), on the owner's own plan: no API key. It fills in the record of each picture."""
import base64, io, json, os, subprocess, tempfile, threading, time
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path

from PIL import Image

from record import PROMPT, SCHEMA

MODEL = "claude-haiku-5-5"
CLAUDE = os.environ.get("CLAUDE_BIN", str(Path.home() / ".local/bin/claude"))


class PlanLimit(Exception): pass


def haiku(content, system, schema, effort="medium", tries=3):
    """One question, one JSON that follows the schema."""
    message = {"type": "user", "message": {"role": "user", "content": content}}
    cmd = [CLAUDE, "-p", "--model", MODEL, "--effort", effort, "--input-format", "stream-json", "--output-format", "stream-json", "--verbose",
           "--json-schema", json.dumps(schema), "--system-prompt", system, "--tools", "", "--strict-mcp-config", "--setting-sources", "",
           "--no-session-persistence"]
    env = {k: v for k, v in os.environ.items() if not k.startswith(("CLAUDE", "ANTHROPIC"))}
    error = ""
    for attempt in range(tries):
        try:
            with tempfile.TemporaryDirectory(prefix="fichas-") as empty:           # no project settings, no CLAUDE.md
                r = subprocess.run(cmd, input=json.dumps(message) + "\n", capture_output=True, text=True, timeout=300, cwd=empty, env=env)
            d = next((d for d in map(json.loads, reversed(r.stdout.splitlines())) if d.get("type") == "result"), None)
            if d and d.get("structured_output") and not d.get("is_error"): return d["structured_output"]
            error = str((d or {}).get("result") or (d or {}).get("subtype") or r.stderr[-300:])
        except (subprocess.TimeoutExpired, ValueError) as e: error = str(e)[:300]
        if "limit" in error.lower(): raise PlanLimit(error)
        if attempt < tries - 1: time.sleep(4 * (attempt + 1))
    raise RuntimeError(error)


def photo(path):
    im = Image.open(path).convert("RGB")
    im.thumbnail((1024, 576), Image.LANCZOS)
    b = io.BytesIO(); im.save(b, "JPEG", quality=88)
    return base64.b64encode(b.getvalue()).decode()


def ask(path):
    return fix(haiku([{"type": "image", "source": {"type": "base64", "media_type": "image/jpeg", "data": photo(path)}},
                      {"type": "text", "text": "Fill in the record."}], PROMPT, SCHEMA))


def fix(f):
    """The five numbers of importance must add up to 100."""
    i = f["seen"]["importance"]; s = sum(i.values())
    if s and s != 100:
        for k in i: i[k] = round(i[k] * 100 / s)
        i[max(i, key=i.get)] += 100 - sum(i.values())
    return f


def run(jobs, par=6):
    """jobs: [(hash, path)] → yields (hash, record or None, error). Stops by itself when the plan has no more left: the next run goes on."""
    stop = threading.Event()

    def one(job):
        if stop.is_set(): return job[0], None, None
        try: return job[0], ask(job[1]), None
        except PlanLimit as e: stop.set(); print("the plan's limit was reached:", e, flush=True); return job[0], None, None
        except Exception as e: return job[0], None, f"{type(e).__name__}: {e}"
    with ThreadPoolExecutor(par) as pool: yield from pool.map(one, jobs)
