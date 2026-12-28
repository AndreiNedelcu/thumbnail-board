// Brings what the page needs to answer here instead of the server: the files of the Mac's pipeline (pipeline/pack.py), once the first thumbnails are on the screen.
// First what is like what, that is small and what he waits for when he opens one (alike.js); then the search (search.js). They stay in this browser, so from the
// second visit on they are here at once. Until then, and for what they cannot say, the server answers.
import { PICTURES, local, read } from '../api.js';
import { unzip } from '../board.js';
import { openAlike } from './alike.js';

const FILES = PICTURES.replace(/thumbnails$/, 'search'), SHELF = 'tb2-search', TAGS = 'tb2-tags', PATIENCE = 6000; // ms he can be without his first thumbnails before going on
let engine = null, alike = null, items = [], tags = local.get(TAGS), told = {};
const names = {}; // the files that are in use here
let busy = Promise.resolve(), opening = busy; const hurried = { similar: false, search: false };
const written = new Map(); // the tags he has just put: a list that was already on its way does not undo them

/** `arrived`: it can answer. */
export function tell(who) { told = who; }
/** What /search or /filters would say to that, or null when this one is for the server. */
export function answer(kind, params) { const found = engine?.[kind](params); return found && kind === 'search' ? { ids: found } : found ?? null; }
/** What is like that one, on the board or not any more. Null when it is not known here. */
export const similar = (id) => alike?.(id) ?? null;
/** He is already waiting for a search, or has opened one: that goes before the thumbnails that have not come. Resolves when there is no more to wait for. */
export function hurry(what) { hurried[what] = true; return what === 'similar' ? opening : busy; }
export function board(all) { items = all; engine?.board(items); }
export const rated = () => engine?.changed();
export function tag(id, list) { written.set(id, list); engine?.tag(id, list); }

/** The files of the last visit, and then the ones there are `now`: { similar, index, looks, at }, or a promise of it. */
export function refresh(now) {
  if (!globalThis.DecompressionStream) return busy;
  opening = opening.then(() => open(now)).catch(() => {}); return busy = busy.then(() => search(now)).catch(() => {});
}
/** Whether it says that there is another one. The CDN can still give the one before. */
const another = (now, kind) => now?.[kind] && now[kind] !== names[kind] && !(now.at < names.at);
function use(which) { Object.assign(names, which); local.set(SHELF, { ...local.get(SHELF), ...which }); }

async function open(now) {
  const kept = local.get(SHELF), lay = async (name) => { alike = openAlike(await file(name)); names.similar = name; };
  if (!alike && kept?.similar) await lay(kept.similar).catch(() => {}); // 15 ms, so nobody waits for it
  const latest = await now; if (!another(latest, 'similar')) return;
  if (!alike) await shown('similar'); await lay(latest.similar); use({ similar: latest.similar });
}
async function search(now) {
  if (!engine) { await shown('search'); const kept = local.get(SHELF); if (kept?.index) await start(kept).catch(() => {}); }
  await opening; const latest = await now; // the small one first
  if (another(latest, 'index')) { await start(latest); use({ index: latest.index, looks: latest.looks, at: latest.at }); clean(); }
  if (engine) await fresh().catch(() => {}); // the tags last: only one filter needs them
}
async function start({ index, looks, at }) {
  const [{ openSearch }, ...files] = await Promise.all([import('./search.js'), file(index), file(looks)]); await idle();
  const next = openSearch(...files); next.board(items); next.tags(tags && [...tags, ...written]); engine = next; Object.assign(names, { index, looks, at }); told.arrived?.();
}
async function fresh() { const { items: all } = await read('/tags'); tags = all; local.set(TAGS, all); engine.tags([...all, ...written]); }

const shelf = () => globalThis.caches?.open(SHELF).catch(() => null) ?? null; // not on a plain http address
async function file(name) {
  const url = `${FILES}/${name}`, kept = await shelf(); let response = await kept?.match(url);
  if (!response) { response = await fetch(url, kept ? { cache: 'no-store' } : {}); if (!response.ok) throw new Error(`${name}: ${response.status}`); kept?.put(url, response.clone()).catch(() => {}); }
  return unzip(response).arrayBuffer();
}
async function clean() { const kept = await shelf(), used = [names.similar, names.index, names.looks]; for (const r of (await kept?.keys()) || []) if (!used.includes(r.url.split('/').at(-1))) kept.delete(r); }

const idle = () => new Promise((done) => (globalThis.requestIdleCallback ? requestIdleCallback(done, { timeout: 200 }) : setTimeout(done)));
/** His thumbnails first: nothing is asked for while one that is on the screen has not come, unless he is waiting for that very thing. */
async function shown(what) {
  if (!document.images) return; let drawn = false;
  for (const end = performance.now() + PATIENCE; performance.now() < end && !hurried[what]; await new Promise((r) => setTimeout(r, 50))) {
    if (!drawn) { drawn = items.length > 0; continue; } // the board is here: at the next look, it is on the page
    const seen = [...document.images].filter((i) => { const r = i.getBoundingClientRect(); return r.width && r.bottom > 0 && r.top < innerHeight && r.right > 0 && r.left < innerWidth; }); if (seen.length && seen.every((i) => i.complete && !i.dataset.src)) return;
  }
}
