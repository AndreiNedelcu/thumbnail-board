import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, existsSync } from 'node:fs';
import { openLocalStore } from '../tools/local-store.mjs';
import { serve } from '../supabase/functions/board-v2/router.mjs';
import { routes } from '../supabase/functions/board-v2/capture.mjs';
import { board, API } from '../extension/board.js';
import '../extension/youtube.js';

const YouTube = globalThis.tbYouTube, ID = 'dQw4w9WgXcQ';
const custom = (n, id = ID, width = 720) => `https://i.ytimg.com/vi/${id}/hq720_custom_${n}.jpg?sqp=${width}&rs=x`;

test('finds the video in every kind of YouTube link and thumbnail', () => {
  for (const url of [`https://www.youtube.com/watch?v=${ID}&t=10`, `https://youtu.be/${ID}`, `https://m.youtube.com/shorts/${ID}`, `https://www.youtube.com/live/${ID}`, `https://i.ytimg.com/vi/${ID}/hqdefault.jpg`, custom(2)])
    assert.equal(YouTube.videoIdFrom(url), ID, url);
  for (const url of ['https://www.youtube.com/', 'https://www.youtube.com/@channel', `https://example.com/watch?v=${ID}`, 'not a url']) assert.equal(YouTube.videoIdFrom(url), null, url);
});

test('a thumbnail is a thumbnail, not a chapter, a short or a moving preview', () => {
  for (const name of ['hq720', 'maxresdefault', 'hqdefault', 'mqdefault_live', 'hq720_custom_3', 'sddefault_custom_1']) assert.deepEqual(YouTube.pictureFrom(`https://i.ytimg.com/vi/${ID}/${name}.jpg?sqp=1`), { id: ID, name });
  for (const url of [`https://i.ytimg.com/vi/${ID}/hqdefault_27333.jpg`, `https://i.ytimg.com/vi/${ID}/oar2.jpg`, `https://i.ytimg.com/an_webp/${ID}/mqdefault_6s.webp`, 'https://yt3.ggpht.com/a.jpg', '', undefined]) assert.equal(YouTube.pictureFrom(url), null, url);
});

/** YouTube as it answers: each visit shows one of the pictures under test. */
function youtube(show, visits = []) {
  return Object.assign(async (url, options) => {
    assert.equal(options.credentials, 'omit', 'never with his account');
    const n = visits.push(JSON.parse(options.body).query) - 1, name = show(n);
    if (name === 403) return new Response('no', { status: 403 });
    const pictures = name ? [{ url: custom(name, ID, 360), width: 360 }, { url: custom(name), width: 720 }] : [{ url: `https://i.ytimg.com/vi/${ID}/hq720.jpg`, width: 720 }];
    return Response.json({ contents: [{ videoRenderer: { videoId: 'anotherone1', thumbnail: { thumbnails: [{ url: custom(9, 'anotherone1'), width: 720 }] } } }, { videoRenderer: { videoId: ID, thumbnail: { thumbnails: pictures } } }] });
  }, { visits });
}
// Pictures made of one colour: the number in the name is what is drawn; the main one is the same as the first of the test.
const read = async (url) => {
  const { name } = YouTube.pictureFrom(url), n = Number(name.match(/custom_(\d)/)?.[1] || 1);
  return { url, width: name === 'maxresdefault' ? 1280 : /sqp=360/.test(url) ? 360 : 720, tiny: new Float32Array(32 * 18 * 3).fill(n * 50) };
};

test('without a test: two visits, one picture, in its best size', async () => {
  const fetcher = youtube(() => null), changes = [];
  const list = await YouTube.pictures(ID, { seen: `https://i.ytimg.com/vi/${ID}/hq720.jpg?sqp=360`, fetcher, read, changed: (l) => changes.push(l.length) });
  assert.equal(fetcher.visits.length, 2); assert.deepEqual(changes, [1]); assert.equal(list.length, 1); assert.equal(list[0].width, 1280);
});

test('with a test: the one he sees first, the rest once each, and it stops when it has the three', async () => {
  const fetcher = youtube((n) => [2, 2, 1, 3][n] || 1);
  const list = await YouTube.pictures(ID, { seen: custom(2, ID, 360), fetcher, read });
  assert.equal(fetcher.visits.length, 6); assert.deepEqual(list.map((p) => [p.tiny[0] / 50, p.width]), [[2, 720], [1, 1280], [3, 720]]);
  assert.equal(new Set(fetcher.visits).size, 2, 'both ways of searching take turns');
});

test('a test of two pictures ends after ten visits', async () => {
  const fetcher = youtube((n) => 1 + (n % 2));
  assert.equal((await YouTube.pictures(ID, { fetcher, read })).length, 2); assert.equal(fetcher.visits.length, 10);
});

test('when YouTube refuses it does not insist, and what he sees is still there', async () => {
  const fetcher = youtube(() => 403);
  const seen = `https://i.ytimg.com/vi/${ID}/hq720.jpg`, rest = { until: 0 };
  assert.equal((await YouTube.pictures(ID, { seen, fetcher, read, rest })).length, 1); assert.equal(fetcher.visits.length, 2);
  assert.equal((await YouTube.pictures(ID, { seen, fetcher, read, rest })).length, 1); assert.equal(fetcher.visits.length, 2, 'the next save does not ask at all');
  rest.until = Date.now() - 1;
  await YouTube.pictures(ID, { seen, fetcher, read, rest }); assert.equal(fetcher.visits.length, 4, 'and later it tries again');
  const later = youtube((n) => (n < 2 ? 2 : 403));
  assert.equal((await YouTube.pictures(ID, { fetcher: later, read, rest: { until: 0 } })).length, 2); assert.equal(later.visits.length, 6);
});

test('a thumbnail changed a moment ago is saved as he saw it', async () => {
  const old = `https://i.ytimg.com/vi/${ID}/hq720.jpg?sqp=old`;
  const list = await YouTube.pictures(ID, { seen: old, fetcher: youtube(() => null), read: async (url) => ({ ...(await read(url)), tiny: new Float32Array(32 * 18 * 3).fill(url === old ? 200 : 10) }) });
  assert.deepEqual(list.map((p) => p.url), [old]);
});

test('a video with no picture at all says so', async () => {
  await assert.rejects(YouTube.pictures(ID, { fetcher: youtube(() => null), read: async () => null }), /No picture/);
});

test('one changed word is another picture, another size is not', () => {
  const a = new Float32Array(32 * 18 * 3).fill(120), word = a.slice(), size = a.map((v, i) => v + (i % 7) - 3);
  for (let i = 0; i < 6 * 3; i++) word[300 + i] = 200;
  assert.equal(YouTube.same({ tiny: a }, { tiny: word }), false); assert.equal(YouTube.same({ tiny: a }, { tiny: size }), true);
});

// ---- The board's side, against the real API on a local database.
const area = (values = {}) => ({ values, get: async (keys) => Object.fromEntries([].concat(keys).filter((k) => k in values).map((k) => [k, values[k]])), set: async (v) => { Object.assign(values, v); } });
const jpeg = (seed) => Buffer.from([0xff, 0xd8, 0xff, 0xc0, 0, 11, 8, 2, 208, 5, 0, 1, 1, 0x11, 0, ...Buffer.from(seed), 0xff, 0xd9]).toString('base64');
let store, api, calls = 0;
before(async () => {
  store = await openLocalStore();
  const rpc = store.rpc.bind(store);
  store.rpc = async (name, args) => {
    if (!name.startsWith('tb2_')) return rpc(name, args);
    const keys = Object.keys(args), values = keys.map((k) => (['info', 'pictures', 'change'].includes(k) ? JSON.stringify(args[k]) : args[k]));
    return (await store.db.query(`select public.${name}(${keys.map((k, i) => `${k} => $${i + 1}`)}) as result`, values)).rows[0].result;
  };
  store.uploadImage = async (_, hash) => `https://x.test/${hash}.jpg`;
  const run = serve({ store, authToken: 'test-only-token', routes });
  api = (url, options) => { calls++; assert.ok(url.startsWith(API)); return run(new Request(url, options)); };
});
after(async () => store?.db.close());

test('the token of the older extension keeps working; without one or with a wrong one nothing is saved', async () => {
  const body = { video: 'extension01', title: 'T', images: [{ data: jpeg('a'), main: true }] };
  const save = (values) => board({ local: area(values), session: area(), fetcher: api }).save({ body });
  assert.deepEqual(await save({}), { ok: false, token: true, msg: 'Token needed' });
  assert.equal((await save({ tbToken: 'wrong' })).token, true);
  assert.equal(await store.get('extension01'), null);
  assert.deepEqual(await save({ tbAuthToken: 'test-only-token' }), { ok: true, added: ['extension01'], existed: [] });
  const local = area(), tb = board({ local, session: area(), fetcher: api });
  assert.equal(await tb.use('wrong'), false); assert.deepEqual(local.values, {});
  assert.equal(await tb.use('test-only-token'), true); assert.deepEqual(local.values, { tbToken: 'test-only-token' });
});

test('it knows what is on the board and what he saw, and asks for the list once every five minutes', async () => {
  let time = 1e9;
  const tb = board({ local: area({ tbToken: 'test-only-token' }), session: area(), fetcher: api, now: () => time });
  calls = 0;
  assert.equal((await tb.state({ id: 'extension01' })).saved, true); assert.equal((await tb.state({ id: 'extension02' })).saved, false);
  assert.equal(calls, 1);
  await tb.save({ body: { video: 'extension02', images: [{ data: jpeg('b') }] } });
  assert.equal((await tb.state({ id: 'extension02' })).saved, true); assert.equal(calls, 2);
  time += 6 * 60_000; await tb.state({ id: 'extension02' }); assert.equal(calls, 3);
  await tb.seen({ id: ID, url: custom(2) }); assert.equal((await tb.state({ id: ID })).seen, custom(2));
  assert.match((await tb.pictures({ id: 'extension01' }))[0], /\/public\/thumbnails\/[0-9a-f]{64}\.jpg$/);
});

test('one he deleted is not saved, nor taken as saved, until he says it comes back', async () => {
  const session = area(), tb = board({ local: area({ tbToken: 'test-only-token' }), session, fetcher: api });
  const body = { video: 'extension03', images: [{ data: jpeg('c'), main: true }] };
  await tb.save({ body }); await store.delete(['extension03']); session.values.at = 0; session.values.videos = [];
  assert.equal((await tb.save({ body })).refused, 'deleted');
  assert.equal((await tb.state({ id: 'extension03' })).saved, false);
  assert.deepEqual(await tb.save({ body: { ...body, restore: true } }), { ok: true, added: ['extension03'], existed: [] });
  assert.equal((await tb.state({ id: 'extension03' })).saved, true);
});

test('without connection it says so and breaks nothing', async () => {
  const tb = board({ local: area({ tbToken: 'x' }), session: area(), fetcher: async () => { throw new Error('offline'); } });
  assert.deepEqual(await tb.save({ body: {} }), { ok: false, msg: 'No connection' });
  assert.deepEqual(await tb.state({ id: ID }), { saved: false, seen: undefined }); assert.deepEqual(await tb.pictures({ id: ID }), []);
});

test('the manifest names files that exist and asks for nothing more than it uses', () => {
  const manifest = JSON.parse(readFileSync('extension/manifest.json', 'utf8'));
  for (const file of [manifest.background.service_worker, ...manifest.content_scripts[0].js, manifest.options_page, ...Object.values(manifest.icons)]) assert.ok(existsSync('extension/' + file), file);
  assert.deepEqual(manifest.permissions, ['storage', 'contextMenus', 'scripting']);
  assert.ok(manifest.host_permissions.some((h) => API.startsWith(h.replace('*', ''))));
});
