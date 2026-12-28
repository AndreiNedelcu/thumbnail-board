// Sends one YouTube video to the board. No tags: the Mac tagger adds them later,
// and the API archives the image and fills any missing title or channel.
export const API_BASE = 'https://zdodflwtphnzvfkuarmn.supabase.co/functions/v1/board-api';

const ID = /^[\w-]{11}$/;

// Accepts watch, youtu.be, shorts, live and embed links, and thumbnail image URLs.
export function videoIdFrom(url) {
  let u;
  try { u = new URL(url); } catch { return null; }
  const host = u.hostname.replace(/^www\.|^m\./, '');
  const parts = u.pathname.split('/').filter(Boolean);
  let id = null;
  if (host === 'youtu.be') id = parts[0];
  else if (host.endsWith('youtube.com')) id = u.searchParams.get('v') || (['shorts', 'live', 'embed'].includes(parts[0]) ? parts[1] : null);
  else if (host.endsWith('ytimg.com') || host === 'img.youtube.com') id = parts[0]?.startsWith('vi') ? parts[1] : null;
  return id && ID.test(id) ? id : null;
}

function shortViews(n) {
  if (n >= 1e6) return (n / 1e6).toFixed(1).replace(/\.0$/, '') + 'M';
  if (n >= 1e3) return (n / 1e3).toFixed(1).replace(/\.0$/, '') + 'K';
  return String(n);
}

// Title, channel and views are nice to have; the save never waits on them failing.
async function details(id, fetcher) {
  const info = {};
  try {
    const r = await fetcher(`https://www.youtube.com/oembed?url=${encodeURIComponent('https://www.youtube.com/watch?v=' + id)}&format=json`);
    if (r.ok) {
      const j = await r.json();
      if (j.title) info.title = j.title;
      if (j.author_name) info.channel = j.author_name;
      if (j.author_url) {
        info.channelUrl = j.author_url;
        const handle = j.author_url.match(/\/(@[\w.-]+)/)?.[1];
        if (handle) info.channelHandle = handle;
      }
    }
  } catch {}
  try {
    const r = await fetcher('https://www.youtube.com/watch?v=' + id);
    if (r.ok) {
      const views = Math.max(0, ...[...(await r.text()).matchAll(/\\?"viewCount\\?"\s*:\s*\\?"(\d+)\\?"/g)].map(m => Number(m[1])));
      if (views > 0) info.views = shortViews(views);
    }
  } catch {}
  return info;
}

// Returns { status: 'added' | 'exists' | 'no-token' | 'bad-token' | 'not-video' | 'error', id?, title?, msg? }
export async function sendToBoard({ url, token, apiBase = API_BASE, fetcher = fetch }) {
  const id = videoIdFrom(url);
  if (!id) return { status: 'not-video' };
  if (!token) return { status: 'no-token', id };
  const info = await details(id, fetcher);
  let r, body;
  try {
    r = await fetcher(apiBase.replace(/\/$/, '') + '/api/add', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'X-Auth-Token': token },
      body: JSON.stringify({ id, ...info }),
    });
    body = await r.json().catch(() => ({}));
  } catch (error) {
    return { status: 'error', id, msg: 'Could not reach the board: ' + error.message };
  }
  if (r.ok && body.ok) return { status: 'added', id, title: info.title };
  if (r.status === 401) return { status: 'bad-token', id };
  if (r.status === 409) return { status: 'exists', id, title: info.title };
  return { status: 'error', id, msg: body.msg || `Board answered ${r.status}` };
}
