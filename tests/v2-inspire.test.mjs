import { test, beforeEach, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import { openStore, fill } from '../tools/v2-inspire-local.mjs';
import { serve } from '../supabase/functions/board-v2/router.mjs';
import { routes, titleOf, LONGEST } from '../supabase/functions/board-v2/inspire.mjs';

const vid = (n) => 'v' + String(n).padStart(10, '0'), hash = (n) => n.toString(16).padStart(64, '0');
const VIDEO = 'a1b2c3d4e5f6', NOBODY = '00000000-0000-4000-8000-000000000000';
let store, call, bells;
const next = (p = {}) => store.rpc('tb2_inspire_next', { p }), save = (p) => store.rpc('tb2_inspire_save', { p });
const row = async (id) => (await store.db.query('select * from tb2_inspire where id=$1', [id])).rows[0];

beforeEach(async () => {
  store = await openStore(); bells = [];
  store.url = 'https://x.test'; store.key = 'k';
  const run = serve({ store, authToken: 't', routes, fetcher: async (url, o) => { bells.push([url, o.body]); return new Response('', { status: 202 }); } });
  call = async (method, path, body, token = 't') => {
    const r = await run(new Request('https://x.test/board-v2' + path, { method, headers: { 'X-Auth-Token': token }, body: body && JSON.stringify(body) })), value = await r.json();
    return r.status === 200 ? value : { status: r.status, ...value };
  };
  await fill(store, [1, 2, 3].map((n) => ({ id: vid(n), hash: hash(n), title: 'T' + n, channel: 'C' })));
});
afterEach(() => store.db.close());

test('every route asks for the token', async () => {
  for (const [m, p] of [['GET', '/inspire'], ['GET', '/inspire?id=' + NOBODY], ['POST', '/inspire'], ['POST', '/inspire/forget']]) assert.equal((await call(m, p, m === 'POST' ? {} : undefined, 'bad')).status, 401);
});

test('from the script to the ideas, one arriving before the others', async () => {
  const { id } = await call('POST', '/inspire', { text: 'How bread is made\nFlour, water and time.' });
  assert.equal(bells.length, 1); assert.match(bells[0][0], /\/realtime\/v1\/api\/broadcast\/tb2-inspire\/events\/asked$/); assert.equal(bells[0][1], '{}', 'nothing of the script on the line');
  assert.deepEqual(await call('GET', '/inspire?id=' + id), { id, title: 'How bread is made', state: 'waiting', video: '', ideas: [] });
  const job = await next({ start: true }); assert.equal(job.id, id); assert.match(job.script, /Flour/); assert.equal((await call('GET', '/inspire?id=' + id)).state, 'working');
  assert.equal(await next(), null, 'nobody else gets it');
  const first = { name: 'El pan que respira', why: 'La masa crece.', ids: [vid(2), vid(1)] };
  assert.equal(await save({ id, claim: job.claim, said: 'Cómo se hace el pan.', ideas: [first] }), true);
  assert.deepEqual(await call('GET', '/inspire?id=' + id), { id, title: 'How bread is made', state: 'working', video: 'Cómo se hace el pan.', ideas: [first] });
  await save({ id, claim: job.claim, ideas: [first, { name: 'Otra', why: 'Sí.', ids: [vid(3), 'gone0000000'] }], state: 'done' });
  await store.delete([vid(1)]);
  const done = await call('GET', '/inspire?id=' + id); assert.equal(done.state, 'done'); assert.deepEqual(done.ideas.map((i) => i.ids), [[vid(2)], [vid(3)]], 'only what is on the board, in its order');
  assert.equal((await row(id)).script, null, 'the script is erased once it is done');
  assert.equal(await save({ id, claim: job.claim, ideas: [] }), false, 'done is done');
  await store.delete([vid(3)]); assert.equal((await call('GET', '/inspire?id=' + id)).ideas.length, 1);
});

test('the list says whether the Mac is there, what was asked and which videos have a text', async () => {
  assert.deepEqual(await call('GET', '/inspire'), { on: false, items: [], videos: [] });
  await next({ videos: [{ k: VIDEO, w: 'Bread, part two', at: '2026-01-02' }, { k: 'ffffffffffff', w: 'Old one', at: '2025-01-02' }] });
  let list = await call('GET', '/inspire'); assert.equal(list.on, true); assert.deepEqual(list.videos[0], { k: VIDEO, w: 'Bread, part two', at: '2026-01-02' });
  await next(); assert.equal((await call('GET', '/inspire')).videos.length, 2, 'not named, they stay');
  const a = await call('POST', '/inspire', { text: 'one' }), b = await call('POST', '/inspire', { video: VIDEO });
  list = await call('GET', '/inspire'); assert.deepEqual(list.items.map((i) => [i.id, i.title, i.state]), [[b.id, 'Bread, part two', 'waiting'], [a.id, 'one', 'waiting']]); assert.ok(Date.parse(list.items[0].at));
  await store.db.query("update tb2_inspire_mac set seen_at = now() - interval '4 minutes'"); assert.equal((await call('GET', '/inspire')).on, false);
  assert.equal((await next()).script, 'one', 'first come, first served');
  const job = await next(); assert.deepEqual([job.video, job.script, job.title], [VIDEO, null, 'Bread, part two'], 'only its key: the text stays on the Mac');
});

test('asked twice in a row it is one, and each is given once', async () => {
  const a = await call('POST', '/inspire', { text: 'same' }), b = await call('POST', '/inspire', { text: ' same ' }); assert.equal(a.id, b.id);
  await call('POST', '/inspire', { text: 'other' });
  const got = await Promise.all([next(), next(), next()]); assert.equal(got.filter(Boolean).length, 2); assert.equal(new Set(got.filter(Boolean).map((j) => j.id)).size, 2);
  assert.equal((await call('POST', '/inspire', { text: 'same' })).id, a.id, 'also while it works');
  await save({ id: a.id, claim: got.find((j) => j?.id === a.id).claim, state: 'done' });
  assert.notEqual((await call('POST', '/inspire', { text: 'same' })).id, a.id, 'later on, he may want others');
});

test('what the Mac left half done goes on, three times at most', async () => {
  const { id } = await call('POST', '/inspire', { text: 'x' }), one = await next();
  assert.equal(await next(), null); assert.equal(await next({ busy: [one.claim] }), null);
  const two = await next({ start: true }); assert.equal(two.id, id, 'it has started again'); assert.equal(await save({ id, claim: one.claim, state: 'done' }), false, 'the one before can write no more');
  await store.db.query("update tb2_inspire set beat_at = now() - interval '4 minutes'"); assert.equal(await next({ busy: [two.claim] }), null, 'slow, but alive');
  await store.db.query("update tb2_inspire set beat_at = now() - interval '4 minutes'");
  const three = await next(); assert.equal(three.id, id); assert.equal(await save({ id, claim: three.claim, state: 'waiting' }), true);
  const seen = await call('GET', '/inspire?id=' + id); assert.deepEqual([seen.state, seen.error], ['failed', 'other']); assert.equal(await next(), null);
  assert.equal((await call('POST', '/inspire', { again: id })).id, id); assert.equal((await next()).script, 'x', 'he asks for it again without giving the text');
  assert.equal((await call('POST', '/inspire', { again: id })).status, 404, 'only what failed');
});

test('when the plan has no more left it says so, and a full worker takes nothing', async () => {
  const { id } = await call('POST', '/inspire', { text: 'x' }); assert.equal(await next({ full: true }), null); assert.equal((await call('GET', '/inspire')).on, true);
  const job = await next(); await save({ id, claim: job.claim, state: 'failed', error: 'limit' }); assert.equal((await call('GET', '/inspire?id=' + id)).error, 'limit');
});

test('a script that failed goes after a week, but not what it had found', async () => {
  const [a, b, c] = await Promise.all(['a', 'b', 'c'].map((text) => call('POST', '/inspire', { text }))), found = [{ name: 'Una', why: 'Sí.', ids: [vid(1)] }];
  for (let job; (job = await next());) await save({ id: job.id, claim: job.claim, state: 'failed', error: 'limit', ...(job.id === b.id ? { ideas: found } : {}) });
  await store.db.query("update tb2_inspire set beat_at = now() - interval '6 days'"); await next(); assert.equal((await call('GET', '/inspire')).items.length, 3);
  await call('POST', '/inspire', { again: c.id }); await store.db.query("update tb2_inspire set beat_at = now() - interval '8 days' where state = 'failed'"); await next({ full: true });
  assert.equal(await row(a.id), undefined); assert.equal((await row(c.id)).script, 'c', 'he had asked for it again');
  assert.equal((await row(b.id)).script, null); const kept = await call('GET', '/inspire?id=' + b.id); assert.deepEqual([kept.state, kept.error, kept.ideas], ['done', undefined, found]);
});

test('forgotten: it leaves the list and the Mac stops', async () => {
  const { id } = await call('POST', '/inspire', { text: 'x' }), job = await next();
  assert.deepEqual(await call('POST', '/inspire/forget', { id }), { ok: true }); assert.deepEqual(await call('POST', '/inspire/forget', { id }), { ok: false });
  assert.equal((await call('GET', '/inspire?id=' + id)).status, 404); assert.equal(await save({ id, claim: job.claim, ideas: [] }), false); assert.equal((await store.db.query('select 1 from tb2_inspire')).rows.length, 0);
});

test('what cannot be is refused', async () => {
  const status = async (body) => (await call('POST', '/inspire', body)).status;
  for (const body of [{}, { text: '  ' }, { text: '...' }, { text: 5 }, { text: 'a', video: VIDEO }, { video: '../../etc' }, { again: 'x' }]) assert.equal(await status(body), 400, JSON.stringify(body));
  assert.equal(await status({ video: VIDEO }), 404); assert.equal(await status({ text: 'a'.repeat(LONGEST + 1) }), 413); assert.equal((await call('GET', '/inspire?id=1')).status, 400);
  assert.equal(bells.length, 0);
});

test('a bell that does not ring stops nothing', async () => {
  const quiet = console.error; console.error = () => {};
  try {
    const run = serve({ store, authToken: 't', routes, fetcher: async () => { throw new TypeError('no line'); } });
    assert.equal((await run(new Request('https://x.test/board-v2/inspire', { method: 'POST', headers: { 'X-Auth-Token': 't' }, body: '{"text":"x"}' }))).status, 200);
  } finally { console.error = quiet; }
});

test('a text without a title takes its first line', () => {
  assert.equal(titleOf('\n# How bread is made\nmore'), 'How bread is made');
  assert.equal(titleOf('[00:00:00] Maria Lopez: So today [00:00:10] we bake bread, right?'), 'So today we bake bread, right?');
  assert.equal(titleOf('WEBVTT\n\n1\n00:00:00.000 --> 00:00:02.000\nHello there'), 'Hello there');
  assert.equal(titleOf('word '.repeat(40)), 'word '.repeat(16).trim() + '…');
  assert.equal(titleOf('7 breads you can bake at home'), '7 breads you can bake at home');
});
