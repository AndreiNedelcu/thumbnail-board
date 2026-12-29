// The images tool against a small stand-in for the API and for Supabase Storage. Skipped where Pillow or cwebp are missing.
import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { createHash } from 'node:crypto';
import { execFile, execFileSync } from 'node:child_process';
import { mkdtempSync, writeFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { inspect } from '../supabase/functions/board-v2/capture.mjs';

const python = process.env.TB_PYTHON || 'python3', folder = mkdtempSync(join(tmpdir(), 'tb-images-'));
let ready = true;
try { execFileSync(python, ['-c', 'import PIL'], { stdio: 'ignore' }); execFileSync('cwebp', ['-version'], { stdio: 'ignore' }); } catch { ready = false; }

const files = new Map(), light = new Map(), copies = [], asked = [];
let copyWorks = true;
const server = createServer(async (req, res) => {
  let raw = ''; for await (const chunk of req) raw += chunk;
  const body = raw ? JSON.parse(raw) : {}, path = req.url.split('?')[0], send = (value, status = 200) => res.writeHead(status, { 'Content-Type': 'application/json' }).end(JSON.stringify(value));
  if (path.endsWith('/light') && req.headers['x-auth-token'] !== 'test-only-token') return send({ ok: false }, 401);
  if (path.endsWith('/light') && req.method === 'GET') return send({ hashes: [...files.keys()].map((n) => n.slice(0, -4)).filter((h) => !light.has(h)) });
  if (path.endsWith('/light')) { light.set(body.hash, [640, 320].map((w) => inspect(new Uint8Array(Buffer.from(body['w' + w], 'base64'))))); return send({ ok: true }); }
  if (req.headers.authorization !== 'Bearer service' && !path.includes('/public/')) return send({}, 403);
  if (path.includes('/object/list/')) return send([...files].slice(body.offset, body.offset + body.limit).map(([name, f]) => ({ name, metadata: { cacheControl: f.cache } })));
  if (path.endsWith('/object/copy')) {
    assert.equal(req.headers['x-upsert'], 'true'); assert.equal(body.copyMetadata, false); assert.equal(body.sourceKey, body.destinationKey);
    copies.push(body.sourceKey); if (copyWorks) files.get(body.sourceKey).cache = body.metadata.cacheControl; return send({ Key: body.destinationKey });
  }
  if (path.endsWith('.webp')) asked.push(path.split('/thumbnails/')[1]); // it answers 404: the tool does not mind
  const file = files.get(path.split('/').pop());
  return file ? res.writeHead(200, { 'Cache-Control': file.cache }).end(file.bytes) : send({}, 404);
});
await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
after(() => { server.close(); rmSync(folder, { recursive: true, force: true }); });

const base = `http://127.0.0.1:${server.address().port}`;
const run = (...args) => new Promise((resolve) => execFile(python, ['tools/v2-images.py', ...args, '--images', join(folder, 'images'), '--out', join(folder, 'light')], {
  env: { ...process.env, TB_V2_API: '', TB_AUTH_TOKEN: 'test-only-token', SUPABASE_URL: base, SUPABASE_SERVICE_ROLE_KEY: 'service' },
}, (error, out, err) => resolve({ code: error?.code || 0, out: out + err })));

test('the images tool', { skip: !ready && 'needs Pillow and cwebp' }, async (t) => {
  for (const [i, size] of [[1280, 720], [480, 360], [1280, 720]].entries()) {
    const file = join(folder, 'a.jpg');
    execFileSync(python, ['-c', `from PIL import Image; Image.new("RGB",(${size}),(${i * 90},40,200)).save(${JSON.stringify(file)})`]);
    const bytes = execFileSync('cat', [file], { encoding: 'buffer' });
    files.set(createHash('sha256').update(bytes).digest('hex') + '.jpg', { bytes, cache: i === 2 ? 'max-age=31536000' : 'no-cache' });
  }
  await t.test('a dry run sends nothing', async () => {
    const { code, out } = await run('upload', '--dry-run');
    assert.equal(code, 0, out); assert.match(out, /3 pictures without copies/); assert.equal(light.size, 0);
  });
  await t.test('it makes and sends what is missing, and nothing the second time', async () => {
    const { code, out } = await run('upload');
    assert.equal(code, 0, out); assert.match(out, /sent 3/);
    assert.deepEqual([...light.values()].map((l) => l.map((d) => d.width + 'x' + d.height).join(' ')).sort(), ['480x360 320x240', '640x360 320x180', '640x360 320x180']);
    assert.deepEqual(asked.sort(), [...light.keys()].flatMap((h) => [`w320/${h}.webp`, `w640/${h}.webp`]).sort(), 'each copy is asked for once, so it is quick for him');
    assert.match((await run('upload')).out, /^0 pictures/);
  });
  await t.test('cache: a dry run changes nothing, a first copy that did not work stops it', async () => {
    assert.match((await run('cache', '--dry-run')).out, /^2 of 3 files without cache/); assert.equal(copies.length, 0);
    copyWorks = false;
    const { code, out } = await run('cache');
    assert.notEqual(code, 0); assert.match(out, /Stopped after the first one/); assert.equal(copies.length, 1);
  });
  await t.test('cache: only the ones without it are copied onto themselves', async () => {
    copyWorks = true; copies.length = 0;
    const { code, out } = await run('cache');
    assert.equal(code, 0, out); assert.equal(copies.length, 2); assert.match(out, /0 of 3 files without cache/);
  });
});
