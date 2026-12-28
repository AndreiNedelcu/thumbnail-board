// 2 · The light table. On top, a map of the colours his own thumbnails have: dragging over it picks a tone and the wall follows.
// The one he picks goes under the loupe: everything about it in one screen, and the similar ones in a film strip.
import { Top } from './top.js';
import * as board from './board.js';
import { drag } from './filters.js';
import { h, btn, toTone } from './parts.js';

const DEEP = 5, GREY = 0.14; // colours in each column of the map; under this much colour, a grey
export class Wall extends Top {
  get ui() { return '2'; }
  arrange() {
    this.map = h('canvas', { tabindex: '0', role: 'img', 'aria-label': 'Colours' }); this.spot = h('i.spot', { hidden: true }); this.chart = h('div.chart', { onpointerenter: () => board.colours().catch(() => {}) }, this.map, this.spot);
    drag(this.map, (x, y) => { if (!this.cells) return; const n = Math.min(this.cells.length - 1, Math.floor(x * this.cells.length)), c = this.cells[n][Math.min(DEEP - 1, Math.floor(y * DEEP))]; if (c === this.on1) return; if (!this.dragging) this.filters.fresh = true; this.on1 = c; this.tint(c, 'live'); }, () => { this.on1 = null; if (this.dragging) this.tint(this.tone, 'end'); });
    this.bar = h('div.dock', {}, h('div.main', {}, this.nook = h('div.left', {}, this.title1, this.up), this.seek, this.menu), this.filters.el); this.loupe = h('div.loupe', { hidden: true, role: 'dialog', 'aria-modal': 'true', onclick: (e) => { if (e.target.matches('.loupe,.pick,.stage')) this.leave(); } }); this.shutter = btn('x', 'Close', () => this.leave(), '.shut');
    return [this.bar, this.chart, this.loupe, this.shutter];
  }
  // ---------- the map: hue goes across, light goes down, and the greys at the end ----------
  colours() {
    if (this.mapped === board.edition && this.wide1 === this.chart.clientWidth) return; const W = this.chart.clientWidth, H = this.chart.clientHeight; if (!W || !H || !board.whole) return; this.mapped = board.edition; this.wide1 = W;
    const all = board.all().filter((x) => x.k).map((x) => [x.k, ...toTone(x.k)]), much = ([, , s, v]) => s * v, tones = all.filter((c) => much(c) >= GREY).sort((a, b) => a[1] - b[1]), greys = all.filter((c) => much(c) < GREY).sort((a, b) => b[3] - a[3]), n = Math.max(24, Math.round(W / 14)), a = Math.round(n * 0.84);
    const cut = (l, columns) => Array.from({ length: columns }, (_, i) => { const from = Math.floor(i * l.length / columns), part = l.slice(from, Math.max(from + 1, Math.floor((i + 1) * l.length / columns))).sort((p, q) => q[3] - p[3]); return Array.from({ length: DEEP }, (_, k) => part[Math.floor(k * part.length / DEEP)][0]); });
    if (tones.length < DEEP || greys.length < DEEP) return; this.cells = [...cut(tones, a), ...cut(greys, n - a)]; const c = this.map, d = devicePixelRatio, pen = c.getContext('2d'); c.width = W * d; c.height = H * d;
    this.cells.forEach((column, i) => column.forEach((k, j) => { const x = Math.round(i * c.width / n), y = Math.round(j * c.height / DEEP); pen.fillStyle = `#${k}`; pen.fillRect(x, y, Math.round((i + 1) * c.width / n) - x - d, Math.round((j + 1) * c.height / DEEP) - y - d); })); this.mark1();
  }
  mark1() {
    const c = this.s.f?.colour; let at = null; if (c && this.cells) this.cells.some((column, i) => { const j = column.indexOf(c); if (j >= 0) at = [i, j]; return j >= 0; });
    this.spot.hidden = !at; if (at) Object.assign(this.spot.style, { left: `${(at[0] + 0.5) / this.cells.length * 100}%`, top: `${(at[1] + 0.5) / DEEP * 100}%`, background: `#${c}` });
  }
  paintBar() { super.paintBar(); this.colours(); this.mark1(); }
  resized() { super.resized(); this.colours(); }
  // ---------- the loupe ----------
  hang(piece) {
    this.wall.inert = this.bar.inert = this.chart.inert = !!piece; this.loupe.hidden = !piece; if (!piece) { this.loupe.replaceChildren(); this.piece = null; return; }
    if (this.loupe.firstChild !== piece.box) this.loupe.replaceChildren(piece.box);
  }
  arrive() { this.steps.mark(); }
  compose({ shot, about, near }) {
    near.addEventListener('wheel', (e) => { if (Math.abs(e.deltaY) > Math.abs(e.deltaX)) { near.scrollLeft += e.deltaY; e.preventDefault(); } }, { passive: false });
    return [h('div.stage', {}, btn('left', 'Previous', () => this.slide(-1), '.turn.l'), shot, btn('right', 'Next', () => this.slide(1), '.turn.r')), about, h('h2.like', {}, 'Similar'), near];
  }
  about(id, known) {
    const x = this.get(id); return [h('div.capsule.glass', {}, this.who(x), this.rater(id, '.big'), h('div.do', {}, this.youtube(id), this.keepIt(id), this.copier(id), this.details(known), this.bin(id))), this.variants(id, (v) => this.swap(v)), this.wide && known && h('div.slip.glass.scroll', {}, this.palette(id, known), this.tags(id, known), this.record1(known))];
  }
}
