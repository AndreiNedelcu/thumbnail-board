// The search of v2 on this Mac, without Supabase: a throwaway Postgres in memory with the real migrations and the rows `upload.py --out` writes.
//   node pipeline/local-db.mjs <export folder> "flecha roja" "red arrow"     prints ids and times
//   node pipeline/local-db.mjs <export folder> --file queries.json out.json  { query: [ids] }
import { readFile, writeFile } from 'node:fs/promises';
import { openLocalStore } from '../tools/local-store.mjs';

const lines = async (file) => (await readFile(file, 'utf8')).split('\n').filter(Boolean).map((l) => JSON.parse(l));
const chunks = (rows, n) => Array.from({ length: Math.ceil(rows.length / n) }, (_, k) => rows.slice(k * n, k * n + n));

/** A store like the one of the API, able to call any function by name: rpc('tb2_search', { q }) */
export async function openSearchStore(folder) {
  const store = await openLocalStore(); const { db } = store, board = store.rpc.bind(store);
  store.rpc = async (name, args = {}) => {
    if (!name.startsWith('tb2_')) return board(name, args);
    const keys = Object.keys(args), values = keys.map((k) => (args[k] && typeof args[k] === 'object' ? JSON.stringify(args[k]) : args[k]));
    const { rows } = await db.query(`select * from public.${name}(${keys.map((k, i) => `${k} => $${i + 1}`).join(', ')})`, values);
    return rows.length === 1 && Object.keys(rows[0]).length === 1 && name in rows[0] ? rows[0][name] : rows;
  };
  if (folder) {
    const items = await lines(`${folder}/items.jsonl`);
    for (const part of chunks(items.filter((i) => i.id === i.video_id), 500)) await store.save(part.map((i) => ({ id: i.id, title: i.title, channel: i.channel, imageHash: i.hash, imageWidth: 1280, imageHeight: 720, thumbnailUrl: 'x' })));
    for (const part of chunks(await lines(`${folder}/tb2_records.jsonl`), 200)) await store.rpc('tb2_put_records', { rows: part });
    for (const [table, columns] of [['tb2_words', 'word,idea,seen,kind'], ['tb2_ideas', 'idea,look,label,rank,shown'], ['tb2_similar', 'item_id,ids']]) {
      for (const part of chunks(await lines(`${folder}/${table}.jsonl`), 1000)) await db.query(`insert into ${table}(${columns}) select ${columns} from jsonb_populate_recordset(null::${table}, $1)`, [JSON.stringify(part)]);
    }
    await db.exec('analyze');
  }
  return store;
}

if (process.argv[1] === new URL(import.meta.url).pathname) {
  const [folder, ...queries] = process.argv.slice(2); let t = performance.now();
  const store = await openSearchStore(folder); console.error('loaded in', Math.round(performance.now() - t), 'ms');
  const search = async (q) => { t = performance.now(); const rows = await store.rpc('tb2_search', { q }); return { ms: Math.round(performance.now() - t), rows }; };
  await search('calentar');
  if (queries[0] === '--file') {
    const out = {}; let ms = 0;
    for (const q of JSON.parse(await readFile(queries[1], 'utf8'))) { const r = await search(q); out[q] = r.rows.map((x) => [x.id, +x.score.toFixed(3)]); ms += r.ms; }
    await writeFile(queries[2], JSON.stringify(out)); console.log(Object.keys(out).length, 'searches,', Math.round(ms / Object.keys(out).length), 'ms each');
  } else for (const q of queries) {
    const { ms, rows } = await search(q);
    console.log(`\n${q} · ${rows.length} · ${ms} ms · ${JSON.stringify(await store.rpc('tb2_read', { q }))}\n  ${rows.slice(0, 12).map((x) => `${x.id} ${x.score.toFixed(2)}`).join('  ')}`);
  }
  await store.db.close();
}
