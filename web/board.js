// The board in memory: what there is, what is saved, what is like what. The page draws; nothing here touches the document.
import { PICTURES, get, read, mine, local } from './api.js';
import { params } from './steps.js';
import { openTones } from './tones.js';

const FILES = PICTURES.replace(/thumbnails$/, 'search'), CACHE = 'tb2-board', HIS = 'tb2-his', WORDS = 'tb2-suggest', OFFERS = 'tb2-offers', ASKED = 'tb2-asked';
let list = { version: null, at: 0, items: [] }, given = null; // the list as it came, and the stars, that come apart: [[id, n], …]
let items = [], by = new Map(), tests = new Map(); // the same with what he has done since
export let edition = 0; // one more each time the list is another
export let whole = false; // false while the first ones are here and the rest is coming

export const all = () => items;
export const get1 = (id) => by.get(id);
export const test = (id) => tests.get(id); // { letter, all } when its video has several thumbnails here
export const isSaved = (id) => !!by.get(id)?.s;
export const stars = (id) => by.get(id)?.r || 0;
const set = (x, field, value) => { if (value) x[field] = value; else delete x[field]; };

// ---- What he does, until the list that comes knows it ----
// `id field` → { id, field, value, at, done }: s, saved; r, stars; gone, deleted; new, kept in the inbox. `done`: when the server had it. It stays in this
// browser too: a list written before does not undo it, nor in the next visit.
const his = new Map(), LOST = 120000; // ms: the page was closed before knowing, and by then it got there or it did not
function change(id, field, value) { const c = { id, field, value, at: Date.now() }; his.set(`${id} ${field}`, c); note(); return c; }
function done(c) { if (c) { c.done = Date.now(); note(); } }
const note = () => local.set(HIS, [...his.values()]);
/** Everything that got there before that moment is in the list and the stars that have come: from here on, what they say. */
function settle(since) { let n = 0; for (const [key, c] of his) if (c.done <= since) { his.delete(key); sure.delete(key); n++; } if (n) note(); }

/** Puts the list and what he has done together. True when something is seen that was not. */
function compose() {
  const rated = given && new Map(given), here = new Set(list.items.map((x) => x.id)), kept = [...his.values()].filter((c) => c.field === 'new' && !here.has(c.id)).map((c) => c.value);
  const next = [...kept, ...list.items].filter((x) => !his.has(`${x.id} gone`)).map((x) => ({ ...x, ...(rated?.has(x.id) && { r: rated.get(x.id) }) })), at = new Map(next.map((x) => [x.id, x]));
  for (const { id, field, value } of his.values()) if ((field === 's' || field === 'r') && at.has(id)) set(at.get(id), field, value);
  const same = (a, b) => { const k = Object.keys(a); return k.length === Object.keys(b).length && k.every((f) => a[f] === b[f]); };
  if (next.length === items.length && next.every((x, n) => same(x, items[n]))) return false;
  edition++; items = next; by = at; tests = new Map();
  const videos = Map.groupBy ? Map.groupBy(items, (x) => x.v || x.id) : items.reduce((m, x) => m.set(x.v || x.id, [...(m.get(x.v || x.id) || []), x]), new Map());
  for (const group of videos.values()) {
    if (group.length < 2) continue;
    const ids = group.sort((a, b) => !!a.v - !!b.v).map((x) => x.id);
    ids.forEach((id, n) => tests.set(id, { letter: String.fromCharCode(65 + n), all: ids }));
  }
  helper ? helper.board(items) : bringing?.then((m) => m.board(items), () => {}); return true;
}

// ---- Where the list comes from ----
// From files behind the CDN (supabase/functions/board-v2/publish.mjs), so that no visit waits for the database: `now.bin` has the first ones, and says which file
// has them all. With them on the screen, one small answer of the database, /now: whether there is something newer, and the stars. Without the files, /board.
/** The copy of the last visit, to paint without waiting for anybody. */
export function remembered() {
  for (const c of local.get(HIS) || []) if (!his.has(`${c.id} ${c.field}`)) his.set(`${c.id} ${c.field}`, { ...c, done: c.done ?? c.at + LOST });
  const kept = local.get(CACHE); if (!Array.isArray(kept?.items)) return false;
  list = { version: kept.version, at: kept.at || 0, items: kept.items }; given = kept.stars || null; compose(); return whole = true;
}
let writing; function keep() { clearTimeout(writing); writing = setTimeout(() => local.set(CACHE, { ...list, stars: given }), 200); }
function take(next) { const was = whole; list = next; whole = 'version' in next; if (whole) keep(); return compose() || whole !== was; }

export const unzip = (response) => new Response(response.body.pipeThrough(new DecompressionStream('gzip')));
let pointing = null;
/** What now.bin says, asked for once a visit; index.html does it before this code is here. Null without it. */
function pointer() {
  const sent = globalThis.TB2?.now; if (sent) globalThis.TB2.now = null;
  return pointing ||= Promise.resolve(sent || fetch(`${FILES}/now.bin`, { cache: 'no-cache' })).then((r) => (r?.ok && globalThis.DecompressionStream ? unzip(r).json() : null)).catch(() => null).then((now) => (now?.board ? now : (pointing = null)));
}
/** The list of that file, when it is not the one here. An older one is left: the CDN takes up to a minute to know of the last. */
async function newer({ board: name, at }) {
  if (whole && name === list.version) { list.at = Math.max(list.at, at); return false; } if (whole && at < list.at) return false;
  const response = await fetch(`${FILES}/${name}`, { priority: 'low' }); if (!response.ok) throw new Error(`${name}: ${response.status}`);
  return take({ version: name, at, items: await unzip(response).json() });
}

let coming = null, filed = false, again, told = () => {}; const ROUNDS = 6;
/** Hears that the list is another when nobody was waiting for it. */
export function tell(changed) { told = changed; }
/** Asks for the board. `early` hears that the first ones are here, when the rest is still coming. True when something changed. */
export function load(early) { return coming ||= ask(early).finally(() => { coming = null; }); }
/** For what needs all of them: a search, a shuffle, the saved ones. */
export const complete = () => (whole ? Promise.resolve() : load());
async function ask(early) {
  if (filed) return news();
  begin(); const now = await pointer(); if (!now) return fromServer(early);
  if (!whole) { take({ at: now.at, items: now.items }); early?.(); }
  try { const changed = await newer(now); filed = true; later(); return changed; } catch { return fromServer(); }
}
/** From the database. While a newer list is being written, again in a moment. */
async function news(round = 0) {
  clearTimeout(again); const since = Date.now(), now = await read('/now'); let changed = await newer(now); given = now.stars;
  if (!now.busy) settle(since); else if (round < ROUNDS) later(round + 1);
  if (compose()) changed = true; keep(); if (filesOf(now) !== asking) bring(now); return changed;
}
function later(round = 0) { clearTimeout(again); again = setTimeout(() => news(round).then((changed) => { if (changed) told(); }).catch(() => {}), round && 500 * 2 ** round); }
async function fromServer(early) {
  if (early && !whole) read('/board?top=60').then(({ items: first }) => { if (first.length && !whole) { take({ items: first }); early(); } }).catch(() => {}); // without them, the whole list
  const since = Date.now(), response = await get('/board'), version = response.headers.get('ETag'), same = version && version === list.version;
  if (same) response.body?.cancel(); const next = same ? list : { version, at: 0, items: (await response.json()).items };
  given = null; settle(since); return take(next);
}

// The search answers here, in some milliseconds, as soon as its files have come (web/search/quick.js): after the first thumbnails, and with nothing of it before them.
const PATIENCE = 1500; // ms
let helper = null, finder = null, bringing = null, tried = null, asking = null, arrived; const soon = new Promise((ok) => { arrived = ok; });
const filesOf = (now) => `${now?.similar} ${now?.index}`;
/** Once a visit, and again if the last time nothing came. */
function begin() { if (!bringing || asking === null) bring(pointer()); }
function bring(now) {
  asking = undefined; Promise.resolve(now).then((n) => { asking = filesOf(n); });
  bringing ||= import('./search/quick.js').then((m) => { m.tell({ arrived() { finder = m; arrived(); } }); return helper = m; });
  tried = bringing.then((m) => { m.board(items); return m.refresh(now); }, () => { bringing = null; }).then(() => { if (!finder) asking = null; }); // the next time, again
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
const here = (value) => Object.assign(Promise.resolve(value), { value }), waited = new Map();
/** /search or /filters: from here when it can be. While the files are on their way, whoever says it first, this page or the server. */
function find(kind, p) {
  const to = `/${kind}?${p}`; if (waited.has(to)) return waited.get(to); // the ones who wait for it find the same promise
  const mine = finder?.answer(kind, p); if (mine) return here(mine);
  const files = () => Promise.race([soon, tried]).then(() => finder?.answer(kind, p) ?? once(to)); let first;
  if (!finder && !String(p)) first = files(); // the filters with nothing picked, asked for in case he opens them: that is no reason to ask the database
  else {
    const theirs = once(to); if (finder || 'value' in theirs) return theirs;
    bringing?.then((m) => m.hurry('search'), () => {}); first = Promise.any([theirs, files()]).catch((error) => { throw error.errors[0]; });
  }
  waited.set(to, first); first.then((value) => { first.value = value; }, () => {}).finally(() => setTimeout(() => waited.delete(to))); return first;
}
/** What is like that one. Its file is on its way since the first thumbnails, and at once from now on: it takes less than the database, that only answers for the
 *  ones it does not have, or when it is slow in coming. */
export function similar(id) {
  const to = path.similar(id), known = () => { const ids = helper?.similar(id); return ids && { ids: ids.filter((o) => by.has(o)) }; }, mine = known(); if (mine) return here(mine);
  if (asked.has(to)) return once(to); if (waited.has(to)) return waited.get(to); begin();
  const theirs = () => known() ?? once(to), first = Promise.any([bringing.then((m) => m.hurry('similar')).then(theirs), new Promise((ok) => setTimeout(ok, PATIENCE)).then(theirs)]).catch((error) => { throw error.errors[0]; });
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
  try { const words = (await pointer())?.words || (await read('/suggest')).words; if (JSON.stringify(words) !== JSON.stringify(kept)) { local.set(WORDS, words); changed(words); } } catch { /* the box opens without them */ }
}
export const recent = () => local.get(ASKED) || [];
export function remember(q) { const w = q.trim(); if (w) local.set(ASKED, [w, ...recent().filter((r) => r.toLowerCase() !== w.toLowerCase())].slice(0, 6)); }

// ---- What he does with one ----
const saving = new Map(), sure = new Map(); // what is on its way, and the last of his that got there
/** At once here; the server hears it in order, one call at a time for each thumbnail and thing. */
function put(id, field, value, path, body) {
  const x = by.get(id), key = `${id} ${field}`; if (!x) return Promise.resolve();
  const c = change(id, field, value); set(x, field, value); finder?.rated();
  const next = (saving.get(key) || Promise.resolve()).catch(() => {}).then(() => mine(path, body)); saving.set(key, next);
  return next.then(() => { sure.set(key, c); done(c); }, (error) => { if (his.get(key) === c) { sure.has(key) ? his.set(key, sure.get(key)) : his.delete(key); note(); compose(); } throw error; });
}
export const save = (id, saved) => put(id, 's', saved ? 1 : 0, '/save', { id, saved });
export const rate = (id, n) => put(id, 'r', n, '/rate', { id, stars: n }).finally(() => { finder?.rated(); for (const k of asked.keys()) if (k.startsWith('/filters')) asked.delete(k); }); // the counts are others
export async function tag(id, tags) {
  const known = (await item(id)), before = known.tags; known.tags = tags; finder?.tag(id, tags);
  try { await mine('/tags', { id, tags }); } catch (error) { known.tags = before; finder?.tag(id, before); throw error; }
}
const undo = (...keys) => { for (const key of keys) his.delete(key); note(); compose(); };
/** Takes it off the board here and gives back how to put it where it was. */
export function takeOut(id) { if (!by.has(id)) return () => {}; change(id, 'gone', 1); compose(); return () => undo(`${id} gone`); }
/** The server has taken it off too: if he saves it again some day, it comes back. */
export const taken = (id) => { done(his.get(`${id} gone`)); asked.delete('bin'); };
/** What he keeps in the inbox goes on the board at once. Gives back how to take it off again. */
export function add(kept) { for (const { id, t, c, n, h, l } of kept) change(id, 'new', { id, t, c, n, h, l }); compose(); return () => undo(...kept.map((x) => `${x.id} new`)); }
export const added = (ids) => { for (const id of ids) done(his.get(`${id} new`)); };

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
export async function restore(id) { const { missing } = await mine('/restore', { ids: [id] }); if (missing?.includes(id)) throw new Error('Its picture is gone'); bin.delete(id); undo(`${id} gone`); }

/** Everything in an order that depends only on the seed: Back finds the same one. */
export function shuffled(seed) {
  let a = seed >>> 0; const next = () => { a = (a + 0x6d2b79f5) >>> 0; let t = Math.imul(a ^ (a >>> 15), a | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
  const ids = items.map((x) => x.id).sort(); // the same start whatever came in since
  for (let i = ids.length - 1; i > 0; i--) { const j = Math.floor(next() * (i + 1)); [ids[i], ids[j]] = [ids[j], ids[i]]; }
  return ids;
}
