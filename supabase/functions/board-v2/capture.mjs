// Capture: what he saves from YouTube, what he does with it by hand, and the light copies of the pictures.
import { jpegDimensions, youtubeMetadata } from '../_shared/assets.mjs';
import { Problem } from './router.mjs';

const VIDEO = /^[\w-]{11}$/, VARIANT = /^[\w-]{11}\.[0-9a-f]{8}$/, HASH = /^[0-9a-f]{64}$/, TAG = /^[a-z0-9][a-z0-9-]{0,59}$/;
const DETAILS = ['title', 'channel', 'channelId', 'channelHandle', 'channelUrl', 'views'];
const MAX_BYTES = 5_242_880; // the bucket's own limit
const MAX_PICTURES = 6;
const LINK = /(?:^|\s)https?:\/\/(?:(?:www\.|m\.|music\.)?youtube\.com\/(?:watch\?(?:[^#\s]*&)?v=|shorts\/|live\/)|youtu\.be\/)([\w-]{11})(?![\w-])/i;

function bytesFrom(data) {
  let text;
  try { text = atob(String(data ?? '').replace(/^data:[\w/+.-]+;base64,/, '')); } catch { throw new Problem(400, 'The picture is not valid base64'); }
  if (text.length > MAX_BYTES) throw new Problem(413, 'The picture is over 5 MB');
  return Uint8Array.from(text, (c) => c.charCodeAt(0));
}

function webpDimensions(b) {
  const text = (from) => String.fromCharCode(...b.subarray(from, from + 4));
  const view = new DataView(b.buffer, b.byteOffset, b.byteLength);
  if (b.length < 30 || text(0) !== 'RIFF' || text(8) !== 'WEBP' || view.getUint32(4, true) + 8 > b.length) return null;
  if (text(12) === 'VP8 ') return { width: view.getUint16(26, true) & 0x3fff, height: view.getUint16(28, true) & 0x3fff };
  if (text(12) === 'VP8L') { const n = view.getUint32(21, true); return { width: (n & 0x3fff) + 1, height: ((n >> 14) & 0x3fff) + 1 }; }
  if (text(12) === 'VP8X') return { width: (view.getUint32(24, true) & 0xffffff) + 1, height: (view.getUint32(26, true) >> 8) + 1 };
  return null;
}

function avifDimensions(b) {
  const text = (from) => String.fromCharCode(...b.subarray(from, from + 4)), view = new DataView(b.buffer, b.byteOffset, b.byteLength);
  if (b.length < 32 || text(4) !== 'ftyp' || !['avif', 'avis', 'mif1'].includes(text(8))) return null;
  let at = 0, best = null;
  while (at + 8 <= b.length) { // the boxes have to end exactly where the file does
    const size = view.getUint32(at);
    if (size < 8) return null;
    if (text(at + 4) === 'meta') for (let i = at + 8; i + 16 <= Math.min(at + size, b.length); i++) if (text(i) === 'ispe') {
      const found = { width: view.getUint32(i + 8), height: view.getUint32(i + 12) };
      if (!best || found.width > best.width) best = found;
    }
    at += size;
  }
  return at === b.length ? best : null;
}

/** Kind, width and height read from the bytes themselves, or null when they are not a whole JPEG, WebP or AVIF. */
export function inspect(bytes) {
  const as = (type, size) => size && { type, ...size };
  if (bytes[0] !== 0xff || bytes[1] !== 0xd8) return as('image/webp', webpDimensions(bytes)) || as('image/avif', avifDimensions(bytes));
  const end = bytes.lastIndexOf(0xd9); // a download cut short has no end mark
  return end > bytes.length - 64 && bytes[end - 1] === 0xff ? as('image/jpeg', jpegDimensions(bytes)) : null;
}

async function pictureFrom(bytes, main) {
  const size = inspect(bytes);
  if (!size) throw new Problem(400, 'Send whole JPEG, WebP or AVIF pictures');
  if (size.width < 160 || size.height < 90 || size.width > 4096 || size.height > 4096) throw new Problem(400, 'The picture is too small or too big');
  const digest = new Uint8Array(await crypto.subtle.digest('SHA-256', bytes));
  return { bytes, ...size, main, hash: Array.from(digest, (b) => b.toString(16).padStart(2, '0')).join('') };
}

async function put(store, fetcher, path, type, bytes) {
  const response = await fetcher(`${store.url}/storage/v1/object/thumbnails/${path}`, {
    method: 'POST', body: bytes, signal: AbortSignal.timeout(30000),
    headers: { apikey: store.key, Authorization: `Bearer ${store.key}`, 'Content-Type': type, 'x-upsert': 'true', 'Cache-Control': 'public, max-age=31536000, immutable' },
  });
  if (!response.ok) throw new Error(`Storage refused ${path} (${response.status})`);
  return `${store.url}/storage/v1/object/public/thumbnails/${path}`;
}

/** The largest picture YouTube shows everybody. Only the id comes from outside: the address is always YouTube's. */
async function publicPicture(id, fetcher) {
  for (const name of ['maxresdefault', 'hq720', 'sddefault', 'hqdefault']) {
    let bytes;
    try {
      const response = await fetcher(`https://i.ytimg.com/vi/${id}/${name}.jpg`, { redirect: 'error', signal: AbortSignal.timeout(10000) });
      if (response.status === 404) continue; // it does not have that size
      if (!response.ok) throw new Error(`${name}: ${response.status}`);
      bytes = new Uint8Array(await response.arrayBuffer());
    } catch (error) { console.error('YouTube', error); throw new Problem(502, 'YouTube did not answer. Try again'); }
    if (bytes.length > MAX_BYTES) throw new Problem(413, 'The picture is over 5 MB');
    return pictureFrom(bytes, true);
  }
  throw new Problem(404, 'YouTube has no such video');
}

/** From the phone: only a link. `msg` is what the phone shows. */
async function captureLink({ body, store, fetcher }) {
  const id = VIDEO.test(body.video) ? body.video : LINK.exec(body.video)?.[1];
  if (!id) throw new Problem(400, 'That is not a YouTube video');
  // He sent a video, not a picture: with one of its pictures on the board there is nothing to add.
  const { pictures } = await store.rpc('tb2_captured', { vid: id });
  if (pictures.length) return { ok: true, added: [], existed: pictures.map((p) => p.id), msg: 'Already on the board' };
  const [picture, details] = await Promise.all([publicPicture(id, fetcher), youtubeMetadata(id, fetcher).catch(() => ({}))]);
  const answer = await keep({ ...details, ...body, video: id }, [picture], store, fetcher);
  return { ...answer, msg: answer.refused ? 'You deleted it' : answer.added.length ? 'Saved' : 'Already on the board' };
}

async function capture({ body, store, fetcher }) {
  if (body.images === undefined) return captureLink({ body: { ...body, video: String(body.video ?? '') }, store, fetcher });
  if (!VIDEO.test(body.video || '')) throw new Problem(400, 'Which video?');
  if (!Array.isArray(body.images) || !body.images.length || body.images.length > MAX_PICTURES) throw new Problem(400, `Send 1 to ${MAX_PICTURES} pictures`);
  return keep(body, await Promise.all(body.images.map((image) => pictureFrom(bytesFrom(image?.data), image?.main === true))), store, fetcher);
}

async function keep(body, sent, store, fetcher) {
  const pictures = sent.sort((a, b) => b.main - a.main).filter((p, i) => sent.findIndex((q) => q.hash === p.hash) === i);
  const info = Object.fromEntries(DETAILS.filter((k) => typeof body[k] === 'string' && body[k].trim()).map((k) => [k, body[k].trim().slice(0, 1000)]));
  // Our own copy goes first. Its name is its content, so sending it twice changes nothing. Every original is `<hash>.jpg`:
  // YouTube often gives browsers WebP or AVIF, and those keep their real type in the header.
  const stored = await Promise.all(pictures.map(async ({ bytes, type, ...picture }) => ({
    ...picture, url: type !== 'image/jpeg' && store.url ? await put(store, fetcher, `${picture.hash}.jpg`, type, bytes) : await store.uploadImage(bytes, picture.hash),
  })));
  return store.rpc('tb2_capture', { vid: body.video, info, pictures: stored, restore: body.restore === true });
}

function split(ids) {
  if (!Array.isArray(ids) || !ids.length || ids.length > 5000 || ids.some((id) => typeof id !== 'string' || !(VIDEO.test(id) || VARIANT.test(id)))) throw new Problem(400, 'Provide valid ids');
  return { videos: [...new Set(ids.filter((id) => VIDEO.test(id)))], variants: [...new Set(ids.filter((id) => VARIANT.test(id)))] };
}

/** Changes one reference, a video through its tb_ function or a variant. 404 when it is not on the board. */
async function change(store, id, patch, onVideo) {
  const { variants } = split([id]);
  if (variants.length) {
    if (!(await store.rpc('tb2_change_variants', { ids: variants, change: patch })).length) throw new Problem(404, 'Thumbnail not found');
  } else {
    const row = await store.get(id);
    if (!row || row.deleted_at || row.status !== 'board') throw new Problem(404, 'Thumbnail not found');
    await onVideo();
  }
  return { ok: true, id, ...patch };
}

async function save({ body, store }) {
  if (typeof body.saved !== 'boolean') throw new Problem(400, 'saved must be a boolean');
  return change(store, body.id, { saved: body.saved }, () => store.favorite(body.id, body.saved));
}

async function tags({ body, store }) {
  if (!Array.isArray(body.tags) || body.tags.length > 50) throw new Problem(400, 'Send up to 50 tags');
  const list = [...new Set(body.tags.map((t) => String(t).trim().toLowerCase()))];
  if (list.some((t) => !TAG.test(t))) throw new Problem(400, 'A tag has letters, numbers and dashes');
  return change(store, body.id, { tags: list }, () => store.save([{ id: body.id, tags: list }], 'update'));
}

async function remove({ body, store }) {
  const { videos, variants } = split(body.ids);
  const gone = variants.length ? await store.rpc('tb2_change_variants', { ids: variants, change: { deleted: true } }) : [];
  if (videos.length) gone.push(...(await store.rpc('tb2_delete', { ids: videos })).deletedIds);
  return { ok: true, deleted: gone };
}

async function inStorage(store, fetcher, hash) {
  if (!store.url) return true; // a local board has no Storage
  const { ok, status } = await fetcher(`${store.url}/storage/v1/object/public/thumbnails/${hash}.jpg`, { method: 'HEAD', signal: AbortSignal.timeout(10000) });
  if (!ok && status !== 400 && status !== 404) throw new Problem(502, 'Storage did not answer');
  return ok;
}

/** `missing`: deleted ones that stay so, because their picture no longer exists. */
async function restore({ body, store, fetcher }) {
  split(body.ids);
  if (body.ids.length > 100) throw new Problem(400, 'Up to 100 at a time');
  const gone = (await store.rpc('tb2_deleted', {})).filter(({ id }) => body.ids.includes(id));
  const there = await Promise.all(gone.map(({ h }) => Boolean(h) && inStorage(store, fetcher, h)));
  const ids = (kept) => gone.filter((_, i) => there[i] === kept).map(({ id }) => id);
  return { ok: true, restored: await store.rpc('tb2_restore', { ids: ids(true) }), missing: ids(false) };
}

async function captured({ url, store }) {
  const vid = url.searchParams.get('video');
  if (vid !== null && !VIDEO.test(vid)) throw new Problem(400, 'Which video?');
  return store.rpc('tb2_captured', { vid });
}

async function light({ body, store, fetcher }) {
  if (!HASH.test(body.hash || '')) throw new Problem(400, 'Which picture?');
  const copies = [640, 320].map((width) => {
    const bytes = bytesFrom(body[`w${width}`]), size = webpDimensions(bytes);
    if (!size || size.width > width || size.width < 160) throw new Problem(400, `w${width} must be a WebP up to ${width} wide`);
    return { path: `w${width}/${body.hash}.webp`, bytes };
  });
  await Promise.all(copies.map(({ path, bytes }) => put(store, fetcher, path, 'image/webp', bytes)));
  if (!(await store.rpc('tb2_light', { picture: body.hash }))) throw new Problem(404, 'Nobody uses that picture');
  return { ok: true };
}

export const routes = {
  'POST /capture': capture,
  'GET /captured': captured,
  'POST /save': save,
  'POST /delete': remove,
  'GET /deleted': { owner: true, run: async ({ store }) => ({ items: (await store.rpc('tb2_deleted', {})).filter(({ h }) => h) }) },
  'POST /restore': restore,
  'POST /tags': tags,
  'GET /light': { owner: true, run: async ({ store }) => ({ hashes: await store.rpc('tb2_without_light', {}) }) },
  'POST /light': light,
};
