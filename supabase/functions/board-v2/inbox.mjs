// The inbox: the good thumbnails that wait for him, all of them, best first. Only what he names is decided.
import { Problem } from './router.mjs';
import { collect, tidy } from './inbox-collect.mjs';

export const PER_CHANNEL = 2;

export const short = (n) => {
  if (n == null) return '';
  const cut = (v, unit) => v.toFixed(1).replace(/\.0$/, '') + unit;
  return n >= 1e6 ? cut(n / 1e6, 'M') : n >= 1000 ? cut(n / 1000, 'K') : String(n);
};

/** Best first, in rounds, each one varied: two per channel and never the same look twice. */
function rounds(left) {
  const chosen = [];
  while (left.length) {
    const count = new Map(), taken = new Set(), next = [];
    for (const o of left) {
      if ((count.get(o.channel_id) || 0) >= PER_CHANNEL || o.near.some((id) => taken.has(id))) { next.push(o); continue; }
      chosen.push(o); taken.add(o.id); count.set(o.channel_id, (count.get(o.channel_id) || 0) + 1);
    }
    left = next;
  }
  return chosen;
}
/** open: best first. The new ones, then what he has seen and not decided. */
export const choose = (open) => [...rounds(open.filter((o) => !o.seen)), ...rounds(open.filter((o) => o.seen))];

function ids(value, name) {
  if (value === undefined) return [];
  if (!Array.isArray(value) || value.length > 500 || value.some((id) => typeof id !== 'string' || !/^[\w-]{11}$/.test(id))) throw new Problem(400, `${name} must be a list of video ids`);
  return [...new Set(value)];
}

export const routes = {
  'GET /inbox': { owner: true, run: async ({ store }) => {
    const open = await store.rpc('tb2_inbox_list', { p: {} });
    return { items: choose(open).map((o) => ({ id: o.id, t: o.t, c: o.c, n: short(o.n), h: o.h, l: o.l, d: o.d, ...(o.seen ? { seen: 1 } : {}) })) };
  } },

  'POST /inbox/decide': async ({ store, body }) => {
    const keep = ids(body.keep, 'keep'), drop = ids(body.drop, 'drop'), seen = ids(body.seen, 'seen');
    if (!keep.length && !drop.length && !seen.length) throw new Problem(400, 'Nothing to decide');
    if (keep.some((id) => drop.includes(id))) throw new Problem(400, 'The same thumbnail cannot be kept and dropped');
    return store.rpc('tb2_inbox_decide', { p: { keep, drop, seen } });
  },

  'POST /collect': async ({ store, env, fetcher }) => {
    if (!env.youtubeKey) throw new Problem(503, 'YOUTUBE_API_KEY is not configured');
    return collect({ store, key: env.youtubeKey, fetcher });
  },

  // For tools/v2-inbox-rank.py on the Mac: what there is to learn from and to rank, and the answer.
  'GET /inbox/rank': { owner: true, run: async ({ store, url }) => store.rpc('tb2_inbox_to_rank', { p: { all: url.searchParams.has('all') } }) },
  'POST /inbox/rank': async ({ store, body }) => {
    const scores = body.scores, near = body.near ?? {};
    if (!scores || typeof scores !== 'object' || Array.isArray(scores) || typeof near !== 'object') throw new Problem(400, 'scores must be {id: chance}');
    if (Object.entries(scores).some(([id, s]) => !/^[\w-]{11}$/.test(id) || !(s >= 0 && s <= 1))) throw new Problem(400, 'A chance goes from 0 to 1');
    for (const [id, list] of Object.entries(near)) ids(list, `near ${id}`);
    return { ...(await store.rpc('tb2_inbox_ranked', { p: { scores, near } })), ...(await tidy(store)) };
  },
};
