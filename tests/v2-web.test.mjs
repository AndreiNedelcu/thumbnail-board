import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { openStore, serveSite, TOKEN } from './v2-web-server.mjs';

// The page runs in a browser; what it knows and remembers is tried here with the real API over a small board.
const kept = new Map(), heard = {}, on = (kind, f) => { (heard[kind] ||= []).push(f); }, realFetch = globalThis.fetch;
let site, store, api, board, inbox, steps, parts;
const h = (c) => c.repeat(64), ids = ['video000001', 'video000002', 'video000003'];
before(async () => {
  store = await openStore();
  await store.save(ids.map((id, n) => ({ id, title: `Thumbnail ${n + 1}`, channel: 'Channel', views: '1.5K', tags: ['style-minimal'], imageHash: h('abc'[n]), imageWidth: 1280, imageHeight: 720 })));
  for (const [n, c] of [...'abcd'].entries()) await store.db.query('insert into tb2_images(hash, width, height, light) values($1, 1280, 720, $2) on conflict (hash) do update set light = excluded.light', [h(c), n !== 1]);
  await store.db.query(`insert into tb2_variants(id, video_id, hash) values('${ids[1]}.dddddddd', '${ids[1]}', '${h('d')}')`);
  site = await serveSite({ store });
  Object.assign(globalThis, { location: new URL('http://localhost/'), addEventListener: on, document: { addEventListener: on, visibilityState: 'visible' }, localStorage: { getItem: (k) => kept.get(k) ?? null, setItem: (k, v) => kept.set(k, String(v)), removeItem: (k) => kept.delete(k) } });
  globalThis.fetch = (url, options) => realFetch(new URL(url, site.url), options);
  [api, board, inbox, steps, parts] = await Promise.all(['api', 'board', 'inbox', 'steps', 'parts'].map((m) => import(`../web/${m}.js`)));
});
after(async () => { globalThis.fetch = realFetch; await site?.close(); await store?.db.close(); });
const settle = () => new Promise((r) => setTimeout(r, 260));

test('every step has an address and comes back from it', () => {
  const { START, address, parse } = steps, id = ids[0], cases = [[{}, ''], [{ view: 'inbox' }, '#/inbox'], [{ saved: true }, '#/saved'], [{ q: 'flecha roja' }, '#/search/flecha%20roja'], [{ q: '#1fb5ad' }, '#/search/%231fb5ad'], [{ trail: [id] }, `#/${id}`], [{ trail: [`${id}.0123abcd`] }, `#/${id}.0123abcd`], [{ trail: [id], q: 'a/b?c' }, `#/${id}?a%2Fb%3Fc`], [{ trail: [id], one: id }, `#/${id}/large`]];
  for (const [s, hash] of cases) { assert.equal(address({ ...START, ...s }), hash); assert.deepEqual(parse(hash), { ...START, ...s }); }
  assert.deepEqual(parse(`#v=${id}`).trail, [id]);                      // the links of the old page
  for (const odd of ['#', '#/', '#/nothing', '#/%E0%A4%A', '#/search/%']) assert.equal(parse(odd).trail.length, 0);
});

test('the board: newest first, the thumbnails of a test together, and nothing asked twice', async () => {
  assert.equal(board.remembered(), false);
  assert.equal(await board.load(), true); assert.equal(board.whole, true);
  assert.deepEqual(board.all().map((x) => x.id).sort(), [...ids, `${ids[1]}.dddddddd`].sort()); assert.equal(board.all()[0].id, ids[2]);
  assert.deepEqual(board.test(`${ids[1]}.dddddddd`), { letter: 'B', all: [ids[1], `${ids[1]}.dddddddd`] }); assert.equal(board.test(ids[1]).letter, 'A'); assert.equal(board.test(ids[0]), undefined);
  assert.equal(await board.load(), false);                                 // the same version: nothing to paint
  await settle(); assert.equal(JSON.parse(kept.get('tb2-board')).items.length, 4); assert.equal(board.remembered(), true);
  const n = site.calls.length; await Promise.all([board.item(ids[0]), board.item(ids[0])]); await board.item(ids[0]); assert.equal(site.calls.length, n + 1);
  assert.deepEqual(board.shuffled(7), board.shuffled(7)); assert.notDeepEqual(board.shuffled(7).join() + board.shuffled(8).join(), board.shuffled(9).join() + board.shuffled(10).join());
});

test('without the token nothing is written, and with it it goes on', async () => {
  const id = ids[0]; await assert.rejects(board.save(id, true), { status: 401 }); assert.equal(board.isSaved(id), false);
  api.owner.ask = async () => { api.setToken(TOKEN); return true; }; await board.save(id, true); assert.equal(board.isSaved(id), true); assert.deepEqual(await store.favorites(), [id]);
  await Promise.all([board.save(id, false), board.save(id, true), board.save(id, false)]); assert.deepEqual(await store.favorites(), []); // in order: the last one wins
  site.state.down = true; await assert.rejects(board.save(id, true)); site.state.down = false; assert.equal(board.isSaved(id), false);
});

test('a tag by hand reaches the database, and one that fails goes back', async () => {
  const id = ids[0]; await board.tag(id, ['style-minimal', 'mi-etiqueta']); assert.deepEqual((await store.get(id)).data.tags, ['style-minimal', 'mi-etiqueta']);
  await assert.rejects(board.tag(id, ['NOT A TAG'])); assert.deepEqual((await board.item(id)).tags, ['style-minimal', 'mi-etiqueta']);
  assert.equal(parts.slug('Señal de Tráfico!'), 'senal-de-trafico'); assert.equal(parts.tagName('element-in-motion'), 'In motion'); assert.equal(parts.tagName('mi-etiqueta'), 'Mi etiqueta');
});

test('Undo: nothing is sent; without it, once; and at once when he leaves', async () => {
  const id = ids[2], ask = (more) => api.hold('/delete', { ids: [id] }, { ms: 40, ...more }), sent = () => site.calls.filter((c) => c.path === '/delete').length;
  const undo = board.takeOut(id); assert.equal(board.get1(id), undefined); const one = ask(); assert.equal(one.undo(), true); undo(); await settle(); assert.equal(sent(), 0); assert.equal(board.all()[0].id, id);
  board.takeOut(id); await new Promise((done) => ask({ sent: done })); assert.equal(sent(), 1); assert.ok((await store.get(id)).deleted_at); await board.load(); assert.equal(board.get1(id), undefined); board.taken(id);
  assert.deepEqual((await board.deleted()).ids, [id]); assert.equal(board.binned(id).t, 'Thumbnail 3'); await board.restore(id); assert.equal((await store.get(id)).deleted_at, null); await board.load(); assert.ok(board.get1(id));
  const last = ask({ ms: 60000 }); document.visibilityState = 'hidden'; for (const f of heard.visibilitychange) f(); document.visibilityState = 'visible'; await settle(); assert.equal(sent(), 2); assert.equal(last.undo(), false);
});

test('the inbox: what he decides, what he only saw, and what keeps its place', async () => {
  await store.db.query(`insert into tb2_candidates(id, channel, title, views, hash, image_url, width, height, score, near, state) select 'inbox00000' || n, 'C' || n, 'T' || n, 1500, repeat(n::text, 64), '', 1280, 720, 1 - n / 10.0, '{}', 'open' from generate_series(1, 5) n`);
  await inbox.load(); const q = inbox.queue(); assert.equal(q.length, 5); assert.equal(inbox.get(q[0]).n, '1.5K');
  const undo = inbox.decide([q[0]], [q[1]], { ms: 5000, sent() {}, failed() {} }); assert.deepEqual(inbox.queue(), q.slice(2)); assert.equal(undo(), true); assert.deepEqual(inbox.queue(), q);
  let kept1; inbox.decide([q[0]], [q[1]], { ms: 5000, sent: (yes) => { kept1 = yes; }, failed: assert.fail }); inbox.decide([], [q[2]], { ms: 20, sent() {}, failed: assert.fail }); await settle(); assert.deepEqual(kept1, [q[0]]); // the second sends the first
  assert.equal((await store.get(q[0])).status, 'board'); inbox.see([q[3]]); inbox.leave(); await settle(); assert.deepEqual(site.calls.at(-1).body, { seen: [q[3]] });
  await inbox.load(); assert.deepEqual(inbox.queue().sort(), q.slice(3).sort());
});

test('the names of the colours', () => {
  for (const [hex, name] of [['e5383b', 'red'], ['f2f2f3', 'white'], ['111012', 'black'], ['f9c80e', 'yellow'], ['2f7fe0', 'blue'], ['808080', 'gray'], ['8a5a3b', 'brown'], ['43aa5b', 'green']]) assert.equal(parts.colour(hex), name);
});

test('index.html asks for every file of the page at once, and all of them are here', () => {
  const html = readFileSync(new URL('../index.html', import.meta.url), 'utf8'), files = readdirSync(new URL('../web/', import.meta.url)), used = [...html.matchAll(/(?:href|src)="(web\/[^"]+)"/g)].map((m) => m[1]);
  for (const f of used) readFileSync(new URL(`../${f}`, import.meta.url));
  for (const f of files.filter((f) => /\.(js|css)$/.test(f))) assert.ok(used.includes(`web/${f}`), `${f} is not in index.html`);
  for (const f of files.filter((f) => f.endsWith('.js'))) for (const [, to] of readFileSync(new URL(`../web/${f}`, import.meta.url), 'utf8').matchAll(/from '\.\/([^']+)'/g)) assert.ok(files.includes(to), `${f} asks for ${to}`);
});
