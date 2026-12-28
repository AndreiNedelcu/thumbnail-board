"""Fills the record of each thumbnail with Haiku through Claude Code (`claude -p`), on the user's own plan: no API key.

Usage: fichas.py ids.json out.jsonl [--images dir] [--par 6] [--limit n]
Resumable: ids already in out.jsonl are skipped. Stops by itself when the plan's limit is reached.
"""
import argparse, base64, io, json, os, subprocess, sys, tempfile, threading, time
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path

from PIL import Image

from record import PROMPT, SCHEMA

MODEL = "claude-haiku-5-5"
CLAUDE = os.environ.get("CLAUDE_BIN", str(Path.home() / ".local/bin/claude"))
ENV = {k: v for k, v in os.environ.items() if not k.startswith(("CLAUDE", "ANTHROPIC"))}
CWD = tempfile.mkdtemp(prefix="fichas-")          # an empty folder: no project settings, no CLAUDE.md
stop = threading.Event()


def photo(path):
    im = Image.open(path).convert("RGB")
    im.thumbnail((1024, 576), Image.LANCZOS)
    b = io.BytesIO(); im.save(b, "JPEG", quality=88)
    return base64.b64encode(b.getvalue()).decode()


def ask(path, effort="medium"):
    msg = {"type": "user", "message": {"role": "user", "content": [
        {"type": "image", "source": {"type": "base64", "media_type": "image/jpeg", "data": photo(path)}},
        {"type": "text", "text": "Fill in the record."}]}}
    cmd = [CLAUDE, "-p", "--model", MODEL, "--effort", effort, "--input-format", "stream-json", "--output-format", "stream-json", "--verbose",
           "--json-schema", json.dumps(SCHEMA), "--system-prompt", PROMPT, "--tools", "", "--strict-mcp-config", "--setting-sources", "",
           "--no-session-persistence"]
    r = subprocess.run(cmd, input=json.dumps(msg) + "\n", capture_output=True, text=True, timeout=240, cwd=CWD, env=ENV)
    for line in reversed(r.stdout.splitlines()):
        d = json.loads(line)
        if d.get("type") == "result":
            return d
    raise RuntimeError((r.stderr or r.stdout)[-300:])


def fix(f):
    """The five numbers of importance must add up to 100."""
    i = f["seen"]["importance"]; s = sum(i.values())
    if s and s != 100:
        for k in i: i[k] = round(i[k] * 100 / s)
        i[max(i, key=i.get)] += 100 - sum(i.values())
    return f


def main():
    a = argparse.ArgumentParser(); a.add_argument("ids"); a.add_argument("out"); a.add_argument("--images"); a.add_argument("--par", type=int, default=6)
    a.add_argument("--limit", type=int); a.add_argument("--effort", default="medium"); a = a.parse_args()
    files = json.load(open(a.ids)); out = Path(a.out)           # {id: path of the image}
    done = {json.loads(l)["id"] for l in open(out)} if out.exists() else set()
    todo = [i for i in files if i not in done][:a.limit]; lock = threading.Lock(); t0 = time.time(); n = [0, 0, 0.0]

    def one(i):
        if stop.is_set(): return
        for attempt in range(3):
            t = time.time()
            try: d = ask(files[i], a.effort)
            except Exception as e: err = str(e)[:300]; time.sleep(4 * (attempt + 1)); continue
            f = d.get("structured_output")
            if f and not d.get("is_error"):
                with lock:
                    n[0] += 1; n[2] += d.get("total_cost_usd") or 0
                    with open(out, "a") as h: h.write(json.dumps({"id": i, "model": MODEL, "secs": round(time.time() - t, 1), "usage": {k: d["usage"].get(k) for k in ("input_tokens", "cache_creation_input_tokens", "cache_read_input_tokens", "output_tokens")}, "ficha": fix(f)}, ensure_ascii=False) + "\n")
                    if n[0] % 50 == 0: print(n[0], "/", len(todo), round(time.time() - t0), "s", flush=True)
                return
            err = str(d.get("result") or d.get("subtype"))[:300]
            if "limit" in err.lower(): stop.set(); print("PLAN LIMIT", err, flush=True); return
            time.sleep(4 * (attempt + 1))
        n[1] += 1; print("FAILED", i, err, flush=True)

    with ThreadPoolExecutor(a.par) as ex: list(ex.map(one, todo))
    print("done", n[0], "failed", n[1], "of", len(todo), round(time.time() - t0), "s; equivalent API cost $", round(n[2], 3))


if __name__ == "__main__": main()
