// Each step has its own address, so Back, Forward, a reload and a link kept somewhere all work.
//   #/<id>  #/<id>/large  #/<id>?words  #/search/<words>  #/saved  #/inbox  #/inspire  #/inspire/<asked>  #/inspire/<asked>/<which idea>
const ID = /^[\w-]{11}(\.[0-9a-f]{8})?$/;
export const START = { view: 'board', q: '', trail: [], one: null, saved: false, seed: 0, deep: 0, f: null, ask: null, idea: null }; // deep: how many steps ago he opened the first of the trail

// The filters, `f`: { colour, stars, tags: [], … }. One that takes away begins with “-”.
export const KINDS = ['tags', 'people', 'text', 'layout', 'style', 'channels'];
export function params(f) {
  const p = new URLSearchParams(); if (f.colour) p.append('colour', f.colour); for (const kind of KINDS) for (const k of f[kind] || []) k[0] === '-' ? p.append(`not_${kind}`, k.slice(1)) : p.append(kind, k); if (f.stars) p.append('stars', f.stars); return p;
}
/** The filters of an address, or of what he has just picked. None is null. */
export function filters(from) {
  const p = from instanceof URLSearchParams ? from : params(from || {}), f = {}, colour = p.get('colour'), stars = +p.get('stars'); if (/^[0-9a-f]{6}$/.test(colour)) f.colour = colour; if (stars > 0 && stars < 6) f.stars = Math.floor(stars);
  for (const kind of KINDS) { const l = [...new Set([...p.getAll(kind), ...p.getAll(`not_${kind}`).map((k) => `-${k}`)])].filter(Boolean); if (l.length) f[kind] = l; } return Object.keys(f).length ? f : null;
}

export function address({ view, q, trail, one, saved, f, ask, idea }) {
  const w = encodeURIComponent, id = trail.at(-1), more = q ? `?${w(q)}` : '';
  if (view === 'inbox') return '#/inbox';
  if (one) return `#/${one}/large`;
  if (id) return `#/${id}${more}`;
  if (view === 'inspire' || ask) return `#/inspire${ask ? `/${w(ask)}` : ''}${idea !== null ? `/${idea + 1}` : ''}`;
  if (f) { const p = params(f); if (saved) p.append('saved', 1); return `#/search/${w(q)}?${p}`; }
  if (saved) return `#/saved${more}`;
  return q ? `#/search/${w(q)}` : '';
}
export function parse(hash) {
  const words = (s) => { try { return decodeURIComponent(s || ''); } catch { return ''; } };
  const [way, more] = hash.replace(/^#\/?/, '').split('?'), [first, second, third] = way.split('/'), old = first.match(/^v=([\w-]{11})$/)?.[1];
  if (first === 'inbox') return { ...START, view: 'inbox' };
  if (first === 'inspire') return { ...START, view: third > 0 ? 'board' : 'inspire', ask: words(second) || null, idea: third > 0 ? third - 1 : null };
  if (first === 'saved') return { ...START, saved: true, q: words(more) };
  if (first === 'search') { const p = new URLSearchParams(more || ''); return { ...START, q: words(second), f: filters(p), saved: p.has('saved') }; }
  if (old || ID.test(first)) return { ...START, trail: [old || first], q: words(more), one: second === 'large' ? first : null };
  return { ...START };
}

/** draw(state, y): paints a step he goes back to. `y` is where the page was. */
export class Steps {
  constructor(draw) {
    history.scrollRestoration = 'manual'; this.at = null;
    const kept = history.state?.step; this.n = history.state?.n || 0; this.s = kept ? { ...START, ...kept } : parse(location.hash); this.y = history.state?.y || 0;
    addEventListener('popstate', (e) => { clearTimeout(this.timer); this.at = null; this.s = e.state?.step ? { ...START, ...e.state.step } : parse(location.hash); this.n = e.state?.n || 0; draw(this.s, e.state?.y || 0); });
    this.where = null; addEventListener('scroll', () => this.moved(), { passive: true });
    addEventListener('pagehide', () => this.mark());
    this.mark();
  }
  get url() { return location.pathname + location.search + address(this.s); }
  moved() { clearTimeout(this.timer); this.timer = setTimeout(() => this.mark(), 400); }
  /** `at`: where he is while the keyboard of the phone has the page somewhere else. `where()`: where he is on what is open over the page, if anything is. */
  mark() { try { history.replaceState({ step: this.s, n: this.n, y: Math.round(this.where?.() ?? this.at ?? scrollY) }, '', this.url); } catch { /* Safari counts them */ } }
  /** A step more. `same` changes the one he is on: a search is one step, not one for each letter. */
  go(next, same) {
    if (!same) { clearTimeout(this.timer); this.mark(); this.n++; if (this.at != null) this.at = 0; }
    this.s = { ...this.s, ...next };
    if (same) this.mark(); else try { history.pushState({ step: this.s, n: this.n, y: 0 }, '', this.url); } catch { /* the page moves all the same */ }
  }
  get first() { return this.n === 0; }
}
