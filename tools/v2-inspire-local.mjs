// Inspiration on this Mac, without Supabase: the routes, the database functions the worker calls and the line that wakes it up.
// The tests use it, and tools/v2-inspire.py runs against it as if it were the real one:
//   node tools/v2-inspire-local.mjs [--board .local/pipeline/pipeline.db's items as json] [--port 8790]
//   SUPABASE_URL=http://127.0.0.1:8790 SUPABASE_SERVICE_ROLE_KEY=local python tools/v2-inspire.py
import { createServer } from 'node:http';
import { createHash } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { openInbox as openStore } from './v2-inbox-local.mjs';
import { serve } from '../supabase/functions/board-v2/router.mjs';
import { routes } from '../supabase/functions/board-v2/inspire.mjs';

export const TOKEN = 'only-for-this-mac';

/** The board: [{ id, hash, title, channel }], oldest first. */
export async function fill(store, items) {
  for (let i = 0; i < items.length; i += 500) await store.save(items.slice(i, i + 500).map((v) => ({ id: v.id, title: v.title || '', channel: v.channel || '', tags: [], imageHash: v.hash, thumbnailUrl: 'x' })));
}

const frame = (text) => { const b = Buffer.from(text), n = b.length; return Buffer.concat([n < 126 ? Buffer.from([0x81, n]) : Buffer.from([0x81, 126, n >> 8, n & 255]), b]); };

/** Supabase as the worker sees it: /rest/v1/rpc, /functions/v1/board-v2 and /realtime/v1, the last one with only what the worker uses. */
export function standIn(store, { key = 'local' } = {}) {
  const sockets = new Set(), log = { rpc: [], beats: 0, joined: 0, rings: 0, deaf: false }, from = (s) => { store.url = s; store.key = key; };
  const api = serve({ store, authToken: TOKEN, routes });
  const server = createServer(async (req, res) => {
    const chunks = []; for await (const c of req) chunks.push(c);
    const body = Buffer.concat(chunks).toString(), path = req.url, send = (status, value) => { res.writeHead(status, { 'Content-Type': 'application/json' }); res.end(JSON.stringify(value)); };
    try {
      if (path.startsWith('/functions/v1/board-v2')) {
        const r = await api(new Request('http://local' + path, { method: req.method, headers: req.headers, body: req.method === 'POST' ? body : undefined }));
        res.writeHead(r.status, Object.fromEntries(r.headers)); return res.end(await r.text());
      }
      if (req.headers.apikey !== key) return send(401, {});
      const rpc = path.match(/^\/rest\/v1\/rpc\/(tb2_inspire_\w+)$/);
      if (rpc) { const args = JSON.parse(body); log.rpc.push([rpc[1], args.p]); return send(200, await store.rpc(rpc[1], args)); }
      const bell = path.match(/^\/realtime\/v1\/api\/broadcast\/([\w-]+)\/events\/([\w-]+)$/);
      if (bell) { log.rings++; for (const s of sockets) if (s.topic === 'realtime:' + bell[1]) s.write(frame(JSON.stringify([null, null, s.topic, 'broadcast', { event: bell[2], type: 'broadcast', payload: JSON.parse(body) }]))); return send(202, {}); }
      send(404, {});
    } catch (error) { send(500, { message: error.message }); }
  });
  server.on('upgrade', (req, socket) => {
    const url = new URL(req.url, 'http://local'); socket.on('error', () => {});
    if (url.pathname !== '/realtime/v1/websocket' || url.searchParams.get('apikey') !== key) return socket.end('HTTP/1.1 401 Unauthorized\r\n\r\n');
    socket.write('HTTP/1.1 101 Switching Protocols\r\nUpgrade: websocket\r\nConnection: Upgrade\r\nSec-WebSocket-Accept: ' + createHash('sha1').update(req.headers['sec-websocket-key'] + '258EAFA5-E914-47DA-95CA-C5AB0DC85B11').digest('base64') + '\r\n\r\n');
    sockets.add(socket); socket.on('close', () => sockets.delete(socket));
    let left = Buffer.alloc(0);
    socket.on('data', (d) => {
      left = Buffer.concat([left, d]);
      for (;;) {
        if (left.length < 6) return;
        let n = left[1] & 127, at = 2; if (n === 126) { n = left.readUInt16BE(2); at = 4; }
        if (left.length < at + 4 + n) return;
        const mask = left.subarray(at, at + 4), data = Buffer.from(left.subarray(at + 4, at + 4 + n)).map((b, i) => b ^ mask[i % 4]), kind = left[0] & 15;
        left = left.subarray(at + 4 + n);
        if (kind === 8) return socket.end();
        if (kind !== 1 || log.deaf) continue;
        const [join, ref, topic, event] = JSON.parse(data.toString());
        if (event === 'phx_join') { socket.topic = topic; log.joined++; }
        if (event === 'heartbeat') log.beats++;
        socket.write(frame(JSON.stringify([join, ref, topic, 'phx_reply', { status: 'ok', response: {} }])));
      }
    });
  });
  return { log, sockets, server, async listen(port = 0) { await new Promise((ok) => server.listen(port, '127.0.0.1', ok)); const url = `http://127.0.0.1:${server.address().port}`; from(url); return url; },
    async close() { for (const s of sockets) s.destroy(); server.closeAllConnections(); await new Promise((ok) => server.close(ok)); } };
}

export { openStore };

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const arg = (name) => { const i = process.argv.indexOf('--' + name); return i > 0 ? process.argv[i + 1] : undefined; };
  const store = await openStore();
  if (arg('board')) await fill(store, JSON.parse(await readFile(arg('board'), 'utf8')));
  console.log('listening on', await standIn(store).listen(Number(arg('port') || 8790)));
}
