// A wall as long as the board that only holds what is near. It is made of blocks of a few rows whose height is known before
// they are filled (web/app.css), so the scroll bar tells the truth and Back goes to the exact place at once.
import { h } from './parts.js';
import { start, stop } from './pictures.js';

const ROWS = 3, NEAR = 1.25, FAR = 4; // screens each way: filled, emptied

export class Grid {
  /** tile(id, { later, high }) gives the element of one. */
  constructor(tile) {
    this.tile = tile; this.el = h('div.grid'); this.blocks = [];
    this.near = new IntersectionObserver((all) => { for (const e of all) if (e.isIntersecting) this.fill(e.target); }, { rootMargin: `${NEAR * 100}% 0px` });
    this.far = new IntersectionObserver((all) => { for (const e of all) if (!e.isIntersecting) this.clear(e.target); }, { rootMargin: `${FAR * 100}% 0px` });
    let y = scrollY, t = 0; this.fast = false;
    addEventListener('scroll', () => {
      const now = performance.now(), speed = Math.abs(scrollY - y) / Math.max(1, now - t); y = scrollY; t = now;
      this.fast = speed > 6; clearTimeout(this.calm); this.calm = setTimeout(() => { this.fast = false; start(this.el); this.still?.(); }, 110);
    }, { passive: true });
  }
  /** `lead`: what comes before the first one and the cells it takes. */
  show(ids, columns, lead = [], cells = 0, y) {
    this.near.disconnect(); this.far.disconnect(); for (const b of this.blocks) if (b.on) stop(b);
    const same = lead.length && lead === this.lead ? this.blocks[0] : null; // the one he picked is already in its place: only what is around it changes
    const size = columns * ROWS, first = Math.max(0, size - cells); this.ids = ids; this.columns = columns; this.lead = lead; this.cells = cells;
    this.blocks = []; let at = 0;
    while (at < ids.length || (lead.length && !this.blocks.length)) {
      const n = this.blocks.length ? size : first, block = h('div.block', { style: `--rows:${Math.max(lead.length && !this.blocks.length ? ROWS : 1, Math.ceil(((this.blocks.length ? 0 : cells) + Math.min(n, ids.length - at)) / columns))}` });
      block.from = at; block.to = Math.min(ids.length, at + n); block.lead = this.blocks.length ? [] : lead; at += n; this.blocks.push(block);
    }
    if (same) { const now = this.blocks[0]; Object.assign(same, { from: now.from, to: now.to, on: false }); same.style.cssText = now.style.cssText; while (same.children.length > lead.length) same.lastChild.remove(); this.blocks[0] = same; }
    for (const b of [...this.el.children]) if (b !== same) b.remove(); this.el.append(...this.blocks.slice(same ? 1 : 0));
    if (y !== undefined) scrollTo(0, y); this.now(true);
    for (const b of this.blocks) { this.near.observe(b); this.far.observe(b); }
  }
  /** Fills what is on the screen without waiting for the next frame. */
  now(high) {
    const top = this.el.getBoundingClientRect().top; if (!this.blocks.length) return;
    const step = this.blocks[1] ? this.blocks[1].offsetTop - this.blocks[0].offsetTop : 1, from = Math.max(0, Math.floor(-top / step)), to = Math.floor((innerHeight - top) / step);
    for (let i = from; i <= to && i < this.blocks.length; i++) this.fill(this.blocks[i], high);
  }
  fill(block, high) {
    if (block.on) return; block.on = true;
    block.append(...block.lead.filter((e) => e.parentNode !== block), ...this.ids.slice(block.from, block.to).map((id) => this.tile(id, { high, later: this.fast })));
  }
  clear(block) { if (!block.on || block.contains(document.activeElement)) return; block.on = false; stop(block); block.replaceChildren(); }
  /** Where one is on the page, there or not. */
  place(id) {
    const n = this.ids.indexOf(id), block = this.blocks.find((b) => n >= b.from && n < b.to); if (n < 0 || !block) return null;
    const row = Math.floor((n - block.from + (block === this.blocks[0] ? this.cells : 0)) / this.columns), rows = +block.style.getPropertyValue('--rows');
    return { block, y: this.el.offsetTop + block.offsetTop + (block.offsetHeight / rows) * row, height: block.offsetHeight / rows };
  }
  /** The first one he sees, to leave it in its place when the list changes over it. */
  get anchor() { const tile = [...this.el.querySelectorAll('.t[data-id]')].find((t) => t.getBoundingClientRect().bottom > 0); return tile && { id: tile.dataset.id, off: tile.getBoundingClientRect().top }; }
}
