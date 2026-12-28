// How long his searches take, in a real browser and against the real server. It only reads: there is no token, so nothing can be written.
//   node tests/v2-search-times.mjs <playwright-core folder> <chromium> <folder of the site> [visits] [--files <folder of upload.py --out>]
// `--files`: the files of the search from this Mac, with the delays of the CDN, while they are not in Storage yet.
import { createRequire } from 'node:module';
import { createServer } from 'node:http';
import { readFile } from 'node:fs/promises';
import { existsSync } from 'node:fs';
import { extname, resolve } from 'node:path';
const args = process.argv.slice(2), at = args.indexOf('--files'), files = at < 0 ? null : args.splice(at, 2)[1], [core, executablePath, folder = '.', visits = '3'] = args, { chromium } = createRequire(import.meta.url)(core);
const TYPES = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript', '.css': 'text/css', '.png': 'image/png' }, root = resolve(folder);
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
const server = createServer(async (req, res) => {
  const path = new URL(req.url, 'http://x').pathname, name = path.match(/^\/files\/(.+)$/)?.[1];
  if (name) { // what the CDN takes: 50 ms and then 10 MB each second; `now.json` comes from Frankfurt
    const body = await readFile(`${files}/${name}`).catch(() => null); await wait(name === 'now.json' ? 300 : 50); res.writeHead(body ? 200 : 404, { 'Cache-Control': name === 'now.json' ? 'no-cache' : 'max-age=31536000, immutable' }); if (!body) return res.end();
    for (let i = 0; i < body.length; i += 1e5) { res.write(body.subarray(i, i + 1e5)); await wait(10); } return res.end();
  }
  const file = resolve(root, path === '/' ? 'index.html' : '.' + path); if (!file.startsWith(root) || !existsSync(file)) { res.writeHead(404); return res.end(); }
  let body = await readFile(file); if (files && path.endsWith('/quick.js')) { const here = String(body).replace("PICTURES.replace(/thumbnails$/, 'search')", "'/files'"); if (here === String(body)) throw new Error('quick.js changed'); body = here; }
  if (path === '/') { const real = String(body).replace("? '' :", "? 'https://zdodflwtphnzvfkuarmn.supabase.co' :"); if (real === String(body)) throw new Error('index.html changed'); body = real; }
  res.writeHead(200, { 'Content-Type': TYPES[extname(file)] || 'application/octet-stream', 'Cache-Control': 'max-age=600' }); res.end(body); // as GitHub Pages
});
await new Promise((r) => server.listen(0, '127.0.0.1', r)); const url = `http://127.0.0.1:${server.address().port}/?ui=1`;
const browser = await chromium.launch({ executablePath, args: ['--use-mock-keychain', '--password-store=basic'] }), median = (l) => [...l].sort((a, b) => a - b)[Math.floor(l.length / 2)], ms = (l) => (l.length ? `${Math.round(median(l))} (${Math.round(Math.min(...l))}–${Math.round(Math.max(...l))})` : '–');

async function visit(context) {
  const p = await context.newPage();
  await p.addInitScript(() => {
    const T = (window.T = { seen: 0, quick: 0 }), onScreen = () => [...document.querySelectorAll('.block .t[data-id] img')].filter((i) => { const r = i.getBoundingClientRect(); return r.width && r.bottom > 0 && r.top < innerHeight; });
    const look = () => { const all = onScreen(); if (all.length > 5 && all.every((i) => i.complete && i.naturalWidth)) T.seen = performance.now(); else requestAnimationFrame(look); }; requestAnimationFrame(look);
    T.ids = () => [...document.querySelectorAll('.block .t[data-id]')].slice(0, 12).map((t) => t.dataset.id).join();
    T.until = (act) => new Promise((done) => { const was = T.ids(), t = performance.now(), see = () => { const now = T.ids(); if (now && now !== was) done(performance.now() - t); else if (performance.now() - t > 15000) done(NaN); else requestAnimationFrame(see); }; act(); see(); });
  });
  await p.goto(url); p.evaluate(async () => { window.B = await import('./web/board.js'); }).catch(() => {}); await p.waitForFunction(() => T.seen, null, { timeout: 30000 }); return p;
}
const idea = async (p, n) => (await p.waitForFunction((n) => document.querySelectorAll('.strip .idea').length > n, n, { timeout: 30000 }), p.evaluate((n) => T.until(() => document.querySelectorAll('.strip .idea')[n].click()), n)), home = (p) => p.evaluate(() => T.until(() => document.querySelector('.strip .idea[aria-pressed=true]')?.click() ?? (history.back())));
async function type(p, q) { await p.keyboard.press('/'); await p.keyboard.press('Meta+a'); return p.evaluate((q) => T.until(() => { const i = document.activeElement; i.value = q; i.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true })); }), q); }
const SEARCHES = ['close up', 'red arrow', 'flecha', 'minimal', 'before and after', 'money', 'flecha roja sobre fondo blanco', 'rojo sin flecha', '#1fb5ad', 'mujer sorprendida', 'fondo amarillo y texto grande'];

const out = { seen: [], again: [], first: [], firstLater: [], ready: [], ideas: [], later: [], typed: Object.fromEntries(SEARCHES.map((q) => [q, []])), early: [] };
for (let v = 0; v < Number(visits); v++) {
  const context = await browser.newContext({ viewport: { width: 1440, height: 900 } }); let p = await visit(context); out.seen.push(await p.evaluate(() => T.seen));
  out.early.push(...await p.evaluate(() => performance.getEntriesByType('resource').filter((r) => /\.bin$|search\.js/.test(r.name) && r.startTime < T.seen - 20).map((r) => r.name.split('/').at(-1))));
  if (v % 2 === 0) { await p.waitForFunction(() => document.querySelectorAll('.strip .idea').length > 5, null, { timeout: 20000 }); out.first.push(await idea(p, v + 1)); await home(p); } // the very moment his thumbnails are there
  const got = await p.waitForFunction(() => window.B?.quick() && performance.now(), null, { timeout: 8000 }).then((h) => h.jsonValue(), () => null); if (got && v % 2) out.ready.push(got - await p.evaluate(() => T.seen));
  for (const n of [5, 6, 7]) { out.ideas.push(await idea(p, n)); await home(p); } for (const q of SEARCHES) out.typed[q].push(await type(p, q)); await wait(600); await p.close();
  p = await visit(context); out.again.push(await p.evaluate(() => T.seen)); out.firstLater.push(await idea(p, 9)); await home(p); for (const n of [10, 11]) { out.later.push(await idea(p, n)); await home(p); } await context.close();
}
console.log(`${folder}, ${visits} visits; milliseconds, median (fastest–slowest)\nfirst visit: all the thumbnails on the screen ${ms(out.seen)}; asked for before them: ${out.early.join(' ') || 'nothing of the search'}\n  an idea of the home in that very moment ${ms(out.first)}; the search is here ${ms(out.ready)} after them; then, an idea ${ms(out.ideas)}\nlater visits: thumbnails ${ms(out.again)}; an idea in that very moment ${ms(out.firstLater)}, and then ${ms(out.later)}`);
for (const [q, l] of Object.entries(out.typed)) console.log(`  ${q.padEnd(34)} ${ms(l)}`);
await browser.close(); server.close();
