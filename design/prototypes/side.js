// B. Side by side: the one he picks stays on the left, large, with its record under it, while what looks like it goes by
// on the right. It never leaves his sight, so every candidate is compared with it. The inbox is one at a time.
customElements.define('tb-side', class extends TB.App {
  static css = `
.top{position:absolute;z-index:30;inset:0 0 auto;height:52px;display:grid;grid-template-columns:1fr minmax(0,440px) 1fr;align-items:center;gap:16px;padding:0 16px;background:var(--bg)}
.brand{display:flex;align-items:center;gap:8px;height:32px;margin-left:-4px;padding:0 4px;border-radius:8px;justify-self:start}.brand .logo{width:26px;height:26px}.brand .name{height:15px;width:auto;margin-top:1px}
.end{display:flex;justify-content:flex-end;gap:4px}.start{display:flex;align-items:center;gap:8px}
.way{display:flex;gap:4px;align-items:center}.way>button:not(.ib){width:50px;height:28px;border-radius:4px;overflow:hidden;opacity:.55;transition:opacity var(--quick)}.way>button:not(.ib):hover{opacity:1}.way img{width:100%;height:100%;object-fit:cover}
.box{position:relative}.box .find{height:32px;padding:0 4px 0 10px;border-radius:8px;background:var(--area);border:1px solid var(--line-strong);cursor:text;transition:border-color var(--quick)}.box .find:hover{border-color:var(--text-4)}.box .find:focus-within{border-color:var(--accent)}.box .find>.i{color:var(--text-3)}.box .find .ib{position:relative;width:24px;height:24px;border-radius:6px}.box .find .ib::before{content:"";position:absolute;inset:-4px}
.menu{position:absolute;z-index:31;top:40px;left:50%;width:min(480px,100cqw - 32px);transform:translateX(-50%);padding:16px 8px 8px;border-radius:12px;background:var(--fill-2);border:1px solid var(--line-strong);box-shadow:var(--shadow);animation:in var(--quick)}
.menu .sws{display:flex;justify-content:space-between;padding:0 8px 16px}.menu .w{display:flex;align-items:center;gap:4px;width:100%;height:44px;padding:0 8px;border-radius:8px;font-weight:500;color:var(--text-2);text-align:left}.menu .w:hover,.menu .w:focus-visible{background:var(--fill-3);color:var(--text)}.menu .w:focus-visible{outline-offset:-2px}.menu .w span{flex:1}.menu .w img{width:50px;height:28px;border-radius:4px;object-fit:cover}
.in{display:flex;align-items:center;gap:8px;height:32px;padding:0 8px;border-radius:8px;color:var(--text-2);transition:background var(--quick)}.in:hover{background:var(--fill-3)}
.page{isolation:isolate;position:absolute;inset:52px 0 0;padding:0 16px 16px}.grid{--r:8px;display:grid;grid-template-columns:repeat(var(--n,5),minmax(0,1fr));gap:12px}
.pair{position:absolute;inset:52px 0 0;display:grid;grid-template-columns:minmax(0,56fr) minmax(0,44fr);z-index:10;background:var(--bg)}
.now{padding:0 8px 24px 16px}.now .hero{width:100%;aspect-ratio:16/9;border-radius:8px;overflow:hidden;cursor:zoom-in;display:block;background:var(--fill-1)}.now .hero img{width:100%;height:100%;object-fit:cover}
.under{display:grid;grid-template-columns:minmax(0,1fr) minmax(0,1fr);gap:20px 32px;padding:20px 8px 0 0}.under .rec{gap:16px}.under .facts+.facts{margin-top:16px}
.like{padding:0 16px 16px 8px}.like .grid{--n:2}
.sort{position:absolute;z-index:10;inset:52px 0 0;display:grid;grid-template-columns:minmax(0,1fr) 240px;background:var(--bg)}
.desk{display:flex;flex-direction:column;align-items:center;justify-content:center;gap:20px;padding:0 16px 24px}.card{position:relative;width:min(100%,(100cqh - 240px)*16/9);border-radius:12px;touch-action:pan-y;will-change:transform}.card img{width:100%;aspect-ratio:16/9;object-fit:cover;border-radius:12px;pointer-events:none}.card .x{left:12px;bottom:12px}
.card::before,.card::after{position:absolute;z-index:3;top:16px;padding:4px 12px;border-radius:8px;font-size:15px;font-weight:600;line-height:24px;opacity:0}.card::before{content:"Keep";left:16px;background:var(--accent);color:var(--on-accent);opacity:var(--yes,0)}.card::after{content:"Drop";right:16px;background:var(--on-accent);color:var(--text);opacity:var(--no,0)}
.what{width:min(100%,(100cqh - 240px)*16/9);display:flex;align-items:baseline;gap:16px;justify-content:space-between}.what h2{font-size:15px;font-weight:600;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}.what p{flex:none;color:var(--text-3)}
.two{display:flex;gap:12px}.two .b{height:40px;min-width:136px}
.trio{display:flex;gap:8px;height:72px}.trio button{position:relative;height:100%;aspect-ratio:16/9;border-radius:6px;overflow:hidden;opacity:.5;transition:opacity var(--quick)}.trio button[aria-pressed=true]{opacity:1;box-shadow:0 0 0 2px var(--accent)}.trio img{width:100%;height:100%;object-fit:cover}
.next{padding:0 16px 16px 0}.next .grid{--n:1}
@container app (max-width:1359px){.page .grid{--n:4}}@container app (min-width:1800px){.page .grid{--n:6}.like .grid{--n:3}.pair{grid-template-columns:minmax(0,1fr) minmax(0,1fr)}.sort{grid-template-columns:minmax(0,1fr) 300px}}
@container app (max-width:999px){.page .grid{--n:3}.top{grid-template-columns:auto minmax(0,1fr) auto}.brand .name{display:none}.like .grid{--n:1}.under{grid-template-columns:minmax(0,1fr)}}
@container app (max-width:760px){.top{height:60px;padding:0 8px;gap:4px}.brand{height:44px;width:44px;margin:0;justify-content:center}.brand .logo{width:28px;height:28px}.box .find{height:44px;padding:0 4px 0 12px;border-radius:12px;font-size:16px}.box .find .ib{width:36px;height:36px}.end{gap:0}.in{height:44px;padding:0 8px}.menu{position:fixed;left:8px;right:8px;top:60px;transform:none;width:auto}.menu .sws{display:grid;grid-template-columns:repeat(5,1fr);justify-items:center;gap:12px}.way>button:not(.ib){display:none}
.page{inset:60px 0 0;padding:0 8px 16px}.page .grid,.like .grid{--n:2;gap:8px}
.pair{inset:60px 0 0;display:flex;flex-direction:column}.now{flex:none;padding:0;overflow:visible}.now .hero{border-radius:0}.under{display:none}.like{flex:1;padding:0 8px 24px}.like .rec{padding:8px 8px 0}
.tabs{display:flex;align-items:center;gap:4px;height:60px;padding:0 8px}.tabs .tab{height:44px;padding:0 16px;border-radius:12px;font-weight:500;color:var(--text-3)}.tabs .tab[aria-selected=true]{background:var(--fill-3);color:var(--text)}.tabs .tab+.ib{margin-left:auto}
.sort{inset:60px 0 0;display:block}.next{display:none}.desk{height:100%;justify-content:flex-end;padding:0 12px 24px;gap:16px}.card,.what{width:100%}.what{flex-direction:column;align-items:flex-start;gap:2px;margin-bottom:auto}.what h2{max-width:100%;white-space:normal;font-size:18px;line-height:24px;text-wrap:pretty}.card,.desk.many .trio{margin-top:auto}.two{width:100%}.two .b{flex:1;height:60px;border-radius:18px;font-size:16px}.trio{height:auto;width:100%}.trio button{height:auto;flex:1}.desk.many .card{display:none}.desk.many .trio{flex-direction:column}.desk.many .what{order:0}.desk.many .trio{order:-1}}
`;
  build() { this.top = TB.h('header.top'); this.page = TB.h('main.page.scroll'); this.app.append(this.page, this.top); this.app.style.setProperty('--toast', '24px'); }
  where() { return this.page.scrollTop; } goTo(y) { this.page.scrollTop = y || 0; }
  resized() { this.draw(); }
  draw() {
    const { h } = TB, s = this.s, top = s.trail.at(-1); this.$('.pair')?.remove(); this.$('.sort')?.remove(); if (!this.asking) this.fillTop();
    this.app.style.setProperty('--toast', '24px'); if (s.view === 'inbox') return this.sorting(); const ids = this.list();
    if (top) return this.pair(top, ids);
    const key = ids.join(); if (this.drawn !== key) { this.drawn = key; this.page.replaceChildren(h('.grid', {}, ids.map((id) => this.tile(id, (i, e) => this.take(i, e))))); if (!ids.length) this.page.append(this.empty(s.saved ? 'Nothing saved' : `No “${s.q}”`, 'All thumbnails', () => this.home())); }
  }
  take(id, e) { this.from = e.currentTarget.getBoundingClientRect(); this.pick(id); const b = this.$('.hero'); b.style.cssText += ';position:relative;z-index:5'; this.fly(b); }
  look() { this.tab = 'Record'; this.draw(); }
  go(next, keep) { this.tab = null; super.go(next, keep); }
  slide(n) { const l = this.s.view === 'inbox' ? this.queue() : this.list(), solo = this.$('.solo'), i = l.indexOf(solo?.dataset.id || this.now()) + n; if (l[i]) { this.solo(l[i]); this.$('.solo').dataset.id = l[i]; } }
  pair(id, ids) {
    const { h } = TB, swap = (v) => { this.s.trail = [...this.s.trail.slice(0, -1), v]; this.draw(); }, hero = h('button.hero', { type: 'button', 'aria-label': 'Full screen', style: `background:#${TB.get(id).k}`, onclick: () => this.solo(id) }, TB.large(id));
    const grid = h('.grid', {}, ids.map((i) => this.tile(i, (j, e) => this.take(j, e)))), like = h('section.like.scroll', { 'aria-label': 'Similar' }, grid);
    let now; if (this.phone) {
      const tab = (t) => h('button.tab', { type: 'button', role: 'tab', 'aria-selected': String((this.tab || 'Similar') === t), onclick: (e) => { this.tab = t; for (const b of e.currentTarget.parentNode.querySelectorAll('.tab')) b.setAttribute('aria-selected', b === e.currentTarget); like.replaceChildren(t === 'Similar' ? grid : this.record(id, swap)); like.scrollTop = 0; } }, t);
      now = h('section.now', {}, hero, h('.tabs', { role: 'tablist' }, tab('Similar'), tab('Record'), this.keeper(id, ''), TB.btn('copy', 'Copy image', () => this.copy(id)))); if (this.tab === 'Record') like.replaceChildren(this.record(id, swap));
    } else now = h('section.now.scroll', {}, hero, h('.under', {}, h('.rec', {}, this.head(id), this.acts(id), this.palette(id), this.variants(id, swap)), h('div', {}, this.facts(id), h('div', { style: this.facts(id).length ? 'margin-top:16px' : '' }, this.tags(id)))));
    this.app.insertBefore(h('main.pair', {}, now, like), this.top); if (!ids.length) grid.append(h('p', {}, `No “${this.s.q}”`));
  }
  static observedAttributes = ['logo']; attributeChangedCallback() { const i = this.app && this.$('img.logo'); if (i) i.src = this.logo; }
  get logo() { return `logo/${this.getAttribute('logo') || 'mosaic'}/${this.phone ? 'small.svg' : 'mark.png'}`; }
  fillTop() {
    const { h, btn, icon } = TB, s = this.s, inbox = s.view === 'inbox', n = this.queue().length, on = s.trail.length || inbox;
    const brand = h('button.brand', { type: 'button', 'aria-label': 'Thumbnail Board', title: 'Thumbnail Board', onclick: () => this.home() }, h('img.logo', { alt: '', src: this.logo }), h('img.name', { alt: '', src: 'logo/wordmark.svg' }));
    const start = on ? h('.start', {}, this.phone ? null : brand.cloneNode(false), h('.way', {}, btn('left', 'Back', () => this.back()), s.trail.slice(-5, -1).map((id, k, a) => h('button', { type: 'button', 'aria-label': TB.get(id).t, onclick: () => this.cut(s.trail.length - 1 - a.length + k + 1) }, TB.pic(id, true))))) : brand;
    if (on && !this.phone) { const b = start.firstChild; b.append(h('img.logo', { alt: '', src: this.logo })); b.addEventListener('click', () => this.home()); }
    const input = h('input', { type: 'search', placeholder: s.trail.length ? 'Search in similar' : 'Search', 'aria-label': 'Search', autocomplete: 'off', spellcheck: 'false', enterkeyhint: 'search', onfocus: () => this.open(), oninput: (e) => { this.s.q = e.target.value; clearTimeout(this.later); this.later = setTimeout(() => { this.menu?.toggleAttribute('hidden', !!this.s.q); this.draw(); }, 60); } }); input.value = s.q; this.input = input;
    this.box = h('.box', {}, h('label.find', {}, h('span', { style: 'display:contents', html: icon('search') }), input, s.q ? btn('x', 'Clear', () => { this.go({ q: '' }, true); }) : null)); if (inbox) this.box.replaceChildren();
    const save = btn('save', 'Saved', () => { this.go({ saved: !s.saved, trail: [], q: '', view: 'board' }, true); this.goTo(0); }, s.saved ? '.on' : ''), mix = btn('shuffle', 'Shuffle', () => { this.drawn = ''; this.shuffle(); });
    this.top.replaceChildren(start, this.box, h('.end', {}, !this.phone && !on && mix, !inbox && !(this.phone && on) && save, !(this.phone && on) || inbox ? h('button.in', { type: 'button', 'aria-label': `Inbox, ${n}`, title: 'Inbox', onclick: () => inbox || this.go({ view: 'inbox', q: '', trail: [], saved: false }, true) }, h('span', { style: 'display:contents', html: icon('inbox') }), n > 0 && h('span.count', {}, n)) : ''));
  }
  ask() { if (this.s.view === 'inbox') this.home(); this.input.focus(); }
  open() {
    if (this.asking) return; this.asking = true; this.before = { ...this.s, at: this.where() }; const { h } = TB, find = (q) => { this.close(); this.go({ q, trail: [], saved: false, view: 'board' }, true); this.goTo(0); };
    this.menu = h('.menu', { onkeydown: (e) => { const l = [...this.menu.querySelectorAll('.w')], i = l.indexOf(this.shadowRoot.activeElement); if (e.key === 'ArrowDown') l[Math.min(i + 1, l.length - 1)].focus(); else if (e.key === 'ArrowUp') (l[i - 1] || this.input).focus(); else if (e.key === 'Escape') this.close(); else return; e.preventDefault(); e.stopPropagation(); } }, h('.sws', {}, this.swatches(find)), TB.words(7).map(([w, r]) => h('button.w', { type: 'button', onclick: () => find(w) }, h('span', {}, w), r.slice(0, this.phone ? 3 : 4).map((i) => TB.pic(i, true)))));
    this.menu.toggleAttribute('hidden', !!this.s.q); this.box.append(this.menu); this.away = (e) => { if (!e.composedPath().includes(this.box)) { this.close(); if (e.composedPath()[0].closest?.('.t')) { e.preventDefault(); } } }; this.app.addEventListener('pointerdown', this.away, true);
  }
  close() { if (!this.asking) return; clearTimeout(this.later); this.asking = false; this.app.removeEventListener('pointerdown', this.away, true); this.menu?.remove(); this.menu = null; if (this.s.q !== this.before.q) this.past.push(this.before); this.input.blur(); this.fillTop(); }
  typed(e) { if (e.key === 'Escape') { this.s.q = this.before?.q || ''; this.close(); this.draw(); return true; } if (e.key === 'Enter') { this.close(); this.draw(); return true; } if (e.key === 'ArrowDown') { const w = this.menu && !this.menu.hidden && this.menu.querySelector('.w'); if (w) w.focus(); else { this.close(); this.step(0, 1); } return true; } }
  // the inbox: one, large. Left drops it, right keeps it; on the phone, the same with a finger.
  sorting() {
    const { h, btn, icon } = TB, q = this.queue(), id = q[0], x = id && TB.get(id);
    if (!id) return this.app.insertBefore(h('main.sort', {}, this.empty('Inbox empty', 'All thumbnails', () => this.home())), this.top);
    this.app.style.setProperty('--toast', this.phone ? '104px' : '24px'); const set = x.all ? x.all.filter((v) => q.includes(v)) : [id]; this.set = set; if (!this.ticked || !set.includes([...this.ticked][0])) this.ticked = new Set(set); if (x.all && !set.includes(this.shown)) this.shown = id; const face = x.all ? this.shown : id;
    const card = h('.card', { style: `background:#${TB.get(face).k}` }, TB.large(face), this.outlier(id)); this.drag(card);
    const trio = set.length > 1 && h('.trio', {}, set.map((v) => h('button', { type: 'button', 'aria-label': `Thumbnail ${TB.get(v).ab}`, 'aria-pressed': String(this.ticked.has(v)), onclick: (e) => { this.shown = v; this.ticked.has(v) && this.ticked.size > 1 ? this.ticked.delete(v) : this.ticked.add(v); this.draw(); } }, TB.pic(v, true))));
    const rest = q.filter((i) => !set.includes(i)), keep = set.length > 1 && this.ticked.size < set.length ? `Keep ${this.ticked.size}` : set.length > 1 ? `Keep ${set.length}` : 'Keep';
    const queue = h('aside.next.scroll', {}, h('.grid', {}, rest.slice(0, 20).map((i) => { const t = this.tile(i, () => { const d = TB.data.inbox, n = d.findIndex((y) => y.id === i); d.unshift(...d.splice(n, 1)); this.draw(); }, null); return t; })));
    const desk = h(`.desk${set.length > 1 ? '.many' : ''}`, {}, card, h('.what', {}, h('h2', {}, x.t), h('p', {}, x.c)), trio, h('.two', {}, h('button.b', { type: 'button', html: icon('x') + 'Drop', onclick: () => this.throw(-1) }), h('button.b.go', { type: 'button', html: icon('check') + keep, onclick: () => this.throw(1) })));
    this.app.insertBefore(h('main.sort', {}, desk, queue), this.top); rest.slice(0, 3).forEach((i) => { new Image().src = TB.src(i); TB.large(i); });
  }
  throw(way) {
    const card = this.$('.card'), map = this.set.map((i) => [i, way > 0 && this.ticked.has(i)]), done = () => { this.ticked = null; this.decide(map, way > 0 ? 'Kept' : 'Dropped'); }; if (!card || this.leaving) return;
    if (matchMedia('(prefers-reduced-motion:reduce)').matches) return done(); this.leaving = true; card.style.setProperty(way > 0 ? '--yes' : '--no', 1);
    card.animate([{}, { transform: `translateX(${way * 40}%) rotate(${way * 3}deg)`, opacity: 0 }], { duration: 140, easing: 'cubic-bezier(.2,.8,.2,1)', fill: 'forwards' }).finished.then(() => { this.leaving = false; done(); });
  }
  drag(card) {
    let x0 = null, t0 = 0; const move = (d) => { card.style.transform = d ? `translateX(${d}px) rotate(${d / 40}deg)` : ''; card.style.setProperty('--yes', Math.max(0, Math.min(1, d / 90))); card.style.setProperty('--no', Math.max(0, Math.min(1, -d / 90))); };
    card.addEventListener('pointerdown', (e) => { x0 = e.clientX; t0 = e.timeStamp; card.setPointerCapture(e.pointerId); }); card.addEventListener('pointermove', (e) => { if (x0 !== null) move(e.clientX - x0); });
    const end = (e) => { if (x0 === null) return; const d = e.clientX - x0, v = d / (e.timeStamp - t0 || 1); x0 = null; if (e.type === 'pointerup' && (Math.abs(d) > 90 || (Math.abs(v) > .5 && Math.abs(d) > 24))) this.throw(Math.sign(d)); else { move(0); if (e.type === 'pointerup' && Math.abs(d) < 4) this.solo(this.shown && this.set.includes(this.shown) ? this.shown : this.set[0]); } };
    card.addEventListener('pointerup', end); card.addEventListener('pointercancel', end);
  }
  sort(e) { const k = e.key; if (k === 'ArrowRight' || k === 'k') { this.throw(1); return true; } if (k === 'ArrowLeft' || k === 'd') { this.throw(-1); return true; } if (k === 'z' || k === 'u') { this.$('.toast .b')?.click(); return true; } if (k === ' ' && !this.shadowRoot.activeElement?.matches?.('button')) { this.solo(this.set[0]); return true; } }
});
