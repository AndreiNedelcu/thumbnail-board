// 2 · The bar is there from the start, with a row of things to look for under it. The one he picks opens over the board, which stays where it was.
import { Top } from './top.js';
import * as board from './board.js';
import { h, btn } from './parts.js';
import { picture } from './pictures.js';

export class Wall extends Top {
  get ui() { return '2'; }
  arrange() {
    this.bar = h('div.dock', {}, h('div.left', {}, this.title1, this.up), this.seek, this.menu); this.strip = h('div.strip.scroll');
    this.over = h('div.over.scroll', { hidden: true, role: 'dialog', 'aria-modal': 'true', onclick: (e) => { if (e.target === this.over) this.leave(); } }); this.shutter = btn('x', 'Close', () => this.leave(), '.shut');
    return [this.bar, this.strip, this.over, this.shutter];
  }
  hang(piece) {
    this.wall.inert = this.bar.inert = this.strip.inert = !!piece; this.over.hidden = !piece; if (!piece) { this.over.replaceChildren(); this.piece = null; return; }
    if (this.over.firstChild !== piece.box) { this.over.replaceChildren(piece.box); this.over.scrollTop = 0; }
  }
  arrive() { this.steps.mark(); }
  paintBar() { super.paintBar(); for (const b of this.strip.children) b.setAttribute('aria-pressed', b.dataset.w.toLowerCase() === this.s.q.trim().toLowerCase()); }
  get words() { return this.words1; }
  set words(all) { // they come after the wall: their room is kept
    this.words1 = all; this.strip.replaceChildren(...(all || []).map((x) => h('button.idea', { 'data-w': x.w, onclick: () => (this.s.q === x.w ? this.home() : this.find(x.w)) }, picture({ ...x, t: '' }, 320), x.w))); this.paintBar();
  }
  offer() { this.more.replaceChildren(...[this.recents(3), h('div.sws', {}, this.swatches())].filter(Boolean)); }
}
