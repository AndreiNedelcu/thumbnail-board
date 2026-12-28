// How long his searches take, in a real browser and against the real server. It only reads: there is no token, so nothing can be written.
//   node tests/v2-search-times.mjs <playwright-core folder> <chromium> <folder of the site> [visits] [--files <folder of upload.py --out>]
// `--files`: while they are not in Storage yet. What they have comes from this Mac, but the page waits for as many bytes of thumbnails from the real CDN before it
// gets each one, and for a real answer of the database before /now: the network, the connections and the queues are the real ones.
import { createRequire } from 'node:module';
import { createServer } from 'node:http';
import { readFile } from 'node:fs/promises';
import { existsSync } from 'node:fs';
import { extname, resolve } from 'node:path';
import { gzipSync } from 'node:zlib';
const args = process.argv.slice(2), at = args.indexOf('--files'), files = at < 0 ? null : args.splice(at, 2)[1], [core, executablePath, folder = '.', visits = '3'] = args, { chromium } = createRequire(import.meta.url)(core);
const TYPES = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript', '.css': 'text/css', '.png': 'image/png' }, root = resolve(folder);
const REAL = 'https://zdodflwtphnzvfkuarmn.supabase.co', real = async (path) => (await fetch(`${REAL}/functions/v1/board-v2${path}`)).json();
const stand = {}; let now, list; if (files) { const { items } = await real('/board'); now = { ...JSON.parse(await readFile(`${files}/now.json`)), board: 'board.bin', at: Date.now(), items: items.slice(0, 60), words: (await real('/suggest')).words }; list = gzipSync(JSON.stringify(items)); await standIns(items); }
/** For each file, thumbnails that weigh the same, already in this place of the CDN. */
async function standIns(items) {
  const some = items.filter((x) => x.l).slice(100, 140).flatMap((x) => [`w320/${x.h}.webp`, `${x.h}.jpg`]).map((n) => `${REAL}/storage/v1/object/public/thumbnails/${n}`), sizes = []; for (const url of some) await fetch(url).then(async (r) => sizes.push({ url, size: (await r.arrayBuffer()).byteLength }), () => {});
  const { index, looks, similar, board } = now, weigh = { 'now.bin': gzipSync(JSON.stringify(now)).length, [board]: list.length }; for (const n of [index, looks, similar]) weigh[n] = (await readFile(`${files}/${n}`)).length;
  for (const [name, bytes] of Object.entries(weigh)) { let left = bytes; stand[name] = []; while (left > 5000) { const next = sizes.filter((x) => !Object.values(stand).flat().includes(x.url)).sort((a, b) => Math.abs(a.size - left) - Math.abs(b.size - left))[0]; stand[name].push(next.url); left -= next.size; } }
}
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
const server = createServer(async (req, res) => {
  const path = new URL(req.url, 'http://x').pathname, name = path.match(/^\/files\/(.+)$/)?.[1];
  if (path === '/now') { res.writeHead(200, { 'Content-Type': 'application/json' }); return res.end(JSON.stringify({ ...now, items: undefined, words: undefined, busy: false, stars: [] })); }
  if (name) {
    const body = name === 'now.bin' ? gzipSync(JSON.stringify(now)) : name === now.board ? list : await readFile(`${files}/${name}`).catch(() => null); res.writeHead(body ? 200 : 404, { 'Cache-Control': name === 'now.bin' ? 'max-age=3600' : 'max-age=31536000, immutable' }); return res.end(body ?? '');
  }
  const file = resolve(root, path === '/' ? 'index.html' : '.' + path); if (!file.startsWith(root) || !existsSync(file)) { res.writeHead(404); return res.end(); }
  let body = await readFile(file); const change = (from, to) => { const next = String(body).replace(from, to); if (next === String(body)) throw new Error(`${path} changed`); body = next; };
  if (files && /\/(quick|board)\.js$/.test(path)) change("PICTURES.replace(/thumbnails$/, 'search')", "'/files'"); if (files && path === '/web/board.js') change("read('/now')", "fetch('/now').then((r) => r.json())");
  if (path === '/') { change("? '' :", `? '${REAL}' :`); if (files) change("TB2.host + '/storage/v1/object/public/search/now.bin'", "'/files/now.bin'"); }
  res.writeHead(200, { 'Content-Type': TYPES[extname(file)] || 'application/octet-stream', 'Cache-Control': 'max-age=600' }); res.end(body); // as GitHub Pages
});
await new Promise((r) => server.listen(0, '127.0.0.1', r)); const url = `http://127.0.0.1:${server.address().port}/?ui=1`;
const browser = await chromium.launch({ executablePath, args: ['--use-mock-keychain', '--password-store=basic'] }), median = (l) => [...l].sort((a, b) => a - b)[Math.floor(l.length / 2)], ms = (l) => (l.length ? `${Math.round(median(l))} (${Math.round(Math.min(...l))}–${Math.round(Math.max(...l))})` : '–');

async function visit(context) {
  const p = await context.newPage();
  if (files) await p.addInitScript(([stand, small]) => {
    const real = window.fetch; window.fetch = async (url, options) => { const name = String(url).match(/^\/files\/(.+)$/)?.[1], first = name ? stand[name] : url === '/now' ? [small] : []; await Promise.all((first || []).map(async (u) => (await real(u, options)).arrayBuffer())); return real(url, options); };
  }, [stand, `${REAL}/functions/v1/board-v2/suggest`]);
  await p.addInitScript(() => {
    const T = (window.T = { seen: 0, one: 0 }), onScreen = () => [...document.querySelectorAll('.block .t[data-id] img')].filter((i) => { const r = i.getBoundingClientRect(); return r.width && r.bottom > 0 && r.top < innerHeight; });
    const look = () => { const all = onScreen(); if (!T.one && all.some((i) => i.complete && i.naturalWidth)) T.one = performance.now(); if (all.length > 5 && all.every((i) => i.complete && i.naturalWidth)) T.seen = performance.now(); else requestAnimationFrame(look); }; requestAnimationFrame(look);
    T.ids = () => [...document.querySelectorAll('.block .t[data-id]')].slice(0, 12).map((t) => t.dataset.id).join();
    T.until = (act) => new Promise((done) => { const was = T.ids(), t = performance.now(), see = () => { const now = T.ids(); if (now && now !== was) done(performance.now() - t); else if (performance.now() - t > 15000) done(NaN); else requestAnimationFrame(see); }; act(); see(); });
  });
  await p.goto(url); p.evaluate(async () => { window.B = await import('./web/board.js'); }).catch(() => {}); await p.waitForFunction(() => T.seen, null, { timeout: 30000 }); return p;
}
const idea = async (p, n) => (await p.waitForFunction((n) => document.querySelectorAll('.strip .idea').length > n, n, { timeout: 30000 }), p.evaluate((n) => T.until(() => document.querySelectorAll('.strip .idea')[n].click()), n)), home = (p) => p.evaluate(() => T.until(() => document.querySelector('.strip .idea[aria-pressed=true]')?.click() ?? (history.back())));
async function type(p, q) { await p.keyboard.press('/'); await p.keyboard.press('Meta+a'); return p.evaluate((q) => T.until(() => { const i = document.activeElement; i.value = q; i.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true })); }), q); }
const SEARCHES = ['close up', 'red arrow', 'flecha', 'minimal', 'before and after', 'money', 'flecha roja sobre fondo blanco', 'rojo sin flecha', '#1fb5ad', 'mujer sorprendida', 'fondo amarillo y texto grande'];

const out = { one: [], oneAgain: [], seen: [], again: [], first: [], firstLater: [], ready: [], ideas: [], later: [], typed: Object.fromEntries(SEARCHES.map((q) => [q, []])), early: [] };
for (let v = 0; v < Number(visits); v++) {
  const context = await browser.newContext({ viewport: { width: 1440, height: 900 } }); let p = await visit(context); out.seen.push(await p.evaluate(() => T.seen)); out.one.push(await p.evaluate(() => T.one));
  out.early.push(...await p.evaluate(() => performance.getEntriesByType('resource').filter((r) => /\.bin$|search\.js/.test(r.name) && r.startTime < T.seen - 20).map((r) => r.name.split('/').at(-1))));
  if (v % 2 === 0) { await p.waitForFunction(() => document.querySelectorAll('.strip .idea').length > 5, null, { timeout: 20000 }); out.first.push(await idea(p, v + 1)); await home(p); } // the very moment his thumbnails are there
  const got = await p.waitForFunction(() => window.B?.quick() && performance.now(), null, { timeout: 8000 }).then((h) => h.jsonValue(), () => null); if (got && v % 2) out.ready.push(got - await p.evaluate(() => T.seen));
  for (const n of [5, 6, 7]) { out.ideas.push(await idea(p, n)); await home(p); } for (const q of SEARCHES) out.typed[q].push(await type(p, q)); await wait(600); await p.close();
  p = await visit(context); out.again.push(await p.evaluate(() => T.seen)); out.oneAgain.push(await p.evaluate(() => T.one)); out.firstLater.push(await idea(p, 9)); await home(p); for (const n of [10, 11]) { out.later.push(await idea(p, n)); await home(p); } await context.close();
}
console.log(`${folder}, ${visits} visits; milliseconds, median (fastest–slowest)\nfirst visit: the first thumbnail ${ms(out.one)}, all the ones on the screen ${ms(out.seen)}; asked for before them: ${out.early.join(' ') || 'nothing of the search'}\n  an idea of the home in that very moment ${ms(out.first)}; the search is here ${ms(out.ready)} after them; then, an idea ${ms(out.ideas)}\nlater visits: the first ${ms(out.oneAgain)}, all ${ms(out.again)}; an idea in that very moment ${ms(out.firstLater)}, and then ${ms(out.later)}`);
for (const [q, l] of Object.entries(out.typed)) console.log(`  ${q.padEnd(34)} ${ms(l)}`);
await browser.close(); server.close();
