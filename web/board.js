// The board in memory: what there is, what is saved, what is like what. The page draws; nothing here touches the document.
import { get, read, mine, local } from './api.js';

const CACHE = 'tb2-board', WORDS = 'tb2-suggest', ASKED = 'tb2-asked';
let items = [], by = new Map(), tests = new Map(), version = null;
export let edition = 0; // one more each time the list is another
export let whole = false; // false while the first ones are here and the rest is coming
const gone = new Set(); // deleted a moment ago: a list that was already on its way does not bring them back
const chosen = new Map(); // id → { saved, until } the same, for what he saved or took out of his saved ones

export const all = () => items;
export const get1 = (id) => by.get(id);
export const test = (id) => tests.get(id); // { letter, all } when its video has several thumbnails here
export const isSaved = (id) => !!by.get(id)?.s;

function take(list) {
  edition++; items = list.filter((x) => !gone.has(x.id)); for (const x of items) { const his = chosen.get(x.id); if (his) if (his.saved) x.s = 1; else delete x.s; } by = new Map(items.map((x) => [x.id, x])); tests = new Map();
  const videos = Map.groupBy ? Map.groupBy(items, (x) => x.v || x.id) : items.reduce((m, x) => m.set(x.v || x.id, [...(m.get(x.v || x.id) || []), x]), new Map());
  for (const group of videos.values()) {
    if (group.length < 2) continue;
    const ids = group.sort((a, b) => !!a.v - !!b.v).map((x) => x.id);
    ids.forEach((id, n) => tests.set(id, { letter: String.fromCharCode(65 + n), all: ids }));
  }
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
export function load(early) { return coming ||= ask(early).finally(() => { coming = null; }); }
/** For what needs all of them: a search, a shuffle, the saved ones. */
export const complete = () => (whole ? Promise.resolve() : load());
async function ask(early) {
  const { top, board: sent } = globalThis.TB2 || {}, since = sent ? 0 : performance.now(); if (sent) globalThis.TB2.top = globalThis.TB2.board = null; // the ones index.html asked for
  if (early) top?.then((r) => (r?.ok ? r.json() : null)).then((first) => { if (first?.items.length && !whole) { take(first.items); early(); } }).catch(() => {}); // without them, the whole list
  const first = await sent, response = first?.ok ? first : await get('/board'), tag = response.headers.get('ETag');
  if (tag && tag === version) { response.body?.cancel(); return false; }
  const { items: list } = await response.json();
  for (const [id, his] of chosen) if (his.until < since) chosen.delete(id); // this list already knows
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
const path = { similar: (id) => `/similar?id=${id}`, item: (id) => `/item?id=${id}`, search: (q, like) => `/search?q=${encodeURIComponent(q)}${like ? `&like=${like}` : ''}` };
export const item = (id) => once(path.item(id));
export const similar = (id) => once(path.similar(id));
export const search = (q, like) => once(path.search(q, like));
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
const saving = new Map();
/** At once here; the server hears it in order, one call at a time for each thumbnail. */
export function save(id, saved) {
  const x = by.get(id); if (!x) return Promise.resolve();
  const his = { saved, until: Infinity }; chosen.set(id, his); if (saved) x.s = 1; else delete x.s; keep();
  const next = (saving.get(id) || Promise.resolve()).catch(() => {}).then(() => mine('/save', { id, saved }));
  saving.set(id, next); next.then(() => { his.until = performance.now(); }, () => { if (chosen.get(id) === his) chosen.delete(id); });
  return next.catch((error) => { if (saving.get(id) === next) { const now = by.get(id); if (now) { if (saved) delete now.s; else now.s = 1; } keep(); } throw error; });
}
export async function tag(id, tags) {
  const known = (await item(id)), before = known.tags; known.tags = tags;
  try { await mine('/tags', { id, tags }); } catch (error) { known.tags = before; throw error; }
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
