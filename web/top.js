// The top of the page and what goes with it: the search, its filters and the menu, the arrow to go back up, the stars, and the pieces
// of the one he picks. web/page.js puts them in their place.
import { Wall } from './wall.js';
import { Grid } from './grid.js';
import { Filters } from './filters.js';
import * as board from './board.js';
import { START, filters } from './steps.js';
import { h, ico, btn, facts, sideways } from './parts.js';
import { large, begin } from './pictures.js';

export const still = matchMedia('(prefers-reduced-motion:reduce)');

export class Top extends Wall {
  build() {
    this.turn = 0; this.mates = new Map(); this.grid = new Grid((id) => this.tile(id)); this.grid.still = () => this.sharp();
    this.front = h('div.front'); this.wall = h('main.wall', {}, this.grid.el); this.wall.addEventListener('load', () => this.sharp(), true); this.filters = new Filters(this);
    this.input = h('input', { type: 'search', 'aria-label': 'Search', autocomplete: 'off', autocapitalize: 'none', spellcheck: 'false', enterkeyhint: 'search', onfocus: () => this.ask(), oninput: () => { this.more.hidden = !!this.input.value; this.clear.hidden = !this.input.value && !this.apart; this.typing(this.input.value); } });
    this.more = h('div.drop.glass', { hidden: true }); this.n = h('span.count', { hidden: true }); this.title1 = h('h1.name');
    this.clear = btn('x', 'Clear', () => { const words = this.input.value; if (this.asking) { this.input.value = ''; this.close(); } if (words && (this.s.f || this.s.saved)) this.go(this.asks('')); else if (this.apart) this.home(); }, '.wipe');
    this.seek = h('div.seek', {}, h('label.find', {}, ico('search'), this.input), this.clear, this.filters.funnel, this.more); this.seek.firstChild.after(this.clear); this.seek.prepend(this.filters.tokens);
    const item = (name, label, fn, ...more) => h('button.item', { 'aria-label': label, title: label, onclick: fn }, ico(name), h('span.word', {}, label), ...more);
    this.mix = item('shuffle', 'Shuffle', () => this.shuffle()); this.saved = item('save', 'Saved', () => this.go({ ...START, saved: !this.s.saved }));
    this.menu = h('nav.menu', {}, this.mix, this.saved, item('inbox', 'Inbox', () => this.openInbox(), this.n));
    this.up = btn('up', 'Back to top', () => (this.picked ? this.pane : window).scrollTo({ top: 0, behavior: still.matches ? 'auto' : 'smooth' }), '.up'); this.away = btn('x', 'Close', () => (this.picked ? this.leave() : this.back()), '.away');
    this.sort = h('div.sorting.sortbar.glass'); this.root.classList.add('top'); this.crown = h('header.crown'); this.root.replaceChildren(this.crown, ...this.arrange(), this.wall, this.sort); this.pointing(); this.seat(); matchMedia('(max-width:760px)').addEventListener('change', () => { this.seat(); this.scrolled(); });
    const view = window.visualViewport, high = () => this.root.style.setProperty('--high', `${view.height}px`); if (view) { high(); view.addEventListener('resize', high); }
    addEventListener('pointerdown', (e) => { if (this.asking && !this.seek.contains(e.target)) this.close(); });
    addEventListener('scroll', () => this.scrolled(), { passive: true }); this.lift = () => {}; for (const kind of ['focusin', 'input']) this.bar.addEventListener(kind, () => this.unshy());
  }
  /** On the phone the name has a line of its own, the filters another, and the arrow is where the thumb is. */
  seat() {
    const phone = this.phone; this.root.append(this.up); if (phone) { this.crown.append(this.title1); this.bar.append(this.filters.el); this.filters.el.before(this.filters.tokens); } else { this.nook?.prepend(this.title1); this.seek.prepend(this.filters.tokens); this.bar.firstChild.append(this.filters.el); } this.crown.hidden = !phone || !this.nook;
  }
  scrolled() {
    this.shy(); this.root.classList.toggle('over', scrollY > 2); this.root.classList.toggle('down', this.picked ? this.pane.scrollTop > 400 : scrollY > this.dock + 60);
  }
  /** Going down, the search and the menu go away; a little up, and they are back. Never while he is choosing in them. */
  shy() {
    const y = this.spot, on = this.picked, busy = !this.more.hidden || this.filters.name; let hid = this.root.classList.contains('shy');
    if (busy || y < 120 || on !== this.shyOf || Math.abs(y - this.shyAt) > innerHeight * 1.5) { hid = hid && !busy && y >= 120 && on === this.shyOf; this.turnAt = y; } // he has not scrolled there: it was a jump
    else if (hid) { this.turnAt = Math.max(this.turnAt, y); if (y < this.turnAt - 12) { hid = false; this.turnAt = y; } }
    else { this.turnAt = Math.min(this.turnAt, y); if (y > this.turnAt + 32) { hid = true; this.turnAt = y; } }
    this.shyOf = on; this.shyAt = y; this.root.classList.toggle('shy', hid);
  }
  unshy() { this.root.classList.remove('shy'); this.turnAt = this.spot; }
  /** Where the page has to be for the wall to begin right under the bar. */
  get dock() { return Math.max(0, this.wall.offsetTop - this.bar.offsetHeight); }
  get rims() { return [68, 0]; }
  get apart() { const s = this.s; return !!(s.q || s.saved || s.seed); }

  // ---------- where he is ----------
  get top() { return null; } // the wall is always the board, a search or the saved ones: the one he picks opens apart
  get picked() { const id = this.s.view === 'inbox' ? null : this.s.trail.at(-1); return board.get1(id) ? id : null; }
  asks(q) { return { ...super.asks(q), trail: [], deep: 0 }; }
  open(id) { const s = this.s; this.go({ trail: [...s.trail.filter((t) => t !== id && board.get1(t)), id].slice(-12), one: null, view: 'board', deep: s.deep + 1 }); }
  /** Closes it, however many similar ones he has gone through. */
  leave() { const { deep } = this.s; if (deep && this.steps.n >= deep) history.go(-deep); else this.go({ trail: [], deep: 0 }); }
  go(next, same) { this.under = null; super.go(next, same); }
  land() { if (this.picked) this.arrive(); else scrollTo(0, this.aim = Math.min(scrollY, this.dock)); }
  arrive() {}
  draw(y) { if (this.s.one) this.s.one = null; super.draw(y); this.settleTop(); }
  /** After the wall: the one he has picked, in the place this layout gives it. */
  settleTop() { const id = this.picked; this.shown = id; this.hang(id && this.article(id), id); this.scrolled(); }
  /** What he goes through with the arrows: the similar ones he came from, or the wall. */
  get ring() {
    const from = this.s.trail.at(-2), l = from ? board.known(board.similar(from))?.ids.filter((id) => id !== from && board.get1(id)) : this.list(); return Array.isArray(l) ? l : [];
  }
  beside(way) { const ids = this.ring, n = ids.indexOf(this.picked); return n < 0 ? null : ids[n + way]; }
  slide(way) {
    if (this.s.view === 'inbox') return super.slide(way); const alone = this.$('.solo')?.dataset.pic, ids = this.ring, n = ids.indexOf(alone || this.picked), next = n < 0 ? null : ids[n + way]; if (!next) return;
    if (this.picked && (!alone || alone === this.picked)) { this.go({ trail: [...this.s.trail.slice(0, -1), next] }, true); this.land(); if (!alone) this.passed?.(way); }
    if (alone) this.solo(next);
  }
  pick(id) {
    if ((board.binned(id) && !board.get1(id)) || this.s.view === 'inbox') return super.pick(id); if (this.asking) this.close();
    this.open(id); const shot = this.$('.shot'); this.fly(shot); (this.keys ? shot?.querySelector('.open') : this.$('.pick'))?.focus({ preventScroll: true });
  }
  key(e) {
    const way = { ArrowLeft: -1, ArrowRight: 1 }[e.key], on = document.activeElement, plain = !e.metaKey && !e.ctrlKey && !e.altKey, typing = on?.matches?.('input');
    if (e.key === 'Escape' && !this.$('.solo') && on !== this.input && this.s.view !== 'inbox' && (this.filters.name || !this.picked) && this.filters.back()) return true;
    if (plain && !typing && /^[0-5]$/.test(e.key) && this.s.view !== 'inbox') { const id = this.$('.solo')?.dataset.pic || this.aimed; if (id && board.get1(id)) { this.rate(id, +e.key, true); return true; } }
    if (way && plain && this.picked && !this.$('.solo') && !on?.matches?.('input,.t[data-id] > .open')) { this.slide(way); return true; }
    return super.key(e);
  }

  // ---------- filters ----------
  /** `how`: a step more, the same step, or 'live', while his finger is still on the colour. */
  filter(f, how) {
    clearTimeout(this.later); this.typed = false; const next = { q: this.asking ? this.input.value : this.s.q, f: filters(f), trail: [], deep: 0, one: null, seed: 0, view: 'board' }; if (how === 'live') { this.steps.s = { ...this.s, ...next }; this.draw(); return; }
    this.go(next, how === 'same'); if (how === 'same') this.land();
  }
  tint(hex, how) {
    const f = () => ({ ...this.s.f, colour: this.tone }), first = this.filters.fresh; this.tone = hex;
    if (how === 'live' && first && this.filters.tokens.hidden) this.root.classList.add('fresh'); else if (how !== 'live') this.root.classList.remove('fresh'); // nothing moves under his finger
    if (how !== 'live') { clearTimeout(this.pace); this.pace = 0; this.dragging = false; this.filters.fresh = false; this.filter(f(), first ? 'new' : 'same'); return; }
    this.dragging = true; if (first) { this.filters.fresh = false; this.filter(f(), 'new'); return; } this.pace ||= setTimeout(() => { this.pace = 0; this.filter(f(), 'live'); }, board.quick() ? 24 : 90);
  }

  // ---------- stars ----------
  tile(id, pool) { const e = super.tile(id, pool); if (id) this.star(e, board.stars(id)); return e; }
  star(e, n) { let b = e.querySelector(':scope > .rated'); if (!n) { b?.remove(); return; } if (!b) e.append(b = h('span.rated')); b.style.setProperty('--r', n); b.setAttribute('aria-label', `${n} stars`); }
  /** Five to press. The same one again takes them away. */
  rater(id, cls = '') {
    const box = h(`div.rater${cls}`, { role: 'group', 'aria-label': 'Rating' }, [1, 2, 3, 4, 5].map((n) => h('button', { 'aria-label': `${n} ${n > 1 ? 'stars' : 'star'}`, html: ico('star').innerHTML, onclick: (e) => { e.stopPropagation(); this.rate(box.dataset.rate, box.dataset.n === String(n) ? 0 : n); } }))); this.rates(box, id); return box;
  }
  rates(box, id) { const n = board.stars(id); box.dataset.rate = id; box.dataset.n = n; [...box.children].forEach((b, i) => { b.classList.toggle('on', i < n); b.setAttribute('aria-pressed', String(i + 1 === n)); }); }
  rate(id, n, key) {
    const paint = () => { for (const e of this.root.querySelectorAll(`.t[data-id="${id}"]`)) this.star(e, board.stars(id)); for (const b of this.root.querySelectorAll(`[data-rate="${id}"]`)) this.rates(b, id); };
    const sent = board.rate(id, n); paint(); if (key) for (const b of this.root.querySelectorAll(`[data-rate="${id}"], .t[data-id="${id}"] > .rated`)) if (!still.matches) b.animate([{ transform: 'scale(1.25)' }, { transform: 'none' }], { duration: 180, easing: 'ease-out' });
    sent.catch((error) => { paint(); if (error.status !== 401) this.say('Not saved'); });
  }
  /** Which one is under the pointer, for the numbers of the keyboard. Nothing is drawn on it. */
  pointing() {
    this.root.addEventListener('pointermove', (e) => { if (e.pointerType === 'mouse' && (e.movementX || e.movementY)) this.under = e.target.closest?.('.t[data-id]')?.dataset.id || null; }, { passive: true });
  }
  /** Which one the numbers are for: the one under the pointer if he has moved it there, the one with the focus, or the one that is open. */
  get aimed() { return this.under || document.activeElement?.closest?.('.t[data-id]')?.dataset.id || this.picked; }

  // ---------- the one he picks: its pieces ----------
  article(id) {
    const old = this.piece; if (old?.id === id) { if (old.edition !== board.edition) { old.edition = board.edition; old.near(); } return old; }
    const x = this.get(id), shot = h('div.t.shot', { 'data-pic': id, draggable: 'true', style: `background:#${x.k || '1a1a1c'}` }, large(x), h('button.open', { 'aria-label': x.t || x.c, onclick: () => { if (!this.phone) this.solo(id); } })), about = h('section.about'), near = h('div.near');
    const box = h('article.pick', { 'aria-label': x.t, tabindex: '-1' }, ...this.compose({ id, x, shot, about, near })), piece = { id, box, edition: board.edition }; this.swipes(shot);
    piece.about = () => this.know(id, (known) => about.replaceChildren(...this.about(id, known).flat().filter(Boolean))); piece.near = () => {
      const answer = board.similar(id), fill = (ids) => this.neighbours(near, ids), known = board.known(answer), mine = ({ ids }) => fill(ids.filter((o) => o !== id && board.get1(o)));
      if (known) mine(known); else { fill(Array(this.columns * 2).fill(null)); answer.then((all) => { if (this.piece === piece) mine(all); }, () => { if (this.piece === piece) fill([]); }); }
    };
    this.piece = piece; piece.about(); piece.near(); return piece;
  }
  /** With a finger, the one beside it. */
  swipes(shot) {
    let x0 = null; sideways(shot); shot.addEventListener('pointerdown', (e) => { x0 = e.pointerType === 'mouse' ? null : e.clientX; });
    shot.addEventListener('pointerup', (e) => { const d = x0 === null ? 0 : e.clientX - x0; x0 = null; if (Math.abs(d) > 44) this.slide(d < 0 ? 1 : -1); });
  }
  neighbours(box, ids) {
    this.nears?.disconnect(); const eye = this.nears = new IntersectionObserver((all) => { for (const { target, isIntersecting, boundingClientRect: r } of all) if (isIntersecting) { eye.unobserve(target); const img = target.querySelector('img[data-src]'); if (img) begin(img, r.top < innerHeight); } }, { root: this.pane, rootMargin: '150% 0px' });
    box.replaceChildren(...ids.map((id) => this.tile(id, this.mates))); for (const e of box.children) eye.observe(e);
  }
  who(x) { return h('div.who', {}, h('h1', {}, x.t), h('p.by', {}, h('button', { onclick: () => this.find(x.c) }, x.c), x.n && h('span', {}, `${x.n} views`))); }
  youtube(id) { const x = this.get(id); return h('a.b.go.yt', { href: `https://www.youtube.com/watch?v=${x.v || id}`, target: '_blank', rel: 'noopener', html: `${ico('youtube').innerHTML}YouTube` }); }
  keepIt(id) { const b = h('button.b.keepit', { 'data-save': id, onclick: () => this.toggle(id) }, ico('save'), h('span.word', {}, 'Save')); this.keep(b); return b; }
  copier(id) { return h('button.b', { 'aria-label': 'Copy', onclick: () => this.copy(id) }, ico('copy'), h('span.word', {}, 'Copy')); }
  bin(id) { return btn('trash', 'Delete', () => this.remove(id), '.bin'); }
  details(known) { return known?.record && h('button.b', { 'aria-expanded': String(!!this.wide), 'aria-label': 'Details', onclick: () => { this.wide = !this.wide; this.piece.about(); } }, ico('info'), h('span.word', {}, 'Details')); }
  swap(v) { this.go({ trail: [...this.s.trail.slice(0, -1), v] }, true); }
  record1(known) { return known?.record ? h('div.deep', {}, facts(known.record, (q) => this.find(q))) : null; }

  // ---------- the bar ----------
  get total() { const n = board.all().length; return board.whole ? n.toLocaleString('en') : ''; }
  paintBar() {
    const s = this.s; this.root.classList.toggle('sorts', s.view === 'inbox'); this.root.classList.toggle('opened', !!this.picked);
    if (document.activeElement !== this.input) this.input.value = s.q; this.clear.hidden = !this.apart && !this.input.value; this.input.placeholder = this.asked; this.title1.replaceChildren(...(s.saved ? ['Saved'] : ['Thumbnail', h('span', {}, ' Board')]));
    for (const [b, on] of [[this.saved, s.saved], [this.mix, !!s.seed]]) { b.classList.toggle('on', on); b.setAttribute('aria-pressed', on); }
    this.filters.paint(); this.count();
  }
  get asked() { return this.s.saved ? 'Search saved' : 'Search'; }
  typedKey(e) { if (e.target !== this.input) return false; if (e.key === 'Backspace') return !this.input.value && this.filters.pop(); return super.typedKey(e); }
  offer() { this.more.replaceChildren(...[this.recents(3), h('div.sws', {}, this.swatches()), h('div.ideas', {}, this.ideas(8))].filter(Boolean)); }
}
