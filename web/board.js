// The board in memory: what there is, what is saved, what is like what. The page draws; nothing here touches the document.
import { get, read, mine, local } from './api.js';
import { params } from './steps.js';
import { openTones } from './tones.js';

// The search answers here, in some milliseconds, as soon as its files have come (web/search/quick.js): after the first thumbnails, and with nothing of it before them.
let finder = null, bringing = null, tried = null, arrived, lent; const soon = new Promise((done) => { arrived = done; }), loan = new Promise((done) => { lent = done; });
function bring() {
  bringing ||= import('./search/quick.js').then((m) => { m.tell({ arrived() { finder = m; arrived(); }, waiting: () => !whole, lend }); return m; });
  tried = bringing.then((m) => { m.board(items); return m.refresh(); }).catch(() => { if (!finder) bringing = null; });
}
/** The list as the Mac left it, behind the first ones: on the first visit, the one of the server takes some seconds and a search needs all of them. */
function lend(list) { if (whole) return; const here = new Set(items.map((x) => x.id)); take([...items, ...list.filter((x) => !here.has(x.id))]); whole = true; keep(); lent(); }

const CACHE = 'tb2-board', WORDS = 'tb2-suggest', OFFERS = 'tb2-offers', ASKED = 'tb2-asked';
let items = [], by = new Map(), tests = new Map(), version = null;
export let edition = 0; // one more each time the list is another
export let whole = false; // false while the first ones are here and the rest is coming
const gone = new Set(); // deleted a moment ago: a list that was already on its way does not bring them back
const chosen = new Map(); // `id field` → { id, field, value, until } the same, for what he saved and the stars he gave

export const all = () => items;
export const get1 = (id) => by.get(id);
export const test = (id) => tests.get(id); // { letter, all } when its video has several thumbnails here
export const isSaved = (id) => !!by.get(id)?.s;
export const stars = (id) => by.get(id)?.r || 0;
const set = (x, field, value) => { if (value) x[field] = value; else delete x[field]; };

function take(list) {
  edition++; items = list.filter((x) => !gone.has(x.id)); by = new Map(items.map((x) => [x.id, x])); for (const { id, field, value } of chosen.values()) if (by.has(id)) set(by.get(id), field, value); tests = new Map();
  const videos = Map.groupBy ? Map.groupBy(items, (x) => x.v || x.id) : items.reduce((m, x) => m.set(x.v || x.id, [...(m.get(x.v || x.id) || []), x]), new Map());
  for (const group of videos.values()) {
    if (group.length < 2) continue;
    const ids = group.sort((a, b) => !!a.v - !!b.v).map((x) => x.id);
    ids.forEach((id, n) => tests.set(id, { letter: String.fromCharCode(65 + n), all: ids }));
  }
  finder ? finder.board(items) : bringing?.then((m) => m.board(items), () => {});
}

/** The copy of the last visit, to paint without waiting for anybody. */
export function remembered() {
  const kept = local.get(CACHE);
  if (!Array.isArray(kept?.items)) return false;
  version = kept.version; take(kept.items); return whole = true;
}
let writing;
function keep(same) { // he changed something here: the copy follows, and stops being the one of the server
  if (!same) version = null;
  clearTimeout(writing); writing = setTimeout(() => local.set(CACHE, { version, items }), 200);
}

let coming = null;
/** Asks for the board. `early` hears that the first ones are here, when the rest is still coming. True when something changed. */
export function load(early) { bring(); return coming ||= ask(early).finally(() => { coming = null; }); }
/** For what needs all of them: a search, a shuffle, the saved ones. */
export const complete = () => (whole ? Promise.resolve() : Promise.race([load(), loan]));
async function ask(early) {
  const { top, board: sent } = globalThis.TB2 || {}, since = sent ? 0 : performance.now(); if (sent) globalThis.TB2.top = globalThis.TB2.board = null; // the ones index.html asked for
  if (early) top?.then((r) => (r?.ok ? r.json() : null)).then((first) => { if (first?.items.length && !whole) { take(first.items); early(); } }).catch(() => {}); // without them, the whole list
  const first = await sent, response = first?.ok ? first : await get('/board'), tag = response.headers.get('ETag');
  if (tag && tag === version) { response.body?.cancel(); return false; }
  const { items: list } = await response.json();
  for (const [key, his] of chosen) if (his.until < since) chosen.delete(key); // this list already knows
  take(list); version = tag; whole = true; keep(true); return true;
}

// ---- What the server knows of each one, asked once ----
const asked = new Map();
function once(path) {
  if (!asked.has(path)) {
    const answer = read(path); asked.set(path, answer);
    answer.then((value) => { answer.value = value; }, () => asked.delete(path));
    if (asked.size > 400) asked.delete(asked.keys().next().value);
  }
  return asked.get(path);
}
const path = { similar: (id) => `/similar?id=${id}`, item: (id) => `/item?id=${id}` };
export const item = (id) => once(path.item(id));
export const similar = (id) => once(path.similar(id));
const here = (value) => Object.assign(Promise.resolve(value), { value }), waited = new Map();
/** /search or /filters: from here when it can be. While the files are on their way, whoever says it first, this page or the server. */
function find(kind, p) {
  const to = `/${kind}?${p}`; if (waited.has(to)) return waited.get(to); // the ones who wait for it find the same promise
  const mine = finder?.answer(kind, p); if (mine) return here(mine);
  const theirs = once(to); if (finder || 'value' in theirs) return theirs;
  bringing?.then((m) => m.hurry(), () => {});
  const first = Promise.any([theirs, Promise.race([soon, tried]).then(() => finder?.answer(kind, p) ?? theirs)]).catch((error) => { throw error.errors[0]; });
  waited.set(to, first); first.then((value) => { first.value = value; }, () => {}).finally(() => setTimeout(() => waited.delete(to))); return first;
}
export const search = (q, like) => find('search', new URLSearchParams(like ? { q, like } : { q }));
let tones = null; // the colours of the whole board, if he goes for one before the search is here: the wall follows his finger without asking for each step
export const colours = () => (tones || finder ? Promise.resolve() : Promise.race([soon, once('/palettes').then(({ items: all }) => { if (all.length) tones = openTones(all); })]));
export const quick = () => !!(finder || tones);
/** With filters. The stars are here already (web/app.js looks at them). Null when there is nothing to ask. `live`: he is still choosing the colour. */
export function pick(q, f, live) {
  const ask = params({ ...f, stars: 0 }), rest = params({ ...f, stars: 0, colour: '' }); if (q) { ask.set('q', q); rest.set('q', q); } if (!String(ask)) return null;
  if (!finder && f.colour && tones && (!q || live)) { const among = String(rest) && once(`/search?${rest}`); if (!among) return here({ ids: tones([f.colour]) }); if (among.value) return here({ ids: tones([f.colour], new Set(among.value.ids)) }); }
  return find('search', ask);
}
/** What can be picked, and how many of what is left have it. */
export function offers(q, f) { const p = params(f || {}); if (q) p.set('q', q); const all = find('filters', p); if (!String(p)) all.then((value) => local.set(OFFERS, value), () => {}); return all; }
export const offered = () => local.get(OFFERS); // the whole list, from the last time: a panel opens with it and the counts follow
export const known = (promise) => promise.value; // the answer when it is already here
export function ahead(id) { similar(id).catch(() => {}); item(id).catch(() => {}); } // he is about to open it

/** Words worth offering, each with a picture. From the last visit first. */
export async function suggest(changed) {
  const kept = local.get(WORDS); if (kept) changed(kept);
  try { const { words } = await read('/suggest'); if (JSON.stringify(words) !== JSON.stringify(kept)) { local.set(WORDS, words); changed(words); } } catch { /* the box opens without them */ }
}
export const recent = () => local.get(ASKED) || [];
export function remember(q) { const w = q.trim(); if (w) local.set(ASKED, [w, ...recent().filter((r) => r.toLowerCase() !== w.toLowerCase())].slice(0, 6)); }

// ---- What he does with one ----
const saving = new Map(), sure = new Map(); // what is on its way, and what the server had before
/** At once here; the server hears it in order, one call at a time for each thumbnail and thing. */
function put(id, field, value, path, body) {
  const x = by.get(id), key = `${id} ${field}`; if (!x) return Promise.resolve(); if (!sure.has(key)) sure.set(key, x[field]);
  const his = { id, field, value, until: Infinity }; chosen.set(key, his); set(x, field, value); keep(); finder?.rated();
  const next = (saving.get(key) || Promise.resolve()).catch(() => {}).then(() => mine(path, body)), last = () => saving.get(key) === next;
  saving.set(key, next); next.then(() => { his.until = performance.now(); sure.set(key, value); if (last()) sure.delete(key); }, () => { if (chosen.get(key) === his) chosen.delete(key); });
  return next.catch((error) => { if (last()) { const now = by.get(id); if (now) set(now, field, sure.get(key)); sure.delete(key); keep(); } throw error; });
}
export const save = (id, saved) => put(id, 's', saved ? 1 : 0, '/save', { id, saved });
export const rate = (id, n) => put(id, 'r', n, '/rate', { id, stars: n }).finally(() => { finder?.rated(); for (const k of asked.keys()) if (k.startsWith('/filters')) asked.delete(k); }); // the counts are others
export async function tag(id, tags) {
  const known = (await item(id)), before = known.tags; known.tags = tags; finder?.tag(id, tags);
  try { await mine('/tags', { id, tags }); } catch (error) { known.tags = before; finder?.tag(id, before); throw error; }
}
/** Takes it off the board here and gives back how to put it where it was. */
export function takeOut(id) {
  const at = items.findIndex((x) => x.id === id), x = items[at]; if (!x) return () => {};
  gone.add(id); take(items); keep();
  return () => { gone.delete(id); const list = [...items]; list.splice(at, 0, x); take(list); keep(); };
}

/** The server has taken it off too: if he saves it again some day, it comes back. */
export const taken = (id) => { gone.delete(id); asked.delete('bin'); };

// ---- What he deleted, for the day he misses one: he finds it by writing “deleted” or “borradas” ----
let bin = new Map();
export const isBin = (q) => /^(deleted|borrad[ao]s?|eliminad[ao]s?)$/i.test(q.trim());
export const binned = (id) => bin.get(id);
export function deleted() {
  if (!asked.has('bin')) {
    const answer = mine('/deleted').then(({ items: l }) => { bin = new Map(l.map((x) => [x.id, x])); return { ids: l.map((x) => x.id) }; });
    asked.set('bin', answer); answer.then((value) => { answer.value = value; }, () => asked.delete('bin'));
  }
  return asked.get('bin');
}
export async function restore(id) { const { missing } = await mine('/restore', { ids: [id] }); if (missing?.includes(id)) throw new Error('Its picture is gone'); bin.delete(id); gone.delete(id); }

/** Everything in an order that depends only on the seed: Back finds the same one. */
export function shuffled(seed) {
  let a = seed >>> 0; const next = () => { a = (a + 0x6d2b79f5) >>> 0; let t = Math.imul(a ^ (a >>> 15), a | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
  const ids = items.map((x) => x.id).sort(); // the same start whatever came in since
  for (let i = ids.length - 1; i > 0; i--) { const j = Math.floor(next() * (i + 1)); [ids[i], ids[j]] = [ids[j], ids[i]]; }
  return ids;
}
