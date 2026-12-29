// Inbox v2 on this Mac, without Supabase or the YouTube key.
//   openInbox()      a throwaway database with every migration and the inbox functions (tests use it too)
//   seed(store, f)   fills it with a backup of tb_videos, tb_favorites and tb_settings
//   publicYoutube()  answers the three YouTube calls of the collector from public feeds and pages, cached on disk
// Run: node tools/v2-inbox-local.mjs <backup folder> [--ids names.json] [--fresh 7] [--runs 14] [--db folder] [--port 8787]
//   collects like the real one, then serves the board-v2 inbox so that tools/v2-inbox-rank.py --api can rank it.
//   --ids {channel name: channel id} saves asking YouTube; --db keeps the database to look at it later.
import { createServer } from 'node:http';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { existsSync } from 'node:fs';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { openLocalStore } from './local-store.mjs';
import { serve } from '../supabase/functions/board-v2/router.mjs';
import { routes } from '../supabase/functions/board-v2/inbox.mjs';
import { collect } from '../supabase/functions/board-v2/inbox-collect.mjs';

export async function openInbox(directory) {
  const store = await openLocalStore(directory), old = store.rpc.bind(store);
  store.rpc = async (name, args) => {
    if (!/^tb2_[a-z_]+$/.test(name)) return old(name, args);
    return (await store.db.query(`select public.${name}($1) as r`, [JSON.stringify(args.p)])).rows[0].r;
  };
  store.removed = [];
  store.removeImages = async (paths) => { store.removed.push(...paths); };
  return store;
}

export async function seed(store, folder) {
  const read = async (name) => JSON.parse(await readFile(resolve(folder, name + '.json'), 'utf8'));
  const videos = await read('tb_videos');
  for (let i = 0; i < videos.length; i += 500) await store.db.query(`insert into tb_videos(id,data,position,status,created_at,updated_at,deleted_at) overriding system value
    select id,data,position,status,created_at,updated_at,deleted_at from jsonb_to_recordset($1) as x(id text,data jsonb,position bigint,status text,created_at timestamptz,updated_at timestamptz,deleted_at timestamptz)`, [JSON.stringify(videos.slice(i, i + 500))]);
  await store.db.query("select setval('tb_videos_position_seq',(select max(position) from tb_videos))");
  await store.db.query('insert into tb_favorites(video_id) select x->>\'video_id\' from jsonb_array_elements($1::jsonb) x', [JSON.stringify(await read('tb_favorites'))]);
  for (const s of await read('tb_settings')) await store.setSetting(s.name, s.value);
  return videos;
}

const text = (s) => s.replace(/&(amp|lt|gt|quot|#39);/g, (_, e) => ({ amp: '&', lt: '<', gt: '>', quot: '"', '#39': "'" })[e]);

/** channelOf: video id → channel id, for the board videos whose channel is known. */
export function publicYoutube(cache, channelOf = new Map()) {
  const videos = new Map(), asked = { feeds: 0, searches: 0 };
  const page = async (key, url, headers = {}) => {
    const file = resolve(cache, key);
    if (existsSync(file)) return readFile(file, 'utf8');
    const r = await fetch(url, { headers: { 'User-Agent': 'Mozilla/5.0', ...headers }, signal: AbortSignal.timeout(20000) });
    if (!r.ok) return null;
    const body = await r.text(); await mkdir(cache, { recursive: true }); await writeFile(file, body); return body;
  };
  const answer = (items) => new Response(JSON.stringify({ items }));
  return Object.assign(async (url, options) => {
    const u = new URL(url), p = u.searchParams;
    if (u.hostname !== 'www.googleapis.com') return fetch(url, options);
    if (u.pathname.endsWith('/playlistItems')) {
      const list = p.get('playlistId'); asked.feeds++;
      const xml = await page(list + '.xml', 'https://www.youtube.com/feeds/videos.xml?playlist_id=' + list);
      if (!xml) return new Response(JSON.stringify({ error: { errors: [{ reason: 'playlistNotFound' }] } }), { status: 404 });
      return answer(xml.split('<entry>').slice(1).map((e) => {
        const get = (r) => text(r.exec(e)?.[1] || ''), id = get(/<yt:videoId>(.*?)</);
        videos.set(id, { id, snippet: { publishedAt: get(/<published>(.*?)</), channelId: get(/<yt:channelId>(.*?)</), title: get(/<title>(.*?)<\/title>/), channelTitle: get(/<name>(.*?)<\/name>/), liveBroadcastContent: 'none' }, statistics: { viewCount: get(/views="(\d+)"/) }, contentDetails: { duration: 'PT10M' } });
        return { contentDetails: { videoId: id } };
      }));
    }
    if (u.pathname.endsWith('/videos')) return answer(p.get('id').split(',').map((id) => videos.get(id) || (channelOf.has(id) && { id, snippet: { channelId: channelOf.get(id), channelTitle: '', title: '', publishedAt: '2020-01-01T00:00:00Z' } })).filter(Boolean));
    asked.searches++;
    const html = await page('search-' + Buffer.from(p.get('q')).toString('base64url').slice(0, 80) + '.html', 'https://www.youtube.com/results?search_query=' + encodeURIComponent(p.get('q')), { Cookie: 'SOCS=CAI', 'Accept-Language': 'en' });
    return answer([...(html || '').matchAll(/"videoRenderer":\{"videoId".*?"ownerText":\{"runs":\[\{"text":"(.*?)","navigationEndpoint".*?"browseId":"(UC[\w-]{22})"/g)].map((m) => ({ snippet: { channelTitle: m[1], channelId: m[2] } })));
  }, { asked });
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const args = process.argv.slice(2), opt = (name, otherwise) => { const i = args.indexOf('--' + name); return i < 0 ? otherwise : args[i + 1]; };
  const cache = resolve('.local/inbox-sim'), store = await openInbox(opt('db') && resolve(opt('db')));
  const rows = await seed(store, args[0]);
  let channelOf = new Map();
  if (opt('ids')) { const ids = JSON.parse(await readFile(opt('ids'), 'utf8')); channelOf = new Map(rows.filter((v) => ids[v.data.channel]).map((v) => [v.id, ids[v.data.channel]])); }
  const fetcher = publicYoutube(cache, channelOf), total = { units: 0, searches: 0 };
  for (let run = 0; run < Number(opt('runs', 14)); run++) {
    const t = Date.now(), r = await collect({ store, key: 'none', fetcher, limits: { fresh: Number(opt('fresh', 45)), channels: 60 } });
    total.units += r.units; total.searches += r.searches;
    console.log(`run ${run + 1}: ${r.channels} channels, ${r.names} names, ${r.pictures} pictures, near +${r.near} (${r.seed}), ${r.units} units, ${((Date.now() - t) / 1000).toFixed(1)} s`, r.errors.length ? r.errors : '');
    if (!r.channels && !r.names) break;
  }
  console.log('total', total, (await store.db.query("select source, state, count(*)::int as n from tb2_channels group by 1,2 order by 1,2")).rows, (await store.db.query("select state, count(*)::int as n from tb2_candidates group by 1")).rows);
  const run = serve({ store, authToken: 'local', env: { youtubeKey: 'none' }, routes, fetcher });
  createServer(async (req, res) => {
    let body = ''; for await (const c of req) body += c;
    const r = await run(new Request('http://local/board-v2' + req.url, { method: req.method, headers: { 'X-Auth-Token': req.headers['x-auth-token'] || '' }, body: req.method === 'POST' ? body : undefined }));
    res.writeHead(r.status, { 'Content-Type': 'application/json' }); res.end(await r.text());
  }).listen(Number(opt('port', 8787)), '127.0.0.1', () => console.log('ready'));
  process.on('SIGTERM', async () => { await store.db.close(); process.exit(0); });
}
