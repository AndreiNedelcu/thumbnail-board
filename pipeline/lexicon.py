"""Gives every word of the records its idea, so that móvil, teléfonos, smartphone and phone are the same search.

Haiku is asked once per new word and the answer is kept: the ones of the first board in lexicon.json, later ones in this Mac's store.
Usage: lexicon.py build   asks for whatever word of the board has no idea yet and rewrites lexicon.json
"""
import json, re, sys
from collections import Counter
from concurrent.futures import ThreadPoolExecutor

import fichas
from words import COLOURS, HERE, Lexicon, fold

LINES = {"type": "object", "properties": {"lines": {"type": "array", "items": {"type": "string"}}}, "required": ["lines"], "additionalProperties": False}
IDEA = """You build the index of a picture search used in Spanish and English. Each line has a number and one word, lower case and without accents, taken from descriptions of YouTube thumbnails. The language is in brackets.
Answer one line for each: "number idea". The idea is the plainest English name of what the word means, lower case, singular, base form, one word when possible.
- Words that mean the same thing get exactly the same idea, whatever the language, gender, number or word form: coche, coches, car, automobile -> car. corriendo, runs, running -> run. gafas, glasses, eyeglasses -> glasses. exploding, explosion -> explosion.
- Different things keep different ideas: jacket is not shirt, truck is not car, lion is not cat.
- The idea of a Spanish word is always in English: trofeo -> trophy. Only names stay as they are.
- Names of people, brands, places and products: the name itself, lower case.
- Words that say nothing about what a picture shows (articles, prepositions, auxiliary verbs, "suggesting", "typical", "various"): "number -".
- When one of these ideas already means the same, use it exactly as written: {ideas}"""
MORE = """You extend a picture search used in Spanish and English. Each line has a number and one idea in English.
Answer one line for each: "number words | wider".
words: up to 6 other everyday words or short phrases, Spanish first (Spain and Latin America) then English, that people type to find exactly that thing: synonyms, plural or feminine forms, lower case, without accents, separated by commas. Never a different thing, never something only related.
wider: up to 2 everyday English nouns for the group it always belongs to (dog -> animal; hamburger -> food; bus -> vehicle; sword -> weapon; suit -> clothes). Leave it empty when nobody would search for the group, and for actions, qualities and names."""


def said(record):
    """[(language, text)] of everything a record says with words."""
    s = record["seen"]; both = [s["dominant"], s["background"], record["read"], *s["people"]["main"], *s["objects"]]
    return [(l, x[l]) for x in both for l in ("es", "en")] + [(l, t) for l in ("es", "en") for t in record["search"][l]]


def unknown(records, lex):
    """{(word, language): times} without an idea."""
    out = Counter()
    for r in records:
        for l, text in said(r):
            for w in lex.read(text):
                if w and w not in lex.words and not w.isdigit(): out[w, l] += 1
    return out


def batches(items, n): return [items[k:k + n] for k in range(0, len(items), n)]


def ask(lines, system):
    """{line number: answer}"""
    got = fichas.haiku([{"type": "text", "text": "\n".join(f"{n} {x}" for n, x in enumerate(lines))}], system, LINES, effort="low")
    out = {}
    for l in got["lines"]:
        m = re.match(r"\s*(\d+)[\s.:)]+(.*)", l)
        if m and int(m[1]) < len(lines): out[int(m[1])] = m[2].strip()
    return out


def learn(found, lex, par=6):
    """{(word, language): times} → {word: idea}. A word seen in both languages keeps the idea of the one that uses it most."""
    best = {}
    for (w, l), n in found.items():
        if n > best.get(w, (0,))[0]: best[w] = (n, l)
    todo = sorted(best, key=lambda w: (-best[w][0] > -3, w)); out = {}
    system = IDEA.replace("{ideas}", ", ".join(sorted(lex.known, key=lambda t: (t not in lex.core, t))[:1500]))

    def one(b):
        got = ask([f"{w} [{best[w][1]}]" for w in b], system)
        return {b[n]: "" if a.strip("- ") == "" else fold(a) for n, a in got.items()}
    english = {w for w, l in found if l == "en"} | lex.known
    with ThreadPoolExecutor(par) as pool:
        for got in pool.map(one, batches(todo, 120)): out.update(got); print(len(out), "/", len(todo), flush=True)
        # Now and then a Spanish word comes back as it went (trofeo -> trofeo): asked again, among its own kind it gets translated.
        same = [w for w, a in out.items() if a == w and best[w][1] == "es" and w not in english]
        for got in pool.map(one, batches(same, 40)): out.update({w: a for w, a in got.items() if a})
    return out


def extend(terms, lex, par=6):
    """{idea: ([more words], [wider ideas])}"""
    out = {}
    with ThreadPoolExecutor(par) as pool:
        for b, got in zip(batches(terms, 80), pool.map(lambda b: ask(b, MORE), batches(terms, 80))):
            for n, a in got.items():
                words, _, wide = a.partition("|")
                out[b[n]] = ([fold(w) for w in words.split(",") if fold(w)], [fold(w) for w in wide.split(",") if fold(w)][:2])
            print(len(out), "/", len(terms), flush=True)
    return out


SAME = """You tidy the index of a picture search used in Spanish and English. Each line has a number and two ideas, a / b, that may be the same thing written twice.
Answer one line for each: "number yes" when somebody who searches for one wants exactly the pictures of the other (wood / wooden, stool / stools, car / automobile, swim / swimmer), "number no" when they are different things (cap / hat, arm / hand, book / shelf, left / side, young / child)."""


def doubles(records, lex):
    """Pairs of ideas that look like the same one: always translated into each other, or spelled alike."""
    both, times = Counter(), Counter()
    for r in records:
        s = r["seen"]
        for x in (s["dominant"], s["background"], *s["people"]["main"], *s["objects"]):
            a, b = ({t for t in lex.read(x[l]) if t} for l in ("es", "en"))
            for t in a ^ b: times[t] += 1
            for t in a - b:
                for u in b - a: both[min(t, u), max(t, u)] += 1
    out = {p for p, n in both.items() if n >= 2 and 2 * n / (times[p[0]] + times[p[1]]) >= .35}
    names = sorted(t for t in lex.known if " " not in t and len(t) >= 4)
    for a, b in zip(names, names[1:] + [""]):
        same = next((k for k, (x, y) in enumerate(zip(a, b)) if x != y), min(len(a), len(b)))
        if same >= max(4, .75 * min(len(a), len(b))): out.add((a, b))
    return sorted(p for p in out if not (p[0] in lex.core and p[1] in lex.core))


def merge(pairs, lex, times, par=6):
    """{idea: the one that stays}"""
    to = {}
    def root(t):
        while t in to: t = to[t]
        return t
    with ThreadPoolExecutor(par) as pool:
        for b, got in zip(batches(pairs, 100), pool.map(lambda b: ask([f"{x} / {y}" for x, y in b], SAME), batches(pairs, 100))):
            for n, a in got.items():
                if not a.lower().startswith("yes"): continue
                x, y = map(root, b[n])
                if x == y or x in lex.core and y in lex.core: continue
                keep = max((x, y), key=lambda t: (t in lex.core, times[t])); to[y if keep == x else x] = keep
    return {t: root(t) for t in to}


def build():
    """Asks for what is missing and leaves lexicon.json complete for the board of today."""
    from store import Store
    records = [json.loads(r) for r, in Store().rows("select g.record from images g where g.record is not null and g.hash in (select hash from items)")]
    file = HERE / "lexicon.json"; data = json.load(open(file)) if file.exists() else {"words": {}, "wider": {}}

    def save(): json.dump(data, open(file, "w"), ensure_ascii=False, indent=0, sort_keys=True); return Lexicon()
    lex = Lexicon()
    for _ in range(2):                                                         # the second time, for what an answer left out
        found = unknown(records, lex)
        if found: data["words"].update(learn(found, lex)); lex = save()
    times = Counter(t for r in records for _, text in said(r) for t in lex.read(text) if t)
    pairs = doubles(records, lex); same = merge(pairs, lex, times); print(len(pairs), "pairs,", len(same), "were the same")
    data["words"] = {w: same.get(t, t) for w, t in data["words"].items()}; lex = save()
    times = Counter(t for r in records for _, text in said(r) for t in lex.read(text) if t)
    todo = [t for t, n in times.most_common() if n >= 3 and t not in data["wider"] and t not in lex.core and len(t) > 2]
    more = extend(todo, lex)
    # A synonym that already is an idea of its own: plane, airplane.
    pairs = sorted({tuple(sorted((t, lex.words[w]))) for t, (words, _) in more.items() for w in words if lex.words.get(w, t) not in ("", t)})
    same = merge([p for p in pairs if not (p[0] in lex.core and p[1] in lex.core)], lex, times); print(len(pairs), "synonyms,", len(same), "were the same")
    data["words"] = {w: same.get(t, t) for w, t in data["words"].items()}; lex = save(); one = lambda t: same.get(t, t)
    for t, (words, wide) in more.items():
        for w in words:
            if w not in lex.words: data["words"][w] = one(t)
        data["wider"][one(t)] = sorted(set(data["wider"].get(one(t), [])) | {lex.words.get(w, w) for w in wide} - {"", one(t)} - set(COLOURS))
    # A group is one when several things belong to it.
    size = Counter(w for ws in data["wider"].values() for w in ws)
    data["wider"] = {t: [w for w in ws if size[w] >= 4] for t, ws in data["wider"].items()}
    save(); print(len(data["words"]), "words,", len(set(data["words"].values())), "ideas")


if __name__ == "__main__" and sys.argv[1:] == ["build"]: build()
