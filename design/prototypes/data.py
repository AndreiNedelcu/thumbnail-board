"""Makes what the prototypes show: about 300 real thumbnails with their record, their real similar ones, an inbox and
three real A/B tests. Reads the owner's local copy (.local), writes data.json here and the pictures in img/ (not in git).

Run: <lab venv>/bin/python design/prototypes/data.py [--records]   (--records: only refresh the records, no pictures)
"""
import io, json, os, re, sys, base64
from concurrent.futures import ThreadPoolExecutor
from urllib.request import Request, urlopen
import numpy as np
from PIL import Image
from scipy.optimize import linear_sum_assignment
from sklearn.manifold import TSNE

LOCAL = '/Users/andreii/Developer/thumbnail-board/.local'; LAB = f'{LOCAL}/lab'; HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, LAB); from feats import mats                                                    # noqa: E402
N, INBOX, BIG = 300, 40, 150
SKIP = {'AVlTZmrj2Vg'}                                     # symbols that have no place in a presentation
load = lambda p: json.load(open(p))
V = {r['id']: r for r in load(f'{LOCAL}/backup-20261228/tb_videos.json')}
ids = load(f'{LAB}/all.json'); ix = {i: n for n, i in enumerate(ids)}; vis = load(f'{LAB}/vision-all.json')
E = {m: np.load(f'{LAB}/emb-{m}-all.npz')['X'].astype('float32') for m in ('csd', 'dinov2', 'siglip2')}; E.update(mats(ids, vis))
W = {'csd': .27, 'dinov2': .23, 'siglip2': .10, 'text': .22, 'pal': .12, 'face': .06}
has = lambda i: os.path.exists(f"{LOCAL}/asset-backup/images/{V[i]['data'].get('imageHash')}.jpg") if i in V else False
full = np.concatenate([E['csd'] * .6, E['dinov2'] * .6, E['siglip2'] * .5], 1); full /= np.linalg.norm(full, axis=1, keepdims=True)


def score(q):
    s = 0
    for k, w in W.items():
        v = E[k] @ E[k][q]; m = np.delete(v, q); s = s + w * (v - m.mean()) / m.std()
    return s
def similar(q, allowed, k, lam=.72, per_channel=2):
    """The lab's blend, then variety: what looks like it, without repeating itself."""
    s = score(q); c = [j for j in np.argsort(-s) if j in allowed and j != q][:k * 4]; top = s[c[0]]; out, seen = [], {}
    while len(out) < k and c:
        b = max(c, key=lambda j: lam * s[j] / top - (1 - lam) * max([float(full[j] @ full[o]) for o in out] + [0])); c.remove(b)
        ch = V[ids[b]]['data'].get('channel')
        if seen.get(ch, 0) >= per_channel or any(float(full[b] @ full[o]) > .9 for o in out): continue
        seen[ch] = seen.get(ch, 0) + 1; out.append(b)
    return out


# ---------- which ones ----------
board = sorted((i for i in ids if V.get(i, {}).get('status') == 'board' and has(i) and V[i]['data'].get('channel') != 'Disposable test' and i not in SKIP), key=lambda i: -V[i]['position'])
allowed = {ix[i] for i in board}; runs = load(f'{LAB}/runs.json'); saved = [f['video_id'] for f in load(f'{LOCAL}/backup-20261228/tb_favorites.json')]
QUERIES = ['flecha roja', 'fondo amarillo', 'antes y después', 'ilustración', 'dinero ardiendo', 'código en una pantalla']
pick = list(dict.fromkeys(board[:42] + saved + list(runs['rel'])[:10] + [i for q in QUERIES for i in runs['txt'][q]['hybrid'][:5]])); pick = [i for i in pick if ix.get(i) in allowed]
for i in list(pick):                                        # and what looks like them, so that every step of the trail is good
    if len(pick) >= N: break
    for j in similar(ix[i], allowed, 6):
        if ids[j] not in pick and len(pick) < N: pick.append(ids[j])
chosen = {ix[i] for i in pick}; pick.sort(key=lambda i: -V[i]['position'])
inbox = [i for i in ids if V.get(i, {}).get('status') == 'inbox' and has(i)]
taste = E['siglip2'][sorted(allowed)].mean(0); inbox = sorted(inbox, key=lambda i: -float(E['siglip2'][ix[i]] @ taste))[:INBOX]

# ---------- one record each ----------
records = {}
for line in open(f'{LAB}/haiku-all/board.jsonl'):
    try: r = json.loads(line); records[r['id']] = r.get('ficha')
    except ValueError: pass


def hexa(L, a, b):
    y = (L + 16) / 116; f = lambda t: t ** 3 if t ** 3 > .008856 else (t - 16 / 116) / 7.787
    X, Y, Z = .95047 * f(a / 500 + y), f(y), 1.08883 * f(y - b / 200)
    lin = np.clip([3.2406 * X - 1.5372 * Y - .4986 * Z, -.9689 * X + 1.8758 * Y + .0415 * Z, .0557 * X - .2040 * Y + 1.0570 * Z], 0, 1)
    return ''.join(f'{round(255 * (12.92 * c if c <= .0031308 else 1.055 * c ** (1 / 2.4) - .055)):02x}' for c in lin)
def palette(i):
    p = [q for q in vis[i]['palette'] if q[3] > .025][:6]; t = sum(q[3] for q in p); return [[hexa(*q[:3]), round(q[3] / t, 3)] for q in p]
def record(i):
    f = records.get(i)
    if not f: return None
    s, r = f['seen'], f['read']; best = lambda d, n: [k for k, v in sorted(d.items(), key=lambda x: -x[1]) if v >= 2][:n]
    return {'what': s['dominant']['en'], 'objects': [o['en'] for o in s['objects'][:5]], 'people': [p['en'] for p in s['people']['main']], 'text': [t['literal'] for t in s['text'][:4]],
            'layout': s['layout']['type'], 'background': s['background']['en'], 'marks': s['marks'], 'weight': s['importance'], 'style': best(r['style'], 3), 'mood': best(r['mood'], 2), 'idea': r['en'],
            'find': ' | '.join(f['search']['es'] + f['search']['en'] + [o['es'] for o in s['objects']] + [p['es'] for p in s['people']['main']] + [s['dominant']['es'], s['background']['es'], r['es']])}
def views(d): return re.sub(r'\.0(?=[KMB])', '', str(d.get('views') or ''))
def item(i):
    d = V[i]['data']; p = palette(i)
    return {'id': i, 't': d.get('title', ''), 'c': d.get('channel', ''), 'n': views(d), 's': int(i in saved), 'k': p[0][0], 'p': p, 'g': d.get('tags', [])[:8],
            'w': ' '.join(t[0] for t in vis[i]['text'] if t[1] >= .5), 'r': record(i)}


# ---------- the map of the third direction: neighbours look alike ----------
def plane(sel, cols):
    X = np.concatenate([np.sqrt(w) * (E[k][[ix[i] for i in sel]] / np.linalg.norm(E[k][[ix[i] for i in sel]], axis=1, keepdims=True).clip(1e-6)) for k, w in W.items()], 1)
    P = TSNE(2, metric='cosine', perplexity=18, init='pca', random_state=4).fit_transform(X); P = (P - P.min(0)) / np.ptp(P, 0)
    rows = -(-len(sel) // cols); G = np.array([[c, r] for r in range(rows) for c in range(cols)], float)[:len(sel)]
    cost = ((P[:, None] * [cols - 1, rows - 1] - G[None]) ** 2).sum(2); a, b = linear_sum_assignment(cost); return {sel[i]: G[j].astype(int).tolist() for i, j in zip(a, b)}


def webp(im, width, q):
    im = im.convert('RGB'); h = round(im.height * width / im.width)
    if im.width / im.height < 1.7:                          # old 4:3 copies come with black bands
        h2 = round(im.width * 9 / 16); y = (im.height - h2) // 2; im = im.crop((0, y, im.width, y + h2)); h = round(width * 9 / 16)
    if im.width > width: im = im.resize((width, h), Image.LANCZOS)
    b = io.BytesIO(); im.save(b, 'WEBP', quality=q, method=5); return b.getvalue()
def uri(b): return 'data:image/webp;base64,' + base64.b64encode(b).decode()
def packs(name, pics, each):
    """The page they are published in takes few files, so the pictures travel several to a file."""
    keys = list(pics)
    for n in range(0, len(keys), each): json.dump({i: pics[i] for i in keys[n:n + each]}, open(f'{HERE}/img/{name}-{n // each}.json', 'w'))
    json.dump({i: n // each for n, i in enumerate(keys)}, open(f'{HERE}/img/{name}.json', 'w'))
def picture(i): return Image.open(f"{LOCAL}/asset-backup/images/{V[i]['data']['imageHash']}.jpg")


def main():
    items = [item(i) for i in pick]; at = plane(pick, 15)
    for x in items: x['sim'] = [ids[j] for j in similar(ix[x['id']], chosen, 40, per_channel=3)]; x['xy'] = at[x['id']]
    box = [item(i) for i in inbox]
    for x in box: x['sim'] = [ids[j] for j in similar(ix[x['id']], chosen, 24)]; x['o'] = round(V[x['id']]['data'].get('outlierScore', 0), 1)
    if '--records' not in sys.argv:
        os.makedirs(f'{HERE}/img', exist_ok=True)
        tests = [v for t in ab().values() for v in t['v']]; order = pick[:9] + tests + pick[9:] + inbox
        with ThreadPoolExecutor(6) as ex: packs('small', dict(zip(order, ex.map(lambda i: uri(open(f'{HERE}/img/{i}.webp', 'rb').read() if i in tests else webp(picture(i), 640, 80)), order))), 24)
        order = list(dict.fromkeys(['uXJtfSNdEDM'] + [i for i in pick[:60]] + saved + [j for i in pick[:12] for j in next(x for x in items if x['id'] == i)['sim'][:8]] + inbox[:10] + pick))[:BIG]
        with ThreadPoolExecutor(6) as ex: packs('big', dict(zip(order, ex.map(lambda i: uri(webp(picture(i), 1280, 82)), order))), 5)
    tests = ab(); json.dump({'items': items, 'inbox': box, 'tests': tests, 'small': load(f'{HERE}/img/small.json'), 'big': load(f'{HERE}/img/big.json')}, open(f'{HERE}/data.json', 'w'), ensure_ascii=False, separators=(',', ':'))
    print(len(items), 'board', sum(bool(x['r']) for x in items), 'with a record', len(box), 'inbox', {k: len(v) for k, v in tests.items()}, os.path.getsize(f'{HERE}/data.json') // 1024, 'KB')


def ab():
    """The variants of three videos that the lab caught in a test: YouTube serves them signed, at most 720 wide."""
    out = {}
    for i, found in load(f'{LAB}/ab2.json').items():
        if i not in V: continue
        out[i] = []
        for n in (1, 2, 3):
            name = f'{i}.{n}'; path = f'{HERE}/img/{name}.webp'
            if not os.path.exists(path):
                for u in sorted((u for k, us in found.items() if k.endswith(f'hq720_custom_{n}') for u in us), key=len, reverse=True):
                    try: im = Image.open(io.BytesIO(urlopen(Request(u, headers={'User-Agent': 'Mozilla/5.0'}), timeout=15).read()))
                    except Exception: continue
                    if im.width >= 600: open(path, 'wb').write(webp(im, 640, 80)); break
            if os.path.exists(path): out[i].append(name)
        d = V[i]['data']; out[i] = {'t': d.get('title', ''), 'c': d.get('channel', ''), 'n': views(d), 'v': out[i]}
    return {k: v for k, v in out.items() if len(v['v']) > 1}


if __name__ == '__main__': main()
