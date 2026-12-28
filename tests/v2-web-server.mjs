// The site on this Mac, without Supabase: the real API of v2 over a throwaway Postgres in memory, and the pictures from disk at
// the addresses they have in Supabase. The tests of the page use it with a small board; to look at it with the real one:
//   node tests/v2-web-server.mjs --backup <.local/backup-…> --export <pipeline export> --light <folder with w320 and w640>
//     --pictures <folder>[,<folder>…] [--search <worktree of Search, until it is merged>] [--db <folder, to start faster next time>]
//     [--delay 300] [--port 8130]
import { createServer } from 'node:http';
import { gzipSync } from 'node:zlib';
import { readFile } from 'node:fs/promises';
import { existsSync } from 'node:fs';
import { resolve, extname, join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { openLocalStore } from '../tools/local-store.mjs';
import { seed } from '../tools/v2-inbox-local.mjs';
import { serve } from '../supabase/functions/board-v2/router.mjs';
import { routes as capture } from '../supabase/functions/board-v2/capture.mjs';
import { routes as inbox } from '../supabase/functions/board-v2/inbox.mjs';

const ROOT = fileURLToPath(new URL('..', import.meta.url));
const TYPES = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.svg': 'image/svg+xml', '.png': 'image/png', '.jpg': 'image/jpeg', '.webp': 'image/webp' };
export const TOKEN = 'only-for-this-mac';

/** The store of the tests, able to call any function of v2 by name. */
export async function openStore(directory, search = ROOT) {
  const store = await openLocalStore(directory), old = store.rpc.bind(store), { db } = store;
  const sql = 'supabase/migrations/202612280002_v2_search.sql';
  if (!(await db.query("select to_regclass('public.tb2_records') as r")).rows[0].r && existsSync(join(search, sql))) await db.exec(await readFile(join(search, sql), 'utf8'));
  store.rpc = async (name, args = {}) => {
    if (!name.startsWith('tb2_')) return old(name, args);
    const keys = Object.keys(args), values = keys.map((k) => (args[k] && typeof args[k] === 'object' && !(Array.isArray(args[k]) && k === 'ids') ? JSON.stringify(args[k]) : args[k]));
    const { rows } = await db.query(`select * from public.${name}(${keys.map((k, i) => `${k} => $${i + 1}`).join(', ')})`, values);
    return rows.length === 1 && Object.keys(rows[0]).length === 1 && name in rows[0] ? rows[0][name] : rows;
  };
  store.removeImages = async () => {};
  return store;
}

const lines = async (file) => (await readFile(file, 'utf8')).split('\n').filter(Boolean).map((l) => JSON.parse(l));

/** The real board of a backup, with what the pipeline knows of it, and something in the inbox. */
export async function fill(store, { backup, exported, candidates }) {
  const { db } = store, videos = await seed(store, backup);
  await db.query(`insert into tb2_images(hash, width, height, light) select distinct on (data->>'imageHash') data->>'imageHash', coalesce((data->>'imageWidth')::int, 1280), coalesce((data->>'imageHeight')::int, 720), true
    from tb_videos where data->>'imageHash' ~ '^[0-9a-f]{64}$' on conflict (hash) do update set light = true`);
  if (exported) {
    const here = new Set(videos.map((v) => v.id)), records = (await lines(`${exported}/tb2_records.jsonl`)).filter((r) => here.has(r.id));
    for (let i = 0; i < records.length; i += 200) await store.rpc('tb2_put_records', { rows: records.slice(i, i + 200) });
    for (const [table, columns] of [['tb2_words', 'word,idea,seen'], ['tb2_ideas', 'idea,look,label,rank'], ['tb2_similar', 'item_id,ids']]) {
      const rows = await lines(`${exported}/${table}.jsonl`);
      for (let i = 0; i < rows.length; i += 1000) await db.query(`insert into ${table}(${columns}) select ${columns} from jsonb_populate_recordset(null::${table}, $1)`, [JSON.stringify(rows.slice(i, i + 1000))]);
    }
  }
  await store.rpc('tb2_inbox_due', { p: {} });
  if (candidates) await db.query(`insert into tb2_candidates(id, channel_id, channel, title, published_at, views, hash, image_url, width, height, score, near, state)
    select id, channel, channel, title, published_at, 1000 * (1 + abs(hashtext(id)) % 900), hash, '', 1280, 720, score, near, 'open' from jsonb_to_recordset($1) as x(id text, channel text, title text, published_at timestamptz, hash text, score real, near text[], state text)
    where state = 'open' on conflict do nothing`, [JSON.stringify(JSON.parse(await readFile(candidates, 'utf8')))]);
  await db.exec('analyze');
}

/** Serves the page, the API and the pictures. `delay` is what Supabase takes to answer; `calls` keeps what the page asked for. */
export async function serveSite({ store, routes = {}, pictures = [], light, port = 0, delay = 0 }) {
  const calls = [], state = { delay, down: false };
  const api = serve({ store, authToken: TOKEN, routes: { ...capture, ...inbox, ...routes } });
  const server = createServer(async (req, res) => {
    const url = new URL(req.url, `http://${req.headers.host}`), path = decodeURIComponent(url.pathname);
    const send = (status, headers, body) => {
      const zip = body && /text|json|svg|javascript/.test(headers['Content-Type'] || headers['content-type'] || '') && /gzip/.test(req.headers['accept-encoding'] || '');
      res.writeHead(status, { ...headers, ...(zip ? { 'Content-Encoding': 'gzip' } : {}) }); res.end(zip ? gzipSync(body) : body);
    };
    try {
      if (path.startsWith('/functions/v1/board-v2')) {
        const chunks = []; for await (const c of req) chunks.push(c);
        const body = Buffer.concat(chunks); calls.push({ method: req.method, path: path.slice(22) + url.search, body: body.length && body.length < 1e5 ? JSON.parse(body) : null });
        if (state.down) return res.destroy();
        const [answer] = await Promise.all([api(new Request(url, { method: req.method, headers: req.headers, body: body.length ? body : undefined })), new Promise((r) => setTimeout(r, state.delay))]);
        return send(answer.status, Object.fromEntries(answer.headers), Buffer.from(await answer.arrayBuffer()));
      }
      const picture = path.match(/^\/storage\/v1\/object\/public\/thumbnails\/((?:w320|w640)\/)?([0-9a-f]{64})\.(webp|jpg)$/);
      if (picture) {
        const from = picture[1] ? [light && join(light, picture[1], `${picture[2]}.webp`)] : pictures.map((p) => join(p, `${picture[2]}.jpg`)), file = from.find((f) => f && existsSync(f));
        return file ? send(200, { 'Content-Type': TYPES[extname(file)], 'Cache-Control': 'public, max-age=31536000, immutable', 'Access-Control-Allow-Origin': '*' }, await readFile(file)) : send(404, {}, '');
      }
      const file = resolve(ROOT, path === '/' ? 'index.html' : '.' + path);
      if (!file.startsWith(ROOT) || !/^\/(index\.html|web\/.*|[\w-]+\.(html|js|json|svg|png))?$/.test(path) || !existsSync(file)) return send(404, {}, '');
      send(200, { 'Content-Type': TYPES[extname(file)] || 'application/octet-stream', 'Cache-Control': 'no-cache' }, await readFile(file));
    } catch (error) { console.error(path, error); if (!res.headersSent) send(500, {}, ''); }
  });
  await new Promise((r) => server.listen(port, '127.0.0.1', r));
  return { url: `http://127.0.0.1:${server.address().port}`, calls, state, close: () => new Promise((r) => { server.closeAllConnections(); server.close(r); }) };
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const args = process.argv.slice(2), opt = (name, otherwise) => { const i = args.indexOf('--' + name); return i < 0 ? otherwise : args[i + 1]; };
  const search = resolve(opt('search', ROOT)), db = opt('db') && resolve(opt('db')), ready = db && existsSync(db), t = performance.now();
  const store = await openStore(db, search);
  if (!ready) await fill(store, { backup: opt('backup'), exported: opt('export'), candidates: opt('candidates') });
  const { routes } = await import(pathToFileURL(join(search, 'supabase/functions/board-v2/search.mjs')));
  // What Search is still finishing, with the shape of the contract: a picture for each word, and words together with a picture.
  const board = new Map((await store.rpc('tb2_board_list')).map((x) => [x.id, x])), ask = async (q) => (await store.rpc('tb2_search', { q, max_results: 200 })).map((r) => r.id);
  const suggest = routes['GET /suggest'], find = routes['GET /search']; await ask('warm up');
  const extra = { 'GET /suggest': async (a) => { const { words } = await suggest(a); return { words: typeof words[0] !== 'string' ? words : (await Promise.all(words.slice(0, 24).map(async (w) => { const x = board.get((await ask(w))[0]); return x && { w, h: x.h, l: x.l }; }))).filter(Boolean) }; },
    'GET /search': async (a) => { const like = a.url.searchParams.get('like'), { ids } = await find(a); if (!like || find.toString().includes('like')) return { ids }; const near = await store.rpc('tb2_similar_to', { item: like }); return { ids: [...near.filter((i) => ids.includes(i)), ...ids.filter((i) => i !== like && !near.includes(i))] }; } };
  const site = await serveSite({ store, routes: { ...routes, ...extra }, light: opt('light'), pictures: (opt('pictures', '')).split(',').filter(Boolean), port: Number(opt('port', 8130)), delay: Number(opt('delay', 0)) });
  console.log(`${site.url}  token ${TOKEN}  ready in ${Math.round(performance.now() - t)} ms`);
}
