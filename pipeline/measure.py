"""Everything about a picture that can be measured instead of asked: text and faces with their exact boxes
(Apple Vision, on the device) and the palette in CIELAB by share of the area.

{ text: [[string, confidence, x, y, w, h]], faces: [[x, y, w, h]], palette: [[L, a, b, share]] }, boxes from 0 to 1, y down.
"""
from concurrent.futures import ProcessPoolExecutor

import numpy as np
from PIL import Image
from skimage.color import deltaE_ciede2000, rgb2lab
from sklearn.cluster import KMeans


def palette(path):
    im = np.asarray(Image.open(path).convert("RGB").resize((96, 54), Image.LANCZOS)) / 255.0
    fit = KMeans(8, n_init=2, random_state=0).fit(rgb2lab(im).reshape(-1, 3))
    found = sorted(([*map(float, c), float((fit.labels_ == n).mean())] for n, c in enumerate(fit.cluster_centers_)), key=lambda c: -c[3])
    out = []
    for c in found:                                  # clusters the eye sees as one colour are one colour
        for m in out:
            if deltaE_ciede2000(np.array(m[:3]), np.array(c[:3])) < 9:
                w = m[3] + c[3]
                m[:3] = [(m[k] * m[3] + c[k] * c[3]) / w for k in range(3)]; m[3] = w
                break
        else: out.append(c)
    return [[round(x, 3) for x in m] for m in out]


def vision(path):
    import Vision
    from Foundation import NSURL
    handler = Vision.VNImageRequestHandler.alloc().initWithURL_options_(NSURL.fileURLWithPath_(str(path)), None)
    text = Vision.VNRecognizeTextRequest.alloc().init()
    text.setRecognitionLevel_(0); text.setUsesLanguageCorrection_(False); text.setRecognitionLanguages_(["en-US", "es-ES"])
    faces = Vision.VNDetectFaceRectanglesRequest.alloc().init()
    ok, error = handler.performRequests_error_([text, faces], None)
    if not ok: raise RuntimeError(f"Apple Vision: {error}")
    box = lambda b: [round(v, 4) for v in (b.origin.x, 1 - b.origin.y - b.size.height, b.size.width, b.size.height)]
    words = []
    for o in text.results() or []:
        best = o.topCandidates_(1)[0]
        words.append([best.string(), round(float(best.confidence()), 2), *box(o.boundingBox())])
    return words, [box(o.boundingBox()) for o in faces.results() or []]


def measure(path):
    text, faces = vision(path)
    return {"text": text, "faces": faces, "palette": palette(path)}


def attempt(job):
    hash, path = job
    try: return hash, measure(path), None
    except Exception as e: return hash, None, f"{type(e).__name__}: {e}"


def run(jobs):
    """jobs: [(hash, path)] → yields (hash, measure or None, error)."""
    if len(jobs) < 12: yield from map(attempt, jobs); return
    with ProcessPoolExecutor(6) as pool: yield from pool.map(attempt, jobs, chunksize=8)
