// Inspiration for a video: he gives a script, and his Mac answers with visual ideas and the thumbnails of his board that would serve each one.
// The work is done by tools/v2-inspire.py on the Mac. Here it is only written down, and the Mac is told that something waits.
import { Problem } from './router.mjs';

export const LONGEST = 300_000;                            // characters: over five hours of talking
export const BELL = { topic: 'tb2-inspire', event: 'asked' };

/** A name for a text that came without one: its first line, without times, marks or who is talking. */
export function titleOf(text) {
  const line = text.split(/\r?\n/).map((l) => l.replace(/^\s*WEBVTT.*|^\s*\d+\s*$|\[[\d:.,\s]+\]|[\d:.,]+\s*-->\s*[\d:.,]+/g, '').replace(/^[\s#>*•\-–—"“«]+|[\s*"”»]+$/g, '').replace(/^[\p{Lu}][\p{L}\d.'’-]*(?: [\p{Lu}][\p{L}\d.'’-]*){0,2}:\s+(?=\S)/u, '').replace(/\s+/g, ' ').trim()).find(Boolean) || '';
  if (line.length <= 80) return line;
  const cut = line.slice(0, 80), space = cut.lastIndexOf(' ');
  return (space > 40 ? cut.slice(0, space) : cut).replace(/[\s,;:.–—-]+$/, '') + '…';
}

/** Tells the Mac, that is listening, to look. It carries nothing: anybody could be on that line. If it fails, the Mac looks by itself within a minute. */
async function ring(store, fetcher) {
  if (!store.url) return;
  try {
    const r = await fetcher(`${store.url}/realtime/v1/api/broadcast/${BELL.topic}/events/${BELL.event}`, { method: 'POST', headers: { apikey: store.key, Authorization: `Bearer ${store.key}`, 'Content-Type': 'application/json' }, body: '{}', signal: AbortSignal.timeout(2500) });
    if (!r.ok) console.error('inspire: the bell answered', r.status);
  } catch (error) { console.error('inspire: the bell did not ring', error.name); }
}

const one = (id) => { if (typeof id !== 'string' || !/^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/.test(id)) throw new Problem(400, 'Which one?'); return id; };

export const routes = {
  'GET /inspire': { owner: true, run: async ({ store, url }) => {
    if (!url.searchParams.has('id')) return store.rpc('tb2_inspire_list', { p: {} });
    const found = await store.rpc('tb2_inspire_get', { p: { id: one(url.searchParams.get('id')) } });
    if (!found) throw new Problem(404, 'Not found');
    return found;
  } },

  // { text, title? }, { video: the `k` of one of his videos }, or { again: the id of one that failed }
  'POST /inspire': async ({ store, body, fetcher }) => {
    const given = ['text', 'video', 'again'].filter((k) => body[k] !== undefined);
    if (given.length !== 1) throw new Problem(400, 'A text or a video');
    let p;
    if (body.again !== undefined) p = { again: one(body.again) };
    else if (body.video !== undefined) {
      if (typeof body.video !== 'string' || !/^[0-9a-f]{12}$/.test(body.video)) throw new Problem(400, 'Unknown video');
      p = { video: body.video };
    } else {
      const text = typeof body.text === 'string' ? body.text.replaceAll('\0', '').trim() : '', title = typeof body.title === 'string' ? body.title.replaceAll('\0', '').replace(/\s+/g, ' ').trim().slice(0, 200) : '';
      if (!/[\p{L}\p{N}]/u.test(text)) throw new Problem(400, 'The text is empty');
      if (text.length > LONGEST) throw new Problem(413, 'The text is too long');
      p = { script: text, title: title || titleOf(text) || text.slice(0, 80) };
    }
    const id = await store.rpc('tb2_inspire_ask', { p });
    if (!id) throw new Problem(404, p.video ? 'That video is no longer there' : 'Nothing to repeat');
    await ring(store, fetcher);
    return { id };
  },

  'POST /inspire/forget': async ({ store, body }) => ({ ok: await store.rpc('tb2_inspire_forget', { p: { id: one(body.id) } }) }),
};
