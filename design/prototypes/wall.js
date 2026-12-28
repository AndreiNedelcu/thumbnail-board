// A. Wall: the whole window is thumbnails and one bar floats at the bottom. A click builds the wall again around the one
// he picks: it takes the corner, its record is one more tile, and the pictures of the way there stay in the search box.
customElements.define('tb-wall', class extends TB.App {
  static css = `
.wall{position:absolute;inset:0;padding:4px 4px 88px}.grid{--n:5;--r:6px;display:grid;grid-template-columns:repeat(var(--n),minmax(0,1fr));gap:4px}
.t.big{grid-column:span 2;grid-row:span 2;height:100%;z-index:1}.t.big img{transition:none}
.card{grid-row:span 2;display:flex;flex-direction:column;gap:12px;padding:16px;border-radius:6px;background:var(--area);overflow:hidden;animation:in var(--quick)}
.card h2{display:-webkit-box;-webkit-line-clamp:3;-webkit-box-orient:vertical;overflow:hidden;font-size:15px;font-weight:600;line-height:20px;letter-spacing:-.015em;text-wrap:pretty}.card .by{margin-top:4px}.card p{display:-webkit-box;-webkit-line-clamp:4;-webkit-box-orient:vertical;overflow:hidden;color:var(--text-2);text-wrap:pretty}.card .pal{margin-top:auto}.card .vars{gap:6px}
.bar{position:absolute;z-index:30;left:50%;bottom:16px;width:min(560px,100% - 32px);transform:translateX(-50%);border-radius:12px;padding:7px}
.row{display:flex;align-items:center;gap:4px;height:32px}.home{display:grid;place-items:center;width:40px;height:32px;border-radius:8px;flex:none}.home img{width:24px;height:24px}.home:hover{background:var(--glass-hover)}.bar.glass{background:var(--glass-dense)}
.bar .find{flex:1;height:32px;padding:0 8px;border-radius:8px;cursor:text}.bar .find>.i{color:var(--text-3)}.bar:has(input:focus) .find>.i{color:var(--text)}
.way{display:flex;gap:4px;flex:none}.way button{position:relative;width:43px;height:24px;border-radius:4px;opacity:.55;transition:opacity var(--quick)}.way button:hover,.way button:last-child{opacity:1}.way button:last-child{box-shadow:0 0 0 1.5px var(--accent)}.way img{width:100%;height:100%;object-fit:cover;border-radius:inherit}.way button::before{content:"";position:absolute;inset:-6px -2px}
.in{display:flex;align-items:center;gap:8px;height:32px;padding:0 8px;border-radius:8px;color:var(--text-2);font-weight:500}.in:hover{background:var(--glass-hover)}
.more{padding:8px 8px 16px;display:flex;flex-direction:column;gap:16px;animation:in var(--quick)}.more .sws{display:flex;justify-content:space-between}
.ideas{display:grid;grid-template-columns:repeat(4,1fr);gap:8px}.ideas button{border-radius:6px;text-align:left;font-weight:500;color:var(--text-2)}.ideas img{width:100%;aspect-ratio:16/9;object-fit:cover;border-radius:6px;margin-bottom:6px;box-shadow:0 0 0 0 #fff;transition:box-shadow var(--quick)}.ideas button:hover{color:var(--text)}.ideas button:hover img{box-shadow:0 0 0 2px #fff}
.sorting .title{flex:1;padding-left:4px;font-weight:600}.sorting .title span{color:var(--text-2);font-weight:400;margin-left:6px;font-variant-numeric:tabular-nums}.sorting .b{min-width:148px}
.batch{position:absolute;inset:0;padding:4px 4px 88px;display:grid;gap:4px;place-content:center;--r:6px}
.batch .t{transition:opacity var(--quick)}.batch.some .t:not(.yes){opacity:.35}.batch .t.yes .open::after{box-shadow:inset 0 0 0 3px var(--accent)}.batch .ok{position:absolute;z-index:2;top:12px;right:12px;display:none;place-items:center;width:24px;height:24px;border-radius:50%;background:var(--accent);color:var(--on-accent);pointer-events:none}.batch .yes .ok{display:grid}.batch .ok .i{stroke-width:2.5}
.one{position:absolute;inset:0;z-index:20;display:grid;grid-template-columns:minmax(0,1fr) 360px;background:var(--bg);animation:in var(--quick)}.one .view{position:relative;display:grid;place-items:center;padding:4px 4px 88px;overflow:hidden}.one .view img{width:100%;max-height:100%;aspect-ratio:16/9;object-fit:contain;border-radius:6px;background:none!important}
.one .side{padding:20px 20px 32px;background:var(--area);border-left:1px solid var(--line-2)}.one~.bar{left:calc(50% - 180px);width:min(560px,100% - 392px)}
@container app (max-width:1359px){.grid{--n:4}}@container app (min-width:1800px){.grid{--n:6}.t.big{grid-column:span 3;grid-row:span 3}.card{grid-row:span 3}.card h2{font-size:18px;line-height:24px}}@container app (min-width:2300px){.grid{--n:8}}
@container app (max-width:899px){.grid{--n:3}.one{grid-template-columns:minmax(0,1fr) 300px}.one~.bar{left:calc(50% - 150px);width:calc(100% - 332px)}}
@container app (max-width:760px){.grid{--n:2}.wall,.batch{padding-bottom:104px}.t.big{grid-row:auto;height:auto}.card{grid-column:span 2;grid-row:auto;gap:16px}.card h2{font-size:18px;line-height:24px}.card .pal{margin-top:0}
.bar{width:calc(100% - 24px);bottom:16px;padding:7px;border-radius:29px;background:rgba(42,43,48,.88)}.row,.bar .find,.home,.in{height:44px}.home{width:48px;border-radius:22px}.home img{width:32px;height:32px}.bar .find{padding:0 4px;border-radius:22px}.in,.row .ib,.row .b{border-radius:22px}.in{padding:0 12px}.way button{width:57px;height:32px;border-radius:6px}.way button:not(:last-child){display:none}
.more{padding:12px 8px 16px}.more .sws{flex-wrap:wrap;gap:12px 8px;display:grid;grid-template-columns:repeat(5,1fr);justify-items:center}.ideas{grid-template-columns:1fr 1fr}.ideas button:nth-child(n+7){display:none}.sorting .b{min-width:0}
.one,.one~.bar{grid-template-columns:none;left:50%;width:calc(100% - 24px)}.one{left:0;width:100%;display:block;overflow-y:auto}.one .view{padding:4px;touch-action:pan-y}.one .side{overflow:visible;padding:16px 16px 112px;background:none;border:0}}
`;
  yes = new Set();
  build() {
    this.wall = TB.h('main.wall.scroll'); this.bar = TB.h('.bar.glass'); this.app.append(this.wall, this.bar);
    this.app.style.setProperty('--toast', '88px');
  }
  where() { return this.wall.scrollTop; } goTo(y) { this.wall.scrollTop = y || 0; }
  resized() { if (this.s.view === 'inbox') this.draw(); }
  draw(back) {
    const { h } = TB, s = this.s, top = s.trail.at(-1), ids = s.view === 'inbox' ? [] : this.list();
    this.$('.batch')?.remove(); this.$('.one')?.remove(); this.wall.hidden = s.view === 'inbox';
    if (s.view === 'inbox') this.sorting();
    else {
      const open = (id, e) => { this.from = e.currentTarget.getBoundingClientRect(); this.pick(id); this.goTo(0); this.fly(this.$('.t.big')); };
      const grid = h('.grid'); if (top) grid.append(this.big(top), this.card(top)); grid.append(...ids.map((id) => this.tile(id, open)));
      this.wall.replaceChildren(grid); if (!ids.length && !top) this.wall.append(this.empty(s.saved ? 'Nothing saved' : `No “${s.q}”`, 'All thumbnails', () => this.home())); else if (!ids.length) grid.append();
    }
    if (s.one) this.showOne(s.one); if (!this.asking) this.fillBar();
  }
  big(id) { const t = TB.h('.t.big', { 'data-id': id, style: `background:#${TB.get(id).k}` }, TB.large(id), TB.h('button.open', { type: 'button', 'aria-label': TB.get(id).t, style: 'cursor:zoom-in', onclick: () => this.look(id) })); return t; }
  card(id) { return TB.h('section.card', {}, this.head(id), TB.get(id).r?.idea && TB.h('p', {}, TB.get(id).r.idea), this.variants(id, (v) => { this.s.trail = [...this.s.trail.slice(0, -1), v]; this.draw(); }), this.palette(id), this.acts(id)); }
  look(id) { this.go({ one: id }, !this.s.one); }
  slide(n) { const l = [this.s.trail.at(-1), ...this.list()].filter(Boolean), solo = this.$('.solo'), i = l.indexOf(this.s.one || this.now()) + n; if (!l[i]) return; if (solo) this.solo(l[i]); if (this.s.one) { this.s.one = l[i]; this.draw(); } }
  showOne(id) {
    const { h } = TB; let x0 = null; const view = h('.view', { onpointerdown: (e) => { x0 = e.clientX; }, onpointerup: (e) => { const d = e.clientX - x0; if (Math.abs(d) > 48) this.slide(d < 0 ? 1 : -1); } }, TB.large(id));
    const like = this.s.trail.at(-1) !== id && h('button.b', { type: 'button', onclick: () => { this.pick(id); this.goTo(0); } }, 'Similar');
    this.app.insertBefore(h('.one', {}, view, h('aside.side.scroll', {}, this.record(id, (v) => { this.s.one = v; this.draw(); }, like))), this.bar);
  }
  fillBar(open) {
    const { h, btn, icon } = TB, s = this.s; this.asking = !!open; this.bar.classList.toggle('sorting', s.view === 'inbox');
    if (s.view === 'inbox') { const n = this.page?.length || 0, k = this.page?.filter((i) => this.yes.has(i)).length || 0; this.bar.replaceChildren(h('.row', {}, btn('left', 'Back', () => this.back()), h('.title', {}, 'Inbox', h('span', {}, this.queue().length)), n > 0 && h('button.b.go', { type: 'button', onclick: () => this.commit() }, k ? `Keep ${k}, drop ${n - k}` : `Drop ${n}`))); return; }
    const input = h('input', { type: 'search', placeholder: s.trail.length ? 'Add words' : 'Search', 'aria-label': 'Search', autocomplete: 'off', spellcheck: 'false', enterkeyhint: 'search', onfocus: () => { if (!this.asking) this.ask(); }, oninput: (e) => { this.s.q = e.target.value; this.typing(); } }); input.value = s.q;
    const field = h('label.find', {}, !s.trail.length && h('span', { style: 'display:contents', html: icon('search') }), s.trail.length > 0 && h('.way', {}, s.trail.slice(-5).map((id, n, a) => h('button', { type: 'button', 'aria-label': TB.get(id).t, onclick: (e) => { e.preventDefault(); this.cut(s.trail.length - a.length + n + 1); this.goTo(0); } }, TB.pic(id)))), input);
    const clear = (s.q || s.trail.length || s.saved) && btn('x', 'Clear', () => { this.close(); this.home(); }), mark = h('button.home', { type: 'button', 'aria-label': 'Thumbnail Board', title: 'Thumbnail Board', onclick: () => { this.close(); this.home(); } }, h('img.logo', { alt: '', src: this.logo }));
    const saved = btn('save', 'Saved', () => { this.close(); this.go({ saved: !s.saved, trail: [], q: '', one: null }, true); this.goTo(0); }, s.saved ? '.on' : ''), mix = btn('shuffle', 'Shuffle', () => { this.close(); this.shuffle(); }), count = this.queue().length;
    this.bar.replaceChildren(...[open && this.more(), h('.row', {}, mark, field, clear || null, !(clear || open || this.phone) && mix, !(this.phone && (clear || open)) && saved, !(this.phone && (clear || open)) && h('button.in', { type: 'button', 'aria-label': `Inbox, ${count}`, title: 'Inbox', onclick: () => { this.close(); this.go({ view: 'inbox', q: '', trail: [], one: null }, true); } }, h('span', { style: 'display:contents', html: icon('inbox') }), count > 0 && h('span.count', {}, count)))].filter(Boolean)); this.input = input;
  }
  get logo() { return `logo/${this.getAttribute('logo') || 'bento'}/small.svg`; }
  static observedAttributes = ['logo']; attributeChangedCallback() { const i = this.app && this.$('img.logo'); if (i) i.src = this.logo; }
  more() { const find = (q) => { this.close(); this.go({ q, trail: [], one: null, saved: false, view: 'board' }, true); this.goTo(0); }; return TB.h('.more', {}, TB.h('.sws', {}, this.swatches(find)), TB.h('.ideas', {}, TB.words(8).map(([w, r], n) => TB.h('button', { type: 'button', onclick: () => find(w) }, TB.pic(r[n % 3]), TB.h('span', {}, w))))); }
  ask() { if (this.s.view === 'inbox') this.home(); this.before = { ...this.s, at: this.where() }; this.fillBar(true); this.input.focus({ preventScroll: true }); if (!this.away) { this.away = (e) => { if (this.asking && !e.composedPath().includes(this.bar)) { this.close(); if (e.composedPath()[0].closest?.('.t')) e.stopPropagation(); } }; this.app.addEventListener('pointerdown', this.away); } }
  typing() { clearTimeout(this.later); this.later = setTimeout(() => { this.bar.querySelector('.more')?.toggleAttribute('hidden', !!this.s.q); this.s.one = null; this.draw(); this.goTo(0); }, 60); }
  close() { if (!this.asking) return; clearTimeout(this.later); this.asking = false; if (this.before && this.s.q !== this.before.q) this.past.push(this.before); this.before = null; this.input.blur(); this.fillBar(); }
  typed(e) { if (e.key === 'Escape') { if (this.before) { this.s = { ...this.before }; this.before = null; } this.asking = false; this.input.blur(); this.draw(); return true; } if (e.key === 'Enter') { this.close(); this.draw(); return true; } if (e.key === 'Backspace' && !this.input.value && this.s.trail.length) { this.close(); this.back(); return true; } if (e.key === 'ArrowUp' || e.key === 'ArrowDown') { this.close(); this.step(0, 1); return true; } }
  // the inbox: a screenful at a time. Mark the good ones, one key, next screenful.
  sorting() {
    const { h } = TB, W = this.app.clientWidth - 8, H = this.app.clientHeight - (this.phone ? 108 : 92), [least, most] = this.phone ? [170, 260] : [280, 420]; let best = [0, 1, 1, W];
    for (let n = 1; n < 9; n++) for (let r = 1; r < 9; r++) { const w = Math.floor(Math.min((W - (n - 1) * 4) / n, (((H - (r - 1) * 4) / r) * 16) / 9)); if (w >= least && w <= most && w * w * n * r > best[0]) best = [w * w * n * r, n, r, w]; } // the screenful that wastes least
    const [, n, rows, side] = best, q = this.queue(); this.page = q.slice(0, n * rows);
    const box = h('main.batch', { style: `grid-template-columns:repeat(${n},${side}px)` }, this.page.map((id) => { const t = this.tile(id, () => this.mark(id), h('span.ok', { html: TB.icon('check') })); t.append(this.outlier(id) || ''); t.classList.toggle('yes', this.yes.has(id)); return t; }));
    box.classList.toggle('some', this.page.some((i) => this.yes.has(i))); if (!q.length) box.append(this.empty('Inbox empty', 'All thumbnails', () => this.home())); this.app.insertBefore(box, this.bar); q.slice(n * rows, n * rows * 2).forEach((i) => { TB.small(i); });
  }
  mark(id) { this.yes.has(id) ? this.yes.delete(id) : this.yes.add(id); const box = this.$('.batch'); for (const t of box.children) { t.classList.toggle('yes', this.yes.has(t.dataset.id)); t.querySelector('.open')?.setAttribute('aria-pressed', this.yes.has(t.dataset.id)); } box.classList.toggle('some', this.page.some((i) => this.yes.has(i))); this.fillBar(); }
  commit() { const k = this.page.filter((i) => this.yes.has(i)).length, d = this.page.length - k; if (!this.page.length) return; this.decide(this.page.map((i) => [i, this.yes.has(i)]), k ? `Kept ${k}, dropped ${d}` : `Dropped ${d}`); const f = this.focusables()[0]; if (f && !this.phone) f.focus({ preventScroll: true }); }
  sort(e) { const id = this.shadowRoot.activeElement?.closest?.('.t')?.dataset.id; if (e.key === 'Enter' && !this.shadowRoot.activeElement?.closest?.('.bar')) { this.commit(); return true; } if ((e.key === ' ' || e.key === 'k') && id) { this.mark(id); return true; } }
});
