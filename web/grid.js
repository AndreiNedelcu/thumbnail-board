// A wall as long as the board that only holds what is near. It is made of blocks of a few rows whose height is known before
// they are filled (web/app.css), so the scroll bar tells the truth and Back goes to the exact place at once.
import { h } from './parts.js';
import { begin, stop } from './pictures.js';

const ROWS = 3, NEAR = 1.25, FAR = 4; // screens each way: filled, emptied
const MOST = matchMedia('(max-width:760px)').matches ? 6 : 24; // pictures out of sight asked for at the same time

export class Grid {
  /** tile(id) gives the element of one, with its picture still to be asked for. */
  constructor(tile) {
    this.tile = tile; this.el = h('div.grid'); this.blocks = [];
    this.near = new IntersectionObserver((all) => { for (const { target: b, isIntersecting: on } of all) if (!on) { if (b.on) stop(b); } else if (!b.on) this.fill(b); this.soon(); }, { rootMargin: `${NEAR * 100}% 0px` });
    this.far = new IntersectionObserver((all) => { for (const e of all) if (!e.isIntersecting) this.clear(e.target); }, { rootMargin: `${FAR * 100}% 0px` });
    let y = scrollY, t = 0; this.fast = false;
    addEventListener('scroll', () => {
      const now = performance.now(), speed = Math.abs(scrollY - y) / Math.max(1, now - t); y = scrollY; t = now;
      this.fast = speed > 6; this.soon(); clearTimeout(this.calm); this.calm = setTimeout(() => { this.fast = false; this.settle(); this.still?.(); }, 110);
    }, { passive: true });
    for (const kind of ['load', 'error']) this.el.addEventListener(kind, () => this.soon(), true);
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
    if (y !== undefined) scrollTo(0, y); this.now();
    for (const b of this.blocks) { this.near.observe(b); this.far.observe(b); }
  }
  /** Fills what is on the screen without waiting for the next frame. */
  now() {
    const top = this.el.getBoundingClientRect().top; if (!this.blocks.length) return;
    const step = this.blocks[1] ? this.blocks[1].offsetTop - this.blocks[0].offsetTop : 1, from = Math.max(0, Math.floor(-top / step) - 1), to = Math.floor((innerHeight - top) / step) + 1;
    for (let i = from; i <= to && i < this.blocks.length; i++) this.fill(this.blocks[i]);
    this.flow();
  }
  fill(block) {
    if (block.on) return; block.on = true;
    block.append(...block.lead.filter((e) => e.parentNode !== block), ...this.ids.slice(block.from, block.to).map((id) => this.tile(id)));
  }
  clear(block) { if (!block.on || block.contains(document.activeElement)) return; block.on = false; stop(block); block.replaceChildren(); }
  soon() { this.frame ||= requestAnimationFrame(() => { this.frame = 0; this.flow(); }); }
  /** Asks for the pictures: those he sees, and once they are here, a few at a time, the nearest of the rest. Going fast, none. */
  flow() {
    if (this.fast) return; const next = [], heavy = []; let seen = 0, out = 0, light = 0;
    for (const img of this.el.querySelectorAll('.t[data-id]>img')) {
      const late = img.dataset.src; if (!late && img.complete) continue;
      const r = img.getBoundingClientRect(), off = r.top > innerHeight ? r.top - innerHeight : r.bottom < 0 ? -2 * r.bottom : 0;
      if (off) { if (late) next.push([off, img]); else out++; } else { seen++; if (late?.endsWith('.jpg')) heavy.push(img); else { light++; if (late) begin(img, true); } }
    }
    if (!light) for (const img of heavy) begin(img, true); // kept a moment ago, still without its light copy: it does not hold up the others
    if (!seen) for (const [, img] of next.sort((a, b) => a[0] - b[0]).slice(0, Math.max(0, MOST - out))) begin(img);
  }
  /** He has stopped: what is on its way but not on the screen makes way for what is. */
  settle() { for (const b of this.blocks) if (b.on) { const r = b.getBoundingClientRect(); if (r.bottom < 0 || r.top > innerHeight) stop(b); } this.flow(); }
  /** Where one is on the page, there or not. */
  place(id) {
    const n = this.ids.indexOf(id), block = this.blocks.find((b) => n >= b.from && n < b.to); if (n < 0 || !block) return null;
    const row = Math.floor((n - block.from + (block === this.blocks[0] ? this.cells : 0)) / this.columns), rows = +block.style.getPropertyValue('--rows');
    return { block, y: this.el.offsetTop + block.offsetTop + (block.offsetHeight / rows) * row, height: block.offsetHeight / rows };
  }
  /** The first one he sees, to leave it in its place when the list changes over it. */
  get anchor() { const tile = [...this.el.querySelectorAll('.t[data-id]')].find((t) => t.getBoundingClientRect().bottom > 0); return tile && { id: tile.dataset.id, off: tile.getBoundingClientRect().top }; }
}
