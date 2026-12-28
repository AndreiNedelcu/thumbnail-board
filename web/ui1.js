// 1 · The stage. The one he picks stands in the middle of its own page, lit by its colour, and the one before and the one after
// look in from the sides; under it, one capsule with what it is and what he can do with it, and then the similar ones, as large as
// on the wall. On top, a row of things to look for, each with its picture.
import { Top, still } from './top.js';
import * as board from './board.js';
import { h, btn } from './parts.js';
import { picture } from './pictures.js';

export class Wall extends Top {
  get ui() { return '1'; }
  get alone() { return true; } // the one he picks takes the page
  arrange() {
    this.bar = h('div.dock', {}, h('div.main', {}, this.nook = h('div.left', {}, this.title1), this.away, this.seek, this.menu, this.filters.el)); this.strip = h('div.strip.scroll'); return [this.bar, this.strip];
  }
  draw(y) {
    if (!this.picked) { super.draw(y); if (y !== undefined && this.s.view !== 'inbox') { scrollTo(0, y); this.grid.now(); } return; }
    this.view = 'board'; this.turn++; this.root.style.setProperty('--n', this.columns); this.cell = innerWidth / this.columns; this.$('.sheet')?.remove(); this.wall.hidden = true; this.paintBar(); this.settleTop(); if (y !== undefined) scrollTo(0, y);
  }
  hang(piece) {
    const now = this.$('.pick'); if (now && now !== piece?.box) now.remove(); if (piece && now !== piece.box) this.wall.after(piece.box);
    if (piece) this.root.style.setProperty('--k', `#${this.get(piece.id).k || '1a1a1c'}`); else this.piece = null;
  }
  arrive() { scrollTo(0, this.aim = 0); }
  compose({ id, shot, about, near }) {
    const side = (way) => { const box = h(`div.wing${way < 0 ? '.l' : '.r'}`), fill = () => { const o = this.beside(way); if (o) box.replaceChildren(h('div.t', { 'data-pic': o, draggable: !this.phone && 'true', style: `background:#${this.get(o).k || '1a1a1c'}` }, picture(this.get(o), 640), h('button.open', { 'aria-label': way < 0 ? 'Previous' : 'Next', onclick: () => this.slide(way) })), btn(way < 0 ? 'left' : 'right', way < 0 ? 'Previous' : 'Next', () => this.slide(way), '.turn')); }; queueMicrotask(fill); if (!this.ring.length) (this.s.trail.at(-2) ? board.similar(this.s.trail.at(-2)) : board.complete()).then(fill, () => {}); return box; };
    return [h('div.stage', {}, side(-1), shot, side(1)), about, near];
  }
  about(id, known) {
    const x = this.get(id); return [h('div.capsule.glass', {}, this.who(x), this.rater(id, '.big'), h('div.do', {}, this.youtube(id), this.keepIt(id), this.copier(id), this.details(known), this.bin(id))), this.variants(id, (v) => this.swap(v)), this.wide && known && h('div.more1.glass', {}, h('div.marks', {}, this.tags(id, known), this.palette(id, known)), this.record1(known))];
  }
  /** The next one comes in from its side. */
  passed(way) { if (!still.matches) this.$('.stage').animate([{ transform: `translateX(${way * 34}%)` }, { transform: 'none' }], { duration: 280, easing: 'cubic-bezier(.2,.8,.2,1)' }); }
  paintBar() { super.paintBar(); for (const b of this.strip.children) b.setAttribute('aria-pressed', b.dataset.w.toLowerCase() === this.s.q.trim().toLowerCase()); }
  get inSight() { return true; } // the words: they come with the first thumbnails, and at once from the last visit
  get words() { return this.words1; }
  set words(all) {
    this.words1 = all; this.strip.replaceChildren(...(all || []).map((x) => h('button.idea', { 'data-w': x.w, onclick: () => (this.s.q === x.w ? this.home() : this.find(x.w)) }, picture({ ...x, t: '' }, 320), x.w))); this.paintBar();
  }
  build() { super.build(); setTimeout(() => board.offers('', null).catch(() => {}), 2500); } // the panels of the filters open full
  offer() { this.more.replaceChildren(...[this.recents(3), h('div.sws', {}, this.swatches())].filter(Boolean)); }
}
