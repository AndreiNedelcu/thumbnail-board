// The wall: the whole window is thumbnails and one bar floats at the bottom. A click builds the wall again around the one he
// picks: it takes the corner, its record is one more tile, and the pictures of the way there stay in the search box.
import { App } from './app.js';
import { Grid } from './grid.js';
import * as board from './board.js';
import * as inbox from './inbox.js';
import { START } from './steps.js';
import { h, ico, btn, sideways } from './parts.js';
import { picture, large, light } from './pictures.js';

const BAR = 92;
const columns = (w) => (w <= 760 ? 2 : w < 900 ? 3 : w < 1360 ? 4 : w < 1800 ? 5 : w < 2300 ? 6 : 8);

export class Wall extends App {
  build() {
    this.turn = 0; // here: App draws before the fields of this class would be set
    this.grid = new Grid((id) => this.tile(id)); this.grid.still = () => this.sharp(); this.front = h('div.front'); this.wall = h('main.wall', {}, this.front, this.grid.el);
    this.wall.addEventListener('load', () => this.sharp(), true);
    this.input = h('input', { type: 'search', 'aria-label': 'Search', autocomplete: 'off', autocapitalize: 'none', spellcheck: 'false', enterkeyhint: 'search', onfocus: () => this.ask(), oninput: () => { this.more.hidden = !!this.input.value; this.typing(this.input.value); } });
    this.way = h('span.way'); this.more = h('div.more', { hidden: true }); this.n = h('span.count');
    this.clear = btn('x', 'Clear', () => { if (this.asking) { this.input.value = ''; this.close(); } this.s.one ? this.back() : this.home(); }); this.saved = btn('save', 'Saved', () => this.go({ ...START, saved: !this.s.saved }), '.side');
    this.row = h('div.row', {}, h('button.home', { 'aria-label': 'Thumbnail Board', title: 'Thumbnail Board', onclick: () => this.home() }, h('img', { src: 'web/logo/icon-64.png', alt: '', width: 24, height: 24 })),
      h('label.find', {}, ico('search'), this.way, this.input), this.clear, btn('shuffle', 'Shuffle', () => this.shuffle(), '.side'), this.saved, h('button.in.side', { 'aria-label': 'Inbox', title: 'Inbox', onclick: () => this.openInbox() }, ico('inbox'), this.n));
    this.sort = h('div.row.sorting'); this.bar = h('div.bar.glass', {}, this.more, this.row, this.sort); this.root.replaceChildren(this.wall, this.bar);
    addEventListener('pointerdown', (e) => { if (this.asking && !this.bar.contains(e.target)) this.close(); });
    const view = window.visualViewport, lift = () => { const up = this.asking && view.scale < 1.05 ? Math.max(0, innerHeight - view.height - view.offsetTop) : 0; this.bar.style.setProperty('--lift', `${up}px`); this.bar.style.setProperty('--high', `${view.height}px`); };
    const first = () => this.bar.classList.toggle('first', scrollY < 8); first(); addEventListener('scroll', first, { passive: true });
    view?.addEventListener('resize', lift); view?.addEventListener('scroll', lift); this.lift = view ? lift : () => {}; // over the keyboard of the phone
  }

  // ---------- the wall ----------
  get columns() { return columns(innerWidth); }
  draw(y) {
    const s = this.s, sorting = s.view === 'inbox', turn = ++this.turn, top = this.top, n = this.columns; this.view = s.view;
    this.cell = this.wall.clientWidth / n || innerWidth / n; this.root.style.setProperty('--n', n);
    this.wall.hidden = sorting; this.wall.inert = !!s.one; this.$('.sheet')?.remove(); this.$('.one')?.remove(); if (sorting) this.sheet(); else this.page = [];
    if (!sorting) {
      const key = JSON.stringify([s.q.trim(), top, s.saved, s.seed, n, board.edition, s.f, s.ask, s.idea]), ids = this.list();
      if (key === this.showing) { if (y !== undefined && Math.abs(y - scrollY) > 1) { scrollTo(0, y); this.grid.now(); } }
      else if (Array.isArray(ids)) { this.showing = key; this.fill(ids, y); }
      else {
        if (top && top !== this.shown) { this.showing = null; this.fill(Array(24).fill(null), 0); }
        ids.then((l) => { if (turn === this.turn || (this.dragging && turn > this.filled)) { this.filled = turn; this.showing = key; this.fill(l, y); } }, (error) => { if (turn !== this.turn) return; if (error.status === 401) this.back(); else this.say('No connection', () => this.draw(), 'Retry'); });
      }
    }
    this.shown = sorting ? null : top; if (s.one && board.get1(s.one)) this.one(s.one); this.paintBar();
  }
  fill(ids, y) {
    const top = this.top, s = this.s; this.$('.none')?.remove();
    if (!top) this.lead = []; else if (this.leading !== top || !this.lead.length) this.lead = [this.big(top), this.card(top)]; this.leading = top;
    if (this.phone) { if (this.front.firstChild !== this.lead[0]) this.front.replaceChildren(...this.lead); } else this.front.replaceChildren();
    this.grid.show(ids, this.columns, this.phone ? [] : this.lead, this.phone || !top ? 0 : this.columns >= 6 ? 12 : 6, y);
    if (!ids.length && !top) this.none(board.isBin(s.q) ? 'Nothing deleted' : s.q ? `No “${s.q.trim()}”` : s.saved ? 'Nothing saved' : 'Nothing here', s.f ? 'Clear' : 'All thumbnails', () => this.home());
    if (this.flying) { this.flying = false; this.fly(this.$('.t.big')); }
  }
  renew() { // the list changed under him: what he is looking at does not move
    if (this.s.view === 'inbox') return this.paintBar(); const had = this.focused, a = scrollY > 40 ? this.grid.anchor : null; this.showing = null; this.draw(a ? undefined : scrollY);
    const now = a && this.$(`.block .t[data-id="${a.id}"]`)?.getBoundingClientRect().top, p = a && !(Math.abs(now - a.off) < 1) && this.grid.place(a.id); if (p) { scrollTo(0, p.y - a.off); this.grid.now(); } this.focus(had);
  }
  resized() { if (this.s.view === 'inbox') { if (this.phone || !this.$('.sheet > .t')) this.draw(); else this.root.style.setProperty('--n', this.columns); } else if (this.columns !== this.grid.columns) { this.pool.clear(); this.renew(); } }
  moved() { this.grid.now(); }
  loading() { this.wall.hidden = this.s.view === 'inbox'; this.root.style.setProperty('--n', this.columns); this.$('.none')?.remove(); this.grid.show(Array(60).fill(null), this.columns); this.paintBar(); }
  none(text, label, fn) { this.$('.none')?.remove(); if (!board.all().length) this.grid.show([], this.columns); this.wall.append(this.empty(text, label, fn)); }

  // ---------- the one he picks ----------
  pick(id) { if (board.binned(id) && !board.get1(id)) return this.solo(id); if (this.s.view === 'inbox') return this.phone ? (inbox.put(id), this.draw()) : this.mark(id); this.flying = true; if (this.asking) this.close(); this.open(id); if (this.keys) this.$('.big .open')?.focus({ preventScroll: true }); }
  big(id) { const x = this.get(id); return h('div.t.big', { 'data-pic': id, draggable: 'true', style: `background:#${x.k || '1a1a1c'}` }, large(x), h('button.open', { 'aria-label': x.t || x.c, onclick: () => this.go({ one: id }) })); }
  card(id) {
    const box = h('section.card');
    this.know(id, (known) => box.replaceChildren(...[this.head(id), h('p', {}, known?.record?.read?.en), this.variants(id, (v) => this.open(v)), this.palette(id, known), this.acts(id)].filter(Boolean))); return box;
  }
  one(id) {
    let x0 = null; const same = this.top === id, view = sideways(h('div.view', { 'data-pic': id, onclick: () => { if (!this.phone) this.solo(id); }, onpointerdown: (e) => { x0 = e.pointerType === 'mouse' ? null : e.clientX; }, onpointerup: (e) => { const d = x0 === null ? 0 : e.clientX - x0; x0 = null; if (Math.abs(d) > 48) this.slide(d < 0 ? 1 : -1); } }, large(this.get(id))));
    this.root.insertBefore(h('div.one', { role: 'dialog', 'aria-label': this.get(id).t }, view, h('aside.scroll', {}, this.record(id, (v) => this.go({ one: v }, true), !same && h('button.b', { onclick: () => this.open(id) }, 'Similar')))), this.bar);
  }
  slide(way) {
    const alone = this.$('.solo')?.dataset.pic, ids = this.s.view === 'inbox' ? inbox.queue() : [this.top, ...this.grid.ids].filter(Boolean), next = ids[ids.indexOf(alone || this.s.one) + way]; if (!next) return;
    if (this.s.one) this.go({ one: next }, true); if (alone) { this.solo(next); if (this.s.view === 'inbox' && !this.phone) { this.saw(next); this.$(`.sheet .t[data-id="${next}"]`)?.scrollIntoView({ block: 'nearest' }); } }
  }

  // ---------- the bar ----------
  paintBar() {
    const s = this.s, way = s.trail.filter((id) => board.get1(id)).slice(-5), busy = !!(s.q || s.trail.length || s.saved || s.one); this.bar.classList.toggle('busy', busy); this.clear.hidden = !busy; this.row.hidden = s.view === 'inbox'; this.sort.hidden = !this.row.hidden;
    if (this.way.dataset.ids !== way.join()) {
      this.way.dataset.ids = way.join();
      this.way.replaceChildren(...way.map((id) => h('button', { 'aria-label': this.get(id).t, onclick: (e) => { e.preventDefault(); if (this.asking) this.close(); if (this.s.one || id !== this.top) this.go({ ...START, trail: this.s.trail.slice(0, this.s.trail.indexOf(id) + 1) }); else scrollTo({ top: 0, behavior: 'smooth' }); } }, picture(this.get(id), 320, { high: true }))));
    }
    this.input.placeholder = way.length ? 'Add words' : 'Search'; if (document.activeElement !== this.input) this.input.value = s.q; this.saved.classList.toggle('on', s.saved); this.saved.setAttribute('aria-pressed', s.saved); this.count();
  }
  count() {
    const left = inbox.queue().length; this.n.textContent = left; this.n.hidden = !left; if (this.s.view !== 'inbox') return;
    const go = this.sort.querySelector('.go'); if (go && !this.phone && this.sort.dataset.on) { go.textContent = this.verdict; this.sort.querySelector('.title span').textContent = left; return; }
    this.sort.dataset.on = this.page.length && !this.phone ? 1 : ''; this.sort.replaceChildren(btn('left', 'Back', () => this.back()), h('h1.title', {}, 'Inbox', h('span', {}, left || '')), ...(this.page.length ? (this.phone ? this.two() : [h('button.b.go', { onclick: () => this.commit() }, this.verdict)]) : []));
  }
  ask() {
    if (this.asking) return; if (this.s.view === 'inbox') this.home(); this.asking = true; this.staying = null; this.aim = scrollY; if (this.phone) this.steps.at = scrollY;
    this.offer(); this.more.hidden = !!this.input.value; this.bar.classList.add('open'); if (document.activeElement !== this.input) this.input.focus({ preventScroll: true }); this.input.select(); this.lift();
  }
  offer() { this.more.replaceChildren(...[this.recents(this.phone ? 2 : 3), h('div.sws', {}, this.swatches()), h('div.ideas', {}, this.ideas(this.phone ? 6 : 8))].filter(Boolean)); }
  close(cancel) { if (!this.asking) return; this.asking = false; this.bar.classList.remove('open'); this.more.hidden = true; const q = this.input.value; this.input.blur(); this.lift(); this.settle(q, cancel); this.paintBar(); this.stay(); }
  find(q) { if (this.asking) { this.asking = false; this.typed = false; clearTimeout(this.later); this.bar.classList.remove('open'); this.more.hidden = true; this.input.blur(); this.lift(); } super.find(q); this.stay(); }
  typedKey(e) {
    if (e.target !== this.input) return false;
    if (e.key === 'Escape') { this.close(true); return true; }
    if (e.key === 'Enter') { this.close(); return true; }
    if (e.key === 'Backspace' && !this.input.value && this.s.trail.length) { this.close(); this.go({ ...START, trail: this.s.trail.slice(0, -1) }); return true; }
    if (e.key === 'ArrowDown' || e.key === 'ArrowUp') { this.close(); this.step(0, 1); return true; }
    return false;
  }

  // ---------- the inbox ----------
  get rims() { return [0, BAR]; } // what the bar covers of it, above and below
  sheet() {
    const q = inbox.queue(), box = h('main.sheet'); this.eye?.disconnect(); this.root.insertBefore(box, this.bar); this.page = []; this.sort.dataset.on = '';
    if (!q.length) { if (inbox.ready) box.append(this.empty('Inbox empty', 'All thumbnails', () => this.home())); return; }
    if (this.phone) {
      const x = this.get(q[0]); this.page = q.slice(0, 1); inbox.see(this.page);
      return box.append(this.single(q[0]), h('div.what', {}, h('h2', {}, x.t), h('p', {}, x.c)), h('div.next', {}, q.slice(1, 16).map((id) => h('div.t', { 'data-id': id }, picture(this.get(id), 320), h('button.open', { 'aria-label': this.get(id).t })))));
    }
    this.page = q.filter((id) => this.yes.has(id)); const waiting = new Map(); // half a second in front of him, and he has seen it
    this.eye = new IntersectionObserver((all) => { for (const { target, isIntersecting } of all) { const id = target.dataset.id; clearTimeout(waiting.get(id)); if (isIntersecting) waiting.set(id, setTimeout(() => target.isConnected && this.saw(id), 500)); } }, { root: box, threshold: 0.6, rootMargin: `-${this.rims[0]}px 0px -${this.rims[1]}px` });
    this.arrived(); for (const t of box.children) { const r = t.getBoundingClientRect(); if (r.top + r.height * 0.6 > innerHeight - this.rims[1]) break; this.saw(t.dataset.id); } this.marks();
  }
  /** What is in the inbox and not yet on the page goes behind. */
  arrived() {
    const box = this.$('.sheet'), here = new Set([...box.children].map((t) => t.dataset.id)); if (this.phone) return this.count();
    for (const id of inbox.queue()) if (!here.has(id)) { const t = this.choice(id, 420, here.size); here.add(id); box.append(t); this.eye.observe(t); } this.count();
  }
}
