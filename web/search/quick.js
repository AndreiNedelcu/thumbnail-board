// Brings what the search needs to answer here (search.js): the files of the Mac's pipeline (pipeline/pack.py), once the first thumbnails are on the screen.
// They stay in this browser, so from the second visit on they are here at once. Until then, and for what they cannot say, the server answers.
import { PICTURES, local, read } from '../api.js';

const FILES = PICTURES.replace(/thumbnails$/, 'search'), SHELF = 'tb2-search', TAGS = 'tb2-tags', PATIENCE = 6000; // ms he can be without his first thumbnails before going on
let engine = null, names = null, busy = null, items = [], tags = local.get(TAGS), hurried = false, told = {};
const written = new Map(); // the tags he has just put: a list that was already on its way does not undo them

/** `arrived`: it can answer. `lend`: the list of the whole board as the Mac left it, when the one of the server has not come. */
export function tell(who) { told = who; }
/** What /search or /filters would say to that, or null when this one is for the server. */
export function answer(kind, params) { const found = engine?.[kind](params); return found && kind === 'search' ? { ids: found } : found ?? null; }
/** He is already waiting for a search: the files go before the thumbnails that have not come. */
export const hurry = () => { hurried = true; };
export function board(all) { items = all; engine?.board(items); }
export const rated = () => engine?.changed();
export function tag(id, list) { written.set(id, list); engine?.tag(id, list); }

/** Every time the board comes: the files of the last visit, and then the ones there are now. */
export function refresh() { return busy ||= go().catch(() => {}).finally(() => { busy = null; }); }
async function go() {
  if (!globalThis.DecompressionStream) return;
  const now = fetch(`${FILES}/now.json`, { cache: 'no-cache' }).then((r) => (r.ok ? r.json() : null)).catch(() => null), kept = local.get(SHELF); // some 70 bytes
  if (!engine) { await shown(); if (kept) await use(kept).catch(() => {}); }
  const latest = await now; if (latest?.board && told.waiting?.()) file(latest.board, true).then((data) => told.lend(JSON.parse(new TextDecoder().decode(data)))).catch(() => {});
  if (latest && latest.index !== names?.index) { await use(latest); local.set(SHELF, latest); clean(latest); }
  if (engine) await fresh().catch(() => {}); // the tags last: only one filter needs them
}
async function use(which) {
  const [{ openSearch }, index, looks] = await Promise.all([import('./search.js'), file(which.index), file(which.looks)]); await idle();
  const next = openSearch(index, looks); next.board(items); next.tags(tags && [...tags, ...written]); engine = next; names = which; told.arrived?.();
}
async function fresh() { const { items: all } = await read('/tags'); tags = all; local.set(TAGS, all); engine.tags([...all, ...written]); }

const shelf = () => globalThis.caches?.open(SHELF).catch(() => null) ?? null; // not on a plain http address
async function file(name, once) {
  const url = `${FILES}/${name}`, kept = once ? null : await shelf(); let response = await kept?.match(url);
  if (!response) { response = await fetch(url, kept ? { cache: 'no-store' } : {}); if (!response.ok) throw new Error(`${name}: ${response.status}`); kept?.put(url, response.clone()).catch(() => {}); }
  return new Response(response.body.pipeThrough(new DecompressionStream('gzip'))).arrayBuffer();
}
async function clean(which) { const kept = await shelf(); for (const r of (await kept?.keys()) || []) if (!r.url.endsWith(which.index) && !r.url.endsWith(which.looks)) kept.delete(r); }

const idle = () => new Promise((done) => (globalThis.requestIdleCallback ? requestIdleCallback(done, { timeout: 200 }) : setTimeout(done)));
/** His thumbnails first: nothing is asked for while one that is on the screen has not come. */
async function shown() {
  if (!document.images) return; let drawn = false;
  for (const end = performance.now() + PATIENCE; performance.now() < end && !hurried; await new Promise((r) => setTimeout(r, 50))) {
    if (!drawn) { drawn = items.length > 0; continue; } // the board is here: at the next look, it is on the page
    const seen = [...document.images].filter((i) => { const r = i.getBoundingClientRect(); return r.width && r.bottom > 0 && r.top < innerHeight && r.right > 0 && r.left < innerWidth; }); if (seen.length && seen.every((i) => i.complete && !i.dataset.src)) return;
  }
}
