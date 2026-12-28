// The search, answered here: the same as /search and /filters of the server, in some milliseconds and without asking anybody.
// It is tb2_read, tb2_answers, tb2_left and tb2_filters of supabase/migrations (202612280002_v2_search.sql, 202612290001_v2_filters.sql, 202612290003_v2_search_page.sql) over the two files
// of pipeline/pack.py. The database goes on answering until they are here: change both together; tests/v2-search-page.test.mjs compares them.
//   const s = openSearch(index, looks); s.board(items); s.tags([[id, [tag, …]], …]);
//   s.search(new URLSearchParams('q=flecha roja&not_tags=hand')) → ids, best first · s.filters(params) → what /filters answers · null: this one is for the server
import { openTones } from '../tones.js';

/** The names of the filters: the same as OFFER and OLD in supabase/functions/board-v2/search.mjs. */
export const OFFER = {
  people: { none: 'Nobody', one: 'One person', several: 'Several', 'large-face': 'Large face' },
  text: { none: 'No text', few: '1–3 words', some: '4–6 words', many: '7+ words' },
  layout: { left: 'Text left', right: 'Text right', top: 'Text on top', middle: 'Text in the middle', bottom: 'Text at the bottom', versus: 'Versus', row: 'In a row', around: 'All around', space: 'Lots of space' },
  style: { photo: 'Photo', montage: 'Montage', illustration: 'Illustration', '3d': '3D', 'hand-drawn': 'Hand drawn', minimal: 'Minimal', collage: 'Collage', interface: 'Interface', cinematic: 'Cinematic', 'black-and-white': 'Black and white' },
  tags: { arrow: 'Arrow', circle: 'Circle', highlight: 'Highlight', 'crossed-out': 'Crossed out', 'torn-paper': 'Torn paper', glow: 'Glow', fire: 'Fire', number: 'Number', question: 'Question', logo: 'Logo', money: 'Money', chart: 'Chart', map: 'Map',
    phone: 'Phone', computer: 'Computer', clock: 'Clock', hand: 'Hand', pointing: 'Pointing', surprised: 'Surprised', smiling: 'Smiling', crowd: 'Crowd', food: 'Food', vehicle: 'Vehicle', animal: 'Animal', building: 'Building' },
};
export const OLD = new Set(Object.entries({
  backdrop: 'blurry dark light',
  callout: 'magnifier',
  camera: 'aerial-shot back-shot close-up full-shot medium-shot overhead-shot unusual',
  channel: 'theseniordev-main theseniordev-podcast',
  element: 'animal book brain building celebrity chart checkbox crowd damage emoji eye fire food glow graphic hand in-background in-foreground in-motion logo map money notification obfuscation pile review screen tweet unusual vehicle',
  formation: 'flat-lay grid line v',
  mood: 'confused curiosity dramatic entertaining exhausted frustrated happy sad serious skeptical surprised',
  style: '3d anatomy busy collage colorful dissolving handdrawn high-contrast illustration match-split minimal monochrome pattern photo photo-composite photoshopped split-screen',
  subject: 'clone count-many count-two holding-object in-background in-motion laying pointing sitting talking trump unusual-pose',
  text: 'answer callout chat cta direct-address forward-referencing identity in-background in-center normative-claim number question quote',
  topic: 'comparison product-showcase secret size social-media space',
}).flatMap(([kind, names]) => names.split(' ').map((name) => `${kind}-${name}`)));
const CHANNELS = 40, MOST = 200;

// ---- Words ----
const PLAIN = Object.fromEntries([...'áàäâãåéèëêíìïîóòöôõúùüûñç'].map((c, n) => [c, 'aaaaaaeeeeiiiiooooouuuunc'[n]]));
export const fold = (t) => t.toLowerCase().replace(/['’]s(?![\p{L}\p{N}_])/gu, '').replace(/['’]/g, '').replace(/[áàäâãåéèëêíìïîóòöôõúùüûñç]/g, (c) => PLAIN[c]).replace(/[^a-z0-9$%€+#]+/g, ' ').trim();
const split = (t) => { const f = fold(t); return f ? f.split(' ') : []; }, pair = (a, b) => (a < b ? `${a}+${b}` : `${b}+${a}`), ordered = (list) => [...new Set(list)].sort();
const starts = (list, before, from = 0) => { let a = from, b = list.length; while (a < b) { const m = (a + b) >> 1; if (list[m] < before) a = m + 1; else b = m; } return a; }; // where it is, or would be, in a list in order

/** tb2_read: what a search asks for, in order, and what it takes away. `known`: a word → { idea, seen, kind }. */
function reader({ known, has, beginning, together, alike, written }) {
  const NO = ['sin', 'without', 'no'], AND = ['y', 'e', 'o', 'and', 'or'], STOP = new Set([...AND, 'ni', 'nor', 'con', 'with', 'sin', 'without', 'no', 'ningun', 'ninguna']);
  return (q) => {
    const w = [], how = [], put = (word, as) => { w.push(word); how.push(as); }; // how each was written: '' alone, part of another, said (in quotes), minus, tone
    for (const m of [...q].slice(0, 200).join('').matchAll(/([-−–]?)["“«]([^"“”«»]+)["”»]|([^\s"“”«»]+)/g)) {
      if (m[2] !== undefined) {
        const part = split(m[2]); if (!part.length) continue;
        if (m[1]) put('', 'minus'); for (const p of part) put(p, 'said');
      } else {
        let t = m[3]; if (/^[-−–](?![0-9.,]+%?$)[^-−–]/.test(t)) { put('', 'minus'); t = t.slice(1); }
        if (/^#([0-9a-f]{3}|[0-9a-f]{6})[,;]?$/i.test(t)) { const hex = t.slice(1).replace(/[,;]+$/, '').toLowerCase(); put(hex.length === 3 ? hex.replace(/./g, '$&$&') : hex, 'tone'); }
        else { const part = split(t); for (const p of part) put(p, part.length > 1 ? 'part' : ''); }
        if (/[,;]$/.test(t)) put('y', '');
      }
    }
    const n = w.length, out = [], plain = (i) => i < n && (how[i] === '' || how[i] === 'part');
    const spoken = n >= 2 && n <= 6 && NO.some((x) => w.includes(x)) && !how.some((x) => x === 'minus' || x === 'tone' || x === 'said') && written([...new Set(w)]); // a picture has it all written on it
    let i = 0, off = false, gone = [], noun = 0, before = false, linked = false, goneWord = null, apart = null, lastNo = null;
    const and = (unit) => { if (apart !== null) unit.apart = apart; return unit; };
    while (i <= n && out.length < 12) {
      const one = w[i]; let k = 1, found = null, phrase = null;
      if (plain(i)) for (k = Math.min(4, n - i); ; k--) {
        if (how.slice(i, i + k).every((x) => x === '' || x === 'part')) {
          phrase = w.slice(i, i + k).join(' '); found = known(phrase);
          if (found && k > 1 && how[i] === '' && NO.includes(one) && known(w.slice(i + 1, i + k).join(' '))?.kind) found = null; // "sin camisa" is a word of its own; "sin cara" is without a face
        }
        if (found || k === 1) break;
      }
      const idea = found ? found.idea : null, quality = found?.kind === 'quality';

      if (off && noun) { // does this one go on with what is being taken away?
        if (i < n && k === 1 && how[i] === '' && (one === 'de' || one === 'del' || one === 'of')) { linked = true; i++; continue; }
        if (i < n && found && idea === '' && !AND.includes(one) && one !== 'con' && one !== 'with') { i += k; continue; }
        const goes = plain(i) && !STOP.has(one) && (linked || (found && ((noun > 0 && quality && (phrase !== idea || i + k >= n)) || (noun < 0 && before && !quality) || (noun > 0 && !found.kind && together(gone[noun - 1], idea)))));
        if (!goes) {
          if (gone.length === 1 && (gone[0] === 'text' || gone[0] === 'person')) out.push({ ideas: [`none+${gone[0]}`], apart: true, must: true });
          else if (gone.length === 1) {
            const last = out.at(-1)?.ideas?.[0]; if (noun < 0 && last !== undefined) out.push({ not: [pair(last, gone[0])] }); // "car -red": the red cars too
            out.push({ not: gone }); if (goneWord !== null) out.push({ not: [`"${goneWord}`] });
          } else {
            const at = Math.abs(noun) - 1, thing = gone[at];
            out.push({ not: ordered(gone.flatMap((g, o) => (o === at ? [] : together(thing, g) ? [pair(thing, g)] : [thing, g]))) });
          }
          gone = []; noun = 0; linked = false; apart = true; off = i < n && how[i] === '' && ['ni', 'nor', 'o', 'or'].includes(one); if (off) i++;
          continue;
        }
      }
      if (i >= n) break;

      if (how[i] === 'minus') off = true;
      else if (how[i] === 'tone') { out.push(off ? { not_tone: one } : and({ tone: one })); off = false; apart = null; }
      else if (how[i] === 'said') {
        if (off) { k = 0; while (how[i + k] === 'said') k++; out.push({ not: ordered(w.slice(i, i + k).map((t) => `"${t}`)) }); off = false; apart = true; } else out.push({ ideas: [], word: one });
      } else if (k === 1 && how[i] === '' && ['sin', 'without', 'no', 'ningun', 'ninguna', 'ni', 'nor'].includes(one)) {
        if (spoken) out.push({ ideas: [], word: one }); else { off = true; lastNo = one; }
      } else if (k === 1 && AND.includes(one)) apart = out.length > 0;
      else if (!(found && idea === '')) {
        let near = found ? [idea] : null;
        if (!found && one.length >= 3 && !has(one) && !has(`"${one}`)) {
          if (!off) near = beginning(one);
          if (!near && one.length >= 5 && !has(`@${one}`, true)) near = alike(one);
        }
        if (off) {
          gone.push(near?.[0] ?? one); goneWord = k === 1 && !found?.seen ? one : null;
          if (noun <= 0 && !quality) noun = gone.length; else if (noun === 0) { noun = -1; before = found !== null && phrase === idea; }
          linked = false;
        } else { const unit = { ideas: near || [one] }; if (k === 1 && !found?.seen) unit.word = one; out.push(and(unit)); apart = null; }
      }
      i += k;
    }
    return !out.length && lastNo !== null ? [{ ideas: [], word: lastNo }] : out; // "no" and nothing else is the word
  };
}

// ---- Numbers ----
const half = (x) => { const f = Math.fround(x), a = Math.abs(f); if (!a) return 0; const step = 2 ** Math.max(Math.floor(Math.log2(a)) - 10, -24), r = f / step, d = Math.floor(r), rest = r - d; return (rest > 0.5 || (rest === 0.5 && d % 2) ? d + 1 : d) * step; }; // half precision, as pgvector keeps an average
function open(file) {
  const bytes = new Uint8Array(file), first = new DataView(bytes.buffer, bytes.byteOffset).getUint32(0, true), text = new TextDecoder(), head = JSON.parse(text.decode(bytes.subarray(4, 4 + first))), part = {};
  let at = 4 + first; for (const [name, size] of Object.entries(head.parts)) { part[name] = bytes.subarray(at, at + size); at += size; }
  return { ...head, bytes: part, lines: (name) => (part[name].length ? text.decode(part[name]).split('\n') : []), whole(name) { const b = part[name], n = b.length / 2, out = new Uint16Array(n); for (let i = 0; i < n; i++) out[i] = b[i] | (b[n + i] << 8); return out; } };
}
const signed = (u) => { const out = new Int16Array(u.length); for (let i = 0; i < u.length; i++) out[i] = u[i] & 1 ? -(u[i] + 1) / 2 : u[i] / 2; return out; };

/** The same as `asked` of the server. */
function asked(params) {
  const all = (name) => [...new Set(params.getAll(name).filter(Boolean))].slice(0, 20), kinds = [...Object.keys(OFFER), 'channels'], colours = (name, sign) => all(name).slice(0, 5).map((c) => sign + c.replace(/^#/, '').toLowerCase());
  const each = (before) => Object.fromEntries(kinds.map((kind) => [kind, all(before + kind)]).filter(([, picks]) => picks.length)), stars = params.get('stars');
  return { q: (params.get('q') || '').trim().slice(0, 200), like: params.get('like'), colours: [...colours('colour', ''), ...colours('not_colour', '-')], stars: stars ? Number(stars) : null, picks: each(''), nots: each('not_'), all: all('all') };
}

export function openSearch(index, looks) {
  const x = open(index), y = open(looks), ids = x.lines('ids'), N = ids.length, at = new Map(ids.map((id, n) => [id, n]));

  // What each picture answers to: for each key, the pictures and how well.
  const keys = x.lines('keys'), counts = x.whole('counts'), items = x.whole('items'), of = x.bytes.levels, weights = Float32Array.from(x.weights), from = new Uint32Array(keys.length + 1);
  for (let k = 0, i = 0; k < keys.length; k++) { let n = 0; for (const end = i + counts[k]; i < end; i++) items[i] = n += items[i]; from[k + 1] = i; }
  const find = (key) => { const k = starts(keys, key); return keys[k] === key ? k : -1; };
  const each = (key, run) => { const k = typeof key === 'number' ? key : find(key); if (k >= 0) for (let i = from[k]; i < from[k + 1]; i++) run(items[i], weights[of[i]]); };

  // The words, and how each idea looks. The looks of the pictures are kept one direction after another, as they come.
  const lines = x.lines('words'), look = x.whole('idea'), place = x.whole('picture'), D = x.steps.pictures.length, turn = x.steps.pictures.map((s) => 2 ** s), size = x.steps.ideas.map((s) => 2 ** s);
  const known = (word) => { const line = lines[starts(lines, `${word}\t`)]; if (!line?.startsWith(`${word}\t`)) return null; const [, idea, how] = line.split('\t'); return { idea, seen: how[0] === 's', kind: how.at(-1) === 't' ? 'thing' : how.at(-1) === 'q' ? 'quality' : null }; };
  const seen = [[signed(y.whole('pictures')), y.pictures], [signed(x.whole('pictures')), x.more[0]]], ideas = [[y.whole('ideas'), y.ideas], [x.whole('ideas'), x.more[1]]];
  const looksLike = (idea) => { const k = find(idea); let n = k < 0 ? 0 : look[k]; if (!n--) return null; const [all, many] = n < y.ideas ? ideas[0] : (n -= y.ideas, ideas[1]); return Float64Array.from(size, (s, d) => { const u = all[d * many + n]; return (u & 1 ? -(u + 1) / 2 : u / 2) * s; }); };
  /** How much each picture looks like that, in deviations from the rest. */
  function deviations(target) {
    const [a, b] = seen.map(([all, many]) => { const s = new Float64Array(many); for (let d = 0; d < D; d++) { const t = target[d] * turn[d]; if (t) for (let n = 0, i = d * many; n < many; n++, i++) s[n] += t * all[i]; } return s; });
    const s = Float64Array.from(place, (n) => (n < a.length ? a[n] : b[n - a.length])), mean = s.reduce((t, v) => t + v, 0) / N, wide = Math.sqrt(s.reduce((t, v) => t + (v - mean) ** 2, 0) / N); return wide ? s.map((v) => (v - mean) / wide) : null;
  }

  const read = reader({
    known, has: (key, begins) => { const k = starts(keys, key); return begins ? !!keys[k]?.startsWith(key) : keys[k] === key; }, together: (a, b) => find(pair(a, b)) >= 0,
    written(words) { const n = new Uint8Array(N); for (const t of words) each(`"${t}`, (i, w) => { if (w > 0.5) n[i]++; }); return n.includes(words.length); },
    beginning(one) { // the ideas of the shortest words that begin like this
      const some = []; for (let k = starts(lines, one); lines[k]?.startsWith(one); k++) { const [word, idea] = lines[k].split('\t'); if (idea && !word.includes(' ')) some.push([word, idea]); }
      return some.length ? [...new Set(some.sort((a, b) => a[0].length - b[0].length || (a[0] < b[0] ? -1 : 1)).slice(0, 6).map(([, idea]) => idea))].sort() : null;
    },
    alike(one) { // the known word it looks most like
      const n = one.length; let best = null, most = 1.35;
      for (let k = starts(lines, one[0]); lines[k]?.startsWith(one[0]); k++) {
        const end = lines[k].indexOf('\t'); if (Math.abs(end - n) > 1 || lines[k][end + 1] === '\t') continue; const word = lines[k].slice(0, end); let two = 0, single = 0;
        for (let g = 0; g < n; g++) { if (g < n - 1 && word.includes(one.slice(g, g + 2))) two++; if (word.slice(Math.max(g - 1, 0), g + 2).includes(one[g])) single++; }
        const s = two / (n - 1) + single / n - Math.abs(end - n) * 0.1; if (s > most || (s === most && !best)) { best = lines[k].split('\t')[1]; most = s; }
      }
      return best && [best];
    },
  });

  // ---- The board of the page: its order, its channels and stars, and the tags put by hand ----
  let board = [], seat = new Map(), spot = new Int32Array(N).fill(-1), tags = null, tagged = null, memo = new Map();
  const colours = x.lines('tones'), tones = openTones(ids.map((id, n) => [id, colours[n]]));

  /** tb2_answers: [places on the board], best first. */
  function answers(q, picked) {
    const said = [...read(q), ...picked.map((c) => (c[0] === '-' ? { not_tone: c.slice(1) } : { tone: c, apart: true }))]; if (!said.length) return [];
    const units = said.filter((u) => !u.not && !u.not_tone), n = units.length, only = n > 0 && units.every((u) => u.tone), least = only ? 0.5 : Math.fround(0.62);
    // What it should look like: each thing, and twice each two that go together, when the Mac knows how that looks.
    const wanted = units.flatMap((u) => (u.must ? [] : u.ideas || [])); for (let k = 0; k + 1 < n; k++) if (!('apart' in units[k + 1])) for (const s of units[k].ideas || []) for (const t of units[k + 1].ideas || []) wanted.push(pair(s, t), pair(s, t));
    const shapes = wanted.map(looksLike).filter(Boolean), z = shapes.length ? deviations(shapes[0].map((_, d) => half(shapes.reduce((t, v) => t + v[d], 0) / shapes.length))) : null;

    // Each thing asked for, in each picture. 0: it is not there.
    let part = 0; const parts = units.map((u) => ('apart' in u ? ++part : part)), some = new Uint8Array(N), gone = new Uint8Array(N);
    const single = units.map((u) => { const s = new Float64Array(N), add = (i, w) => { some[i] = 1; if (w > s[i]) s[i] = w; }; if (u.tone) tones.much(u.tone).forEach((m, i) => { if (m > 0.0065) add(i, Math.min(1, m / 0.8) ** 0.25); }); else for (const key of new Set([...u.ideas, ...(u.word === undefined ? [] : [`"${u.word}`])])) each(key, add); return s; });
    // What an "and" sets apart does not go together, unless it is one thing alone: a red and yellow background.
    const joined = [], alone = (p) => parts.filter((o) => o === p).length === 1;
    for (let a = 0; a < n; a++) for (let b = a + 1; b < n && b <= a + 2; b++) {
      const one = parts[a] === parts[b]; if (!one && !(parts[b] === parts[a] + 1 && alone(parts[b]))) continue;
      let w = null; for (const s of units[a].ideas || []) for (const t of units[b].ideas || []) if (s !== t) each(pair(s, t), (i, v) => { w ||= new Float64Array(N); some[i] = 1; if (v > w[i]) w[i] = v; });
      if (w) joined.push({ a, b, one, w });
    }
    // What is taken away: it has the thing (a mention in the title is not having it), or it lacks what must be there.
    let away = false; const drop = (i) => { gone[i] = 1; away = true; };
    for (const u of said) {
      if (u.not) { const has = new Uint8Array(N); for (const key of u.not) each(key, (i, w) => { if (w > (key[0] === '"' ? 0.5 : 0.29) && ++has[i] === u.not.length) drop(i); }); }
      if (u.not_tone) tones.much(u.not_tone, true).forEach((m, i) => { if (m > 0.04) drop(i); });
    }
    units.forEach((u, k) => { if (u.must) for (let i = 0; i < N; i++) if (!single[k][i]) drop(i); });

    // Every thing has to be there. Two that somebody has already seen together count as one thing more to find: apart, they answer by half.
    const w = new Float64Array(N), channel = new Uint8Array(N), extra = joined.filter((j) => j.one && j.b === j.a + 1), low = Math.fround(0.3); let clear = false;
    if (!n && away) for (let i = 0; i < N; i++) { if (!gone[i]) { w[i] = 1; clear = true; } }
    if (n) for (let i = 0; i < N; i++) if (some[i] && !gone[i]) {
      let sum = 0; for (let u = 0; u < n; u++) { let v = single[u][i]; for (const j of joined) if ((j.a === u || j.b === u) && j.w[i] > v) v = j.w[i]; sum += Math.log(Math.max(v, 0.03)); }
      for (const j of extra) sum += Math.log(Math.max(j.w[i] || low, 0.03)); w[i] = Math.exp(sum / (n + extra.length)); if (w[i] >= 0.3) clear = true;
    }
    // The name of a channel, or how it starts when nothing else answers, gives all of its thumbnails.
    const name = `@${fold(q)}`, give = (i, v) => { channel[i] = 1; if (v > w[i]) w[i] = v; }; each(name, give);
    if (name.length > 3 && !clear) for (let k = starts(keys, name); keys[k]?.startsWith(name); k++) each(k, give);

    const score = new Float64Array(N); let best = -1, list = [];
    for (let i = 0; i < N; i++) if (spot[i] >= 0 && (channel[i] || !gone[i])) { score[i] = w[i] + 0.3 * Math.min(1, Math.max(0, ((z ? z[i] : 0) - 0.5) / 4)); best = Math.max(best, score[i]); list.push(i); }
    list = list.filter((i) => (w[i] >= 0.3 || (z && z[i] >= 3.5)) && score[i] >= least * best).sort((a, b) => score[b] - score[a] || spot[a] - spot[b]);
    if (only) list = list.filter((i, p) => p < 24 || score[i] >= 0.523); // a tone alone: every picture with some 6% of it, and when they are few the 24 nearest
    return list.map((i) => spot[i]);
  }

  // ---- Filters ----
  const raw = () => { if (!tagged) { tagged = new Map(); for (const [id, list] of tags || []) for (const t of new Set(list)) tagged.has(t) ? tagged.get(t).push(id) : tagged.set(t, [id]); } return tagged; }; // tag → who has it
  const FIXED = Object.entries(OFFER).flatMap(([kind, picks]) => Object.keys(picks).map((k) => [kind, k]));
  const having = (kind, pick) => { const has = new Uint8Array(board.length); each(`=${kind}:${pick}`, (i) => { if (spot[i] >= 0) has[spot[i]] = 1; }); if (kind === 'tags') for (const id of raw().get(pick) || []) if (seat.has(id)) has[seat.get(id)] = 1; if (kind === 'channels') board.forEach((b, p) => { if (b.c === pick) has[p] = 1; }); return has; };
  /** tb2_left: everything that answers without its filters, with how many of them each one misses and which. */
  function left(p) {
    const base = p.q || p.colours.length ? answers(p.q, p.colours) : board.map((_, n) => n), misses = new Uint8Array(board.length), missing = new Array(board.length).fill(null), miss = (n, what) => { misses[n]++; missing[n] ??= what; };
    for (const [kind, picks] of Object.entries(p.picks)) { const has = picks.map((k) => having(kind, k)), every = p.all.includes(kind); for (const n of base) if (every ? has.some((h) => !h[n]) : !has.some((h) => h[n])) miss(n, every ? `${kind} all` : kind); }
    for (const [kind, picks] of Object.entries(p.nots)) for (const k of picks) { const has = having(kind, k); for (const n of base) if (has[n]) miss(n, `-${kind}:${k}`); }
    if (p.stars !== null) for (const n of base) { const r = board[n].r || 0; if (p.stars === 0 ? r : r < p.stars) miss(n, 'stars'); }
    return { base, misses, missing };
  }
  const ready = (p) => !p.like && (tags || !(p.picks.tags || p.nots.tags));
  const once = (kind, p, work) => { // the page asks for the same one several times while it draws
    const key = kind + JSON.stringify(p); if (!memo.has(key)) { if (memo.size > 60) memo.clear(); memo.set(key, work()); } return memo.get(key); };

  return {
    read, looks: x.looks,
    /** The board as the page has it: [{ id, c, r }], newest first. */
    board(all) { board = all; seat = new Map(all.map((b, n) => [b.id, n])); spot = Int32Array.from(ids, (id) => seat.get(id) ?? -1); memo.clear(); },
    /** The tags put by hand, of every thumbnail that has any. */
    tags(all) { tags = all && new Map(all); tagged = null; memo.clear(); },
    tag(id, list) { tags?.set(id, list); tagged = null; memo.clear(); },
    changed() { memo.clear(); }, // stars
    search(params) {
      const p = asked(params); if (!ready(p)) return null;
      return once('find', p, () => { const picked = p.colours.length || p.stars !== null || Object.keys(p.picks).length || Object.keys(p.nots).length; if (!picked) return (p.q ? answers(p.q, []) : []).slice(0, MOST).map((n) => board[n].id); const { base, misses } = left(p); return base.filter((n) => !misses[n]).map((n) => board[n].id); });
    },
    filters(params) {
      const p = asked(params); if (p.like || !tags) return null;
      return once('filters', p, () => {
        const { base, misses, missing } = left(p), near = base.filter((n) => misses[n] < 2), counts = (n, kind, k) => missing[n] === null || missing[n] === kind || missing[n] === `-${kind}:${k}`;
        const picks = Object.fromEntries(Object.keys(OFFER).map((kind) => [kind, {}])), add = (kind, k, has) => { let m = 0; for (const n of near) if (has[n] && counts(n, kind, k)) m++; if (m) picks[kind][k] = m; };
        for (const [kind, k] of FIXED) add(kind, k, having(kind, k)); for (const k of raw().keys()) if (!(k in OFFER.tags)) add('tags', k, having('tags', k));
        const by = new Map(), stars = [0, 0, 0, 0, 0, 0]; for (const n of near) { const { c, r } = board[n]; if (c && counts(n, 'channels', c)) by.set(c, (by.get(c) || 0) + 1); if (missing[n] === null || missing[n] === 'stars') stars[r || 0]++; }
        const lower = (a, b) => (a.toLowerCase() < b.toLowerCase() ? -1 : 1), channels = new Map([...by].sort((a, b) => b[1] - a[1] || lower(a[0], b[0])));
        const touched = (kind) => [...(p.picks[kind] || []), ...(p.nots[kind] || [])], all = { ...Object.fromEntries(touched('tags').map((k) => [k, 0])), ...picks.tags }, words = (kind) => Object.entries(OFFER[kind]).map(([k, w]) => ({ k, w, n: picks[kind][k] || 0 }));
        const own = Object.keys(all).filter((k) => !(k in OFFER.tags) && (!OLD.has(k) || touched('tags').includes(k))).sort((a, b) => OLD.has(a) - OLD.has(b) || all[b] - all[a] || (a < b ? -1 : 1));
        return {
          tags: [...own.map((k) => ({ k, w: (OLD.has(k) ? k.replace(/^[a-z]+-/, '') : k).replace(/-/g, ' ').replace(/^./, (c) => c.toUpperCase()), n: all[k] })), ...words('tags').filter(({ k }) => k in all)],
          people: words('people'), text: words('text'), layout: words('layout'), style: words('style'), channels: [...new Set([...[...channels.keys()].slice(0, CHANNELS), ...touched('channels')])].map((k) => ({ k, w: k, n: channels.get(k) || 0 })),
          stars: [5, 4, 3, 2, 1, 0].filter((k) => stars[k] || p.stars === k).map((k) => ({ k, n: k ? stars.slice(k).reduce((a, b) => a + b, 0) : stars[0] })),
        };
      });
    },
  };
}
