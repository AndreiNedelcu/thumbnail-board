import { test, beforeEach, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import { openInbox } from '../tools/v2-inbox-local.mjs';
import { serve } from '../supabase/functions/board-v2/router.mjs';
import { routes, choose, short } from '../supabase/functions/board-v2/inbox.mjs';
import { median, pace, searchText, seconds } from '../supabase/functions/board-v2/inbox-collect.mjs';

const DAY = 86400000, ago = (days) => new Date(Date.now() - days * DAY).toISOString();
const channel = (n) => 'UC' + String(n).padStart(22, '0'), vid = (n) => 'v' + String(n).padStart(10, '0'), hash = (n) => n.toString(16).padStart(64, '0');
const jpeg = (n) => Uint8Array.from([255, 216, 255, 192, 0, 17, 8, 720 >> 8, 720 & 255, 1280 >> 8, 1280 & 255, 3, 1, 0, 2, 0, 3, 0, n >> 8, n & 255, 255, 217]);
let store, call, tube;

/** YouTube as the collector sees it: channels[id] = [{ id, days, views }] */
function youtube() {
  const t = { channels: {}, search: [], calls: [], fail: null, byId: new Map() };
  t.fetch = async (url, options = {}) => {
    const u = new URL(url), p = u.searchParams, json = (items, status = 200) => new Response(JSON.stringify(items), { status });
    if (u.hostname === 'img.youtube.com') return new Response(jpeg(Number(u.pathname.split('/')[2].slice(1))), { headers: { 'content-type': 'image/jpeg' } });
    if (u.hostname === 'www.youtube.com') return { url: String(url).replace('/shorts/', t.shorts?.has(u.pathname.split('/')[2]) ? '/shorts/' : '/watch/') };
    assert.equal(u.hostname, 'www.googleapis.com'); t.calls.push(u.pathname.split('/').pop());
    if (t.fail) { const f = t.fail(u); if (f) return json({ error: { errors: [{ reason: f.reason }] } }, f.status); }
    if (u.pathname.endsWith('/search')) return json({ items: t.search.map((c) => ({ snippet: { channelId: c, channelTitle: 'Near ' + c.slice(-2) } })) });
    if (u.pathname.endsWith('/playlistItems')) return json({ items: (t.channels['UC' + p.get('playlistId').replace(/^UU(LF)?/, '')] || []).map((v) => ({ contentDetails: { videoId: v.id } })) });
    const all = Object.entries(t.channels).flatMap(([c, list]) => list.map((v) => [v.id, { ...v, c }])), byId = new Map([...t.byId, ...all]);
    return json({ items: p.get('id').split(',').filter((id) => byId.has(id)).map((id) => { const v = byId.get(id); return { id, snippet: { publishedAt: ago(v.days ?? 400), channelId: v.c, title: 'Title ' + id, channelTitle: v.name || 'Channel ' + v.c.slice(-2) }, statistics: { viewCount: String(v.views ?? 1000) }, contentDetails: { duration: v.length || 'PT10M' } }; }) });
  };
  return t;
}

const board = (n, extra = {}) => store.save([{ id: vid(n), title: 'Kept thumbnail ' + n, channel: 'Kept', tags: [], imageHash: hash(n), thumbnailUrl: 'x', ...extra }]);
const state = async (id) => (await store.db.query('select * from tb2_candidates where id=$1', [id])).rows[0];
/** Candidates straight into the pool. */
const put = (list) => store.rpc('tb2_inbox_add', { p: { items: list.map((n) => (typeof n === 'number' ? { n } : n)).map(({ n, ...x }) => ({ id: vid(n), channel_id: channel(n), channel: 'C' + n, title: 'T' + n, published_at: ago(1), views: 1500, pace: 1, hash: hash(n), image_url: `/p/${n}.jpg`, width: 1280, height: 720, kb: 150, ...x })) } });
const rank = (scores, near = {}) => call('POST', '/inbox/rank', { scores, near });
const inbox = async () => (await call('GET', '/inbox')).items;

beforeEach(async () => {
  store = await openInbox(); store.uploadImage = async (bytes, h) => `/p/${h}.jpg`; tube = youtube();
  const run = serve({ store, authToken: 't', env: { youtubeKey: 'key' }, routes, fetcher: (...a) => tube.fetch(...a) });
  call = async (method, path, body, token = 't') => {
    const r = await run(new Request('https://x.test/board-v2' + path, { method, headers: { 'X-Auth-Token': token }, body: body && JSON.stringify(body) })), value = await r.json();
    return r.status === 200 ? value : { status: r.status, ...value };
  };
});
afterEach(() => store.db.close());

test('everything of the inbox is private', async () => {
  for (const [m, p] of [['GET', '/inbox'], ['GET', '/inbox/rank'], ['POST', '/inbox/decide'], ['POST', '/collect'], ['POST', '/inbox/rank']]) assert.equal((await call(m, p, m === 'POST' ? {} : undefined, 'bad')).status, 401);
});

test('a run finds the channel of a kept thumbnail, then brings its new videos with their pictures', async () => {
  await board(1); tube.byId.set(vid(1), { c: channel(1), name: 'Kept' });
  tube.channels[channel(1)] = [{ id: vid(1), days: 100 }, { id: vid(2), days: 2, views: 5000 }, { id: vid(3), days: 80 }, { id: vid(4), days: 30 }, { id: vid(5), days: 60 }];
  const first = await call('POST', '/collect'); assert.equal(first.names, 1); assert.equal(first.added, 0);
  const second = await call('POST', '/collect'); assert.equal(second.channels, 1); assert.equal(second.added, 2); assert.equal(second.units, 2);
  assert.deepEqual((await inbox()).map((i) => i.id).sort(), [vid(2), vid(4)]);
  const c = await state(vid(2)); assert.equal(c.width, 1280); assert.match(c.image_url, /^\/p\/[0-9a-f]{64}\.jpg$/); assert.ok(c.pace > 1);
  const third = await call('POST', '/collect'); assert.equal(third.channels, 0, 'once a day');
  await store.db.query("update tb2_channels set visited_at = now() - interval '1 day'");
  assert.equal((await call('POST', '/collect')).added, 0, 'nothing twice');
});

test('only what is named is decided, and what was decided never comes back', async () => {
  await put([1, 2, 3]);
  const r = await call('POST', '/inbox/decide', { keep: [vid(1)], drop: [vid(2)] });
  assert.deepEqual([r.kept, r.dropped, r.missing], [[vid(1)], [vid(2)], []]);
  assert.deepEqual((await inbox()).map((i) => i.id), [vid(3)]);
  const row = await store.get(vid(1)); assert.equal(row.status, 'board'); assert.equal(row.data.imageHash, hash(1)); assert.equal(row.data.views, '1.5K'); assert.ok(row.data.approvedAt); assert.deepEqual(row.data.tags, []);
  assert.equal((await store.db.query('select count(*)::int as n from tb_jobs')).rows[0].n, 0, 'its picture is already ours');
  await put([1, 2]); assert.deepEqual((await inbox()).map((i) => i.id), [vid(3)]);
  await store.delete([vid(1)]); await put([1]); assert.deepEqual((await inbox()).map((i) => i.id), [vid(3)]);
  await board(3); assert.equal((await inbox()).length, 0, 'added by hand meanwhile');
});

test('a wrong decision is refused whole', async () => {
  await put([1]);
  for (const body of [{}, { keep: 'x' }, { keep: ['no'] }, { keep: [vid(1)], drop: [vid(1)] }]) assert.equal((await call('POST', '/inbox/decide', body)).status, 400);
  assert.deepEqual((await call('POST', '/inbox/decide', { keep: [vid(9)] })).missing, [vid(9)]);
  assert.equal((await inbox()).length, 1);
});

test('refused here and saved by hand later: it counts as kept', async () => {
  await put([1]); await call('POST', '/inbox/decide', { drop: [vid(1)] }); await board(1); await call('POST', '/collect');
  assert.equal((await state(vid(1))).state, 'kept'); const d = await call('GET', '/inbox/rank?all=1'); assert.deepEqual([d.no.length, d.kept.map((k) => k.k)], [0, [2]]);
});

test('what waits in the old inbox moves in, and a decision reaches it', async () => {
  await store.save([1, 2, 3].map((n) => ({ id: vid(n), title: 'Old ' + n, channel: 'C', channelId: channel(n), imageHash: hash(n), thumbnailUrl: 'x', viewsRaw: 10 })), 'add', 'inbox');
  await call('POST', '/collect'); assert.equal((await inbox()).length, 3);
  await call('POST', '/inbox/decide', { keep: [vid(1)], drop: [vid(2)] });
  assert.deepEqual([(await store.get(vid(1))).status, (await store.get(vid(2))).status, (await store.get(vid(3))).status], ['board', 'rejected', 'inbox']);
  await store.decide([vid(3)], 'rejected'); await call('POST', '/collect'); assert.equal((await inbox()).length, 0, 'decided on the old page');
});

test('it never fills up: better ones push out the worst nobody has looked at', async () => {
  await put(Array.from({ length: 230 }, (_, n) => n + 1));
  await call('POST', '/inbox/decide', { seen: [vid(1)] });
  const r = await rank(Object.fromEntries(Array.from({ length: 230 }, (_, n) => [vid(n + 1), .1 + n / 1000])));
  assert.equal(r.ranked, 230); assert.equal(r.pushed, 29); assert.equal(r.freed, 29);
  assert.equal((await state(vid(1))).state, 'open', 'he has seen it: it waits for him'); assert.equal((await state(vid(2))).state, 'out'); assert.equal((await state(vid(230))).state, 'open');
  await put([500]); await rank({ [vid(500)]: .9 });
  assert.equal((await inbox())[0].id, vid(500)); assert.equal((await state(vid(31))).state, 'out');
  await put([2]); assert.equal((await state(vid(2))).state, 'out', 'and it does not come back');
});

test('a picture is only freed when nothing uses it', async () => {
  await board(7, { imageHash: hash(1) }); await put([2, 3]);
  await store.db.query(`insert into tb2_candidates(id,hash,image_url,state) values('${vid(1)}','${hash(1)}','x','out')`);
  const r = await rank({ [vid(2)]: .001, [vid(3)]: .5 });
  assert.equal(r.freed, 1); assert.deepEqual(store.removed, [`${hash(2)}.jpg`, `w640/${hash(2)}.webp`, `w320/${hash(2)}.webp`]);
  assert.deepEqual((await call('POST', '/inbox/decide', { keep: [vid(2)] })).missing, [vid(2)], 'without its picture it is not put on the board');
  assert.equal((await rank({ [vid(3)]: .5 })).freed, 0);
});

test('the same picture twice is one candidate', async () => {
  await put([1]); await put([{ n: 2, hash: hash(1) }]); await board(5); await put([{ n: 6, hash: hash(5) }]);
  assert.deepEqual((await inbox()).map((i) => i.id), [vid(1)]);
});

test('best first and varied: two of a channel, one of each look, then what he left undecided', () => {
  const o = (id, channel_id, near = [], seen = false) => ({ id, channel_id, near, seen });
  assert.deepEqual(choose([o('a', 1), o('b', 1), o('c', 1), o('d', 2, ['a']), o('e', 3, [], true), o('f', 4)]).map((x) => x.id), ['a', 'b', 'f', 'c', 'd', 'e']);
  assert.deepEqual(choose([o('a', 1, [], true), o('b', 2, ['a'], true), o('c', 3, [], true)]).map((x) => x.id), ['a', 'c', 'b'], 'the seen ones too');
  assert.equal(choose(Array.from({ length: 90 }, (_, n) => o(n, n >> 3))).length, 90); // all of them, the first of each channel first
});

test('the ranking decides the order; until then the channel he keeps from goes first; old ones lose weight', async () => {
  for (const n of [11, 12, 13]) await board(n, { channelId: channel(1) });
  await call('POST', '/collect'); await put([{ n: 1 }, { n: 2 }]);
  assert.deepEqual((await inbox()).map((i) => i.id), [vid(1), vid(2)]);
  assert.equal((await call('GET', '/inbox/rank')).open.length, 2);
  await rank({ [vid(1)]: .1, [vid(2)]: .15 }); assert.deepEqual((await inbox()).map((i) => i.id), [vid(2), vid(1)]);
  await store.db.query("update tb2_candidates set found_at = now() - interval '30 days' where id = $1", [vid(2)]);
  assert.deepEqual((await inbox()).map((i) => i.id), [vid(1), vid(2)]);
  assert.deepEqual(await call('GET', '/inbox/rank'), { due: false });
  await call('POST', '/inbox/decide', { drop: [vid(2)] });
  const again = await call('GET', '/inbox/rank'); assert.equal(again.due, true, 'it learns from the decision');
  assert.deepEqual(again.no.map((x) => [x.id, x.k]), [[vid(2), 1]]); assert.equal(again.kept.length, 3);
});

test('new channels are looked for near what he keeps and only stay if their look is his', async () => {
  await board(1, { channelId: channel(1) }); tube.search = [channel(1), channel(2), channel(3), channel(4)];
  for (const c of [2, 3]) tube.channels[channel(c)] = [1, 2, 3, 4, 5, 6].map((k) => ({ id: vid(c * 100 + k), days: k * 5, views: 50000 }));
  tube.channels[channel(4)] = [{ id: vid(401), days: 5, views: 90 }];
  const first = await call('POST', '/collect'); assert.equal(first.near, 3); assert.equal(first.searches, 1);
  const second = await call('POST', '/collect'); assert.equal(second.pictures, 8, 'four of each, none of the tiny one'); assert.equal(second.searches, 0, 'one search for each kept thumbnail');
  await rank(Object.fromEntries([1, 2, 3, 4].flatMap((k) => [[vid(200 + k), k === 1 ? .2 : .01], [vid(300 + k), .01]])));
  await call('POST', '/collect');
  const states = Object.fromEntries((await store.db.query('select id, state from tb2_channels')).rows.map((r) => [r.id, r.state]));
  assert.deepEqual([1, 2, 3, 4].map((n) => states[channel(n)]), ['follow', 'follow', 'paused', 'paused']);
});

test('an old rejection does not rule a channel out: it used to come with approving another; many do', async () => {
  await board(1, { channelId: channel(1) }); tube.search = [channel(2), channel(3)];
  tube.channels[channel(2)] = [{ id: vid(201), days: 5, views: 50000 }];
  const old = (n, c) => ({ id: vid(n), channel: 'x', channelId: channel(c), imageHash: hash(n), thumbnailUrl: 'x' });
  await store.save([old(20, 2), ...Array.from({ length: 13 }, (_, n) => old(30 + n, 3))], 'add', 'rejected');
  assert.equal((await call('POST', '/collect')).near, 2);
  assert.equal((await call('POST', '/collect')).channels, 1);
  assert.deepEqual((await store.db.query("select id, state from tb2_channels where source = 'near' order by id")).rows.map((r) => r.state), ['trial', 'paused']);
});

test('blocked channels and the ones he always refuses are left alone', async () => {
  await board(1, { channelId: channel(1) }); await board(2, { channelId: channel(2) });
  await store.setSetting('blocked_channels', [{ channelId: channel(1) }]);
  await store.db.query("insert into tb2_channels(id,source,state) values($1,'near','follow')", [channel(3)]);
  await put([1, ...Array.from({ length: 7 }, (_, n) => ({ n: 50 + n, channel_id: channel(3) }))]);
  await call('POST', '/inbox/decide', { drop: Array.from({ length: 7 }, (_, n) => vid(50 + n)) });
  assert.equal((await call('POST', '/collect')).channels, 1);
  assert.equal((await inbox()).length, 0, 'what was waiting from a blocked channel goes too');
});

test('out of quota it stops at once and tries those channels again', async () => {
  await board(1, { channelId: channel(1) }); await board(2, { channelId: channel(2) }); tube.fail = () => ({ status: 403, reason: 'quotaExceeded' });
  const r = await call('POST', '/collect'); assert.equal(r.stopped, true); assert.equal(r.searches, 0);
  const left = (await store.db.query('select extract(epoch from now() - visited_at)::int / 3600 as h from tb2_channels')).rows.map((x) => x.h); assert.deepEqual(left, [20, 20]);
});

test('without the list of long videos it reads the whole one and leaves Shorts out', async () => {
  await board(1, { channelId: channel(1) }); tube.shorts = new Set([vid(3)]);
  tube.channels[channel(1)] = [{ id: vid(2), days: 2 }, { id: vid(3), days: 2, length: 'PT2M' }, { id: vid(4), days: 2, length: 'PT40S' }, { id: vid(5), days: 2, length: 'PT3M' }];
  tube.fail = (u) => (u.searchParams.get('playlistId') || '').startsWith('UULF') && { status: 404, reason: 'playlistNotFound' };
  await call('POST', '/collect'); assert.deepEqual((await inbox()).map((i) => i.id).sort(), [vid(2), vid(5)]);
});

test('small helpers', () => {
  assert.equal(median([3, 1, 2]), 2); assert.equal(median([]), null); assert.equal(seconds('PT1H2M3S'), 3723); assert.equal(seconds('P1DT1S'), 86401);
  assert.equal(searchText('How MCP Works?? 🤯 | Full Course'), 'How MCP Works'); assert.equal(searchText('AI - the complete story'), 'AI - the complete story');
  assert.equal(pace({ published_at: ago(20), views: 300 }, 100, Date.now()), 3); assert.equal(pace({ published_at: ago(.2), views: 300 }, 100, Date.now()), null);
  assert.deepEqual([short(null), short(999), short(1500), short(2000000)], ['', '999', '1.5K', '2M']);
});

test('the Mac step: ends at once when there is nothing new, and weighs channels as the database does', async () => {
  const { createServer } = await import('node:http'), { execFile } = await import('node:child_process'), { promisify } = await import('node:util');
  const python = (...args) => promisify(execFile)('python3', args, { env: { ...process.env, TB_AUTH_TOKEN: 't' } }).then((r) => r.stdout.trim());
  const tool = new URL('../tools/v2-inbox-rank.py', import.meta.url).pathname.replace(/%20/g, ' ');
  const server = createServer((req, res) => res.end(req.headers['x-auth-token'] === 't' ? '{"due":false}' : '{}')); await new Promise((r) => server.listen(0, '127.0.0.1', r));
  try { assert.equal(await python(tool, '--api', `http://127.0.0.1:${server.address().port}`), 'nothing to rank'); } finally { server.close(); }

  await board(1, { channelId: channel(1) }); await board(2, { channelId: channel(1) });
  await store.save([3, 4, 5].map((n) => ({ id: vid(n), channel: 'x', channelId: channel(1), imageHash: hash(n), thumbnailUrl: 'x' })), 'add', 'rejected');
  await call('POST', '/collect'); await put([{ n: 6, channel_id: channel(1) }, { n: 7, channel_id: channel(1) }]); await call('POST', '/inbox/decide', { drop: [vid(6)] });
  const d = await call('GET', '/inbox/rank'), sql = (await store.db.query('select weight from tb2_channel_taste where id=$1', [channel(1)])).rows[0].weight;
  const code = 'import runpy,json,sys;t=runpy.run_path(sys.argv[1]);d=json.loads(sys.argv[2]);[i.update(liked=x=="kept") for x in ("kept","no") for i in d[x]];print(t["weights"](d["kept"],d["no"],d["open"])[0], t["weights"](d["kept"],d["no"],d["kept"],own=1)[0])';
  const [mac, honest] = (await python('-c', code, tool, JSON.stringify(d))).split(' ').map(Number);
  assert.ok(Math.abs(mac - sql) < 1e-6 && Math.abs(sql - 3 / 5.75) < 1e-6); assert.equal(honest, mac, 'a hand-kept one is never tested, so it stays');
});
