import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { openSearchStore } from '../pipeline/local-db.mjs';
import { serve } from '../supabase/functions/board-v2/router.mjs';
import { routes, OFFER } from '../supabase/functions/board-v2/search.mjs';

const cases = JSON.parse(await readFile(new URL('../pipeline/cases.json', import.meta.url), 'utf8'));
const hash = (n) => String(n).padStart(64, '0');
const look = (...at) => '[' + Array.from({ length: 256 }, (_, k) => (at.includes(k) ? 1 : 0.01)).join(',') + ']';
const id = (n) => 'video00000' + n;
const about = (n) => `Title ${n}\n${n % 2 ? 'Vox' : 'Aperture'}`;
const row = (n, keys, at = 200, extra = {}) => ({ id: id(n), hash: hash(n), about: about(n), record: { n }, palette: [['ff0000', 0.6], ['ffffff', 0.4]], look: look(at), design: look(10 + n), keys, ...extra });

let store, api, call;
const ids = async (q) => (await (await call('/search?q=' + encodeURIComponent(q))).json()).ids;

before(async () => {
  store = await openSearchStore();
  await store.save([1, 2, 3, 4, 5, 6].map((n) => ({ id: id(n), title: `Title ${n}`, channel: n % 2 ? 'Vox' : 'Aperture', views: '1M', tags: ['style-minimal'], imageHash: hash(n), imageWidth: 1280, imageHeight: 720, thumbnailUrl: 'x' })));
  await store.rpc('tb2_put_records', { rows: [
    row(1, { arrow: 0.9, red: 0.3, 'arrow+red': 0.9, '@vox': 0.9 }, 1),                    // a red arrow
    row(2, { arrow: 1, red: 0.9 }, 1),                                         // an arrow, and a lot of red elsewhere
    row(3, { arrow: 1 }, 1),
    row(4, { woman: 1, surprise: 0.9, 'surprise+woman': 0.9, '"dead': 1, '@matt davella': 0.9 }, 2),
    row(5, { man: 1, surprise: 0.9, skull: 0.8, dead: 0.7, '"red': 1, '@vox': 0.9 }, 3),
  ] });
  const kinds = { red: 'quality', surprise: 'quality', '': null }, word = (idea, seen, ...words) => words.map((w) => ({ word: w, idea, seen, kind: idea in kinds ? kinds[idea] : 'thing' }));
  const words = [...word('arrow', false, 'arrow', 'arrows', 'flecha', 'flechas'), ...word('red', true, 'red', 'rojo', 'roja', 'rojos', 'rojas'), ...word('woman', true, 'woman', 'mujer'), ...word('man', true, 'man', 'hombre'),
    ...word('surprise', false, 'surprise', 'sorprendida', 'sorprendido'), ...word('dead', false, 'dead', 'muerto'), ...word('text', true, 'text', 'texto'), ...word('person', true, 'persona'), ...word('none', false, 'none', 'sin', 'no', 'without'), ...word('faceless', false, 'sin mujer'), ...word('wireless', false, 'sin cables').map((w) => ({ ...w, kind: null })), ...word('screenshot', false, 'captura de pantalla', 'screenshot'), ...word('interface', false, 'app'),
    ...word('before and after', false, 'antes y despues'), ...word('', false, 'de', 'una', 'la', 'miniatura', 'y', 'con')];
  await store.db.query('insert into tb2_words select * from jsonb_populate_recordset(null::tb2_words,$1)', [JSON.stringify(words)]);
  await store.db.query('insert into tb2_ideas select * from jsonb_populate_recordset(null::tb2_ideas,$1)', [JSON.stringify([['arrow', 1, 'Arrow', 2, ['gone0000000', id(3), id(2)]], ['red', 1, 'Red', 1, [id(2)]], ['dead', 5, 'Dead', 3, ['gone0000000']], ['woman', 2], ['man', 3], ['surprise', 4]].map(([idea, at, label, rank, shown]) => ({ idea, look: look(at), label, rank, shown })))]);
  await store.db.query('insert into tb2_similar(item_id,ids) values($1,$2)', [id(1), [id(3), id(2), 'gone0000000']]);
  api = serve({ store, authToken: 'test-only-token', routes });
  call = (path, headers) => api(new Request('https://x.test/functions/v1/board-v2' + path, { headers }));
});
after(async () => store?.db.close());

test('the database folds and reads words exactly like the pipeline', async () => {
  for (const [text, want] of cases.fold) assert.equal(await store.rpc('tb2_fold', { t: text }), want, text);
  for (const [text, want] of cases.read) assert.deepEqual((await store.rpc('tb2_read', { q: text })).flatMap((u) => u.ideas), want, text);
});
test('a search gives the same in Spanish and English, with plurals and accents', async () => {
  const want = await ids('red arrow');
  assert.equal(want[0], id(1), 'the arrow that is red goes before an arrow and something red');
  for (const q of ['flecha roja', 'flechas rojas', 'FLÉCHAS  rojas!', 'arrows red']) assert.deepEqual(await ids(q), want, q);
  assert.deepEqual(await ids('rojo'), await ids('red'));
});
test('only what answers comes back', async () => {
  assert.deepEqual(await ids('mujer sorprendida'), [id(4)]);
  assert.deepEqual(await ids('zzzzzz'), []);
  assert.deepEqual(await ids(''), []);
  assert.deepEqual(await ids('la de una'), []);
});
test('the word written on the picture answers, and quotes ask only for it', async () => {
  assert.deepEqual(await ids('dead'), [id(4), id(5)]);
  assert.ok(!(await ids('red')).includes(id(5)), 'RED written on a picture is not a red picture');
  assert.deepEqual(await ids('"red"'), [id(5)]);
  assert.deepEqual(await ids('"dead"'), [id(4)]);
});
test('it answers while typing and with a typo', async () => {
  assert.deepEqual(await ids('flec'), await ids('flecha'));
  assert.deepEqual(await ids('flehca'), await ids('flecha'));
  assert.deepEqual(await ids('sorpredida'), await ids('sorprendida'));
});
test('the name of a channel gives its thumbnails, also while typing it', async () => {
  for (const q of ['Vox', 'VOX', 'vóx', 'Matt', 'matt d']) assert.deepEqual(new Set(await ids(q)), new Set(q.startsWith('m') || q.startsWith('M') ? [id(4)] : [id(1), id(5)]), q);
});
test('odd searches never fail', async () => {
  for (const q of ["'", '"', '%', '_____', '\\', "a' or 1=1 --", 'x'.repeat(5000), '日本', '🔥', '"" ""', '+', 'a+b "c']) assert.equal((await call('/search?q=' + encodeURIComponent(q))).status, 200, q);
});
test('the board is compact, newest first, and answers 304', async () => {
  const r = await call('/board'); const { items } = await r.json();
  assert.deepEqual(items[5], { id: id(1), t: 'Title 1', c: 'Vox', n: '1M', h: hash(1), k: 'ff0000' });
  assert.deepEqual(items.map((i) => i.id), [6, 5, 4, 3, 2, 1].map(id));
  assert.equal(items[0].k, undefined, 'a thumbnail without a record is on the board all the same');
  assert.equal((await call('/board', { 'If-None-Match': r.headers.get('ETag') })).status, 304);
});
test('the first ones alone are the start of the whole list, with or without their migration', async () => {
  const top = async (n) => { const r = await call('/board?top=' + n); assert.equal(r.status, 200); return (await r.json()).items; }, { items } = await (await call('/board')).json();
  assert.ok(items.length > 2); assert.deepEqual(await top(2), items.slice(0, 2)); assert.deepEqual(await top(200), items.slice(0, 200));
  for (const odd of ['0', '-3', 'x', '']) assert.deepEqual(await top(odd), items, 'anything odd is the whole board');
  await store.db.exec('alter function tb2_board_top(integer) rename to tb2_board_later');
  try { assert.deepEqual(await top(2), items.slice(0, 2)); } finally { await store.db.exec('alter function tb2_board_later(integer) rename to tb2_board_top'); }
});

test('similar leaves out what is no longer on the board', async () => {
  assert.deepEqual((await (await call('/similar?id=' + id(1))).json()).ids, [id(3), id(2)]);
  assert.deepEqual((await (await call('/similar?id=' + id(6))).json()).ids, []);
  assert.equal((await call('/similar?id=nope')).status, 400);
});
test('an item carries its record, its palette and the other thumbnails of its A/B test', async () => {
  const variant = id(1) + '.0000000a', h = '0000000a' + '0'.repeat(56);
  await store.db.query('insert into tb2_images(hash,width,height) values($1,720,404)', [h]);
  await store.db.query('insert into tb2_variants(id,video_id,hash) values($1,$2,$3)', [variant, id(1), h]);
  const item = await (await call('/item?id=' + id(1))).json();
  assert.deepEqual(item, { id: id(1), video_id: id(1), title: 'Title 1', channel: 'Vox', views: '1M', tags: ['style-minimal'], saved: false, stars: 0, hash: hash(1), palette: [['ff0000', 0.6], ['ffffff', 0.4]], record: { n: 1 }, variants: [variant] });
  assert.deepEqual((await (await call('/item?id=' + variant)).json()).variants, [id(1)]);
  assert.equal((await (await call('/board')).json()).items.find((i) => i.id === variant).v, id(1));
  assert.equal((await call('/item?id=video000099')).status, 404);
});
test('suggestions come in order, each with a picture that is on the board', async () =>
  assert.deepEqual((await (await call('/suggest')).json()).words, [{ w: 'Red', h: hash(2) }, { w: 'Arrow', h: hash(3) }]));
test('a picture and words: the same answers, the most alike first, without the picture itself', async () => {
  const like = async (q, n) => (await (await call(`/search?q=${encodeURIComponent(q)}&like=${n}`)).json()).ids;
  assert.deepEqual(new Set(await ids('flecha')), new Set([1, 2, 3].map(id)));
  await store.db.query('update tb2_records set design=(select design from tb2_records where item_id=$1) where item_id=$2', [id(5), id(3)]);
  assert.equal((await like('flecha', id(5)))[0], id(3)); assert.equal((await like('flecha', id(5))).length, 3);
  assert.ok(!(await like('flecha', id(3))).includes(id(3)));
  assert.deepEqual(await like('', id(1)), [id(3), id(2)], 'with no words it is the similar ones');
  assert.deepEqual(await like('flecha', 'video000099'), await ids('flecha'), 'a picture that is not on the board changes nothing');
  assert.equal((await call('/search?q=x&like=nope')).status, 400);
});
test('an "and" or a comma keeps apart what does not go together', async () => {
  const read = async (q) => (await store.rpc('tb2_read', { q })).map((u) => (u.apart ? '| ' : '') + u.ideas[0]).join(' ');
  assert.equal(await read('flecha roja y mujer sorprendida'), 'arrow red | woman surprise');
  assert.equal(await read('flecha roja, mujer sorprendida'), 'arrow red | woman surprise');
  assert.equal(await read('antes y después'), 'before and after'); assert.equal(await read('y mujer'), 'woman');
});
test('the Mac is told what lacks a record, and what changed since', async () => {
  const todo = async () => (await store.rpc('tb2_todo')).map((t) => t.id);
  assert.deepEqual(new Set(await todo()), new Set([id(6), id(1) + '.0000000a']));
  await store.save([{ id: id(2), title: 'Another title' }], 'update');
  assert.ok((await todo()).includes(id(2)), 'a new title is indexed again');
  await store.rpc('tb2_put_records', { rows: [row(2, { arrow: 1 }, 1, { about: 'Another title\nAperture' })] });
  assert.ok(!(await todo()).includes(id(2)));
  assert.equal((await store.db.query('select 1 from tb2_index where item_id=$1', [id(2)])).rows.length, 1, 'the old keys are gone');
});
test('sin, without, no and a minus take away what follows, up to the next thing', async () => {
  const read = async (q) => (await store.rpc('tb2_read', { q })).filter((u) => !(u.not?.[0] ?? '').startsWith('"')).map((u) => (u.not ? '-' + u.not.join('&') : (u.must ? '!' : '') + (u.ideas[0] ?? `"${u.word}"`))).join(' ');
  for (const [q, want] of [
    ['rojo sin flecha', 'red -arrow'], ['red without arrow', 'red -arrow'], ['rojo no flecha', 'red -arrow'], ['rojo -flecha', 'red -arrow'], ['rojo -flecha mujer', 'red -arrow woman'],
    ['mujer sin flecha roja', 'woman -arrow+red'], ['woman without red arrow', 'woman -arrow+red'], ['mujer sin flecha, rojo', 'woman -arrow red'], ['woman no arrow red man', 'woman -arrow red man'],
    ['rojo sin flecha ni mujer', 'red -arrow -woman'], ['rojo sin flecha y con mujer', 'red -arrow woman'], ['sin flecha con mujer', '-arrow woman'], ['rojo sin flehca', 'red -arrow'], ['sin mujer', '-woman'], ['flecha -roja mujer', 'arrow -arrow+red -red woman'],
    ['mujer sin texto', 'woman !none+text'], ['flecha sin persona', 'arrow !none+person'], ['sin cables', 'wireless'],
    ['no-code', 'none code'], ['top-down', 'top down'], ['flecha - rojo', 'arrow red'], ['-50% rojo', '50% red'], ['"no" rojo', '"no" red'], ['no', '"no"'], ['rojo sin', 'red'],
  ]) assert.equal(await read(q), want, q);
  assert.deepEqual(new Set(await ids('flecha -roja')), new Set([id(2), id(3)])); assert.deepEqual(await ids('flecha sin rojo'), await ids('arrow without red'));
  assert.deepEqual(new Set(await ids('flecha sin flecha roja')), new Set([id(2), id(3)]));
  assert.ok(!(await ids('sin flecha')).some((i) => [1, 2, 3].map(id).includes(i))); assert.ok((await ids('sin flecha')).includes(id(4)));
  assert.deepEqual(await ids('sin zzzzzz'), [], 'taking away nothing is not a search');
  assert.deepEqual(new Set(await ids('sorprendida')), new Set([id(4), id(5)])); assert.deepEqual(await ids('sorprendida -"dead"'), [id(5)]);
});
test('an exact tone, by how near it is and how much of it there is, with words too', async () => {
  const lab = await store.rpc('tb2_lab', { hex: '1fb5ad' }); [66.79, -38.08, -6.51].forEach((v, k) => assert.ok(Math.abs(lab[k] - v) < 0.05, lab.join()));
  const paint = (n, keys, palette) => ({ ...row(n, keys), about: `Title ${n}\n${n % 2 ? 'Vox' : 'Aperture'}`, palette });
  await store.rpc('tb2_put_records', { rows: [paint(2, { arrow: 1 }, [['20b2aa', 0.3], ['000000', 0.7]]), paint(3, { arrow: 1 }, [['1fb5ad', 0.7]]), paint(4, { woman: 1 }, [['1fb5ad', 0.1], ['ffffff', 0.9]]), paint(5, { man: 1 }, [['2f7fe0', 1]])] });
  assert.deepEqual(await ids('#1fb5ad'), [3, 2, 4].map(id)); assert.deepEqual(await ids('#1FB5AD'), await ids('#1fb5ad'));
  assert.deepEqual(new Set(await ids('flecha #1fb5ad')), new Set([2, 3].map(id))); assert.deepEqual(await ids('#1fb5ad sin flecha'), [id(4)]);
  assert.ok(!(await ids('flecha -#1fb5ad')).some((i) => [2, 3].map(id).includes(i))); assert.deepEqual(await ids('#1fb5a'), []);
  assert.equal((await (await call(`/search?q=${encodeURIComponent('#1fb5ad')}&like=${id(3)}`)).json()).ids.includes(id(3)), false);
});
test('a deleted thumbnail leaves the search at once', async () => {
  await store.delete([id(3)]);
  assert.ok(!(await ids('arrow')).includes(id(3)));
  assert.deepEqual((await (await call('/similar?id=' + id(1))).json()).ids, [id(2)]);
});
test('a variant stays, and answers, when the main picture of its video is deleted', async () => {
  const variant = id(1) + '.0000000a', h = '0000000a' + '0'.repeat(56);
  await store.rpc('tb2_put_records', { rows: [{ ...row(1, { arrow: 1 }, 1), id: variant, hash: h }] });
  await store.db.query('update tb2_similar set ids=$1 where item_id=$2', [[variant, id(2)], id(1)]);
  await store.delete([id(1)]);
  assert.ok((await ids('flecha')).includes(variant)); assert.ok(!(await ids('flecha')).includes(id(1)));
  const board = (await (await call('/board')).json()).items; assert.equal(board.find((i) => i.id === variant).v, id(1)); assert.ok(!board.some((i) => i.id === id(1)));
  assert.deepEqual((await (await call('/item?id=' + variant)).json()).variants, []);
  assert.ok(!(await store.rpc('tb2_todo')).some((t) => t.id === variant));
});

const post = (body, token = 'test-only-token') => api(new Request('https://x.test/functions/v1/board-v2/rate', { method: 'POST', headers: { 'X-Auth-Token': token }, body: JSON.stringify(body) }));
const answer = async (path) => (await call(path)).json();

test('stars from 0 to 5, for videos and variants, that nothing else touches', async () => {
  const stars = async (n) => (await answer('/item?id=' + n)).stars, r = async (n) => (await answer('/board')).items.find((i) => i.id === n)?.r;
  const variant = id(1) + '.0000000a', video = id(2), away = (n, gone) => store.db.query(`update tb_videos set deleted_at=${gone ? 'now()' : 'null'} where id=$1`, [n]);
  assert.equal((await post({ id: video, stars: 4 }, 'nope')).status, 401);
  assert.deepEqual(await (await post({ id: video, stars: 4 })).json(), { ok: true, id: video, stars: 4 }); await post({ id: variant, stars: 2 });
  assert.equal(await stars(video), 4); assert.equal(await r(video), 4); assert.equal(await r(variant), 2); assert.equal(await r(id(4)), undefined, 'left out when there is none');
  assert.equal((await answer('/board?top=200')).items.find((i) => i.id === video).r, 4);
  await away(video, true); assert.equal(await r(video), undefined); assert.equal((await post({ id: video, stars: 1 })).status, 404);
  await away(video, false); assert.equal(await r(video), 4, 'they come back with it');
  await store.db.query('delete from tb2_records where item_id=$1', [video]); assert.equal(await stars(video), 4); await store.rpc('tb2_put_records', { rows: [row(2, { arrow: 1 })] }); assert.equal(await stars(video), 4, 'the pipeline does not touch them');
  await post({ id: video, stars: 5 }); assert.equal(await stars(video), 5); await post({ id: video, stars: 0 }); await post({ id: variant, stars: 0 });
  assert.equal(await stars(video), 0); assert.equal(await r(video), undefined);
  for (const odd of [{ id: video, stars: 6 }, { id: video, stars: -1 }, { id: video, stars: '3' }, { id: video, stars: 2.5 }, { id: video }, { id: 'nope', stars: 3 }, {}]) assert.equal((await post(odd)).status, 400, JSON.stringify(odd));
});

test('filters: any of a kind, all the kinds, with words, colours, a picture and stars', async () => {
  await store.save([1, 2, 3, 4, 5, 6].map((n) => ({ id: 'filter0000' + n, title: `Filter ${n}`, channel: n < 4 ? 'Ono, Studio ' : 'Vox', tags: ['style-minimal', ...(n === 6 ? ['good hook'] : [])], imageHash: hash(20 + n), imageWidth: 1280, imageHeight: 720, thumbnailUrl: 'x' })));
  const f = (n) => 'filter0000' + n, make = (n, keys, palette) => ({ ...row(1, { ...Object.fromEntries(keys.map((k) => [k, 1])) }, 60 + n), id: f(n), hash: hash(20 + n), about: `Filter ${n}\n${n < 4 ? 'Ono, Studio ' : 'Vox'}`, palette });
  await store.rpc('tb2_put_records', { rows: [
    make(1, ['skull', '=people:one', '=text:none', '=tags:arrow'], [['00aa00', 1]]), make(2, ['skull', '=people:one', '=text:few', '=layout:left'], [['00aa00', 0.5], ['ff0000', 0.5]]), make(3, ['skull', '=people:several', '=text:none'], [['ff0000', 1]]),
    make(4, ['skull', '=people:none', '=text:few', '=tags:arrow'], [['ffffff', 1]]), make(5, ['=people:none', '=text:none'], [['000000', 1]]), make(6, ['=people:one', '=text:many'], [['808080', 1]])] });
  const find = async (q) => (await answer('/search?' + q)).ids.map((i) => +i.slice(-1)), set = async (q) => (await find(q)).sort();
  assert.deepEqual(await find('people=one'), [6, 2, 1], 'newest first'); assert.deepEqual(await find('people=one&people=several'), [6, 3, 2, 1]); assert.deepEqual(await find('people=one&text=none'), [1]);
  assert.deepEqual(await find('channels=' + encodeURIComponent('Ono, Studio ')), [3, 2, 1]); assert.deepEqual(await find('tags=arrow'), [4, 1]); assert.deepEqual(await find('people=nope'), []);
  assert.deepEqual(await set('q=skull&people=one'), [1, 2]); assert.deepEqual(await set('q=calavera%20skull&people=one&text=none'), []); assert.deepEqual(await set('q=skull%20-arrow&text=few'), [2, 4]);
  assert.deepEqual(await find('colour=00aa00'), [1, 2]); assert.deepEqual(await find('colour=00aa00&colour=FF0000'), [2]); assert.deepEqual(await find('colour=00aa00&text=none'), [1]); assert.deepEqual(await find('q=skull&colour=ff0000'), [3, 2]);
  assert.ok(!(await find('q=skull&like=' + f(1) + '&people=one')).includes(1)); assert.deepEqual(await set(`like=${f(1)}&people=several`), [3]);
  await post({ id: f(3), stars: 3 }); await post({ id: f(4), stars: 5 }); assert.deepEqual(await find('stars=3'), [4, 3]); assert.deepEqual(await find('stars=4'), [4]); assert.deepEqual(await find('stars=1&people=several'), [3]); assert.deepEqual(await find('stars=0&people=one'), [6, 2, 1], '0, those without any');
  for (const odd of ['colour=red', 'colour=12345', 'not_colour=red', 'stars=6', 'stars=x', 'all=nothing', 'people=one&like=nope']) assert.equal((await call('/search?' + odd)).status, 400, odd);

  // Taken away: whatever has any of them, whatever else it has.
  assert.deepEqual(await set('q=skull&not_tags=arrow'), [2, 3]); assert.deepEqual(await find('people=one&not_text=none&not_text=many'), [2]); assert.deepEqual(await find('people=one&not_people=one'), []);
  assert.deepEqual(await find(`channels=${encodeURIComponent('Ono, Studio ')}&not_people=one`), [3]); assert.deepEqual(await set('q=skull&not_channels=Vox'), [1, 2, 3]); assert.deepEqual(await set('q=skull&not_colour=00aa00'), [3, 4]); assert.deepEqual(await find('q=skull&colour=ff0000&not_colour=00aa00'), [3]);
  assert.ok(!(await answer('/search?not_tags=arrow')).ids.some((i) => [f(1), f(4)].includes(i))); assert.deepEqual((await answer('/search?not_tags=nothing')).ids, (await answer('/board')).items.map((i) => i.id), 'what nobody has takes nothing away');
  // All of them, for the kinds that say so.
  assert.deepEqual(await find('tags=arrow&tags=style-minimal&all=tags'), [4, 1]); assert.deepEqual(await find('tags=arrow&tags=good%20hook&all=tags'), []); assert.deepEqual(await find('tags=arrow&tags=good%20hook'), [6, 4, 1]);
  assert.deepEqual(await find('tags=style-minimal&tags=good%20hook&all=tags&people=one'), [6]); assert.deepEqual(await find('people=one&all=tags'), [6, 2, 1], 'with no tags it says nothing');

  // What it says there are is what a click gives, whatever is already picked.
  for (const base of ['', 'people=one&', 'q=skull&', 'colour=00aa00&', 'stars=3&', 'stars=0&', 'q=skull&people=one&text=none&', `like=${f(1)}&`, 'not_tags=arrow&', 'q=skull&not_text=few&', 'not_channels=Vox&people=one&']) {
    const left = await answer('/filters?' + base); assert.deepEqual(Object.keys(left), ['tags', 'people', 'text', 'layout', 'style', 'channels', 'stars']);
    for (const [kind, options] of Object.entries(left)) for (const { k, n } of options) {
      if (base.includes(`not_${kind}=${encodeURIComponent(k)}`)) { // how many would come back
        const less = base.replace(`not_${kind}=${encodeURIComponent(k)}&`, ''); assert.equal((less ? (await answer('/search?' + less)).ids : (await answer('/board')).items).length - (await answer('/search?' + base)).ids.length, n, `${base} back ${k}`); continue;
      }
      const rest = base.split('&').filter((x) => x && !x.startsWith(kind + '=')).join('&');
      if (n || !rest) assert.equal((await answer(`/search?${rest}&${kind}=${encodeURIComponent(k)}`)).ids.length, n, `${base} ${kind}=${k}`);
    }
  }
});
test('the tags of the filters: his own first, then the words; the old ones are not offered, and still answer', async () => {
  const { tags, people, stars } = await answer('/filters');
  assert.deepEqual(tags[0], { k: 'good hook', w: 'Good hook', n: 1 }); assert.deepEqual(tags[1], { k: 'arrow', w: 'Arrow', n: 2 }); assert.ok(!tags.some(({ k }) => k === 'style-minimal'));
  assert.deepEqual(people.map(({ k }) => k), Object.keys(OFFER.people)); assert.deepEqual(stars.map(({ k, n }) => [k, n]).slice(0, 2), [[5, 1], [3, 2]], 'that or more, only those that exist'); assert.equal(stars.at(-1).k, 0); assert.equal(stars.length, 3);
  assert.deepEqual((await answer('/filters?people=none&stars=4')).stars.map(({ k, n }) => [k, n]), [[5, 1], [4, 1], [0, 1]]);
  assert.deepEqual((await answer('/filters?tags=style-minimal&all=tags&people=one')).tags.map(({ k, n }) => [k, n]), [['good hook', 1], ['style-minimal', 3], ['arrow', 1]], 'how many stay with one more');
  const gone = await answer('/filters?not_tags=arrow&not_channels=Nobody'); assert.equal(gone.tags.find(({ k }) => k === 'arrow').n, 2); assert.equal(gone.channels.at(-1).k, 'Nobody', 'what is taken away stays, to take it back');
  const { ids } = await answer('/search?tags=style-minimal'); assert.ok(ids.length > 5); assert.deepEqual((await answer('/filters?tags=style-minimal')).tags.find(({ k }) => k === 'style-minimal'), { k: 'style-minimal', w: 'Minimal', n: ids.length });
});
test('a tone gives every picture that shows it, and when they are few the 24 nearest', async () => {
  const many = Array.from({ length: 60 }, (_, n) => ({ id: 'tone' + String(n).padStart(7, '0'), share: n < 30 ? 0.03 : 0.3, tone: n < 30 ? 'd400a0' : n < 40 ? 'd400a0' : '5a7a00' }));
  await store.save(many.map(({ id }, n) => ({ id, title: 'Tone', channel: 'Tone', tags: [], imageHash: hash(100 + n), imageWidth: 1280, imageHeight: 720, thumbnailUrl: 'x' })));
  await store.rpc('tb2_put_records', { rows: many.map(({ id, share, tone }, n) => ({ ...row(1, {}), id, hash: hash(100 + n), about: 'Tone\nTone', palette: [[tone, share], ['000000', 1 - share]] })) });
  const share = Object.fromEntries(many.map((m) => [m.id, m.share])), of = async (tone) => (await answer('/search?colour=' + tone)).ids.map((i) => share[i]);
  assert.deepEqual(await of('d400a0'), [...Array(10).fill(0.3), ...Array(14).fill(0.03)]); assert.deepEqual(await of('5a7a00'), Array(20).fill(0.3));
  await store.delete(many.map(({ id }) => id));
});
test('the colours of the board travel whole', async () => {
  const { items } = await answer('/palettes'), of = Object.fromEntries(items); assert.equal(of.filter00002, '00aa001f4ff00001f4'); assert.equal(of.filter00001, '00aa003e8');
});
test('without the migration of the filters, everything there was goes on', async () => {
  const names = ['tb2_find(jsonb)', 'tb2_filters(jsonb)', 'tb2_palettes()', 'tb2_rate(text,integer)'], rename = (from, to) => Promise.all(names.map((n) => store.db.exec(`alter function ${n.replace('(', from + '(')} rename to ${n.split('(')[0]}${to}`)));
  await rename('', '_later');
  try {
    for (const path of ['/board', '/search?q=skull', '/item?id=' + id(2), '/similar?id=' + id(2), '/suggest']) assert.equal((await call(path)).status, 200, path);
    assert.equal((await call('/search?people=one')).status, 503); assert.equal((await post({ id: id(2), stars: 1 })).status, 503); assert.deepEqual((await answer('/filters')).channels, []); assert.deepEqual((await answer('/palettes')).items, []);
  } finally { await rename('_later', ''); }
});
