// What the site reads: the board, one search box, its filters, similar ones and the record of each thumbnail. And the stars.
// The database works each answer out in one call (202612280002_v2_search.sql, 202612290001_v2_filters.sql); no model is needed online.
import { Problem } from './router.mjs';

/** What the filters offer, in the order they are shown: what is sent back, and how it is written. The rule of each one is in pipeline/filters.py. */
export const OFFER = {
  people: { none: 'Nobody', one: 'One person', several: 'Several', 'large-face': 'Large face' },
  text: { none: 'No text', few: '1–3 words', some: '4–6 words', many: '7+ words' },
  layout: { left: 'Text left', right: 'Text right', top: 'Text on top', middle: 'Text in the middle', bottom: 'Text at the bottom', versus: 'Versus', row: 'In a row', around: 'All around', space: 'Lots of space' },
  style: { photo: 'Photo', montage: 'Montage', illustration: 'Illustration', '3d': '3D', 'hand-drawn': 'Hand drawn', minimal: 'Minimal', collage: 'Collage', interface: 'Interface', cinematic: 'Cinematic', 'black-and-white': 'Black and white' },
  tags: { arrow: 'Arrow', circle: 'Circle', highlight: 'Highlight', 'crossed-out': 'Crossed out', 'torn-paper': 'Torn paper', glow: 'Glow', fire: 'Fire', number: 'Number', question: 'Question', logo: 'Logo', money: 'Money', chart: 'Chart', map: 'Map',
    phone: 'Phone', computer: 'Computer', clock: 'Clock', hand: 'Hand', pointing: 'Pointing', surprised: 'Surprised', smiling: 'Smiling', crowd: 'Crowd', food: 'Food', vehicle: 'Vehicle', animal: 'Animal', building: 'Building' },
};
/** The 106 tags there were before v2, nearly all by the old tagger. They stay on their thumbnails and can be asked for by name, but the words above
 *  say the same and find more, so they are not offered. Any other tag is one he wrote himself. */
const OLD = new Set(Object.entries({
  backdrop: 'blurry dark light',
  callout: 'magnifier',
  camera: 'aerial-shot back-shot close-up full-shot medium-shot overhead-shot unusual',
  channel: 'theseniordev-main theseniordev-podcast',
  element: 'animal book brain building celebrity chart checkbox crowd damage emoji eye fire food glow graphic hand in-background in-foreground in-motion logo map money notification obfuscation pile review screen tweet unusual vehicle',
  formation: 'flat-lay grid line v',
  mood: 'confused curiosity dramatic entertaining exhausted frustrated happy sad serious skeptical surprised',
  style: '3d anatomy busy collage colorful dissolving handdrawn high-contrast illustration match-split minimal monochrome pattern photo photo-composite photoshopped split-screen',
  subject: 'clone count-many count-two holding-object in-background in-motion laying pointing sitting talking trump unusual-pose',
  text: 'answer callout chat cta direct-address forward-referencing identity in-background in-center normative-claim number question quote',
  topic: 'comparison product-showcase secret size social-media space',
}).flatMap(([kind, names]) => names.split(' ').map((name) => `${kind}-${name}`)));
const CHANNELS = 40;

const ITEM = /^[A-Za-z0-9_-]{11}(\.[0-9a-f]{8})?$/;

function item(url, name = 'id') {
  const id = url.searchParams.get(name) || '';
  if (!ITEM.test(id)) throw new Problem(400, 'Invalid id');
  return id;
}

/** The database does not have that function yet: its migration comes after this. */
const missing = (error) => error.code === '42883' || /PGRST202|42883/.test(error.message);

/** What /search and /filters are asked for. `picked`: something more than words and a picture. */
function asked(url) {
  const all = (name) => [...new Set(url.searchParams.getAll(name).filter(Boolean))].slice(0, 20);
  const p = { q: (url.searchParams.get('q') || '').trim().slice(0, 200), like: url.searchParams.has('like') ? item(url, 'like') : null, colours: all('colour').slice(0, 5).map((c) => c.replace(/^#/, '').toLowerCase()), stars: Number(url.searchParams.get('stars') || 0), picks: {} };
  if (p.colours.some((c) => !/^[0-9a-f]{6}$/.test(c))) throw new Problem(400, 'A colour is rrggbb');
  if (![0, 1, 2, 3, 4, 5].includes(p.stars)) throw new Problem(400, 'Stars go from 1 to 5');
  for (const kind of [...Object.keys(OFFER), 'channels']) { const picks = all(kind); if (picks.length) p.picks[kind] = picks; }
  return { p, picked: p.colours.length > 0 || p.stars > 0 || Object.keys(p.picks).length > 0 };
}

async function filters({ store, url }) {
  const { p } = asked(url); let left;
  try { left = await store.rpc('tb2_filters', { p }); } catch (error) { if (!missing(error)) throw error; left = { picks: {}, channels: [], stars: [0, 0, 0, 0, 0] }; }
  const { picks, channels } = left, tags = picks.tags || {}, on = (kind, k) => p.picks[kind]?.includes(k);
  const words = (kind) => Object.entries(OFFER[kind]).map(([k, w]) => ({ k, w, n: picks[kind]?.[k] || 0 }));
  const own = Object.keys(tags).filter((k) => !(k in OFFER.tags) && (!OLD.has(k) || on('tags', k))).sort((a, b) => OLD.has(a) - OLD.has(b) || tags[b] - tags[a] || (a < b ? -1 : 1));
  const shown = channels.filter(([k], n) => n < CHANNELS || on('channels', k)).map(([k, n]) => ({ k, w: k, n }));
  return {
    tags: [...own.map((k) => ({ k, w: (OLD.has(k) ? k.replace(/^[a-z]+-/, '') : k).replace(/-/g, ' ').replace(/^./, (c) => c.toUpperCase()), n: tags[k] })), ...words('tags').filter(({ k, n }) => n || on('tags', k))],
    people: words('people'), text: words('text'), layout: words('layout'), style: words('style'), channels: shown,
    stars: [5, 4, 3, 2, 1].map((k) => ({ k, n: left.stars[k - 1] })),
  };
}

async function rate({ store, body }) {
  if (!ITEM.test(body.id || '')) throw new Problem(400, 'Invalid id');
  if (!Number.isInteger(body.stars) || body.stars < 0 || body.stars > 5) throw new Problem(400, 'Stars go from 0 to 5');
  let kept;
  try { kept = await store.rpc('tb2_rate', { item: body.id, value: body.stars }); } catch (error) { if (missing(error)) throw new Problem(503, 'Not ready yet'); throw error; }
  if (!kept) throw new Problem(404, 'Not on the board');
  return { ok: true, id: body.id, stars: body.stars };
}

export const routes = {
  // ?top=60: only the first ones, for a browser that has no board kept. The page asks for the whole list at the same time.
  'GET /board': async ({ store, url }) => {
    const top = Math.min(200, Number.parseInt(url.searchParams.get('top'), 10) || 0);
    if (top < 1) return { items: await store.rpc('tb2_board_list', {}) };
    try { return { items: await store.rpc('tb2_board_top', { top }) }; } catch (error) {
      if (!missing(error)) throw error; // until migration 202612280005 is applied
      return { items: (await store.rpc('tb2_board_list', {})).slice(0, top) };
    }
  },

  'GET /search': async ({ store, url }) => {
    const { p, picked } = asked(url), { q, like: alike } = p;
    if (picked) try { return { ids: await store.rpc('tb2_find', { p }) }; } catch (error) { if (missing(error)) throw new Problem(503, 'Not ready yet'); throw error; }
    if (!q) return { ids: alike ? await store.rpc('tb2_similar_to', { item: alike }) : [] };
    return { ids: (await store.rpc('tb2_search', { q, max_results: 200, alike })).map((row) => row.id) };
  },

  'GET /similar': async ({ store, url }) => ({ ids: await store.rpc('tb2_similar_to', { item: item(url) }) }),

  'GET /item': async ({ store, url }) => {
    const found = await store.rpc('tb2_item', { item: item(url) });
    if (!found) throw new Problem(404, 'Not on the board');
    return found;
  },

  'GET /filters': filters,

  // [[id, 'rrggbbsss…']], the share in thousandths, in hexadecimal: to follow the bar of colours in the browser.
  'GET /palettes': async ({ store }) => { try { return { items: await store.rpc('tb2_palettes', {}) }; } catch (error) { if (missing(error)) return { items: [] }; throw error; } },

  'POST /rate': rate,

  'GET /suggest': async ({ store }) => ({ words: await store.rpc('tb2_suggest', {}) }),
};
