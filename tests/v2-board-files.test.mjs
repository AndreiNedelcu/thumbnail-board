import { test, before, after, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import { gunzipSync } from 'node:zlib';
import { openStore } from './v2-web-server.mjs';
import { serve } from '../supabase/functions/board-v2/router.mjs';
import { routes as search } from '../supabase/functions/board-v2/search.mjs';
import { routes as capture } from '../supabase/functions/board-v2/capture.mjs';
import { publish } from '../supabase/functions/board-v2/publish.mjs';

// The board as files behind the CDN: that they say what the database says, that they are written again when it changes, and that a visit draws with them.
const id = (n) => `video${String(n).padStart(6, '0')}`, hash = (n) => String(n).padStart(64, '0'), realFetch = globalThis.fetch;
let store, api, files, calls, cdn; const kept = new Map(), rows = async (sql, values) => (await store.db.query(sql, values)).rows, wait = (ms) => new Promise((r) => setTimeout(r, ms));
const bucket = async (url, { method, body, headers }) => { const name = url.split('/object/search/')[1]; calls.push(`${method} ${name}`); if (method === 'DELETE') files.delete(name); else files.set(name, { body: Buffer.from(body), headers }); return new Response('{}'); };
const write = () => publish({ store, fetcher: bucket }), now = () => JSON.parse(gunzipSync(files.get('now.bin').body)), list = (name = now().board) => JSON.parse(gunzipSync(files.get(name).body)), board = async () => (await (await api(new Request('http://x.test/board-v2/board'))).json()).items;
before(async () => {
  store = await openStore(); store.url = 'http://storage.test'; store.key = 'k'; files = new Map(); calls = [];
  await store.save(Array.from({ length: 70 }, (_, n) => ({ id: id(n), title: `Thumbnail ${n}`, channel: 'C', imageHash: hash(n), imageWidth: 1280, imageHeight: 720 })));
  api = serve({ store, authToken: 't', routes: { ...search, ...capture }, fetcher: bucket });
  Object.assign(globalThis, { addEventListener() {}, document: { addEventListener() {}, visibilityState: 'visible' }, localStorage: { getItem: (k) => kept.get(k) ?? null, setItem: (k, v) => kept.set(k, v), removeItem: (k) => kept.delete(k) } });
  globalThis.fetch = async (url, options) => {
    calls.push(String(url).replace(/^.*(board-v2|public\/search)/, '')); const name = String(url).match(/\/public\/search\/(.+)$/)?.[1];
    if (name) { const file = name === 'now.bin' && cdn ? { body: cdn } : files.get(name); return file ? new Response(file.body) : new Response('', { status: 404 }); }
    return api(new Request(new URL(url, 'http://x.test'), options));
  };
});
after(async () => { globalThis.fetch = realFetch; await store?.db.close(); });
beforeEach(() => { calls = []; cdn = null; });

test('they have what /board gives, but for the stars, and are written only when something changed', async () => {
  await store.rpc('tb2_rate', { item: id(3), value: 5 });
  assert.deepEqual(await write(), { ok: true, published: 1 }); const all = await board(); assert.equal(all.find((x) => x.id === id(3)).r, 5);
  assert.deepEqual(list(), all.map(({ r, ...x }) => x)); assert.deepEqual(now().items, list().slice(0, 60)); assert.deepEqual(Object.keys(now()).sort(), ['at', 'board', 'items', 'words']); assert.ok(!/"r":|inbox|tags/.test(JSON.stringify(now())));
  assert.deepEqual(calls, [`POST ${now().board}`, 'POST now.bin'], 'first the list, and then who says it is there'); assert.match(files.get(now().board).headers['Cache-Control'], /immutable/); assert.doesNotMatch(files.get('now.bin').headers['Cache-Control'], /immutable|no-cache/);
  calls = []; assert.deepEqual(await write(), { ok: true, published: 0 }); assert.deepEqual(calls, []);
});

test('nothing is put on his tables: they are only read', async () => {
  const on = await rows(`select c.relname, t.tgname from pg_trigger t join pg_class c on c.oid = t.tgrelid where not t.tgisinternal and c.relname like 'tb\\_%'`); assert.deepEqual(on.map((t) => `${t.relname} ${t.tgname}`), ['tb_videos tb_queue_assets'], 'the one that was there');
});

test('whoever changes something the list shows, the mark is another and it is written again', async () => {
  const waits = async () => (await store.rpc('tb2_now')).busy;
  for (const [what, act, shown] of [
    ['saved', () => store.favorite(id(5), true), true], ['another instead of that one', () => rows(`with gone as (delete from tb_favorites) insert into tb_favorites(video_id) values ('${id(10)}')`), true], ['not saved', () => store.favorite(id(10), false), true], ['only its place', () => rows(`update tb_videos set position = default where id = '${id(12)}'`), true], ['the title', () => store.save([{ id: id(5), title: 'Another' }], 'update'), true], ['deleted', () => store.delete([id(6)]), true],
    ['captured', () => store.save([{ id: 'captured001', title: 'New', imageHash: hash(900), imageWidth: 1280, imageHeight: 720 }]), true], ['a light copy', () => rows(`select tb2_light('${hash(900)}')`), true], ['a variant', () => rows(`insert into tb2_variants(id, video_id, hash) values ('captured001.abcdef01', 'captured001', '${hash(900)}')`), true],
    ['sent back to the inbox', () => rows(`select tb2_reopen(array['${id(13)}'], 'rejected')`), true], ['a variant saved', () => rows(`update tb2_variants set saved_at = now()`), true], ['a variant deleted', () => rows(`update tb2_variants set deleted_at = now()`), true],
    ['tags, that move its date', () => store.save([{ id: id(5), tags: ['x'] }], 'update'), true], ['the old inbox', () => store.save([{ id: 'inbox000001', title: 'x' }], 'add', 'inbox'), false], ['kept from it', () => store.decide(['inbox000001'], 'board'), true], ['stars', () => store.rpc('tb2_rate', { item: id(5), value: 2 }), false],
  ]) { const before = files.get('now.bin'); await act(); assert.equal(await waits(), shown, what); await write(); assert.equal(await waits(), false); assert.deepEqual(list(), (await board()).map(({ r, ...x }) => x), what); assert.equal(files.get('now.bin') !== before, shown, what); }
  assert.equal(list()[0].id, 'inbox000001');
});

test('one at a time, and what changes meanwhile is written too', async () => {
  await store.favorite(id(7), true); const turn = await store.rpc('tb2_publish_start', {}); assert.equal(await store.rpc('tb2_publish_start', {}), null); assert.equal((await write()).published, 0);
  await store.favorite(id(8), true); assert.equal((await store.rpc('tb2_publish_done', { mine: turn.turn, file: 'x.bin', made: turn.at, seen: turn.mark })).more, true); await write(); assert.equal(list().find((x) => x.id === id(8)).s, 1);
  await store.favorite(id(7), false); const lost = await store.rpc('tb2_publish_start', {}); await rows(`update tb2_publishing set since = now() - interval '3 minutes'`); assert.equal((await write()).published, 1, 'one that died does not stop the next');
  assert.equal(await store.rpc('tb2_publish_done', { mine: lost.turn, file: 'y.bin', made: lost.at, seen: lost.mark }), null); assert.equal((await rows(`select 1 from tb2_files where name = 'y.bin'`)).length, 0);
  const old = (await rows(`select name from tb2_files where kind = 'board' and left_at is not null and name <> 'x.bin'`)).map((r) => r.name); assert.ok(old.length > 3 && old.every((n) => files.has(n)), 'a page may be opening with them');
  await rows(`update tb2_files set left_at = now() - interval '2 days' where left_at is not null`); await store.favorite(id(8), false); await write(); assert.ok(old.every((n) => n === now().board || !files.has(n))); assert.deepEqual(list().length, (await board()).length);
});

test('the files of the search are said in the same place, and the page hears of everything with one small answer', async () => {
  await store.rpc('tb2_files_set', { files: { similar: 's1.bin', index: 'i1.bin', looks: 'l1.bin' } }); await write(); await store.rpc('tb2_files_set', { files: { similar: 's2.bin', index: 'i2.bin', looks: 'l1.bin' } }); await write(); assert.equal(now().index, 'i2.bin'); assert.equal(now().similar, 's2.bin'); assert.equal(now().looks, 'l1.bin');
  const r = await (await api(new Request('http://x.test/board-v2/now'))).json(); assert.deepEqual(r, { board: now().board, similar: 's2.bin', index: 'i2.bin', looks: 'l1.bin', at: now().at, busy: false, stars: r.stars }); assert.deepEqual(r.stars.sort(), [[id(3), 5], [id(5), 2]]);
  const post = (token) => api(new Request('http://x.test/board-v2/publish', { method: 'POST', headers: { 'X-Auth-Token': token }, body: '{}' })); assert.equal((await post('no')).status, 401); assert.equal((await post('t')).status, 200);
  const old = serve({ store: { rpc: async () => { throw Object.assign(new Error('no such function'), { code: '42883' }); } }, authToken: 't', routes: search }); assert.equal((await old(new Request('http://x.test/board-v2/now'))).status, 503);
});

test('the clock, or whoever opens the page, has it written: a call at most each ten seconds, and none when there is nothing', async () => {
  await store.db.exec(`create schema vault; create table vault.decrypted_secrets(name text, decrypted_secret text); insert into vault.decrypted_secrets values ('tb_api_url', 'https://x.test/functions/v1/board-api'), ('tb_auth_token', 'secret');
    create schema net; create table net.sent(url text, headers jsonb); create function net.http_post(url text, body jsonb default '{}', params jsonb default '{}', headers jsonb default '{}', timeout_milliseconds integer default 5000) returns bigint language sql as 'insert into net.sent values (url, headers) returning 1::bigint'`);
  const sent = async () => (await rows('delete from net.sent returning url, headers')), clock = async () => { await store.rpc('tb2_publish_late'); return (await sent()).length; };
  assert.equal(await clock(), 0); await store.save([id(1), id(2)].map((i) => ({ id: i, title: 'Two at once' })), 'update'); assert.equal((await sent()).length, 0, 'his own writing calls nobody');
  await store.rpc('tb2_publish_late'); assert.deepEqual(await sent(), [{ url: 'https://x.test/functions/v1/board-v2/publish', headers: { 'Content-Type': 'application/json', 'X-Auth-Token': 'secret' } }]); assert.equal(await clock(), 0, 'it is on its way');
  await rows(`update tb2_publishing set asked = now() - interval '11 seconds'`); assert.equal((await store.rpc('tb2_now')).busy, true); assert.equal((await sent()).length, 1); await write(); assert.equal(await clock(), 0); assert.equal((await store.rpc('tb2_now')).busy, false); assert.equal((await sent()).length, 0);
  await store.favorite(id(1), true); await store.db.exec('alter table net.sent rename to broken'); await store.rpc('tb2_publish_late'); assert.equal((await store.rpc('tb2_now')).busy, true); await store.db.exec('alter table net.broken rename to sent'); assert.equal(await clock(), 1, 'one that could not go out is asked for again');
  await store.favorite(id(1), false); await write(); await rows(`update tb2_publishing set at = now() - interval '25 hours', asked = null`); assert.equal(await clock(), 1); assert.equal((await write()).published, 1); assert.ok(Date.now() - now().at < 5000); await store.db.exec('drop schema net cascade; drop schema vault cascade');
});

// ---- The page ----
const visit = async (name) => { calls = []; const m = await import(`../web/board.js?${name}`); return Object.assign(Object.create(m), { m, heard: 0 }); }, saw = (what) => calls.filter((c) => c.includes(what)).length, api_js = () => import('../web/api.js');
test('a first visit draws without the database, and the next ones do not wait for anybody', async () => {
  kept.clear(); const { m } = await visit('one'); assert.equal(m.remembered(), false); let first; const loading = m.load(() => { first = [m.all().length, m.whole, calls.filter((c) => !c.includes('now.bin')).length]; });
  assert.equal(await loading, true); assert.deepEqual(first, [60, false, 0]); assert.equal(m.whole, true); assert.deepEqual(m.all().map((x) => x.id), list().map((x) => x.id)); assert.equal(saw('/board'), 0); assert.equal(saw('/now?') + calls.filter((c) => c === '/now').length, 0, 'the database later');
  await wait(60); assert.equal(calls.filter((c) => c === '/now').length, 1); assert.equal(m.stars(id(3)), 5); let words; await m.suggest((w) => { words = w; }); assert.equal(saw('/suggest'), 0); await wait(220);
  const { m: next } = await visit('two'); assert.equal(next.remembered(), true); assert.equal(next.stars(id(3)), 5); assert.equal(await next.load(), false); assert.equal(saw(now().board), 0, 'it has it already'); await wait(60); assert.equal(saw('/board'), 0);
});
test('what is new comes by itself when the CDN does not know yet, and an older list never takes the place of a newer one', async () => {
  cdn = files.get('now.bin').body; await store.save([{ id: 'captured003', title: 'New', imageHash: hash(901) }]); await write(); const { m } = await visit('three'); let heard = 0; m.tell(() => { heard++; }); m.remembered();
  assert.equal(await m.load(), false); await wait(80); assert.equal(m.all()[0].id, 'captured003'); assert.equal(heard, 1); await wait(220);
  const { m: next } = await visit('four'); next.remembered(); next.tell(() => { heard++; }); assert.equal(await next.load(), false); assert.equal(next.all()[0].id, 'captured003'); await wait(60); assert.equal(heard, 1); assert.equal(next.all()[0].id, 'captured003');
});
test('what he does is there at once and stays, also in the next visit, until the list knows it', async () => {
  const { setToken } = await api_js(); setToken('t'); cdn = files.get('now.bin').body; const { m } = await visit('five'); m.remembered(); await m.load(); await wait(60);
  await m.save(id(20), true); const back = m.takeOut(id(21)); assert.equal(m.get1(id(21)), undefined); back(); assert.ok(m.get1(id(21))); assert.deepEqual(m.all().map((x) => x.id), list().map((x) => x.id), 'where it was');
  m.takeOut(id(22)); await store.delete([id(22)]); m.taken(id(22)); assert.equal(await m.load(), false, 'the list is still the one before'); assert.equal(m.isSaved(id(20)), true); assert.equal(m.get1(id(22)), undefined);
  const { m: next } = await visit('six'); next.remembered(); let heard = 0; next.tell(() => { heard++; }); await next.load(); await wait(60); assert.equal(next.isSaved(id(20)), true); assert.equal(next.get1(id(22)), undefined);
  await write(); await wait(1300); assert.equal(next.isSaved(id(20)), true); assert.equal(next.get1(id(22)), undefined); assert.equal(heard, 0, 'nothing he can see has changed'); assert.deepEqual(JSON.parse(kept.get('tb2-his')), []); assert.deepEqual(next.all().map((x) => x.id), list().map((x) => x.id));
});
test('what did not get there goes back', async () => {
  const { setToken, owner } = await api_js(); const { m } = await visit('seven'); m.remembered(); await m.load(); await wait(60); setToken('no'); owner.ask = async () => false;
  await assert.rejects(m.rate(id(20), 4)); assert.equal(m.stars(id(20)), 0); await assert.rejects(m.save(id(20), false)); assert.equal(m.isSaved(id(20)), true); setToken('t');
  m.takeOut(id(23)); const lost = JSON.parse(kept.get('tb2-his')); kept.set('tb2-his', JSON.stringify(lost.map((c) => ({ ...c, at: c.at - 200000 })))); // the page was closed and the request did not go out
  const { m: next } = await visit('eight'); let heard = 0; next.tell(() => { heard++; }); next.remembered(); assert.equal(next.get1(id(23)), undefined); await next.load(); await wait(60); assert.ok(next.get1(id(23))); assert.equal(heard, 1);
});
test('what he keeps in the inbox is on the board at once, and takes its place when the list comes', async () => {
  const { m } = await visit('nine'); m.remembered(); await m.load(); await wait(60); const x = { id: 'inbox000009', t: 'Kept', c: 'C', n: '1K', h: hash(902), d: '2026-12-01', seen: 1 }; const off = m.add([x]);
  assert.deepEqual(m.all()[0], { id: x.id, t: 'Kept', c: 'C', n: '1K', h: x.h, l: undefined }); off(); assert.equal(m.get1(x.id), undefined);
  m.add([x]); await store.save([{ id: x.id, title: 'Kept', channel: 'C', views: '1K', imageHash: x.h }]); m.added([x.id]); await m.load(); assert.equal(m.all()[0].id, x.id); await write(); await wait(1300); assert.deepEqual(m.all().map((y) => y.id), list().map((y) => y.id)); assert.deepEqual(JSON.parse(kept.get('tb2-his')), []);
  m.add([{ ...x, id: 'inbox000010' }]); m.added(['inbox000010']); await wait(2); await m.load(); assert.equal(m.get1('inbox000010'), undefined, 'the server did not keep that one');
});
test('without the files, or with one that is not there, /board', async () => {
  const had = files; files = new Map(); kept.clear(); const { m } = await visit('ten'); let first = 0; m.remembered(); assert.equal(await m.load(() => { first++; }), true); assert.equal(m.whole, true); assert.equal(saw('/board'), 2); assert.equal(m.stars(id(3)), 5); assert.equal(await m.load(), false);
  files = new Map([['now.bin', had.get('now.bin')]]); kept.clear(); const { m: next } = await visit('eleven'); next.remembered(); await next.load(() => {}); assert.equal(next.whole, true); assert.equal(next.all().length, (await board()).length); files = had;
});
