// Each step has its own address, so Back, Forward, a reload and a link kept somewhere all work.
//   #/<id>  #/<id>/large  #/<id>?words  #/search/<words>  #/saved  #/inbox
const ID = /^[\w-]{11}(\.[0-9a-f]{8})?$/;
export const START = { view: 'board', q: '', trail: [], one: null, saved: false, seed: 0, deep: 0 }; // deep: how many steps ago he opened the first of the trail

export function address({ view, q, trail, one, saved }) {
  const w = encodeURIComponent, id = trail.at(-1), more = q ? `?${w(q)}` : '';
  if (view === 'inbox') return '#/inbox';
  if (one) return `#/${one}/large`;
  if (id) return `#/${id}${more}`;
  if (saved) return `#/saved${more}`;
  return q ? `#/search/${w(q)}` : '';
}
export function parse(hash) {
  const words = (s) => { try { return decodeURIComponent(s || ''); } catch { return ''; } };
  const [way, more] = hash.replace(/^#\/?/, '').split('?'), [first, second] = way.split('/'), old = first.match(/^v=([\w-]{11})$/)?.[1];
  if (first === 'inbox') return { ...START, view: 'inbox' };
  if (first === 'saved') return { ...START, saved: true, q: words(more) };
  if (first === 'search') return { ...START, q: words(second) };
  if (old || ID.test(first)) return { ...START, trail: [old || first], q: words(more), one: second === 'large' ? first : null };
  return { ...START };
}

/** draw(state, y): paints a step he goes back to. `y` is where the page was. */
export class Steps {
  constructor(draw) {
    history.scrollRestoration = 'manual'; this.at = null;
    const kept = history.state?.step; this.n = history.state?.n || 0; this.s = kept ? { ...START, ...kept } : parse(location.hash); this.y = history.state?.y || 0;
    addEventListener('popstate', (e) => { clearTimeout(this.timer); this.at = null; this.s = e.state?.step ? { ...START, ...e.state.step } : parse(location.hash); this.n = e.state?.n || 0; draw(this.s, e.state?.y || 0); });
    addEventListener('scroll', () => { clearTimeout(this.timer); this.timer = setTimeout(() => this.mark(), 400); }, { passive: true });
    addEventListener('pagehide', () => this.mark());
    this.mark();
  }
  get url() { return location.pathname + location.search + address(this.s); }
  /** `at`: where he is while the keyboard of the phone has the page somewhere else. */
  mark() { try { history.replaceState({ step: this.s, n: this.n, y: Math.round(this.at ?? scrollY) }, '', this.url); } catch { /* Safari counts them */ } }
  /** A step more. `same` changes the one he is on: a search is one step, not one for each letter. */
  go(next, same) {
    if (!same) { clearTimeout(this.timer); this.mark(); this.n++; if (this.at != null) this.at = 0; }
    this.s = { ...this.s, ...next };
    if (same) this.mark(); else try { history.pushState({ step: this.s, n: this.n, y: 0 }, '', this.url); } catch { /* the page moves all the same */ }
  }
  get first() { return this.n === 0; }
}
