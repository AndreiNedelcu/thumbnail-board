// The collector: visits the channels he keeps from, once a day each, and looks for new ones near what he keeps.
// It never chooses by views: it brings the pictures and the ranking decides.
//
// Quota (YouTube Data API, free): 10,000 units a day, and apart from them 100 searches a day.
//   a visit      2 units: the 50 latest uploads (playlistItems) and their data (videos), which also give what is normal for the channel
//   names        1 unit for each 50 board channels whose id is still unknown
//   a search     1 of the 100, at most one per run
// 529 channels + 400 found near = about 1,900 units and 24 searches a day.
import { archiveThumbnail } from '../_shared/assets.mjs';

const API = 'https://www.googleapis.com/youtube/v3';
const DAY = 86400000;
export const LIMITS = { channels: 40, names: 50, trials: 60, seconds: 90, fresh: 45, perVisit: 12, trialFresh: 120, perTrial: 4, trialViews: 10000, near: 8 };

class OutOfQuota extends Error {}

export function median(numbers) {
  if (!numbers.length) return null;
  const s = [...numbers].sort((a, b) => a - b), m = s.length >> 1;
  return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2;
}

export function seconds(iso) {
  const m = /^P(?:(\d+)D)?(?:T(?:(\d+)H)?(?:(\d+)M)?(?:(\d+)S)?)?$/.exec(iso || '');
  return m ? (+m[1] || 0) * 86400 + (+m[2] || 0) * 3600 + (+m[3] || 0) * 60 + (+m[4] || 0) : 0;
}

/** Views against what the channel usually has at that age (most views come in the first two weeks). null = too early to say. */
export function pace(video, norm, now) {
  const age = (now - Date.parse(video.published_at)) / DAY;
  if (!norm || !(age >= 1)) return null;
  return +(video.views / (norm * Math.min(1, Math.sqrt(age / 14)))).toFixed(3);
}

/** A title as a search: without emojis, marks or what comes after a bar. */
export function searchText(title) {
  const first = title.split(/\s[|•–—]\s/)[0];
  return (first.length > 8 ? first : title).replace(/[^\p{L}\p{N}\s'’.+#-]/gu, ' ').replace(/\s+/g, ' ').trim().slice(0, 90);
}

function youtube({ key, fetcher, deadline }) {
  const used = { units: 0, searches: 0 };
  async function call(path, params) {
    const url = new URL(`${API}/${path}`);
    for (const [k, v] of Object.entries({ ...params, key })) url.searchParams.set(k, v);
    if (path === 'search') used.searches++; else used.units++;
    const left = deadline - Date.now();
    if (left <= 0) throw new Error('out of time');
    const r = await fetcher(url.toString(), { signal: AbortSignal.timeout(Math.min(15000, left)) });
    if (r.ok) return (await r.json()).items || [];
    const reason = (await r.json().catch(() => ({})))?.error?.errors?.[0]?.reason || '';
    if (/quota|rateLimit/i.test(reason)) throw new OutOfQuota(reason);
    throw Object.assign(new Error(`${path} ${r.status} ${reason}`.trim()), { status: r.status });
  }
  return {
    used,
    async uploads(channelId) {
      const list = (prefix) => call('playlistItems', { part: 'contentDetails', playlistId: prefix + channelId.slice(2), maxResults: 50, fields: 'items/contentDetails/videoId' });
      const ids = (items) => items.map((i) => i.contentDetails.videoId);
      try { return { ids: ids(await list('UULF')), long: true }; }        // YouTube's own list without Shorts or lives
      catch (error) { if (error.status !== 404) throw error; }
      return { ids: ids(await list('UU')), long: false };
    },
    async videos(ids) {
      const items = await call('videos', { part: 'snippet,statistics,contentDetails', id: ids.join(','), maxResults: 50, fields: 'items(id,snippet(publishedAt,channelId,title,channelTitle,liveBroadcastContent),statistics/viewCount,contentDetails/duration)' });
      return items.map((v) => ({ id: v.id, title: v.snippet.title, channel: v.snippet.channelTitle, channel_id: v.snippet.channelId, published_at: v.snippet.publishedAt,
        live: (v.snippet.liveBroadcastContent || 'none') !== 'none', views: Number(v.statistics?.viewCount || 0), seconds: seconds(v.contentDetails?.duration) }));
    },
    async around(title) {
      const items = await call('search', { part: 'snippet', type: 'video', q: searchText(title), maxResults: 50, order: 'relevance', safeSearch: 'moderate', publishedAfter: new Date(Date.now() - 365 * DAY).toISOString(), fields: 'items/snippet(channelId,channelTitle)' });
      return [...new Map(items.map((i) => [i.snippet.channelId, { id: i.snippet.channelId, name: i.snippet.channelTitle }])).values()];
    },
  };
}

async function short(id, fetcher) {
  try { return new URL((await fetcher(`https://www.youtube.com/shorts/${id}`, { method: 'HEAD', signal: AbortSignal.timeout(8000) })).url).pathname.startsWith('/shorts/'); }
  catch { return false; }
}

async function pool(items, size, work) {
  let next = 0;
  await Promise.all(Array.from({ length: Math.min(size, items.length) }, async () => { while (next < items.length) await work(items[next++]); }));
}

/** Deletes pictures nothing uses any more, with their light copies. */
export async function free(store, hashes) {
  if (!hashes.length) return 0;
  const paths = hashes.flatMap((h) => [`${h}.jpg`, `w640/${h}.webp`, `w320/${h}.webp`]);
  if (store.removeImages) await store.removeImages(paths);
  else {
    const r = await store.fetcher(`${store.url}/storage/v1/object/thumbnails`, { method: 'DELETE', headers: { apikey: store.key, Authorization: `Bearer ${store.key}`, 'Content-Type': 'application/json' }, body: JSON.stringify({ prefixes: paths }) });
    if (!r.ok) throw new Error(`Could not free pictures (${r.status})`);
  }
  await store.rpc('tb2_inbox_freed', { p: { hashes } });
  return hashes.length;
}

export async function tidy(store) {
  const { pushed, free: hashes } = await store.rpc('tb2_inbox_tidy', { p: {} });
  return { pushed, freed: await free(store, hashes) };
}

export async function collect({ store, key, fetcher = fetch, limits = {}, now = Date.now() }) {
  const L = { ...LIMITS, ...limits }, deadline = Date.now() + L.seconds * 1000;
  const yt = youtube({ key, fetcher, deadline });
  const work = await store.rpc('tb2_inbox_due', { p: { channels: L.channels, names: L.names, trials: L.trials } });
  const channels = [], found = [], names = [], errors = [];
  let near = [], stopped = false;
  const guard = async (label, run, failed) => {
    if (stopped) return failed?.();
    try { await run(); }
    catch (error) { if (error instanceof OutOfQuota) stopped = true; if (errors.length < 10) errors.push(`${label}: ${error.message}`); failed?.(error); }
  };

  if (work.names.length) await guard('names', async () => {
    const byId = new Map((await yt.videos(work.names.map((n) => n.video))).map((v) => [v.id, v]));
    for (const n of work.names) { const v = byId.get(n.video); if (v) names.push({ name: n.name, id: v.channel_id, channel: v.channel }); }
  });

  await pool(work.channels, 8, (c) => guard(c.name || c.id, async () => {
    const trial = c.state === 'trial', up = await yt.uploads(c.id);
    const all = up.ids.length ? await yt.videos(up.ids) : [];
    const settled = all.filter((v) => { const age = (now - Date.parse(v.published_at)) / DAY; return age >= 14 && age <= 365 && !v.live; });
    const norm = settled.length >= 3 ? median(settled.map((v) => v.views)) : null;
    const small = trial && (median(all.map((v) => v.views)) || 0) < L.trialViews;
    channels.push({ id: c.id, name: all[0]?.channel || '', norm, small });
    for (const v of all) v.pace = pace(v, norm, now);
    const fresh = small ? [] : all.filter((v) => !v.live && now - Date.parse(v.published_at) <= (trial ? L.trialFresh : L.fresh) * DAY && (up.long || v.seconds > 60))
      .sort((a, b) => Date.parse(b.published_at) - Date.parse(a.published_at)).slice(0, trial ? L.perTrial : L.perVisit);
    for (const v of fresh) if (up.long || v.seconds > 200 || !(await short(v.id, fetcher))) found.push(v);
  }, (error) => { if (error?.status !== 404) channels.push({ id: c.id, again: true }); }));

  const seen = found.length ? await store.rpc('tb2_inbox_known', { p: { ids: found.map((v) => v.id) } }) : { known: [], open: [] };
  const known = new Set(seen.known), open = new Set(seen.open), items = [];
  // The picture is kept now: tomorrow it may be another one, or none.
  await pool(found.filter((v) => !known.has(v.id)), 8, async (v) => {
    if (Date.now() > deadline) return;
    let kb = null;
    const keep = { uploadImage: (bytes, hash) => { kb = bytes.length / 1000; return store.uploadImage(bytes, hash); } };
    try {
      const image = await archiveThumbnail(v.id, keep, fetcher);
      items.push({ ...v, hash: image.imageHash, image_url: image.thumbnailUrl, width: image.imageWidth, height: image.imageHeight, kb });
    } catch (error) { if (errors.length < 10) errors.push(`picture ${v.id}: ${error.message}`); }
  });

  if (work.seed) await guard('search', async () => { near = (await yt.around(work.seed.title)).filter((c) => /^UC[\w-]{22}$/.test(c.id)); });
  const stats = { channels: work.channels.length, names: names.length, found: found.length, pictures: items.length, seed: work.seed?.title || null, stopped, errors };
  const added = await store.rpc('tb2_inbox_add', { p: { channels, names, items, views: found.filter((v) => open.has(v.id)).map((v) => ({ id: v.id, views: v.views, pace: v.pace })),
    near, take: L.near, seed: work.seed?.video ?? null, run: { ...yt.used, stats } } });
  return { ok: true, ...stats, ...added, ...yt.used, ...(await tidy(store)) };
}
