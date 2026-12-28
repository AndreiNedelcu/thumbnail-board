import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { gzipSync } from 'node:zlib';
import { compare } from '../pipeline/compare.mjs';
import { openSearchStore } from '../pipeline/local-db.mjs';
import { serve } from '../supabase/functions/board-v2/router.mjs';
import { routes, OFFER, OLD } from '../supabase/functions/board-v2/search.mjs';
import * as page from '../web/search/search.js';

// The search of the page is the one of the database written again: here they are compared over a small made-up board (pipeline/example.py).
const EXAMPLE = new URL('./fixtures/search/', import.meta.url).pathname;

test('the page offers the same filters, with the same names', () => { assert.deepEqual(page.OFFER, OFFER); assert.deepEqual([...page.OLD].sort(), [...OLD].sort()); });

test('it reads, finds, orders and counts exactly like the database', async () => {
  const { asked, empty, ties, wrongs } = await compare(EXAMPLE, 500, 12);
  assert.ok(asked > 600 && empty < asked / 2, `${asked} searches, ${empty} empty`); assert.ok(ties < 5, `${ties} ties`);
  for (const [what, list] of Object.entries(wrongs)) assert.deepEqual(list.slice(0, 3), [], what);
});

test('a word learnt from the records, after what is taken away, is what he looks for', async () => {
  const s = await openSearchStore(EXAMPLE); assert.deepEqual(await s.rpc('tb2_read', { q: 'sin flecha casco' }), [{ not: ['arrow'] }, { not: ['"flecha'] }, { ideas: ['helmet'], word: 'casco', apart: true }]);
  assert.deepEqual((await s.rpc('tb2_read', { q: 'sin flecha roja' })), [{ not: ['arrow+red'] }], 'and what is said of it still goes with it'); await s.db.close();
});

let store, board, quick; const kept = new Map(), realFetch = globalThis.fetch, calls = [], state = { files: 'gone', slow: 0, now: null };
before(async () => {
  store = await openSearchStore(EXAMPLE); await store.db.query(`update tb_videos set data = jsonb_set(data, '{tags}', '["mine"]') where id = 'example0007'`); state.now = JSON.parse(await readFile(EXAMPLE + 'now.json'));
  const api = serve({ store, authToken: 't', routes: { ...routes, 'POST /tags': async () => ({ ok: true }) } });
  Object.assign(globalThis, { addEventListener() {}, document: { addEventListener() {}, visibilityState: 'visible' }, localStorage: { getItem: (k) => kept.get(k) ?? null, setItem: (k, v) => kept.set(k, v), removeItem: (k) => kept.delete(k) } });
  globalThis.fetch = async (url, options) => {
    calls.push(String(url)); const file = String(url).match(/\/public\/search\/(.+)$/)?.[1];
    if (file) { if (state.files === 'gone') return new Response('', { status: 404 }); if (state.files === 'late') await state.wait; if (file === 'board.bin') return new Response(state.lent); return new Response(file === 'now.json' ? JSON.stringify(state.now) : await readFile(EXAMPLE + state.real(file))); }
    if (state.slow) await new Promise((r) => setTimeout(r, state.slow)); return api(new Request(new URL(url, 'http://x.test'), options));
  };
  state.real = (name) => name.replace(/^new-/, ''); kept.set('tb-auth-token', 't'); board = await import('../web/board.js'); quick = await import('../web/search/quick.js');
});
after(async () => { globalThis.fetch = realFetch; await store?.db.close(); });
const asked = (what) => calls.filter((c) => c.includes(what)).length, database = async (q) => (await store.rpc('tb2_search', { q })).map((r) => r.id), later = (ms = 30) => new Promise((r) => setTimeout(r, ms));

test('without the files the server goes on answering', async () => {
  await board.load(); await quick.refresh(); assert.equal(board.quick(), false);
  const { ids } = await board.search('red'); assert.ok(ids.length > 3); assert.deepEqual(ids, await database('red')); assert.equal(asked('/search?q=red'), 1);
  assert.equal(board.known(board.search('red')).ids.length, ids.length); assert.equal(asked('/search?q=red'), 1);
});
test('while they are on their way, the first one to answer; and then nothing is asked', async () => {
  let go; state.wait = new Promise((r) => { go = r; }); state.files = 'late'; const coming = quick.refresh(); await later();
  assert.deepEqual((await board.search('blue')).ids, await database('blue')); assert.equal(asked('/search?q=blue'), 1); // the server was faster
  state.slow = 3000; const waiting = board.search('flecha'); assert.equal(board.search('flecha'), waiting); assert.equal(board.known(waiting), undefined); go(); // and now it does not answer
  assert.deepEqual((await waiting).ids, await database('flecha')); assert.equal(waiting.value.ids.length, (await waiting).ids.length); state.slow = 0; assert.equal(board.quick(), true); await coming;
  const before = calls.length; for (const q of ['flecha roja', 'no text', 'rojo sin flecha', '#1fb5ad', 'aperture']) assert.deepEqual(board.known(board.search(q)).ids, await database(q), q); assert.equal(calls.length, before);
  assert.deepEqual(board.known(board.pick('red', { people: ['one'], colour: 'ff0000' }, true)).ids, await store.rpc('tb2_find', { p: { q: 'red', colours: ['ff0000'], picks: { people: ['one'] } } })); assert.equal(calls.length, before);
});
test('what he changes counts at once: stars, tags, and what he deletes', async () => {
  const n = (kind, k, q = '', f = null) => board.known(board.offers(q, f))[kind].find((x) => x.k === k)?.n, before = calls.length; assert.equal(n('tags', 'mine'), 1); assert.deepEqual(board.known(board.pick('', { tags: ['mine'] })).ids, ['example0007']);
  board.rate('example0003', 4).catch(() => {}); assert.equal(n('stars', 4), 1); assert.equal(n('stars', 0), 89);
  const { ids } = await board.search('flecha'), undo = board.takeOut(ids[0]); assert.ok(!board.known(board.search('flecha')).ids.includes(ids[0])); undo(); assert.deepEqual(board.known(board.search('flecha')).ids, ids);
  await board.tag('example0003', ['mine', 'other']); assert.equal(n('tags', 'mine'), 2); assert.equal(n('tags', 'other'), 1); await later(); assert.equal(calls.slice(before).filter((c) => /search|filters/.test(c)).length, 0);
  await quick.refresh(); assert.equal(n('tags', 'mine'), 2, 'a list from before does not undo it');
});
test('a newer file is taken as soon as it is there, and one that breaks changes nothing', async () => {
  const before = asked('.bin'); await quick.refresh(); assert.equal(asked('.bin'), before, 'the same one is not brought again');
  state.now = { ...state.now, index: 'new-' + state.now.index }; await quick.refresh(); assert.equal(asked('/new-'), 1); assert.equal(JSON.parse(kept.get('tb2-search')).index, state.now.index);
  state.now = { ...state.now, index: 'nothing.bin' }; await quick.refresh(); assert.deepEqual(board.known(board.search('flecha')).ids, await database('flecha')); assert.match(kept.get('tb2-search'), /new-/, 'the next visit begins with one that works');
});
test('on the first visit the list of the Mac stands in for the one of the server, that takes some seconds', async () => {
  const list = (await (await fetch('/functions/v1/board-v2/board')).json()).items; kept.clear(); state.now = { ...JSON.parse(await readFile(EXAMPLE + 'now.json')), board: 'board.bin' }; state.lent = gzipSync(JSON.stringify(list.slice(3).reverse()));
  globalThis.TB2 = { top: Promise.resolve(new Response(JSON.stringify({ items: list.slice(0, 5) }))), board: new Promise((r) => setTimeout(async () => r(await fetch('/functions/v1/board-v2/board')), 1500)) };
  const first = await import('../web/board.js?first'), early = new Promise((done) => first.load(done)); await early; assert.equal(first.whole, false); assert.equal(first.all().length, 5);
  await first.complete(); assert.equal(first.whole, true); assert.deepEqual(first.all().slice(0, 5).map((x) => x.id), list.slice(0, 5).map((x) => x.id)); assert.equal(new Set(first.all().map((x) => x.id)).size, 90); await later(260); assert.equal(JSON.parse(kept.get('tb2-board')).version, null, 'the next visit begins with it, and asks for the one of the server');
  await first.load(); assert.deepEqual(first.all().map((x) => x.id), list.map((x) => x.id)); delete globalThis.TB2;
});
test('the tags put by hand, for the page; and before their migration', async () => {
  const get = (s) => serve({ store: s, authToken: 't', routes })(new Request('http://x.test/functions/v1/board-v2/tags')); assert.deepEqual(await (await get(store)).json(), { items: [['example0007', ['mine']]] });
  assert.equal((await get({ rpc: async () => { throw Object.assign(new Error('no such function'), { code: '42883' }); } })).status, 503);
});
