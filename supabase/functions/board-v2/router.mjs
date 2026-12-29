// The shared half of the v2 API: CORS, the owner's token, ETag and errors. Owned by the coordinator.
const cors = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Methods': 'GET, POST, OPTIONS',
  'Access-Control-Allow-Headers': 'Content-Type, X-Auth-Token, If-None-Match',
  'Access-Control-Expose-Headers': 'ETag',
};

export class Problem extends Error {
  constructor(status, message) { super(message); this.status = status; }
}

const json = (value, status = 200, headers = {}) =>
  new Response(JSON.stringify(value), { status, headers: { ...cors, 'Cache-Control': 'no-store', 'Content-Type': 'application/json', ...headers } });

async function tagged(req, value) {
  const body = JSON.stringify(value);
  const digest = await crypto.subtle.digest('SHA-1', new TextEncoder().encode(body));
  const etag = '"' + Array.from(new Uint8Array(digest), (b) => b.toString(16).padStart(2, '0')).join('') + '"';
  const headers = { ...cors, 'Cache-Control': 'no-cache', ETag: etag };
  if ((req.headers.get('If-None-Match') || '').replace(/^W\//, '') === etag) return new Response(null, { status: 304, headers });
  return new Response(body, { headers: { ...headers, 'Content-Type': 'application/json' } });
}

/** routes: { 'GET /path': handler } or { 'GET /path': { owner: true, run: handler } } */
export function serve({ store, authToken, env = {}, routes, fetcher = fetch }) {
  return async (req) => {
    if (req.method === 'OPTIONS') return new Response(null, { status: 204, headers: cors });
    const url = new URL(req.url);
    const path = url.pathname.replace(/^.*\/board-v2(?=\/|$)/, '') || '/';
    if (path === '/health') return json({ ok: true, version: 2 });
    const route = routes[`${req.method} ${path}`];
    if (!route) return json({ ok: false, msg: 'Not found' }, 404);
    const owner = req.method !== 'GET' || route.owner;
    if (owner && (!authToken || req.headers.get('X-Auth-Token') !== authToken)) return json({ ok: false, msg: 'Unauthorized' }, 401);
    try {
      let body = {};
      if (req.method === 'POST') {
        const raw = await req.text();
        if (raw.length > 12_000_000) throw new Problem(413, 'Request too large');
        try { body = raw ? JSON.parse(raw) : {}; } catch { throw new Problem(400, 'Invalid JSON'); }
        if (!body || typeof body !== 'object' || Array.isArray(body)) throw new Problem(400, 'Expected an object');
      }
      const value = await (route.run || route)({ req, url, body, store, env, fetcher });
      if (value instanceof Response) return value;
      return owner ? json(value) : tagged(req, value);
    } catch (error) {
      if (!(error instanceof Problem)) console.error(path, error);
      return json({ ok: false, msg: error.message }, error instanceof Problem ? error.status : 500);
    }
  };
}
