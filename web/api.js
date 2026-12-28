// The API of v2 (V2.md): where it is, the owner's token, and the requests that wait while Undo is on the screen.
const here = /^(localhost|127\.0\.0\.1)$/.test(location.hostname); // tests/v2-web-server.mjs has the same addresses
const HOST = here ? '' : 'https://zdodflwtphnzvfkuarmn.supabase.co';
export const API = `${HOST}/functions/v1/board-v2`;
export const PICTURES = `${HOST}/storage/v1/object/public/thumbnails`;

/** What this browser keeps. It can be full or closed: the page works without it. */
export const local = {
  get(key) { try { return JSON.parse(localStorage.getItem(key)); } catch { return null; } },
  set(key, value) { try { localStorage.setItem(key, JSON.stringify(value)); } catch { this.drop(key); } },
  drop(key) { try { localStorage.removeItem(key); } catch { /* nothing to drop */ } },
};

const TOKEN = 'tb-auth-token'; // the one of the old pages: he does not have to type it again
let typed = ''; // for a browser that keeps nothing
export const token = () => { try { return localStorage.getItem(TOKEN) || typed; } catch { return typed; } };
export function setToken(value) { typed = value; try { value ? localStorage.setItem(TOKEN, value) : localStorage.removeItem(TOKEN); } catch { /* only for now */ } }

/** Asks him for the token; the page sets it. Resolves to false when he says no. */
export const owner = { ask: async () => false };

export class Refused extends Error {
  constructor(status, message) { super(message); this.status = status; }
}

async function call(path, { body, secret, ...options } = {}) {
  const headers = { ...(body ? { 'Content-Type': 'application/json' } : {}), ...(secret ? { 'X-Auth-Token': token() } : {}) };
  const response = await fetch(API + path, { ...options, headers, method: body ? 'POST' : 'GET', body: body && JSON.stringify(body) });
  if (response.ok) return response;
  if (response.status === 401) setToken('');
  throw new Refused(response.status, (await response.json().catch(() => ({}))).msg || response.statusText);
}

export const get = (path, options) => call(path, options);
export const read = async (path, options) => (await get(path, options)).json();

/** Anything that only he can see or do. It asks for the token when it is missing or wrong, and goes on; `quiet` does not ask. Without `body`, it reads. */
export async function mine(path, body, quiet) {
  for (;;) {
    if (!token() && (quiet || !(await owner.ask()))) throw new Refused(401, 'No token');
    try { return await (await call(path, { body, secret: true })).json(); } catch (error) { if (error.status !== 401) throw error; }
  }
}

/** The last word, when he is leaving: it goes on even if the page does not. */
export const parting = (path, body) => call(path, { body, secret: true, keepalive: true });

// ---- What can be undone waits here: it is sent when Undo goes, or at once if he leaves ----
const waiting = new Set();
export function hold(path, body, { ms, sent = () => {}, failed = () => {} }) {
  const one = { undo() { clearTimeout(one.timer); return waiting.delete(one); }, now(leaving) {
    if (!one.undo()) return;
    if (leaving) return void parting(path, body).then(sent, failed);
    mine(path, body).then(sent, failed);
  } };
  waiting.add(one); one.timer = setTimeout(() => one.now(), ms);
  return one;
}
const leave = () => { for (const one of [...waiting]) one.now(true); };
addEventListener('pagehide', leave);
document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'hidden') leave(); });
