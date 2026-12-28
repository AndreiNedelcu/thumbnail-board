import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { openLocalStore } from '../tools/local-store.mjs';
import { serve } from '../supabase/functions/board-v2/router.mjs';
import { routes, inspect } from '../supabase/functions/board-v2/capture.mjs';

const TOKEN = 'test-only-token';
const hashOf = (bytes) => createHash('sha256').update(bytes).digest('hex');
// The smallest files that say what a real one says about itself: kind, size and end.
const jpeg = (seed, width = 1280, height = 720) => Buffer.from([0xff, 0xd8, 0xff, 0xc0, 0, 11, 8, height >> 8, height & 255, width >> 8, width & 255, 1, 1, 0x11, 0, ...Buffer.from(seed), 0xff, 0xd9]);
const webp = (seed, width, height) => {
  const b = Buffer.alloc(30 + seed.length); b.write('RIFF', 0); b.writeUInt32LE(b.length - 8, 4); b.write('WEBPVP8X', 8); b.writeUInt32LE(10, 16);
  b.writeUIntLE(width - 1, 24, 3); b.writeUIntLE(height - 1, 27, 3); b.write(seed, 30); return b;
};
const box = (name, ...parts) => { const b = Buffer.concat(parts); const head = Buffer.alloc(8); head.writeUInt32BE(b.length + 8, 0); head.write(name, 4); return Buffer.concat([head, b]); };
const avif = (seed, width, height) => { const size = Buffer.alloc(12); size.writeUInt32BE(width, 4); size.writeUInt32BE(height, 8); return Buffer.concat([box('ftyp', Buffer.from('avif\0\0\0\0avifmif1')), box('meta', Buffer.alloc(4), box('iprp', box('ispe', size))), box('mdat', Buffer.from(seed))]); };
const image = (bytes, main) => ({ data: bytes.toString('base64'), main });

let store, call, uploads = [], storageStatus = 200;
before(async () => {
  store = await openLocalStore();
  const rpc = store.rpc.bind(store);
  store.rpc = async (name, args) => {
    if (!name.startsWith('tb2_')) return rpc(name, args);
    const keys = Object.keys(args), values = keys.map((k) => (['info', 'pictures', 'change'].includes(k) ? JSON.stringify(args[k]) : args[k]));
    return (await store.db.query(`select public.${name}(${keys.map((k, i) => `${k} => $${i + 1}`)}) as result`, values)).rows[0].result;
  };
  store.uploadImage = async (bytes, hash) => { uploads.push(hash); return `https://x.test/${hash}.jpg`; };
  store.url = 'https://x.test'; store.key = 'service';
  const fetcher = async (url, options) => { uploads.push(new URL(url).pathname.replace('/storage/v1/object/thumbnails/', '') + ' ' + options.headers['Content-Type'] + ' ' + options.headers['Cache-Control']); return new Response('{}', { status: storageStatus }); };
  const run = serve({ store, authToken: TOKEN, routes, fetcher });
  call = async (method, path, body, token = TOKEN) => {
    const response = await run(new Request('https://x.test/functions/v1/board-v2' + path, { method, headers: { 'X-Auth-Token': token }, body: body && JSON.stringify(body) }));
    return { status: response.status, ...(await response.json()) };
  };
});
after(async () => store?.db.close());
const board = async (vid) => (await store.db.query('select * from tb2_board where video_id=$1 order by variant,id', [vid])).rows;

test('one picture puts the video on the board with the exact bytes, and a second click adds nothing', async () => {
  const a = jpeg('one'), body = { video: 'capture0001', title: ' A video ', channel: 'C', channelHandle: '@c', views: '1.2M', junk: 'x', images: [image(a, true)] };
  assert.deepEqual(await call('POST', '/capture', body), { status: 200, ok: true, added: ['capture0001'], existed: [] });
  const row = await store.get('capture0001');
  assert.equal(row.status, 'board'); assert.equal(row.data.imageHash, hashOf(a)); assert.equal(row.data.thumbnailUrl, `https://x.test/${hashOf(a)}.jpg`);
  assert.deepEqual([row.data.title, row.data.views, row.data.tags, row.data.imageWidth, row.data.junk], ['A video', '1.2M', [], 1280, undefined]);
  assert.equal((await store.db.query("select 1 from tb_jobs where video_id='capture0001'")).rows.length, 0, 'nothing is left for YouTube to change');
  assert.deepEqual(await call('POST', '/capture', body), { status: 200, ok: true, added: [], existed: ['capture0001'] });
});

test('the pictures of an A/B test are separate references, the one he saw is the main one', async () => {
  const [a, b, c] = ['va', 'vb', 'vc'].map((s) => jpeg(s, 720, 404)), id = (x) => `capture0002.${hashOf(x).slice(0, 8)}`;
  assert.deepEqual((await call('POST', '/capture', { video: 'capture0002', title: 'T', images: [image(a), image(b, true), image(b)] })).added, ['capture0002', id(a)]);
  assert.equal((await store.get('capture0002')).data.imageHash, hashOf(b));
  assert.deepEqual(await call('POST', '/capture', { video: 'capture0002', images: [image(c), image(a), image(b)] }), { status: 200, ok: true, added: [id(c)], existed: [id(a), 'capture0002'] });
  assert.deepEqual((await board('capture0002')).map((r) => [r.variant, r.width]), [[false, 720], [true, 720], [true, 720]]);
  assert.equal((await store.get('capture0002')).data.imageHash, hashOf(b), 'the picture he had stays');
});

test('a picture that is on the board under another video is recognised', async () => {
  assert.deepEqual(await call('POST', '/capture', { video: 'capture0003', images: [image(jpeg('one'))] }), { status: 200, ok: true, added: [], existed: ['capture0001'] });
  assert.equal(await store.get('capture0003'), null);
});

test('what the video already had is kept: tags, title, place', async () => {
  await store.save([{ id: 'capture0004', title: 'Mine', tags: ['style-minimal'] }], 'add', 'pending');
  await store.save([{ id: 'capture0005', title: 'Found', thumbnailUrl: 'https://x.test/old.jpg', imageHash: 'c'.repeat(64) }], 'add', 'inbox');
  await store.save([{ id: 'capture0006', title: 'Seen once' }], 'add', 'discovery');
  for (const n of [4, 5, 6]) {
    const picture = jpeg('state' + n), video = 'capture000' + n;
    assert.deepEqual((await call('POST', '/capture', { video, title: 'YouTube', channel: 'C', images: [image(picture)] })).added, [video]);
    const row = await store.get(video);
    assert.equal(row.status, 'board'); assert.equal(row.data.imageHash, hashOf(picture)); assert.equal(row.data.channel, 'C'); assert.notEqual(row.data.title, 'YouTube');
  }
  assert.deepEqual((await store.get('capture0004')).data.tags, ['style-minimal']);
});

test('saving, tags and deleting work on a video and on a variant without touching the other', async () => {
  const [main, variant] = (await board('capture0002')).map((r) => r.id);
  for (const id of [main, variant]) {
    assert.deepEqual(await call('POST', '/save', { id, saved: true }), { status: 200, ok: true, id, saved: true });
    assert.deepEqual((await call('POST', '/tags', { id, tags: ['Style-Minimal ', 'style-minimal', 'text-number'] })).tags, ['style-minimal', 'text-number']);
  }
  assert.deepEqual((await board('capture0002')).map((r) => [r.saved, r.tags.length]), [[true, 2], [true, 2], [false, 0]]);
  assert.equal((await call('POST', '/save', { id: variant, saved: false })).saved, false);
  assert.deepEqual((await call('POST', '/delete', { ids: [variant] })).deleted, [variant]);
  assert.equal((await board('capture0002')).length, 2);
  assert.equal((await call('POST', '/tags', { id: variant, tags: [] })).status, 404);
  const again = (await store.db.query('select video_id,hash from tb2_variants where id=$1', [variant])).rows[0];
  const bytes = ['va', 'vb', 'vc'].map((s) => jpeg(s, 720, 404)).find((b) => hashOf(b) === again.hash);
  assert.deepEqual((await call('POST', '/capture', { video: 'capture0002', images: [image(bytes)] })).added, [variant], 'saving it again brings it back');
  assert.deepEqual((await call('POST', '/delete', { ids: ['capture0001'] })).deleted, ['capture0001']);
  assert.equal((await call('POST', '/save', { id: 'capture0001', saved: true })).status, 404);
});

test('only whole pictures of a sane size get in, and only from him', async () => {
  const send = (data, extra) => call('POST', '/capture', { video: 'capture0009', images: [{ data }], ...extra });
  const good = jpeg('good');
  for (const bad of [Buffer.from('<html>not a picture</html>'.repeat(4)), good.subarray(0, -2), jpeg('tiny', 120, 90), jpeg('huge', 9000, 9000), webp('cut', 640, 360).subarray(0, -1)])
    assert.equal((await send(bad.toString('base64'))).status, 400);
  assert.equal((await send('***')).status, 400); assert.equal((await send(undefined)).status, 400);
  assert.equal((await send(Buffer.alloc(5_300_000).toString('base64'))).status, 413);
  assert.equal((await send(good.toString('base64'), { video: '../../etc' })).status, 400);
  assert.equal((await send(good.toString('base64'), { images: [] })).status, 400);
  assert.equal((await send(good.toString('base64'), { images: Array(7).fill(image(good)) })).status, 400);
  assert.equal((await call('POST', '/capture', { video: 'capture0009', images: [image(good)] }, 'wrong')).status, 401);
  assert.equal(await store.get('capture0009'), null);
});

test('WebP and AVIF are kept as they came, under the same kind of name and with their real type', async () => {
  for (const [i, picture, type] of [[7, webp('variant', 720, 404), 'image/webp'], [8, avif('variant', 720, 404), 'image/avif']]) {
    uploads = [];
    assert.deepEqual(inspect(picture), { type, width: 720, height: 404 });
    assert.equal(inspect(picture.subarray(0, -1)), null, 'cut short');
    assert.deepEqual((await call('POST', '/capture', { video: `capture000${i}`, images: [image(picture)] })).added, [`capture000${i}`]);
    assert.deepEqual(uploads, [`${hashOf(picture)}.jpg ${type} public, max-age=31536000, immutable`]);
    assert.equal((await store.get(`capture000${i}`)).data.thumbnailUrl, `https://x.test/storage/v1/object/public/thumbnails/${hashOf(picture)}.jpg`);
  }
  assert.ok((await store.db.query("select 'image/avif' = any(allowed_mime_types) as ok from storage.buckets where id='thumbnails'")).rows[0].ok);
});

test('the extension can ask what is already there', async () => {
  assert.deepEqual((await call('GET', '/captured')).videos.sort(), ['capture0002', 'capture0004', 'capture0005', 'capture0006', 'capture0007', 'capture0008']);
  assert.deepEqual((await call('GET', '/captured?video=capture0002')).pictures.map((p) => p.id.slice(0, 11)), Array(3).fill('capture0002'));
  assert.deepEqual((await call('GET', '/captured?video=capture0009')).pictures, []);
});

test('light copies: the ones missing are listed, checked, stored for a year and never asked again', async () => {
  const { hashes } = await call('GET', '/light'), hash = hashes[0];
  assert.equal((await call('GET', '/light', undefined, '')).status, 401);
  assert.equal(new Set(hashes).size, hashes.length); assert.ok(hashes.length >= 6);
  const copies = { w640: webp('s', 640, 360).toString('base64'), w320: webp('s', 320, 180).toString('base64') };
  assert.equal((await call('POST', '/light', { hash, ...copies, w320: copies.w640 })).status, 400);
  assert.equal((await call('POST', '/light', { hash, ...copies, w640: jpeg('no', 640, 360).toString('base64') })).status, 400);
  assert.equal((await call('POST', '/light', { hash: 'f'.repeat(64), ...copies })).status, 404);
  uploads = []; storageStatus = 500;
  assert.equal((await call('POST', '/light', { hash, ...copies })).status, 500);
  assert.ok((await call('GET', '/light')).hashes.includes(hash), 'a failed upload is still pending');
  uploads = []; storageStatus = 200;
  assert.deepEqual(await call('POST', '/light', { hash, ...copies }), { status: 200, ok: true });
  assert.deepEqual(uploads.sort(), [320, 640].map((w) => `w${w}/${hash}.webp image/webp public, max-age=31536000, immutable`));
  assert.ok(!(await call('GET', '/light')).hashes.includes(hash));
  assert.equal((await store.db.query('select light from tb2_board where hash=$1', [hash])).rows[0].light, true);
});

const reopened = async (vid) => (await store.db.query('select was from tb2_reopened where video_id=$1 order by at', [vid])).rows.map((r) => r.was);

test('a rejected video he saves by hand goes to the board with its tags and its mark, and what it was is noted', async () => {
  const video = 'capture0010', picture = jpeg('rejected'), old = 'd'.repeat(64);
  await store.save([{ id: video, title: 'Old', tags: ['style-minimal'], thumbnailUrl: 'https://x.test/old.jpg', imageHash: old }], 'add', 'rejected');
  await store.favorite(video, true);
  const body = { video, title: 'YouTube', channel: 'C', images: [image(picture, true)] };
  assert.deepEqual(await call('POST', '/capture', body), { status: 200, ok: true, added: [video], existed: [] });
  const row = await store.get(video);
  assert.deepEqual([row.status, row.data.imageHash, row.data.title, row.data.tags], ['board', hashOf(picture), 'Old', ['style-minimal']]);
  assert.equal((await board(video))[0].saved, true);
  assert.deepEqual((await reopened(video)).map((w) => [w.status, w.deleted_at, w.data.imageHash]), [['rejected', null, old]]);
  assert.deepEqual((await call('POST', '/capture', body)).existed, [video]);
  assert.equal((await reopened(video)).length, 1, 'only noted when it changes');
});

test('one he deleted comes back only when he says so, as he left it', async () => {
  const video = 'capture0011', picture = jpeg('deleted'), body = { video, title: 'T', channel: 'C', images: [image(picture, true)] };
  await call('POST', '/capture', body); await call('POST', '/tags', { id: video, tags: ['style-minimal'] }); await call('POST', '/delete', { ids: [video] });
  const gone = (await store.get(video)).deleted_at;
  for (const restore of [undefined, false, 'yes'])
    assert.deepEqual(await call('POST', '/capture', { ...body, restore }), { status: 200, ok: true, added: [], existed: [], refused: 'deleted' });
  assert.deepEqual((await store.get(video)).deleted_at, gone); assert.deepEqual(await reopened(video), []);
  assert.deepEqual((await call('POST', '/capture', { ...body, restore: true })).added, [video]);
  assert.deepEqual((await board(video)).map((r) => [r.id, r.hash, r.tags]), [[video, hashOf(picture), ['style-minimal']]]);
  const [was] = await reopened(video);
  assert.equal(new Date(was.deleted_at).getTime(), new Date(gone).getTime()); assert.deepEqual([was.status, was.data.tags], ['board', ['style-minimal']]);
});

test('variants stay when the main picture is deleted, and the first one he picks later is the main one', async () => {
  const video = 'capture0012', [a, b, c, d] = ['wa', 'wb', 'wc', 'wd'].map((s) => jpeg(s, 720, 404)), id = (x) => `${video}.${hashOf(x).slice(0, 8)}`;
  // Neither is the one YouTube calls main: the first he chose is.
  assert.deepEqual((await call('POST', '/capture', { video, title: 'T', images: [image(b), image(a)] })).added, [video, id(a)]);
  assert.equal((await store.get(video)).data.imageHash, hashOf(b));
  await call('POST', '/tags', { id: id(a), tags: ['text-number'] });
  assert.deepEqual((await call('POST', '/delete', { ids: [video] })).deleted, [video]);
  assert.deepEqual((await board(video)).map((r) => [r.id, r.title, r.tags]), [[id(a), 'T', ['text-number']]]);
  assert.ok((await call('GET', '/captured')).videos.includes(video));
  assert.deepEqual((await call('GET', `/captured?video=${video}`)).pictures, [{ id: id(a), hash: hashOf(a) }]);
  assert.deepEqual(await call('POST', '/capture', { video, images: [image(a)] }), { status: 200, ok: true, added: [], existed: [id(a)] }, 'nothing to ask: it is there');
  assert.equal((await call('POST', '/capture', { video, images: [image(c), image(d)] })).refused, 'deleted');
  assert.deepEqual((await call('POST', '/capture', { video, restore: true, images: [image(c), image(d), image(a)] })), { status: 200, ok: true, added: [video, id(d)], existed: [id(a)] });
  assert.equal((await store.get(video)).data.imageHash, hashOf(c));
  assert.deepEqual((await board(video)).map((r) => r.hash).sort(), [a, c, d].map(hashOf).sort());
  assert.equal((await reopened(video))[0].data.imageHash, hashOf(b), 'the picture he deleted is still known');
});
