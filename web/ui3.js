// 3 · The headline. The search is the title of the page, filters and all, and gets smaller until it is the bar. The one he picks
// opens where it is: the wall parts at its row, with what it says of it beside its name.
import { Top, still } from './top.js';
import * as board from './board.js';
import { h, btn } from './parts.js';

export class Wall extends Top {
  get ui() { return '3'; }
  arrange() {
    this.bar = h('div.dock', {}, h('div.main', {}, this.up, this.seek), this.filters.el); this.panel = h('div.panel'); this.shade = h('div.shade', {}, this.swatches()); return [this.bar, this.menu, this.shade];
  }
  get dock() { return Math.max(0, this.wall.offsetTop - this.bar.offsetHeight + 112); }
  get fold() { return 112; }
  get asked() { const n = this.s.saved ? board.all().filter((x) => x.s).length : this.total; return this.s.f ? '' : this.phone ? (this.s.saved ? 'Search saved' : `Search ${n}`) : `Search ${n ? `${n} ` : ''}${this.s.saved ? 'saved' : 'thumbnails'}`; }
  offer() { this.more.replaceChildren(...[this.recents(3), h('div.ideas', {}, this.ideas(8))].filter(Boolean)); }
  hang(piece) {
    if (!piece) { this.piece = null; this.grid.part(null, null); return; }
    if (this.panel.firstChild !== piece.box) this.panel.replaceChildren(piece.box); this.grid.part(this.s.trail.find((id) => board.get1(id)), this.panel);
  }
  arrive() { scrollTo(0, this.aim = scrollY + this.panel.getBoundingClientRect().top - (this.bar.offsetHeight - 112)); this.grid.now(); this.steps.mark(); }
  compose({ shot, about, near }) { return [h('div.stage', {}, btn('left', 'Previous', () => this.slide(-1), '.turn.l'), shot, btn('right', 'Next', () => this.slide(1), '.turn.r')), btn('x', 'Close', () => this.leave(), '.shut'), about, near]; }
  about(id, known) {
    const x = this.get(id); return [h('div.lead1', {}, this.who(x), this.rater(id, '.big'), h('div.do', {}, this.youtube(id), this.keepIt(id), this.copier(id), this.details(known), this.bin(id)), this.variants(id, (v) => this.swap(v))), h('div.label1', {}, known?.record && h('p.idea1', {}, known.record.read.en), known && this.tags(id, known), this.palette(id, known)), this.wide && this.record1(known)];
  }
  neighbours(box, ids) {
    const n = this.columns * 3; super.neighbours(box, this.every === this.piece?.id && this.every ? ids : ids.slice(0, n));
    if (ids.length > n && box.children.length <= n) box.append(h('button.b.rest', { onclick: () => { this.every = this.picked; super.neighbours(box, ids); } }, 'More'));
  }
  // The wall parts at the row and closes again: what was on the screen goes from where it was to where it is.
  go(next, same) { this.parting(() => super.go(next, same)); }
  show(y) { this.parting(() => super.show(y)); }
  parting(change) {
    const was = this.shown, had = new Map(); if (this.grid && !still.matches) for (const t of this.grid.el.querySelectorAll('.block>.t[data-id]')) { const r = t.getBoundingClientRect(); if (r.bottom > 0 && r.top < innerHeight) had.set(t.dataset.id, r.top); }
    change(); if (!had.size || !was === !this.shown) return;
    for (const b of this.grid.blocks) {
      if (!b.on) continue; const t = [...b.children].find((e) => had.has(e.dataset.id)); if (!t) continue;
      const d = had.get(t.dataset.id) - t.getBoundingClientRect().top; if (Math.abs(d) > 1) b.animate([{ transform: `translateY(${d}px)` }, { transform: 'none' }], { duration: 260, easing: 'cubic-bezier(.2,.8,.2,1)' });
    }
    if (this.shown) this.panel.animate([{ opacity: 0 }, { opacity: 1 }], { duration: 160 });
  }
}
