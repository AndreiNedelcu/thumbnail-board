import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { openLocalStore } from '../tools/local-store.mjs';
import { serve, Problem } from '../supabase/functions/board-v2/router.mjs';

let store, call;
before(async () => {
  store = await openLocalStore();
  const run = serve({ store, authToken: 'test-only-token', routes: {
    'GET /open': async ({ url }) => ({ q: url.searchParams.get('q') }),
    'GET /mine': { owner: true, run: async () => ({ ok: true }) },
    'POST /do': async ({ body }) => { if (!body.id) throw new Problem(400, 'No id'); return { ok: true }; },
  } });
  call = (method, path, { token, body, headers } = {}) => run(new Request('https://x.test/functions/v1/board-v2' + path, { method, headers: { ...(token ? { 'X-Auth-Token': token } : {}), ...headers }, body }));
});
after(async () => store?.db.close());

test('public reads carry an ETag and answer 304', async () => {
  const first = await call('GET', '/open?q=a'); assert.equal(first.status, 200); assert.deepEqual(await first.json(), { q: 'a' });
  assert.equal((await call('GET', '/open?q=a', { headers: { 'If-None-Match': first.headers.get('ETag') } })).status, 304);
});
test('writes and private reads need the token', async () => {
  assert.equal((await call('GET', '/mine')).status, 401);
  assert.equal((await call('GET', '/mine', { token: 'test-only-token' })).status, 200);
  assert.equal((await call('POST', '/do', { body: '{"id":1}' })).status, 401);
  assert.equal((await call('POST', '/do', { token: 'test-only-token', body: '{}' })).status, 400);
  assert.equal((await call('POST', '/do', { token: 'test-only-token', body: 'nope' })).status, 400);
  assert.equal((await call('GET', '/none')).status, 404);
});
test('the board view joins videos, saved ones and variants, and hides what was deleted', async () => {
  const h = (c) => c.repeat(64), v = 'video000001';
  await store.save([{ id: v, title: 'T', channel: 'C', tags: ['style-minimal'], imageHash: h('a'), imageWidth: 1280, imageHeight: 720 }]);
  await store.favorite(v, true);
  await store.db.query(`insert into tb2_images(hash,width,height) values('${h('b')}',720,404)`);
  await store.db.query(`insert into tb2_variants(id,video_id,hash) values('${v}.bbbbbbbb','${v}','${h('b')}')`);
  const rows = (await store.db.query('select id,variant,hash,saved,title from tb2_board order by position,variant')).rows;
  assert.deepEqual(rows.map((r) => [r.id, r.variant, r.saved, r.title]), [[v, false, true, 'T'], [v + '.bbbbbbbb', true, false, 'T']]);
  await store.delete([v]);
  assert.deepEqual((await store.db.query('select id from tb2_board')).rows.map((r) => r.id), [v + '.bbbbbbbb']);   // the variant is its own reference
  await store.db.query('update tb2_variants set deleted_at=now()');
  assert.equal((await store.db.query('select 1 from tb2_board')).rows.length, 0);
});
