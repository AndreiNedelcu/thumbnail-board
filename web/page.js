// The page: on top the search, and a row of things to look for, each with its picture; then the wall. The one he picks opens over the
// wall, that stays behind where it was: alone, large and in the middle; under it, one capsule with what it is and what he can do with
// it, and then the similar ones, as large as on the wall. A click beside it closes it.
import { Top, still } from './top.js';
import * as board from './board.js';
import { h, btn, ico, icon } from './parts.js';
import { picture } from './pictures.js';
import { token } from './api.js';
import { START } from './steps.js';
import { Inspire, idea, answer } from './inspire.js';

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
  draw(y) {
    if (this.s.view === 'inspire') {
      this.view = 'inspire'; this.turn++; this.root.style.setProperty('--n', this.columns); this.cell = innerWidth / this.columns; this.$('.sheet')?.remove(); this.$('.none')?.remove(); this.wall.hidden = true; this.hang(null); this.paintBar(); this.muse.show(y); if (y !== undefined) scrollTo(0, y); this.scrolled(); return;
    }
    const open = this.picked, rows = open && this.s.ask && !this.muse.el.hidden; if (!rows) this.muse.hide(); // opened from the ideas, they are what stays behind
    super.draw(open ? undefined : y); if (rows) this.wall.hidden = true; if (open && y !== undefined) this.pane.scrollTop = y;
  }
  loading() { if (this.s.view === 'inspire') this.draw(); else { this.muse.hide(); super.loading(); } }
  renew() { if (this.s.view === 'inspire') { this.draw(); return; } const y = this.pane.scrollTop; super.renew(); this.pane.scrollTop = y; }
  hang(piece) {
    this.wall.inert = this.strip.inert = this.muse.el.inert = !!piece; if (piece && this.pane.hidden) this.root.style.setProperty('--rise', `${-this.bar.getBoundingClientRect().top}px`); this.pane.hidden = !piece;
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
  paintBar() { super.paintBar(); this.root.classList.toggle('inside', this.within); const name = this.within && !this.picked ? 'left' : 'x'; if (this.away.dataset.i !== name) { this.away.dataset.i = name; this.away.innerHTML = icon(name); this.away.ariaLabel = this.away.title = name === 'x' ? 'Close' : 'Back'; } this.spark.classList.toggle('on', this.within); this.spark.setAttribute('aria-pressed', this.within); this.muse.crown(); for (const b of this.strip.children) b.setAttribute('aria-pressed', b.dataset.w.toLowerCase() === this.s.q.trim().toLowerCase()); }
  get inSight() { return true; } // the words: they come with the first thumbnails, and at once from the last visit
  get words() { return this.words1; }
  set words(all) {
    this.words1 = all; this.strip.replaceChildren(...(all || []).map((x) => h('button.idea', { 'data-w': x.w, onclick: () => (this.s.q === x.w ? this.home() : this.find(x.w)) }, picture({ ...x, t: '' }, 320), x.w))); this.paintBar();
  }
  build() {
    this.muse = new Inspire(this); super.build(); this.wall.before(this.muse.head); this.wall.after(this.muse.el);
    this.menu.lastChild.before(this.spark = h('button.item', { 'aria-label': 'Ideas', title: 'Ideas', onclick: () => this.openIdeas() }, ico('bulb'), h('span.word', {}, 'Ideas'))); setTimeout(() => board.offers('', null).catch(() => {}), 2500); // the panels of the filters open full
  }
  offer() { this.more.replaceChildren(...[this.recents(3), h('div.sws', {}, this.swatches())].filter(Boolean)); }

  // ---------- inspiration for a video (web/inspire.js): its own screen, and an idea of it on the wall ----------
  async openIdeas() { if (!token() && !(await this.signIn())) return; if (this.asking) this.close(true); this.go({ ...START, view: 'inspire' }); }
  asked1(id) { if (this.s.view === 'inspire' && !this.s.ask) this.go({ ask: id }); else this.go({ ...START, view: 'inspire', ask: id }); }
  get within() { return this.s.view === 'inspire' || !!this.s.ask; }
  get dirty() { return super.dirty || !!this.s.ask; }
  get title() { return this.within && !this.picked ? 'Ideas · Thumbnail Board' : super.title; }
  go(next, same) { if (['q', 'f', 'saved', 'seed'].some((k) => next[k]) || next.f === null) next = { ask: null, idea: null, ...next }; super.go(next, same); }
  asks(q) { return { ...super.asks(q), ask: null, idea: null }; }
  land() { if (this.s.view === 'inspire') scrollTo(0, this.aim = 0); else super.land(); }
  back() { if (this.steps.first && this.s.ask && !this.picked) this.go(this.s.idea === null ? { ask: null } : { idea: null, view: 'inspire' }, true); else super.back(); }
  /** The wall of an idea is only its thumbnails, and so is what he goes through with the arrows. */
  list() {
    const { ask, idea: n } = this.s; if (!ask || n === null) return super.list(); const here = (a) => (a?.ids || []).filter((id) => board.get1(id)), a = idea(ask, n);
    if (!board.whole) return board.complete().then(() => this.list()); return a ? here(a) : answer(ask).then((all) => { this.muse.crown(); return here(all.ideas[n]); }, (error) => { if (error.status === 404) return []; throw error; });
  }
  open(id) { if (this.s.view !== 'inspire') { super.open(id); return; } this.go({ trail: [id], view: 'board', idea: this.from1, deep: 1 }); }
  pick(id, el) { this.from1 = +(el?.closest?.('[data-idea]')?.dataset.idea ?? 0); super.pick(id, el); }
  key(e) {
    const on = document.activeElement, way = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] }[e.key];
    if (on?.matches?.('textarea')) { if (e.key === 'Escape') on.blur(); else if (e.key === 'Enter' && (e.metaKey || e.ctrlKey)) this.muse.send.click(); else return false; return true; }
    if (way && this.s.view === 'inspire' && !on?.matches?.('input') && !this.$('.solo') && !e.metaKey && !e.ctrlKey && !e.altKey) { if (!this.s.ask) return false; this.muse.step(...way); return true; }
    return super.key(e);
  }
}
