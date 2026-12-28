// What the site reads: the board, one search box, similar ones and the record of each thumbnail.
// The database works each answer out in one call (202612280002_v2_search.sql); no model is needed online.
import { Problem } from './router.mjs';

const ITEM = /^[A-Za-z0-9_-]{11}(\.[0-9a-f]{8})?$/;

function item(url, name = 'id') {
  const id = url.searchParams.get(name) || '';
  if (!ITEM.test(id)) throw new Problem(400, 'Invalid id');
  return id;
}

export const routes = {
  'GET /board': async ({ store }) => ({ items: await store.rpc('tb2_board_list', {}) }),

  'GET /search': async ({ store, url }) => {
    const q = (url.searchParams.get('q') || '').trim().slice(0, 200), alike = url.searchParams.has('like') ? item(url, 'like') : null;
    if (!q) return { ids: alike ? await store.rpc('tb2_similar_to', { item: alike }) : [] };
    return { ids: (await store.rpc('tb2_search', { q, max_results: 200, alike })).map((row) => row.id) };
  },

  'GET /similar': async ({ store, url }) => ({ ids: await store.rpc('tb2_similar_to', { item: item(url) }) }),

  'GET /item': async ({ store, url }) => {
    const found = await store.rpc('tb2_item', { item: item(url) });
    if (!found) throw new Problem(404, 'Not on the board');
    return found;
  },

  'GET /suggest': async ({ store }) => ({ words: await store.rpc('tb2_suggest', {}) }),
};
