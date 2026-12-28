"""One-off: brings into the pipeline's own store what the lab already worked out for the whole board, so nothing is computed twice.

Usage: seed_lab.py <.local folder with lab/ and backup-20261228/>
"""
import json, sys
from pathlib import Path

import numpy as np

from fichas import fix
from store import MODELS, Store


def main(local):
    lab, s = Path(local) / "lab", Store()
    rows = {r["id"]: r for r in json.load(open(Path(local) / "backup-20261228/tb_videos.json"))}
    hashes = {i: r["data"]["imageHash"] for i, r in rows.items() if r["data"].get("imageHash")}
    if not s.items():
        s.set_items([{"id": i, "video_id": i, "hash": hashes[i], "title": r["data"].get("title"), "channel": r["data"].get("channel"), "position": r["position"]}
                     for i, r in rows.items() if r["status"] == "board" and not r["deleted_at"]])
    have = {k: {h for h, in s.rows(f"select hash from images where {k} is not null")} for k in ("measure", "record", *MODELS)}
    new = {k: 0 for k in have}

    def put(id, step, value):
        h = hashes.get(id)
        if h and h not in have[step]: s.put(h, step, value); have[step].add(h); new[step] += 1

    for i, m in json.load(open(lab / "vision-all.json")).items(): put(i, "measure", m)
    for m in MODELS:
        z = np.load(lab / f"emb-{m}-all.npz")
        for i, v in zip(z["ids"], z["X"]): put(str(i), m, v.astype(np.float16).tobytes())
    f = lab / "haiku-all/board.jsonl"
    for line in open(f) if f.exists() else []:
        if line.endswith("\n"): r = json.loads(line); put(r["id"], "record", fix(r["ficha"]))
    print("new:", new, "| still missing on the board:", {k: len(s.missing(k)) for k in have})


if __name__ == "__main__": main(sys.argv[1])
