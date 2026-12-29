// The page: on top the search, and a row of things to look for, each with its picture; then the wall. The one he picks opens over the
// wall, that stays behind where it was: alone, large and in the middle; under it, one capsule with what it is and what he can do with
// it, and then the similar ones, as large as on the wall. A click beside it closes it.
import { Top, still } from './top.js';
import * as board from './board.js';
import { h, btn } from './parts.js';
import { picture } from './pictures.js';

export class Wall extends Top {
  arrange() {
    this.bar = h('div.dock', {}, h('div.main', {}, this.nook = h('div.left', {}, this.title1), this.away, this.seek, this.menu, this.filters.el)); this.strip = h('div.strip.scroll'); this.pane = h('div.pane', { hidden: true });
    const beside = (e) => e.target.matches(this.phone ? '.pane,.pick,.stage,.about,.capsule' : '.pane,.pick,.stage,.about'); let out = false; // what he presses to put away the search or a filter closes only that
    this.pane.addEventListener('pointerdown', (e) => { out = beside(e) && !this.asking && !this.filters.name; }); this.pane.addEventListener('click', (e) => { if (out && beside(e)) this.leave(); });
    this.pane.addEventListener('scroll', () => { this.scrolled(); this.steps.moved(); }, { passive: true }); this.steps.where = () => (this.picked ? this.pane.scrollTop : null);
    this.bar.addEventListener('wheel', (e) => { if (this.picked && !e.target.closest('.scroll,.fpanel,.drop')) { this.pane.scrollTop += e.deltaY; e.preventDefault(); } }, { passive: false }); // the wall behind does not move
    new ResizeObserver(() => this.root.style.setProperty('--dock', `${this.bar.offsetHeight}px`)).observe(this.bar); return [this.bar, this.strip, this.pane];
  }
  get spot() { return this.picked ? this.pane.scrollTop : scrollY; }
  draw(y) { const open = this.picked; super.draw(open ? undefined : y); if (open && y !== undefined) this.pane.scrollTop = y; }
  renew() { const y = this.pane.scrollTop; super.renew(); this.pane.scrollTop = y; }
  hang(piece) {
    this.wall.inert = this.strip.inert = !!piece; if (piece && this.pane.hidden) this.root.style.setProperty('--rise', `${-this.bar.getBoundingClientRect().top}px`); this.pane.hidden = !piece;
    if (!piece) { this.pane.replaceChildren(); this.piece = null; } else if (this.pane.firstChild !== piece.box) this.pane.replaceChildren(piece.box);
  }
  arrive() { this.pane.scrollTop = 0; this.steps.mark(); }
  compose({ id, shot, about, near }) {
    const turn = (way, name, label) => btn(name, label, () => this.slide(way), way < 0 ? '.turn.l' : '.turn.r'), l = turn(-1, 'left', 'Previous'), r = turn(1, 'right', 'Next');
    const beside = () => { for (const [b, way] of [[l, -1], [r, 1]]) { const o = this.beside(way); b.hidden = !o; if (o) picture(this.get(o), 640); } }; // the picture of each is here before he asks for it
    queueMicrotask(beside); if (!this.ring.length) (this.s.trail.at(-2) ? board.similar(this.s.trail.at(-2)) : board.complete()).then(beside, () => {});
    return [h('div.stage', {}, l, shot, r), about, near];
  }
  about(id, known) {
    const x = this.get(id); return [h('div.capsule.glass', {}, this.who(x), this.rater(id, '.big'), h('div.do', {}, this.youtube(id), this.keepIt(id), this.copier(id), this.details(known), this.bin(id))), this.variants(id, (v) => this.swap(v)), this.wide && known && h('div.more1.glass', {}, h('div.marks', {}, this.tags(id, known), this.palette(id, known)), this.record1(known))];
  }
  /** The next one comes in from its side. */
  passed(way) { if (!still.matches) this.$('.shot').animate([{ transform: `translateX(${way * 34}%)` }, { transform: 'none' }], { duration: 280, easing: 'cubic-bezier(.2,.8,.2,1)' }); }
  paintBar() { super.paintBar(); for (const b of this.strip.children) b.setAttribute('aria-pressed', b.dataset.w.toLowerCase() === this.s.q.trim().toLowerCase()); }
  get inSight() { return true; } // the words: they come with the first thumbnails, and at once from the last visit
  get words() { return this.words1; }
  set words(all) {
    this.words1 = all; this.strip.replaceChildren(...(all || []).map((x) => h('button.idea', { 'data-w': x.w, onclick: () => (this.s.q === x.w ? this.home() : this.find(x.w)) }, picture({ ...x, t: '' }, 320), x.w))); this.paintBar();
  }
  build() { super.build(); setTimeout(() => board.offers('', null).catch(() => {}), 2500); } // the panels of the filters open full
  offer() { this.more.replaceChildren(...[this.recents(3), h('div.sws', {}, this.swatches())].filter(Boolean)); }
}
