// 1 · A cover: the name and a large search in the middle. As he goes down, the search becomes the bar. The one he picks has a page of its own.
import { Top } from './top.js';
import { h } from './parts.js';

export class Wall extends Top {
  get ui() { return '1'; }
  get alone() { return true; } // the one he picks takes the page
  arrange() { this.bar = h('div.dock', {}, this.up, this.seek); return [h('header.hero', {}, this.title1), this.bar, this.away, this.menu]; }
  get fold() { return Math.max(1, this.bar.previousSibling.offsetHeight); }
  draw(y) {
    if (!this.picked) { super.draw(y); if (y !== undefined && this.s.view !== 'inbox') { scrollTo(0, y); this.grid.now(); } return; }
    this.view = 'board'; this.turn++; this.root.style.setProperty('--n', this.columns); this.cell = innerWidth / this.columns; this.$('.sheet')?.remove(); this.wall.hidden = true; this.paintBar(); this.settleTop(); if (y !== undefined) scrollTo(0, y);
  }
  hang(piece) { const now = this.$('.pick'); if (now && now !== piece?.box) now.remove(); if (piece && now !== piece.box) this.wall.after(piece.box); }
  arrive() { scrollTo(0, this.aim = 0); }
}
