// What the three layouts on trial share: the search and the menu on top, the arrow to go back up, and the one he picks, large,
// with what there is to do with it below and the similar ones after. Each layout (web/ui1.js, 2, 3) says what is at the
// top and where the one he picks opens.
import { Wall } from './wall.js';
import { App } from './app.js';
import { Grid } from './grid.js';
import * as board from './board.js';
import { START } from './steps.js';
import { h, ico, btn, facts } from './parts.js';
import { picture, large, begin } from './pictures.js';

export const still = matchMedia('(prefers-reduced-motion:reduce)');
const PLAY = '<svg class="i" viewBox="0 0 24 24" aria-hidden="true"><path d="M8 5.6v12.8c0 .8.9 1.3 1.6.9l10-6.4c.6-.4.6-1.3 0-1.7l-10-6.4c-.7-.5-1.6 0-1.6.8z" fill="currentColor"/></svg>';
const keepIt = (k, v) => { try { v === undefined ? localStorage.removeItem(k) : localStorage.setItem(k, v); } catch { /* it keeps nothing */ } }, kept = (k) => { try { return localStorage.getItem(k); } catch { return null; } };

export class Top extends Wall {
  build() {
    this.turn = 0; this.mates = new Map(); this.grid = new Grid((id) => this.tile(id)); this.grid.still = () => this.sharp();
    this.front = h('div.front'); this.wall = h('main.wall', {}, this.grid.el); this.wall.addEventListener('load', () => this.sharp(), true);
    this.input = h('input', { type: 'search', 'aria-label': 'Search', autocomplete: 'off', autocapitalize: 'none', spellcheck: 'false', enterkeyhint: 'search', onfocus: () => this.ask(), oninput: () => { this.more.hidden = !!this.input.value; this.clear.hidden = !this.input.value && !this.apart; this.typing(this.input.value); } });
    this.more = h('div.drop.glass', { hidden: true }); this.n = h('span.count', { hidden: true }); this.title1 = h('h1.name');
    this.clear = btn('x', 'Clear', () => { if (this.asking) { this.input.value = ''; this.close(); } if (this.apart) this.home(); }, '.wipe');
    this.seek = h('div.seek', {}, h('label.find', {}, ico('search'), this.input), this.clear, this.more);
    const item = (name, label, fn, ...more) => h('button.item', { 'aria-label': label, title: label, onclick: fn }, ico(name), h('span.word', {}, label), ...more);
    this.mix = item('shuffle', 'Shuffle', () => this.shuffle()); this.saved = item('save', 'Saved', () => this.go({ ...START, saved: !this.s.saved }));
    this.menu = h('nav.menu', {}, this.mix, this.saved, item('inbox', 'Inbox', () => this.openInbox(), this.n));
    this.up = btn('up', 'Back to top', () => scrollTo({ top: 0, behavior: still.matches ? 'auto' : 'smooth' }), '.up'); this.away = btn('left', 'Back', () => this.back(), '.away');
    this.sort = h('div.sorting.sortbar.glass'); this.root.classList.add('top'); this.root.dataset.ui = this.ui; this.root.replaceChildren(...this.arrange(), this.wall, this.sort, this.choices());
    addEventListener('pointerdown', (e) => { if (this.asking && !this.seek.contains(e.target)) this.close(); });
    addEventListener('scroll', () => this.scrolled(), { passive: true }); this.lift = () => {};
  }
  /** How far the top has turned into the bar, from 0 to 1. Only the bar hears it: the wall is not drawn again for it. */
  scrolled() {
    const p = this.picked && this.alone ? 1 : Math.max(0, Math.min(1, scrollY / Math.max(1, this.fold))), q = p.toFixed(3); if (q !== this.p) { this.p = q; this.bar.style.setProperty('--p', q); }
    this.root.classList.toggle('stuck', p === 1); this.root.classList.toggle('down', scrollY > (this.picked && this.alone ? 400 : this.dock + 60));
  }
  /** Where the page has to be for the wall to begin right under the bar. */
  get dock() { return Math.max(0, this.wall.offsetTop - this.bar.offsetHeight); }
  get fold() { return this.dock; }
  get apart() { const s = this.s; return !!(s.q || s.saved || s.seed); }

  // ---------- where he is ----------
  get top() { return null; } // the wall is always the board, a search or the saved ones: the one he picks opens apart
  get picked() { const id = this.s.view === 'inbox' ? null : this.s.trail.at(-1); return board.get1(id) ? id : null; }
  asks(q) { return { ...super.asks(q), trail: [], deep: 0 }; }
  open(id) { const s = this.s; this.go({ trail: [...s.trail.filter((t) => t !== id && board.get1(t)), id].slice(-12), one: null, view: 'board', deep: s.deep + 1 }); }
  /** Closes it, however many similar ones he has gone through. */
  leave() { const { deep } = this.s; if (deep && this.steps.n >= deep) history.go(-deep); else this.go({ trail: [], deep: 0 }); }
  land() { if (this.picked) this.arrive(); else scrollTo(0, this.aim = Math.min(scrollY, this.dock)); }
  arrive() {}
  draw(y) {
    if (this.s.one) this.s.one = null; super.draw(y); this.settleTop();
  }
  /** After the wall: the one he has picked, in the place this layout gives it. */
  settleTop() { const id = this.picked; this.shown = id; this.hang(id && this.article(id), id); this.scrolled(); }
  /** What he goes through with the arrows: the similar ones he came from, or the wall. */
  get ring() {
    const from = this.s.trail.at(-2), l = from ? board.known(board.similar(from))?.ids.filter((id) => id !== from && board.get1(id)) : this.list(); return Array.isArray(l) ? l : [];
  }
  slide(way) {
    if (this.s.view === 'inbox') return super.slide(way); const alone = this.$('.solo')?.dataset.pic, ids = this.ring, n = ids.indexOf(alone || this.picked), next = n < 0 ? null : ids[n + way]; if (!next) return;
    if (this.picked && (!alone || alone === this.picked)) { this.go({ trail: [...this.s.trail.slice(0, -1), next] }, true); this.land(); }
    if (alone) this.solo(next);
  }
  pick(id, b) {
    if ((board.binned(id) && !board.get1(id)) || this.s.view === 'inbox') return super.pick(id); if (this.asking) this.close();
    this.open(id); const shot = this.$('.shot'); this.fly(shot); (this.keys ? shot?.querySelector('.open') : this.$('.pick'))?.focus({ preventScroll: true });
  }
  key(e) {
    const way = { ArrowLeft: -1, ArrowRight: 1 }[e.key], on = document.activeElement;
    if (way && this.picked && !this.$('.solo') && !e.metaKey && !e.ctrlKey && !e.altKey && !on?.matches?.('input,.t[data-id] > .open')) { this.slide(way); return true; }
    return super.key(e);
  }

  // ---------- the one he picks ----------
  article(id) {
    const old = this.piece; if (old?.id === id) { if (old.edition !== board.edition) { old.edition = board.edition; old.near(); } return old; }
    const x = this.get(id), info = h('section.info'), near = h('div.near'), shot = h('div.t.shot', { 'data-pic': id, draggable: 'true', style: `background:#${x.k || '1a1a1c'}` }, large(x), h('button.open', { 'aria-label': x.t || x.c, onclick: () => this.solo(id) }));
    const box = h('article.pick', { 'aria-label': x.t, tabindex: '-1' }, h('div.stage', {}, btn('left', 'Previous', () => this.slide(-1), '.turn.l'), shot, btn('right', 'Next', () => this.slide(1), '.turn.r')), info, h('h2.like', {}, 'Similar'), near);
    this.know(id, (known) => { info.replaceChildren(...this.about(id, known, () => box.piece.about())); });
    box.piece = { id, box, edition: board.edition, about: () => this.know(id, (known) => info.replaceChildren(...this.about(id, known, box.piece.about))), near: () => {
      const answer = board.similar(id), fill = (ids) => this.neighbours(near, ids), known = board.known(answer), mine = ({ ids }) => fill(ids.filter((o) => o !== id && board.get1(o)));
      if (known) mine(known); else { fill(Array(this.columns * 2).fill(null)); answer.then((all) => { if (this.piece === box.piece) mine(all); }, () => { if (this.piece === box.piece) fill([]); }); }
    } };
    box.piece.near(); return (this.piece = box.piece);
  }
  neighbours(box, ids) {
    box.replaceChildren(...ids.map((id) => { const e = this.tile(id, this.mates), img = e.querySelector('img[data-src]'); if (img) { img.loading = 'lazy'; begin(img); } return e; })); box.previousSibling.hidden = !ids.length;
  }
  about(id, known, again) {
    const x = this.get(id), save = h('button.b.keepit', { 'data-save': id, onclick: () => this.toggle(id) }, ico('save'), 'Save'), more = known?.record && h('button.b', { 'aria-expanded': String(!!this.wide), onclick: () => { this.wide = !this.wide; again(); } }, ico('info'), 'Details'); this.keep(save);
    return [h('div.who', {}, h('h1', {}, x.t), h('p.by', {}, h('button', { onclick: () => this.find(x.c) }, x.c), x.n && h('span', {}, `${x.n} views`))),
      h('div.do', {}, h('a.b.yt', { href: `https://www.youtube.com/watch?v=${x.v || id}`, target: '_blank', rel: 'noopener', html: `${PLAY}YouTube` }), save, h('button.b', { onclick: () => this.copy(id) }, ico('copy'), 'Copy'), more, btn('trash', 'Delete', () => this.remove(id), '.bin')),
      this.variants(id, (v) => this.go({ trail: [...this.s.trail.slice(0, -1), v] }, true)), h('div.marks', {}, known && this.tags(id, known), this.palette(id, known)), this.wide && known?.record && h('div.deep', {}, facts(known.record, (q) => this.find(q)))].filter(Boolean);
  }

  // ---------- the bar ----------
  get total() { const n = board.all().length; return board.whole ? n.toLocaleString('en') : ''; }
  paintBar() {
    const s = this.s; this.root.classList.toggle('sorts', s.view === 'inbox'); this.root.classList.toggle('opened', !!this.picked);
    if (document.activeElement !== this.input) this.input.value = s.q; this.clear.hidden = !this.apart && !this.input.value; this.input.placeholder = this.asked; this.title1.replaceChildren(...(s.saved ? ['Saved'] : ['Thumbnail', h('span', {}, ' Board')]));
    for (const [b, on] of [[this.saved, s.saved], [this.mix, !!s.seed]]) { b.classList.toggle('on', on); b.setAttribute('aria-pressed', on); }
    this.count();
  }
  get asked() { return this.s.saved ? 'Search saved' : 'Search'; }
  typedKey(e) { if (e.target === this.input && e.key === 'Backspace') return false; return super.typedKey(e); }
  offer() { this.more.replaceChildren(...[this.recents(3), h('div.sws', {}, this.swatches()), h('div.ideas', {}, this.ideas(8))].filter(Boolean)); }

  // ---------- 1 · 2 · 3, until he chooses ----------
  choices() {
    if (kept('tb2-ui-chosen') === this.ui && !/[?&]ui=/.test(location.search)) return h('span', { hidden: true }); keepIt('tb2-ui-chosen');
    const to = (n) => { this.steps.mark(); keepIt('tb2-ui', n); history.replaceState(history.state, '', `${location.pathname}?ui=${n}${location.hash}`); location.reload(); };
    const box = h('nav.uis.glass', { 'aria-label': 'Version' }, ['1', '2', '3'].map((n) => h('button', { 'aria-current': String(n === this.ui), onclick: () => to(n) }, n)), btn('check', 'Choose', () => { keepIt('tb2-ui-chosen', this.ui); history.replaceState(history.state, '', location.pathname + location.hash); box.remove(); })); return box;
  }
}
