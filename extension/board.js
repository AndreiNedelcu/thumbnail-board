// The board's side of the extension: the owner's token, what is already saved, and saving.
const PROJECT = 'https://zdodflwtphnzvfkuarmn.supabase.co';
export const API = `${PROJECT}/functions/v1/board-v2`;
const FRESH = 5 * 60_000, SEEN = 300;

/** local and session are chrome.storage areas. */
export function board({ local, session, fetcher = fetch, now = Date.now }) {
  // `tbAuthToken` is where the first extension kept it: nobody has to paste it again.
  const token = async () => { const s = await local.get(['tbToken', 'tbAuthToken']); return s.tbToken || s.tbAuthToken || ''; };

  async function videos() {
    const { videos = [], at = 0 } = await session.get(['videos', 'at']);
    if (now() - at < FRESH) return videos;
    try {
      const response = await fetcher(`${API}/captured`);
      if (!response.ok) return videos;
      const answer = await response.json();
      await session.set({ videos: answer.videos, at: now() });
      return answer.videos;
    } catch { return videos; }
  }

  return {
    async state({ id }) {
      const { seen = [] } = await session.get('seen');
      return { saved: (await videos()).includes(id), seen: seen.find(([video]) => video === id)?.[1] };
    },
    async seen({ id, url }) {
      const { seen = [] } = await session.get('seen');
      await session.set({ seen: [[id, url], ...seen.filter(([video]) => video !== id)].slice(0, SEEN) });
    },
    async pictures({ id }) {
      try {
        const response = await fetcher(`${API}/captured?video=${id}`);
        return response.ok ? (await response.json()).pictures.map((p) => `${PROJECT}/storage/v1/object/public/thumbnails/${p.hash}.jpg`) : [];
      } catch { return []; }
    },
    /** { ok, added, existed } or { ok: false, msg, token: true when it is missing or wrong } */
    async save({ body }) {
      const key = await token();
      if (!key) return { ok: false, token: true, msg: 'Token needed' };
      try {
        const response = await fetcher(`${API}/capture`, { method: 'POST', headers: { 'Content-Type': 'application/json', 'X-Auth-Token': key }, body: JSON.stringify(body) });
        const answer = await response.json().catch(() => ({}));
        if (response.status === 401) return { ok: false, token: true, msg: 'Wrong token' };
        if (!response.ok || !answer.ok) return { ok: false, msg: answer.msg || `The board answered ${response.status}` };
        if (answer.refused) return { ok: false, msg: answer.refused === 'deleted' ? 'You deleted it before' : 'You rejected it before' };
        const { videos: known = [] } = await session.get('videos');
        if (!known.includes(body.video)) await session.set({ videos: [...known, body.video] });
        return answer;
      } catch { return { ok: false, msg: 'No connection' }; }
    },
    /** Keeps a token only if the board accepts it. */
    async use(key) {
      const response = await fetcher(`${API}/light`, { headers: { 'X-Auth-Token': key } });
      if (response.status === 401) return false;
      if (!response.ok) throw new Error(`The board answered ${response.status}`);
      await local.set({ tbToken: key });
      return true;
    },
  };
}
