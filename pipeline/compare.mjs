// The search of the page (web/search/search.js) against the one of the database, over the real board: the same answers, in the same order.
//   node pipeline/compare.mjs <export folder> [how many] [seed]     after any change to one of them. `npm test` does it with a made-up board
// The searches are made up from the words of the board: alone, together, half written, misspelt, taken away, between quotes, with tones and with filters.
import { readFile } from 'node:fs/promises';
import { gunzipSync } from 'node:zlib';
import { openSearchStore } from './local-db.mjs';
import { serve } from '../supabase/functions/board-v2/router.mjs';
import { routes } from '../supabase/functions/board-v2/search.mjs';
import { openSearch } from '../web/search/search.js';
import { openAlike } from '../web/search/alike.js';

export async function compare(folder, many = 1000, seed = 1) {
  const lines = async (name) => (await readFile(`${folder}/${name}.jsonl`, 'utf8')).split('\n').filter(Boolean).map((l) => JSON.parse(l));
  let a = seed; const next = () => { a = (a + 0x6d2b79f5) >>> 0; let t = Math.imul(a ^ (a >>> 15), a | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
  const one = (list) => list[Math.floor(next() * list.length)], some = (n, make) => Array.from({ length: n }, make);

  const store = await openSearchStore(folder), api = serve({ store, authToken: 'x', routes }), get = async (path) => (await api(new Request('http://x/functions/v1/board-v2' + path))).json();
  const now = JSON.parse(await readFile(`${folder}/now.json`)), open = async (name) => gunzipSync(await readFile(`${folder}/${name}`)), page = openSearch(await open(now.index), await open(now.looks)), alike = openAlike(await open(now.similar));

  // Some tags put by hand and some stars, that the export does not have.
  const { items: before } = await get('/board'), OWN = ['good hook', 'arrow', 'style-minimal', 'para el lunes', 'Ñandú, "raro"'];
  for (const { id } of before) { if (next() < .3) await store.db.query("update tb_videos set data = jsonb_set(data, '{tags}', $2) where id = $1", [id, JSON.stringify(some(1 + Math.floor(next() * 2), () => one(OWN)))]); if (next() < .1) await store.rpc('tb2_rate', { item: id, value: 1 + Math.floor(next() * 5) }); }
  page.board((await get('/board')).items); page.tags((await store.db.query('select id, tags from tb2_board where jsonb_array_length(tags) > 0')).rows.map((r) => [r.id, r.tags]));

  const words = await lines('tb2_words'), hand = words.filter((w) => w.kind).map((w) => w.word), all = words.map((w) => w.word), channels = [...new Set(before.map((b) => b.c).filter(Boolean))], ideas = (await lines('tb2_ideas')).filter((i) => i.idea.includes('+')).map((i) => i.idea.replace('+', ' '));
  const tone = () => '#' + some(6, () => one([...'0123456789abcdef'])).join(''), word = () => (next() < .6 ? one(hand) : one(all)), half = (w) => w.slice(0, 3 + Math.floor(next() * 3)), wrong = (w) => { const i = 1 + Math.floor(next() * Math.max(1, w.length - 2)); return next() < .5 ? w.slice(0, i) + w.slice(i + 1) : w.slice(0, i) + (w[i + 1] || '') + (w[i] || '') + w.slice(i + 2); };
  const LINK = ['sin', 'without', 'no', 'ni', 'y', 'and', 'o', 'or', 'con', 'with', 'de', 'of', 'una', 'the', ',', '-', 'text', 'texto', 'person', 'persona', 'flecha', 'roja', 'red', 'arrow'];
  const SHAPES = [word, () => one(ideas), () => `${word()} ${word()}`, () => `${word()} ${word()} ${word()}`, () => `${word()} sin ${word()}`, () => `${word()} without ${word()} ${word()}`, () => `${one(ideas)} -${word()}`, () => `sin ${word()} y ${word()}`, () => `no ${word()} ni ${word()}`, () => `${word()} y ${word()}, ${word()}`,
    () => half(word()), () => wrong(word()), () => `${wrong(word())} ${word()}`, () => `"${word()}" ${word()}`, () => `${word()} -"${word()}"`, () => one(channels), () => half(one(channels)), tone, () => `${tone()} ${word()}`, () => `${word()} -${tone()}`, () => word().toUpperCase() + '!',
    () => some(2 + Math.floor(next() * 6), () => (next() < .5 ? one(LINK) : next() < .1 ? tone() : word())).join(' ')];
  const offered = await get('/filters'), KINDS = ['people', 'text', 'layout', 'style', 'tags', 'channels'];
  const picks = () => { const p = new URLSearchParams(); if (next() < .4) p.set('q', one(SHAPES)()); if (next() < .3) p.append('colour', tone().slice(1)); if (next() < .1) p.append('not_colour', tone().slice(1)); if (next() < .2) p.set('stars', Math.floor(next() * 6));
    for (const n of some(1 + Math.floor(next() * 3), () => 0)) { const kind = one(KINDS), k = one(offered[kind]).k; p.append(next() < .25 ? `not_${kind}` : kind, k); if (next() < .3) p.append(kind, one(offered[kind]).k); if (next() < .15) p.append('all', kind); } return p; };

  const wrongs = { reading: [], first: [], order: [], set: [], counts: [], similar: [] }; let ties = 0, asked = 0, empty = 0, took = 0, slowest = [0]; const same = (x, y) => JSON.stringify(x) === JSON.stringify(y);
  async function check(params, kind) {
    const p = Object.fromEntries(params), plain = kind === 'search', path = `/search?${params}`, t = performance.now(), mine = page.search(params), ms = performance.now() - t, { ids } = await get(path); asked++; took += ms; if (ms > slowest[0]) slowest = [ms, path]; if (!ids.length) empty++;
    if (same(mine, ids)) return; const q = decodeURIComponent(path);
    if (!plain || !same([...mine].sort(), [...ids].sort())) if (mine.length !== ids.length || !same([...mine].sort(), [...ids].sort())) { wrongs.set.push([q, mine.length, ids.length]); }
    // Two with the very same score can come in either order: the database adds them up in the order it finds them.
    const score = new Map((await store.db.query('select id, place, score from tb2_answers($1, $2, null)', [p.q || '', [...params.getAll('colour'), ...params.getAll('not_colour').map((c) => '-' + c)]])).rows.map((r) => [r.id, r.score])), off = ids.findIndex((id, n) => mine[n] !== id && Math.abs((score.get(id) ?? 0) - (score.get(mine[n]) ?? 9)) > 1e-6);
    if (off < 0) ties++; else (off < 24 ? wrongs.first : wrongs.order).push([q, off]);
  }
  for (let n = 0; n < many; n++) {
    const q = SHAPES[n % SHAPES.length](), read = page.read(q), theirs = await store.rpc('tb2_read', { q }), plain = (l) => l.map((u) => Object.fromEntries(Object.entries(u).sort())); if (!same(plain(read), plain(theirs))) wrongs.reading.push([q, JSON.stringify(read), JSON.stringify(theirs)]);
    await check(new URLSearchParams({ q }), 'search');
    if (n % 3 === 0) { const p = picks(); await check(p, 'filters'); if (n % 9 === 0) { const mine = page.filters(p), theirs = await get(`/filters?${p}`); mine.channels.sort((x, y) => y.n - x.n || (x.k < y.k ? -1 : 1)); theirs.channels.sort((x, y) => y.n - x.n || (x.k < y.k ? -1 : 1)); if (!same(mine, theirs)) { const bad = Object.keys(theirs).filter((k) => !same(mine[k], theirs[k])); wrongs.counts.push([decodeURIComponent(String(p)), bad.join(), JSON.stringify(mine[bad[0]]).slice(0, 200), JSON.stringify(theirs[bad[0]]).slice(0, 200)]); } } }
  }
  const here = new Set((await get('/board')).items.map((x) => x.id));
  for (const id of here) { const mine = alike(id)?.filter((o) => here.has(o)) ?? [], { ids } = await get(`/similar?id=${id}`); if (!same(mine, ids)) wrongs.similar.push([id, mine.length, ids.length]); }
  await store.db.close(); return { asked, empty, ties, wrongs, each: took / asked, slowest };
}

if (process.argv[1] === new URL(import.meta.url).pathname) {
  const [folder, many, seed] = process.argv.slice(2), { asked, empty, ties, wrongs, each, slowest } = await compare(folder, Number(many) || undefined, Number(seed) || undefined);
  console.log(`${asked} searches, ${empty} with no answer. Here: ${each.toFixed(1)} ms each, the slowest ${slowest[0].toFixed(0)} (${decodeURIComponent(slowest[1])}). In another order only among equals: ${ties}`);
  for (const [what, list] of Object.entries(wrongs)) { console.log(`different ${what}: ${list.length}`); for (const l of list.slice(0, 6)) console.log('  ', ...l); }
  process.exitCode = Object.values(wrongs).some((l) => l.length) ? 1 : 0;
}
