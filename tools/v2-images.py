"""The small copies of every picture on the board: w640/<hash>.webp and w320/<hash>.webp.

  v2-images.py make   [--images DIR]             originals in a folder -> local copies (skips the ones already made)
  v2-images.py check  [--images DIR] [--sheet F] how close they are to the original, and a sheet with the worst ones
  v2-images.py upload [--images DIR] [--dry-run] sends the copies the board lacks; makes them first when needed
  v2-images.py cache  [--dry-run]                lets browsers keep for a year the originals that say `no-cache`

`upload` asks the API which pictures have no copies, so it can be stopped and run again, and it is also what the Mac
runs every few minutes for new pictures. It needs SUPABASE_URL (or TB_V2_API) and the owner's token, in TB_AUTH_TOKEN or
.local/access-token.txt. Pillow and cwebp are required.

`cache` is a one-off, with SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY: the pictures of 22 September 2026 were uploaded
without a cache header. Storage copies each one onto itself with the right header, so nothing is uploaded again. It
checks the first one before going on, and can be stopped and run again.
"""
import argparse, base64, contextlib, hashlib, io, json, os, shutil, subprocess, sys, tempfile, threading, time, urllib.error, urllib.request
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path

from PIL import Image

QUALITY = {640: 84, 320: 86}
CWEBP = shutil.which("cwebp") or "/opt/homebrew/bin/cwebp"  # launchd does not know the way
ROOT = Path(__file__).resolve().parent.parent
BUCKET = "/storage/v1/object/public/thumbnails/"
YEAR = "public, max-age=31536000, immutable"


def make(source, folder, name):
    """Lanczos, then sharp_yuv: plain WebP smears the edges of coloured text."""
    image = Image.open(source).convert("RGB")
    made = {}
    for width, quality in QUALITY.items():
        target = folder / f"w{width}" / f"{name}.webp"
        if not target.exists():
            target.parent.mkdir(parents=True, exist_ok=True)
            small = image.resize((width, round(width * image.height / image.width)), Image.LANCZOS) if image.width > width else image
            with tempfile.TemporaryDirectory() as tmp:
                png, webp = Path(tmp) / "a.png", target.parent / f".{name}.tmp"
                small.save(png, compress_level=1)
                subprocess.run([CWEBP, "-quiet", "-q", str(quality), "-m", "6", "-sharp_yuv", str(png), "-o", str(webp)], check=True)
                webp.rename(target)
        made[width] = target
    return made


def each(jobs, work, workers):
    """Runs the jobs in parallel; one that fails does not stop the others. Returns the failures."""
    failed, done, start, lock = [], 0, time.time(), threading.Lock()

    def one(job):
        nonlocal done
        try:
            work(job)
        except Exception as error:
            failed.append((job, str(error)))
        with lock:
            done += 1
            if done % 200 == 0:
                print(f"{done}/{len(jobs)}  {time.time() - start:.0f}s", flush=True)

    with ThreadPoolExecutor(workers) as pool:
        list(pool.map(one, jobs))
    return failed


def weight(files):
    files = list(files)
    return f"{len(files)} files, {sum(f.stat().st_size for f in files) / 1e6:.1f} MB"


def cmd_make(a):
    sources = sorted(a.images.glob("*.jpg"))
    failed = each(sources, lambda s: make(s, a.out, s.stem), a.workers)
    print("originals", weight(sources))
    for width in QUALITY:
        print(f"w{width}", weight((a.out / f"w{width}").glob("*.webp")))
    return failed


def cmd_check(a):
    import numpy as np
    from skimage.metrics import structural_similarity

    names = sorted(f.stem for f in (a.out / "w640").glob("*.webp"))
    names = names[:: max(1, len(names) // a.sample)]
    rows, pairs = {width: [] for width in QUALITY}, {}

    def one(name):
        original = Image.open(a.images / f"{name}.jpg").convert("RGB")
        for width in QUALITY:
            copy = Image.open(a.out / f"w{width}" / f"{name}.webp").convert("RGB")
            ideal = original.resize(copy.size, Image.LANCZOS)
            rows[width].append((structural_similarity(np.asarray(ideal), np.asarray(copy), channel_axis=2), name))
            pairs[width, name] = (ideal, copy)

    failed = each(names, one, a.workers)
    for width in QUALITY:
        score = [s for s, _ in rows[width]]
        print(f"w{width} SSIM mean {sum(score) / len(score):.4f}  worst {min(score):.4f}  ({len(score)} pictures)")
    if a.sheet:  # the worst six at real size: left what it should be, right the copy
        worst = [name for _, name in sorted(rows[640])[:6]]
        sheet = Image.new("RGB", (1290, 6 * 380), "#09090a")
        for i, name in enumerate(worst):
            for j, picture in enumerate(pairs[640, name]):
                sheet.paste(picture, (j * 650, i * 380))
        sheet.save(a.sheet)
        print("sheet", a.sheet)
    return failed


def call(method, url, headers, body=None):
    request = urllib.request.Request(url, method=method, data=json.dumps(body).encode() if body else None,
                                     headers={"Content-Type": "application/json", **headers})
    for attempt in range(3):
        try:
            with urllib.request.urlopen(request, timeout=60) as response:
                return json.load(response)
        except urllib.error.HTTPError as error:
            if error.code < 500 and error.code != 429 or attempt == 2:
                raise RuntimeError(f"{error.code} {error.read()[:200].decode(errors='replace')}")
        except OSError:
            if attempt == 2:
                raise
        time.sleep(2 ** attempt)


def cmd_upload(a):
    saved = ROOT / ".local/access-token.txt"
    token = os.environ.get("TB_AUTH_TOKEN") or (saved.read_text().strip() if saved.exists() else "")
    if not a.api or not token:
        sys.exit("Set SUPABASE_URL and TB_AUTH_TOKEN.")
    owner = {"X-Auth-Token": token}
    missing = call("GET", a.api + "/light", owner)["hashes"]
    ready = [h for h in missing if all((a.out / f"w{w}" / f"{h}.webp").exists() for w in QUALITY)]
    print(f"{len(missing)} pictures without copies; {len(ready)} already made here, {weight(a.out / f'w{w}' / f'{h}.webp' for w in QUALITY for h in ready)}")
    if a.dry_run or not missing:
        return []
    project = a.api.split("/functions/")[0]

    def one(name):
        source = a.images / f"{name}.jpg"
        if name not in done and not source.exists():
            with urllib.request.urlopen(project + BUCKET + name + ".jpg", timeout=60) as response:
                source = io.BytesIO(response.read())
        files = make(source, a.out, name) if name not in done else {w: a.out / f"w{w}" / f"{name}.webp" for w in QUALITY}
        call("POST", a.api + "/light", owner, {"hash": name, **{f"w{w}": base64.b64encode(f.read_bytes()).decode() for w, f in files.items()}})
        for w in QUALITY:  # asked for once from here, the CDN near the owner has it when he comes; if it fails, he only waits a little more
            with contextlib.suppress(Exception), urllib.request.urlopen(f"{project}{BUCKET}w{w}/{name}.webp", timeout=60) as response:
                response.read()

    done = set(ready)
    failed = each(missing, one, min(a.workers, 6))
    print(f"sent {len(missing) - len(failed)}")
    return failed


def cmd_cache(a):
    project, key = os.environ.get("SUPABASE_URL", "").rstrip("/"), os.environ.get("SUPABASE_SERVICE_ROLE_KEY")
    if not project or not key:
        sys.exit("Set SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY.")
    admin = {"apikey": key, "Authorization": f"Bearer {key}"}

    def without_cache():
        names, offset = [], 0
        while True:
            page = call("POST", f"{project}/storage/v1/object/list/thumbnails", admin, {"prefix": "", "limit": 1000, "offset": offset, "sortBy": {"column": "name", "order": "asc"}})
            names += [f["name"] for f in page if f["name"].endswith(".jpg") and "max-age" not in ((f.get("metadata") or {}).get("cacheControl") or "")]
            offset += len(page)
            if len(page) < 1000:
                print(f"{len(names)} of {offset} files without cache")
                return names

    def fix(name):
        call("POST", f"{project}/storage/v1/object/copy", {**admin, "x-upsert": "true"}, {
            "bucketId": "thumbnails", "sourceKey": name, "destinationKey": name, "copyMetadata": False, "metadata": {"cacheControl": YEAR, "mimetype": "image/jpeg"}})

    names = without_cache()
    if a.dry_run or not names:
        return []
    fix(names[0])
    with urllib.request.urlopen(f"{project}{BUCKET}{names[0]}?check={time.time()}", timeout=60) as response:
        header, same = response.headers.get("Cache-Control", ""), hashlib.sha256(response.read()).hexdigest() == names[0][:-4]
    if "max-age=31536000" not in header or not same:
        sys.exit(f"Stopped after the first one, {names[0]}: it answers `{header}` and its content is {'right' if same else 'WRONG'}.")
    failed = each(names[1:], fix, min(a.workers, 6))
    without_cache()
    return failed


if __name__ == "__main__":
    p = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    p.add_argument("command", choices=["make", "check", "upload", "cache"])
    p.add_argument("--images", type=Path, default=ROOT / ".local/asset-backup/images")
    p.add_argument("--out", type=Path, default=ROOT / ".local/light")
    p.add_argument("--api", default=os.environ.get("TB_V2_API", "").rstrip("/") or (os.environ.get("SUPABASE_URL", "").rstrip("/") + "/functions/v1/board-v2" if os.environ.get("SUPABASE_URL") else ""))
    p.add_argument("--workers", type=int, default=6)
    p.add_argument("--sample", type=int, default=300)
    p.add_argument("--sheet", type=Path)
    p.add_argument("--dry-run", action="store_true")
    a = p.parse_args()
    problems = {"make": cmd_make, "check": cmd_check, "upload": cmd_upload, "cache": cmd_cache}[a.command](a)
    for job, reason in problems[:10]:
        print("failed", getattr(job, "stem", job), reason, file=sys.stderr)
    sys.exit(1 if problems else 0)
