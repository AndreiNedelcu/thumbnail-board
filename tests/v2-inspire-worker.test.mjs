// tools/v2-inspire.py, the one that waits on his Mac, against a stand-in for Supabase and a Claude that is not. Skipped where Pillow is missing.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { spawn, execFileSync } from 'node:child_process';
import { mkdtempSync, mkdirSync, writeFileSync, readFileSync, symlinkSync, rmSync, utimesSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { openStore, fill, standIn, TOKEN } from '../tools/v2-inspire-local.mjs';

const python = process.env.TB_PYTHON || 'python3', folder = mkdtempSync(join(tmpdir(), 'tb-inspire-')), vid = (n) => 'v' + String(n).padStart(10, '0'), hash = (n) => n.toString(16).padStart(64, '0');
let ready = true; try { execFileSync(python, ['-c', 'import PIL'], { stdio: 'ignore' }); } catch { ready = false; }
const wait = (ms) => new Promise((ok) => setTimeout(ok, ms)), SECRET = 'marmalade';
const until = async (what, ms = 15000) => { for (const end = Date.now() + ms; ;) { const r = await what(); if (r) return r; if (Date.now() > end) throw new Error('it did not happen: ' + what); await wait(40); } };
const videos = join(folder, 'Videos'), channel = join(videos, 'Main Channel');
const file = (path, text) => { const f = join(channel, path); mkdirSync(join(f, '..'), { recursive: true }); writeFileSync(f, text); return f; };
const speech = (seed) => Array.from({ length: 90 }, (_, i) => `${seed}${i * 7 % 31} word${i} bread`).join(' ');
let store, there, url, worker, output = '';

const env = () => ({ PATH: process.env.PATH, HOME: process.env.HOME, SUPABASE_URL: url, SUPABASE_SERVICE_ROLE_KEY: 'local', TB_ENV: join(folder, 'none'), CLAUDE_BIN: resolve('tests/v2-inspire-claude.mjs'), FAKE_LOG: join(folder, 'claude.log'),
  TB_DATA: join(folder, 'data'), TB_IMAGES: join(folder, 'images'), TB_VIDEOS_HOME: videos, TB_VIDEOS: channel });
const start = () => { worker = spawn(python, ['tools/v2-inspire.py'], { env: env() }); worker.stdout.on('data', (d) => { output += d; }); worker.stderr.on('data', (d) => { output += d; }); return until(() => there.sockets.size && [...there.sockets].some((s) => s.topic)); };
const stop = async (signal = 'SIGTERM') => { const gone = new Promise((ok) => worker.once('exit', ok)); worker.kill(signal); await gone; };
const call = async (method, path, body) => (await fetch(url + '/functions/v1/board-v2' + path, { method, headers: { 'X-Auth-Token': TOKEN }, body: body && JSON.stringify(body) })).json();
const state = (id, ...wanted) => until(async () => { const r = await call('GET', '/inspire?id=' + id); return wanted.includes(r.state) && r; });
const saves = (id) => there.log.rpc.filter(([n, p]) => n === 'tb2_inspire_save' && p.id === id).map(([, p]) => p);

before(async () => {
  if (!ready) return;
  mkdirSync(join(folder, 'data')); mkdirSync(join(folder, 'images'));
  execFileSync(python, ['-c', `
import sqlite3, json, sys
from PIL import Image
f = sys.argv[1]; d = sqlite3.connect(f + "/data/pipeline.db")
d.execute("create table items(id text primary key, video_id text, hash text, title text, channel text, position integer)"); d.execute("create table images(hash text primary key, record text)")
for n in range(9):
    h = format(n, "064x"); d.execute("insert into items values(?,?,?,?,?,?)", ("v%010d" % n, "v%010d" % n, h, "T", "C", n))
    d.execute("insert into images values(?,?)", (h, json.dumps({"seen": {"text": [{"literal": "WORD"}], "dominant": {"en": "a thing"}}, "read": {"en": "a picture %d" % n}})))
    Image.new("RGB", (640, 360), (n * 25, 90, 90)).save(f + "/images/" + h + ".jpg")
d.commit()`, folder]);
  file('2026-02-03_yt_how_bread_is_made_/06_Exports/wip/pipeline/descript/transcripcion_bread.txt', `[00:00:00] Ana Ruiz: ${speech('a')} [00:00:10] ${SECRET}`);
  file('2026-02-01_yt_the_knife/01_Edit/Guion.md', speech('k')); file('2026-02-01_yt_the_knife/06_Exports/wip/pipeline/descript/transcripcion_knife.txt', speech('z'));
  file('2026-01-05_yt_nothing_yet/01_Edit/notes.md', speech('n')); file('2026-01-01_yt_an_older_one/01_Edit/empty.txt', '');
  const shorts = '2026-02-04_yt_shorts_february/06_Exports/wip/';
  file(shorts + '01_bre/final_transcript.md', `# bre\n- notes\n\n## Texto\n\n**Ana** [src 00:19.2 · largo 00:00] ${speech('a')} ‖ ${SECRET}`); file(shorts + '01_bre/seleccion.md', '# Selección de shorts · bre (Bread at home (the easy way) · 11:26)\n');
  file(shorts + '02_old/final_transcript.md', `## Texto\n${speech('o')}`); file(shorts + '02_old/seleccion.md', '# Selección de shorts · old (an older one, 16:30 publicado)\n');
  file(shorts + '03_far/final_transcript.md', `## Texto\n${speech('f')}`); file(shorts + '03_far/shorts/far-01/texto.txt', speech('q'));
  writeFileSync(join(folder, 'outside.txt'), speech('x')); mkdirSync(join(channel, '2026-02-02_yt_a_way_out/01_Edit'), { recursive: true }); symlinkSync(join(folder, 'outside.txt'), join(channel, '2026-02-02_yt_a_way_out/01_Edit/guion.txt'));
  store = await openStore(); await fill(store, Array.from({ length: 9 }, (_, n) => ({ id: vid(n), hash: hash(n), title: 'T' + n, channel: 'C' })));
  there = standIn(store); url = await there.listen(); await start();
});
after(async () => { if (ready) { await stop().catch(() => {}); await there.close(); await store.db.close(); } rmSync(folder, { recursive: true, force: true }); });

test('it says it is here and offers his videos: one of each, with a clean title', { skip: !ready }, async () => {
  const list = await until(async () => { const l = await call('GET', '/inspire'); return l.on && l; });
  assert.deepEqual(list.videos.map((v) => [v.w, v.at]), [
    ['Bread at home (the easy way)', '2026-02-03'],           // also in the folder of shorts, already cut and with the title it went out with
    ['The knife', '2026-02-01'], ['An older one', '2026-01-01'],
    ['Shorts february: 03_far', null]]);                      // without a title nor a date of its own. A short is not offered, nor what is outside of his videos
  assert.ok(list.videos.every((v) => /^[0-9a-f]{12}$/.test(v.k)));
});

test('it starts at once, and what he has in front never moves', { skip: !ready }, async () => {
  const t = Date.now(), { id } = await call('POST', '/inspire', { text: `Bread and ${SECRET}` });
  await state(id, 'working', 'done'); assert.ok(Date.now() - t < 1500, `it took ${Date.now() - t} ms to start`);
  const done = await state(id, 'done'); assert.equal(done.video, 'Un vídeo.');
  assert.deepEqual(done.ideas.map((i) => i.name).sort(), ['Dos', 'Tres', 'Uno']);
  const ids = Object.fromEntries(done.ideas.map((i) => [i.name, i.ids]));
  assert.deepEqual(ids.Uno, [3, 1, 0, 2, 4, 5, 6, 7].map(vid), 'first what solves it, then what the second round found; the one that did not serve is out, and so is a number that does not exist');
  assert.deepEqual(ids.Dos, [vid(2)], 'the board has hardly anything for it, but there are few ideas');
  let before = []; for (const s of saves(id).filter((s) => s.ideas)) { for (const [k, i] of before.entries()) { assert.equal(s.ideas[k].name, i.name); assert.deepEqual(s.ideas[k].ids.slice(0, i.ids.length), i.ids); } before = s.ideas; }
  const calls = readFileSync(join(folder, 'claude.log'), 'utf8').trim().split('\n').map((l) => JSON.parse(l)); assert.ok(calls.every((c) => !c.secrets.length), 'Claude does not get the keys'); assert.equal(calls.filter((c) => c.kind === 'think').length, 1);
});

test('one of his videos: its text never leaves the Mac', { skip: !ready }, async () => {
  const { videos: [bread] } = await call('GET', '/inspire'), { id } = await call('POST', '/inspire', { video: bread.k }); await state(id, 'done');
  assert.equal((await call('GET', '/inspire')).items[0].title, 'Bread at home (the easy way)');
  assert.ok(!JSON.stringify(there.log.rpc.filter(([, p]) => p.id === id || p.videos)).includes(SECRET)); assert.ok(readFileSync(join(folder, 'claude.log'), 'utf8').trim().split('\n').every((l) => JSON.parse(l).clean), 'without times nor marks');
});

test('several at once, each one done once', { skip: !ready }, async () => {
  const asked = await Promise.all(['a', 'b', 'c', 'd', 'e'].map((x) => call('POST', '/inspire', { text: 'About ' + x }))); for (const { id } of asked) await state(id, 'done');
  assert.ok((await store.db.query('select tries from tb2_inspire')).rows.every((r) => r.tries === 1));
});

test('when it is cut half way it goes on after starting again', { skip: !ready }, async () => {
  const { id } = await call('POST', '/inspire', { text: 'SLOW bread' }); await state(id, 'working'); await wait(300); await stop('SIGKILL');
  const waiting = await call('POST', '/inspire', { text: 'asked while nobody was there' }); await start(); await state(id, 'done'); await state(waiting.id, 'done');
  assert.deepEqual((await store.db.query('select tries from tb2_inspire where id=$1', [id])).rows, [{ tries: 2 }]);
});

test('the line falls: it comes back by itself, with what was asked meanwhile', { skip: !ready }, async () => {
  const joined = there.log.joined; for (const s of there.sockets) s.destroy();
  const { id } = await call('POST', '/inspire', { text: 'asked with the line down' }); await state(id, 'done');
  await until(() => there.log.joined > joined); const t = Date.now(), b = await call('POST', '/inspire', { text: 'and with the line back' }); await state(b.id, 'working', 'done'); assert.ok(Date.now() - t < 1500);
});

test('forgotten half way, it stops; without plan, or broken, it says so', { skip: !ready }, async () => {
  const a = await call('POST', '/inspire', { text: 'SLOW and forgotten' }); await state(a.id, 'working'); await call('POST', '/inspire/forget', { id: a.id }); await until(() => output.includes(a.id.slice(0, 8)));
  const b = await call('POST', '/inspire', { text: 'NO MORE PLAN' }); assert.equal((await state(b.id, 'failed')).error, 'limit');
  const c = await call('POST', '/inspire', { text: 'BROKEN' }); assert.equal((await state(c.id, 'failed')).error, 'other'); assert.equal((await store.db.query('select tries from tb2_inspire where id=$1', [c.id])).rows[0].tries, 3);
  const k = (await call('GET', '/inspire')).videos.at(-1).k, gone = join(channel, '2026-02-04_yt_shorts_february/06_Exports/wip/03_far/final_transcript.md'); rmSync(gone);
  assert.equal((await state((await call('POST', '/inspire', { video: k })).id, 'failed')).error, 'gone');
});

test('there is only one, quiet, and nothing of his is in the log', { skip: !ready }, async () => {
  const second = spawn(python, ['tools/v2-inspire.py'], { env: env() }); assert.notEqual(await new Promise((ok) => second.once('exit', ok)), 0);
  await wait(1200); const before = there.log.rpc.length; await wait(2000); assert.ok(there.log.rpc.length - before <= 1, 'with nothing to do it asks nothing, but for saying once a minute that it is here');
  for (const word of [SECRET, 'Bread', 'bread', 'Uno', 'BROKEN', 'About', 'local']) assert.ok(!output.replaceAll(folder, '').includes(word), word + ' in the log:\n' + output);
});
