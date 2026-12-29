// The board as files in Storage, behind its CDN: a visit does not wait for the database (202612290004_v2_board_files.sql).
//   search/now.bin      { board, similar, index, looks, at, items, words }: which files there are, and what the page needs to draw at once. Gzip too:
//                       7 KB fit in the first answer of a new connection and the 14 it has do not, and that is one trip more
//   search/<name>.bin   the whole list of /board, gzip. Named by what it has, so it never changes
// Nothing in them that GET /board and GET /suggest do not give to anybody, and without the stars. `POST /publish` is called by the database, that looks every minute whether the board is another.
import { Problem } from './router.mjs';

const FIRST = 60, ROUNDS = 5, PATIENCE = 60000; // ms: another one takes the turn after two minutes (tb2_publish_start)
const FOREVER = 'public, max-age=31536000, immutable';
const POINTER = 'public, max-age=3600'; // the CDN hears of a new one within a minute, and the page always asks it. `no-cache` would send every visit to Frankfurt

const bytes = (text) => new TextEncoder().encode(text);
const gzip = async (data) => new Uint8Array(await new Response(new Blob([data]).stream().pipeThrough(new CompressionStream('gzip'))).arrayBuffer());
const named = async (data) => Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256', data)), (b) => b.toString(16).padStart(2, '0')).join('').slice(0, 20) + '.bin';

async function storage({ store, fetcher }, method, name, body, headers) {
  const response = await fetcher(`${store.url}/storage/v1/object/search/${name}`, { method, body, signal: AbortSignal.timeout(20000), headers: { apikey: store.key, Authorization: `Bearer ${store.key}`, ...headers } });
  await response.body?.cancel(); if (!response.ok) throw new Error(`Storage refused ${method} ${name} (${response.status})`);
}

/** Writes what there is to write, and again if something changed meanwhile. One at a time: the others leave it to the one that is at it. */
export async function publish(context) {
  const { store } = context; let published = 0;
  for (let round = 0; round < ROUNDS; round++) {
    const turn = await store.rpc('tb2_publish_start', {}); if (!turn) break; const since = Date.now();
    const list = bytes(JSON.stringify(turn.items)), board = await named(list), now = { ...turn.files, board, at: turn.at, items: turn.items.slice(0, FIRST), words: turn.words };
    await storage(context, 'POST', board, await gzip(list), { 'Content-Type': 'application/octet-stream', 'Cache-Control': FOREVER, 'x-upsert': 'true' });
    if (Date.now() - since > PATIENCE) throw new Error('Too slow: the turn may be of another one'); // it would leave an older list on top of a newer one
    await storage(context, 'POST', 'now.bin', await gzip(bytes(JSON.stringify(now))), { 'Content-Type': 'application/octet-stream', 'Cache-Control': POINTER, 'x-upsert': 'true' });
    const done = await store.rpc('tb2_publish_done', { mine: turn.turn, file: board, made: turn.at, seen: turn.mark }); published++;
    for (const name of done?.old || []) await storage(context, 'DELETE', name).catch((error) => console.error(error)); // one more file there hurts nobody
    if (!done?.more) break;
  }
  return { ok: true, published };
}

/** The database does not have that function yet: its migration comes after this. */
const early = (error) => { if (error.code === '42883' || /PGRST202|42883/.test(error.message)) throw new Problem(503, 'Not ready yet'); throw error; };

export const routes = {
  'POST /publish': (context) => publish(context).catch(early),
  // { board, similar, index, looks, at, busy, stars: [[id, n], …] }: whether there is something newer than what the CDN gave, and the stars.
  'GET /now': ({ store }) => store.rpc('tb2_now', {}).catch(early),
};
