// What the page does, whatever its layout: steps, search, saving, deleting, the inbox, the keyboard and the large picture.
// The layout is a layer on top (web/wall.js) that says where things go: draw(), bar(), ask()… Another one can take its place.
import * as board from './board.js';
import * as inbox from './inbox.js';
import { hold, owner, token, setToken } from './api.js';
import { Steps, START } from './steps.js';
import { h, ico, btn, colour, COLOURS, tagName, slug, facts, sideways } from './parts.js';
import { picture, begin, large, png, sharpen, rest, look, carry, ahead } from './pictures.js';

const UNDO = 5000, SCREENFUL = 60;
const still = matchMedia('(prefers-reduced-motion:reduce)'), small = matchMedia('(max-width:760px)');

export class App {
  constructor(root) {
    this.root = root; this.yes = new Set(); this.pool = new Map(); owner.ask = () => this.signIn();
    this.steps = new Steps((s, y) => this.show(y)); this.build();
    addEventListener('keydown', (e) => { this.keys = true; if (!e.defaultPrevented && !this.$('dialog[open]') && this.key(e)) e.preventDefault(); });
    addEventListener('pointerdown', () => { this.keys = false; }, true);
    addEventListener('resize', () => { if (innerWidth !== this.width) { this.width = innerWidth; this.resized(); } }); this.width = innerWidth;
    small.addEventListener('change', () => { this.pool.clear(); this.draw(); });
    root.addEventListener('click', (e) => this.pressed(e));
    root.addEventListener('dragstart', (e) => { const box = e.target.closest?.('[data-id],[data-pic]'), x = box && this.get(box.dataset.id || box.dataset.pic); if (x) carry(e.dataTransfer, x, slug(x.t || '') || x.id, e.target); });
    addEventListener('scroll', rest, { passive: true });
    for (const kind of ['pointerover', 'focusin', 'pointerdown']) root.addEventListener(kind, (e) => this.guess(e), { passive: true });
    document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible') { if (Date.now() - this.at > 20000) this.refresh(); } else if (this.s.view === 'inbox') inbox.leave(); });
    board.tell(() => { this.renew(); this.sharp(); }); this.start();
  }
  get s() { return this.steps.s; }
  get phone() { return small.matches; }
  get spot() { return scrollY; }
  $(selector) { return this.root.querySelector(selector); }

  // ---------- the start: what the last visit left, and what is new behind ----------
  async start() {
    if (board.remembered()) this.show(this.steps.y); else this.loading();
    if (this.s.view === 'inbox' && !token()) this.signIn().then((yes) => { if (yes) return this.inboxNow(); this.home(); if (!board.all().length) this.loading(); });
    const words = () => board.suggest((all) => { this.words = all; if (this.asking) this.offer(); }); // small, and only for the box: after the wall, unless they are in sight
    if (this.inSight) words(); await this.refresh(true); if (!this.inSight) words();
  }
  async refresh(first) {
    this.at = Date.now(); this.inboxNow();
    try {
      const empty = !board.all().length, at = this.s; let landed = null; // where the first ones left him, when they came ahead
      const changed = await board.load(empty && (() => { const id = this.s.one || this.s.trail.at(-1); if (this.s.view !== 'inbox' && (!id || board.get1(id))) { this.show(Math.max(this.spot, this.steps.y)); landed = this.spot; } }));
      const further = landed === null || (landed < this.steps.y && this.spot === landed); // the page was too short to leave him where he was
      if (changed) empty && at === this.s && further && this.s.view !== 'inbox' ? this.show(Math.max(this.spot, this.steps.y)) : this.renew(); this.sharp();
    } catch { if (!board.all().length) this.root.classList.add('off'), this.none('No connection', 'Retry', () => { this.root.classList.remove('off'); this.loading(); this.refresh(true); }); else if (!board.whole) this.say('No connection', () => this.refresh(), 'Retry'); else if (first) this.say('No connection'); }
  }
  async inboxNow() { try { if (await inbox.load()) this.s.view !== 'inbox' ? this.count() : this.page.length ? this.arrived() : this.draw(); } catch { /* the next time */ } }
  async openInbox() { if (!token() && !(await this.signIn())) return; this.go({ ...START, view: 'inbox' }); this.inboxNow(); }
  get(id) { return board.get1(id) || inbox.get(id) || board.binned(id); }

  // ---------- where he is ----------
  /** A step more; `same` stays on the one he is on. */
  go(next, same) {
    const was = this.s.view; this.steps.go(next, same); if (was === 'inbox' && this.s.view !== 'inbox') inbox.leave();
    this.draw(); if (!same) this.land(); document.title = this.title;
  }
  land() { scrollTo(0, this.aim = 0); }
  /** A step he comes back to, where he left it. */
  show(y) {
    const had = this.focused, from = this.shown, on = this.s.trail.filter((id) => board.get1(id)); if (this.view === 'inbox' && this.s.view !== 'inbox') inbox.leave();
    if (board.whole && (on.length < this.s.trail.length || (this.s.one && !board.get1(this.s.one)))) this.steps.go({ trail: on, one: null }, true); // it is not on the board any more
    this.$('.solo')?.remove(); this.draw(y); this.aim = scrollY; document.title = this.title; if (from === this.shown) this.focus(had);
    if (this.keys && from && from !== this.shown && !this.s.one && document.activeElement === document.body) this.$(`.t[data-id="${from}"] .open`)?.focus({ preventScroll: true });
  }
  back() { if (!this.steps.first) history.back(); else if (this.s.one) this.go({ one: null, trail: this.top ? this.s.trail : [this.s.one] }, true); else this.home(); }
  home() { if (this.dirty || this.s.seed) this.go({ ...START }); else { scrollTo(0, this.aim = 0); this.draw(); } }
  find(q) { board.remember(q); this.go({ ...START, q }); }
  open(id) { this.go({ ...START, trail: [...this.s.trail.filter((t) => t !== id && board.get1(t)), id].slice(-12) }); }
  shuffle() { this.go({ ...START, seed: 1 + Math.floor(Math.random() * 1e9) }); }
  get dirty() { const s = this.s; return !!(s.q || s.f || s.trail.length || s.one || s.saved || s.view !== 'board'); }
  get top() { const id = this.s.trail.at(-1); return board.get1(id) ? id : null; }
  get title() { const s = this.s, x = this.get(s.one || s.trail.at(-1)); return [s.view === 'inbox' ? 'Inbox' : x ? x.t : s.q || (s.saved ? 'Saved' : ''), 'Thumbnail Board'].filter(Boolean).join(' · '); }

  /** What the page shows, best first: the ids, or a promise when the server has to say. */
  list() {
    const { q, saved, seed, f } = this.s, top = this.top, words = q.trim(), here = (ids) => ids.filter((id) => id !== top && board.get1(id) && (!saved || top || board.isSaved(id)) && (!f?.stars || top || board.stars(id) >= f.stars));
    if (!top && board.isBin(words)) { const bin = board.deleted(), known = board.known(bin); return known ? known.ids.filter(board.binned) : bin.then(({ ids }) => ids); }
    const answer = f && !top ? board.pick(words, f, this.dragging) || (words ? board.search(words) : null) : words ? board.search(words, top) : top ? board.similar(top) : null;
    if (!board.whole && (answer || saved || seed || f)) { answer?.catch(() => {}); return board.complete().then(() => this.list()); } // for these, the first ones are not enough
    if (!answer) return here(seed ? board.shuffled(seed) : board.all().map((x) => x.id));
    const known = board.known(answer);
    return known ? here(known.ids) : answer.then(({ ids }) => here(ids));
  }

  // ---------- one thumbnail ----------
  tile(id, pool = this.pool) {
    if (!id) return h('div.t');
    const x = this.get(id), t = board.test(id)?.letter, bin = !board.get1(id), key = `${x.h}${t || ''}${bin}`; let e = pool.get(id);
    if (!e || e.key !== key) {
      e = h('div.t', { 'data-id': id, draggable: !this.phone && 'true', style: `background:#${x.k || '1a1a1c'}` }, picture(x, this.phone ? 320 : this.cell * devicePixelRatio, { later: true }), h('button.open', { 'aria-label': x.t || x.c }), t && h('span.ab', {}, t), bin ? btn('undo', 'Restore', () => this.restore(id), '.keep.back') : this.keeper(id)); e.key = key;
    } else { pool.delete(id); if (!bin) this.keep(e.querySelector('.keep')); }
    pool.set(id, e); if (pool.size > 700) { const old = pool.entries().next().value; if (!old[1].isConnected) pool.delete(old[0]); }
    return e;
  }
  pressed(e) { const b = e.target.closest?.('.t[data-id] > .open'); if (b) { this.from = b.getBoundingClientRect(); this.pick(b.parentElement.dataset.id, b); } }
  /** He is about to open one: its answers are on their way before the click. */
  guess(e) {
    clearTimeout(this.soon); const open = e.target.closest?.('.t > .open'), { id, pic } = open?.parentElement.dataset || {}; if (pic && e.type !== 'focusin') ahead(this.get(pic), open); if (!id || (e.type === 'pointerover' && e.pointerType !== 'mouse')) return;
    const ask = () => { look(this.get(id)); ahead(this.get(id), open); if (board.get1(id)) board.ahead(id); }; if (e.type === 'pointerdown') ask(); else this.soon = setTimeout(ask, 90);
  }
  /** On the phone, the sharp copies of what he has in front, once everything has arrived. */
  sharp() {
    clearTimeout(this.sharper); if (this.phone && board.whole) this.sharper = setTimeout(() => { // the whole list goes first
      const seen = [...this.root.querySelectorAll('.t[data-id] > img')].filter((i) => { const r = i.getBoundingClientRect(); return r.height && r.bottom > 0 && r.top < innerHeight; });
      if (seen.every((i) => i.complete)) for (const i of seen) sharpen(i, this.get(i.parentElement.dataset.id) || {});
    }, 260);
  }
  keep(b) { const on = board.isSaved(b.dataset.save); b.classList.toggle('on', on); b.setAttribute('aria-pressed', on); }
  keeper(id, cls = '.keep') { const b = btn('save', 'Save', (e) => { e.stopPropagation(); this.toggle(id); }, cls); b.dataset.save = id; this.keep(b); return b; }
  toggle(id) {
    if (!board.get1(id)) return; const paint = () => { for (const b of this.root.querySelectorAll(`[data-save="${id}"]`)) this.keep(b); };
    const sent = board.save(id, !board.isSaved(id)); paint(); sent.catch((error) => { paint(); if (error.status !== 401) this.say('Not saved'); });
  }
  async remove(id) {
    if (!token() && !(await this.signIn())) return;
    const undo = board.takeOut(id), at = { ...this.s }, was = scrollY, here = this.s.one === id || this.s.trail.at(-1) === id;
    const held = hold('/delete', { ids: [id] }, { ms: UNDO, sent: () => board.taken(id), failed: (error) => { undo(); this.renew(); this.say(error.status === 401 ? 'Not deleted' : 'No connection'); } });
    if (here) this.steps.first ? this.go({ ...START }, true) : history.back(); else this.renew();
    this.say('Deleted', () => { if (!held.undo()) return; undo(); if (here) { this.go(at); scrollTo(0, was); } else this.renew(); });
  }
  async restore(id) { try { await board.restore(id); this.renew(); this.say('Restored'); this.refresh(); } catch (error) { if (error.status !== 401) this.say('Not restored'); } }
  async copy(id) {
    try { await navigator.clipboard.write([new ClipboardItem({ 'image/png': png(this.get(id)) })]); this.say('Copied'); } catch { this.say('Not copied'); }
  }

  // ---------- its record ----------
  head(id) { const x = this.get(id); return h('div', {}, h('h2', {}, x.t), h('div.by', {}, h('button', { onclick: () => this.find(x.c) }, x.c), x.n && h('span', {}, `${x.n} views`))); }
  acts(id, more) {
    const x = this.get(id);
    return h('div.acts', {}, this.keeper(id, ''), btn('copy', 'Copy image', () => this.copy(id)), h('a.ib', { href: `https://www.youtube.com/watch?v=${x.v || id}`, target: '_blank', rel: 'noopener', 'aria-label': 'Open on YouTube', title: 'Open on YouTube', html: ico('youtube').innerHTML }), more, h('span.end', {}, btn('trash', 'Delete', () => this.remove(id))));
  }
  palette(id, known) {
    const parts = known?.palette?.filter(([, share]) => share > 0.025).slice(0, 6); if (!parts?.length) return h('div.pal', { style: `background:#${this.get(id).k || '1a1a1c'}` });
    return h('div.pal', {}, parts.map(([hex, share]) => { const name = colour(hex); return h('button', { style: `background:#${hex};flex-grow:${share * 100}`, 'aria-label': name, onclick: () => this.find(`#${hex}`) }); }));
  }
  variants(id, open) { const all = board.test(id)?.all; return all && h('div.vars', {}, all.map((v) => h('button', { 'aria-label': `Thumbnail ${board.test(v).letter}`, 'aria-current': String(v === id), onclick: () => open(v) }, picture(this.get(v), 320)))); }
  tags(id, known) {
    const box = h('div.tags'), change = (tags) => { board.tag(id, tags).catch((error) => { if (error.status !== 401) this.say('Not saved'); }).finally(fill); fill(); };
    const add = (e) => { e.stopPropagation(); const tag = slug(e.target.value); if (e.key === 'Escape') e.target.blur(); if (e.key !== 'Enter' || !tag) return; if (!known.tags.includes(tag)) change([...known.tags, tag]); else e.target.value = ''; box.querySelector('input').focus(); };
    const fill = () => box.replaceChildren(...known.tags.map((t) => h('span.tag', {}, h('button', { onclick: () => this.find(tagName(t)) }, tagName(t)), h('button.del', { 'aria-label': `Remove ${tagName(t)}`, html: ico('x').innerHTML, onclick: () => change(known.tags.filter((o) => o !== t)) }))),
      h('span.tag.add', {}, h('input', { placeholder: 'Add tag', 'aria-label': 'Add tag', enterkeyhint: 'done', autocapitalize: 'none', onkeydown: add })));
    fill(); return box;
  }
  /** Everything about one. What is here at once, and the rest when the server says it. */
  record(id, open, more) {
    const box = h('section.rec'), fill = (known) => box.replaceChildren(...[this.head(id), this.acts(id, more), this.palette(id, known), this.variants(id, open), known && this.tags(id, known), known && facts(known.record, (q) => this.find(q))].flat().filter(Boolean));
    this.know(id, fill); return box;
  }
  know(id, fill) { const asked = board.item(id), known = board.known(asked); fill(known); if (!known) asked.then(fill, () => {}); }

  // ---------- alone, as large as it goes ----------
  solo(id) {
    const was = this.$('.solo'); if (!was) this.kept = document.activeElement;
    const box = h('div.solo', { role: 'dialog', 'aria-label': this.get(id).t, tabindex: '-1', 'data-pic': id, onclick: () => this.shut() }, large(this.get(id)));
    was?.remove(); this.root.append(box); box.focus({ preventScroll: true });
  }
  shut() { const box = this.$('.solo'); if (!box) return; box.remove(); if (this.kept?.isConnected) this.kept.focus({ preventScroll: true }); this.kept = null; }
  /** The one he picked goes to its place; everything else is at once where it ends. */
  fly(e) {
    const a = this.from; this.from = null; if (!e || !a || still.matches) return; const z = e.getBoundingClientRect();
    e.animate([{ transformOrigin: '0 0', transform: `translate(${a.left - z.left}px,${a.top - z.top}px) scale(${a.width / z.width},${a.height / z.height})` }, { transformOrigin: '0 0', transform: 'none' }], { duration: 200, easing: 'cubic-bezier(.2,.8,.2,1)' });
  }

  // ---------- the search box ----------
  swatches() { return COLOURS.map(([name, hex]) => h('button.sw', { style: `background:#${hex}`, 'aria-label': name, title: name[0].toUpperCase() + name.slice(1), onclick: () => this.find(name) })); }
  recents(n) { const all = board.recent().slice(0, n); return all.length > 0 && h('div.rcs', {}, all.map((q) => h('button.rc', { onclick: () => this.find(q) }, /^#[0-9a-f]{6}$/i.test(q) ? h('i', { style: `background:${q}` }) : ico('clock'), q))); }
  ideas(n) { return (this.words || []).slice(0, n).map((x) => h('button', { onclick: () => this.find(x.w) }, picture({ ...x, t: '' }, 320, { high: true }), h('span', {}, x.w))); }
  asks(q) { return { q, one: null, seed: 0, view: 'board' }; }
  typing(q) {
    clearTimeout(this.later); this.later = setTimeout(() => { if (q.trim() === this.s.q.trim()) return; const same = this.typed; this.typed = true; this.go(this.asks(q), same); if (same) this.land(); }, 140);
  }
  /** He finished typing: the step stays if there is something to come back to. */
  settle(q, cancel) {
    clearTimeout(this.later); const was = this.typed; this.typed = false;
    if (cancel || (was && !q.trim())) { if (was) history.back(); return; }
    if (q.trim() !== this.s.q.trim()) this.go(this.asks(q), was);
    board.remember(this.s.q);
  }

  // ---------- the inbox: all of them on the computer, one at a time on the phone ----------
  page = []; // the ones he has had in front: a decision is only about these
  views(id) { const { n } = this.get(id); return n && h('span.n', { 'aria-label': `${n} views` }, n); }
  choice(id, w, i) {
    const x = this.get(id), img = picture(x, w * devicePixelRatio, { later: true }); begin(img, i < 30); // the first ones first, the rest behind
    return h('div.t', { 'data-id': id, style: `background:#${x.k || '1a1a1c'}` }, img, h('button.open', { 'aria-label': `${x.t}, ${x.c}`, 'aria-pressed': 'false' }), this.views(id));
  }
  mark(id) { this.yes.has(id) ? this.yes.delete(id) : this.yes.add(id); this.saw(id); this.marks(); }
  saw(id) { if (this.page.includes(id)) return; this.page.push(id); inbox.see([id]); this.count(); }
  marks() {
    const box = this.$('.sheet'); for (const t of box.querySelectorAll('.t')) { const on = this.yes.has(t.dataset.id); t.classList.toggle('yes', on); t.querySelector('.open').setAttribute('aria-pressed', on); }
    this.count();
  }
  get verdict() { const n = this.page.length, k = this.page.filter((id) => this.yes.has(id)).length; return k ? `Keep ${k}, drop ${n - k}` : `Drop ${n}`; }
  commit() {
    const yes = this.page.filter((id) => this.yes.has(id)), no = this.page.filter((id) => !this.yes.has(id)); if (!this.page.length) return;
    this.decide(yes, no, yes.length ? `Kept ${yes.length}, dropped ${no.length}` : `Dropped ${no.length}`); this.focusables()[0]?.focus({ preventScroll: true });
  }
  decide(yes, no, text) {
    const off = board.add(yes.map((id) => inbox.get(id))); // on the board at once
    const undo = inbox.decide(yes, no, { ms: UNDO, sent: (kept) => { board.added(kept); if (kept.length) this.refresh(); else if (inbox.queue().length < SCREENFUL) this.inboxNow(); }, failed: (error) => { off(); this.draw(); this.say(error.status === 401 ? 'Not sent' : 'No connection'); } });
    this.draw(); this.say(text, () => { if (undo()) { off(); this.draw(); } });
  }
  single(id) { const x = this.get(id), c = h('div.cand', { style: `background:#${x.k || '1a1a1c'}` }, large(x), this.views(id)); this.drag(c, id); return c; }
  two() { return [h('button.b', { onclick: () => this.throw(-1) }, ico('x'), 'Drop'), h('button.b.go', { onclick: () => this.throw(1) }, ico('check'), 'Keep')]; }
  throw(way) {
    const card = this.$('.cand'), id = this.page[0]; if (!card || this.leaving) return; const done = () => { this.leaving = false; way > 0 ? this.decide([id], [], 'Kept') : this.decide([], [id], 'Dropped'); };
    if (still.matches) return done(); this.leaving = true; card.style.setProperty(way > 0 ? '--yes' : '--no', 1);
    card.animate([{}, { transform: `translateX(${way * 40}%) rotate(${way * 3}deg)`, opacity: 0 }], { duration: 140, easing: 'cubic-bezier(.2,.8,.2,1)', fill: 'forwards' }).finished.then(done, done);
  }
  drag(card, id) {
    sideways(card);
    let x0 = null, t0 = 0; const move = (d) => { card.style.transform = d ? `translateX(${d}px) rotate(${d / 40}deg)` : ''; card.style.setProperty('--yes', Math.max(0, Math.min(1, d / 90))); card.style.setProperty('--no', Math.max(0, Math.min(1, -d / 90))); };
    card.addEventListener('pointerdown', (e) => { x0 = e.clientX; t0 = e.timeStamp; card.setPointerCapture(e.pointerId); });
    card.addEventListener('pointermove', (e) => { if (x0 !== null) move(e.clientX - x0); });
    const end = (e) => {
      if (x0 === null) return; const d = e.clientX - x0, speed = d / (e.timeStamp - t0 || 1); x0 = null;
      if (e.type === 'pointerup' && (Math.abs(d) > 90 || (Math.abs(speed) > 0.5 && Math.abs(d) > 24))) return this.throw(Math.sign(d));
      move(0); if (e.type === 'pointerup' && Math.abs(d) < 4) this.solo(id);
    };
    card.addEventListener('pointerup', end); card.addEventListener('pointercancel', end);
  }

  // ---------- a word when something happened ----------
  say(text, act, name = 'Undo') {
    this.$('.toast')?.remove(); clearTimeout(this.saying); const t = h('div.toast.glass', { role: 'status' }, text, act && h('button.b', { onclick: () => { t.remove(); act(); } }, name));
    this.root.append(t); this.saying = setTimeout(() => t.remove(), act ? UNDO : 2500);
  }
  empty(text, label, fn) { return h('div.none', {}, text, h('button.b', { onclick: fn }, label)); }
  signIn() {
    this.signing ||= new Promise((done) => {
      const input = h('input', { type: 'password', 'aria-label': 'Access token', autocomplete: 'off', spellcheck: 'false', 'data-1p-ignore': true, 'data-lpignore': 'true' }), box = h('dialog.token', { 'aria-label': 'Access token', onclose: () => { const v = input.value.trim(); box.remove(); this.signing = null; if (box.returnValue === 'ok' && v) setToken(v); done(box.returnValue === 'ok' && !!v); this.stay(); } },
        h('form', { method: 'dialog' }, h('h2', {}, 'Access token'), input, h('div.row', {}, h('button.b', { type: 'button', onclick: () => box.close('') }, 'Cancel'), h('button.b.go', { type: 'submit', value: 'ok' }, 'Continue'))));
      this.root.append(box); this.aim = scrollY; box.showModal(); input.focus();
    });
    return this.signing;
  }

  /** When its keyboard goes, Safari puts the page back where it was before it came: this leaves it where it belongs, unless he moves it. */
  stay() {
    if (!this.phone) return; const until = performance.now() + 900, turn = this.staying = {}, free = () => { if (this.staying === turn) this.staying = this.steps.at = null; };
    addEventListener('touchmove', free, { once: true, passive: true });
    const look = () => { if (this.staying !== turn) return; if (performance.now() > until) return free(); if (Math.abs(scrollY - this.aim) > 1) { scrollTo(0, this.aim); this.moved(); } requestAnimationFrame(look); }; look();
  }

  // ---------- the keyboard ----------
  focusables() { return [...this.root.querySelectorAll('.t[data-id] > .open')].filter((b) => b.checkVisibility() && !b.closest('[inert]')); }
  step(dx, dy) { // to the nearest thumbnail that way, whatever the layout
    const all = this.focusables(), now = document.activeElement; if (!all.length) return;
    const see = (b) => { b.focus({ preventScroll: true }); b.scrollIntoView({ block: 'nearest' }); this.moved(); };
    if (!all.includes(now)) return see(all.find((b) => b.getBoundingClientRect().bottom > 40) || all[0]);
    const middle = (b) => { const r = b.getBoundingClientRect(); return [(r.left + r.right) / 2, (r.top + r.bottom) / 2]; }, [x, y] = middle(now); let best = null, low = Infinity;
    for (const b of all) { if (b === now) continue; const [u, v] = middle(b), along = (u - x) * dx + (v - y) * dy, off = Math.abs((u - x) * dy) + Math.abs((v - y) * dx); if (along > 6 && along + off * 2.5 < low) { low = along + off * 2.5; best = b; } }
    if (best) see(best);
  }
  get focused() { return document.activeElement?.closest?.('.block .t[data-id]')?.dataset.id; }
  focus(id) { if (id && document.activeElement === document.body) this.$(`.block .t[data-id="${id}"] > .open`)?.focus({ preventScroll: true }); }
  now() { return document.activeElement?.closest?.('.t[data-id]')?.dataset.id || this.s.one || this.s.trail.at(-1); }
  key(e) {
    const k = e.key.length === 1 ? e.key.toLowerCase() : e.key, on = document.activeElement, id = this.now(), in1 = this.s.view === 'inbox', way = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] }[k];
    if ((e.metaKey || e.ctrlKey) && k === 'k') { this.ask(); return true; }
    if (e.metaKey || e.ctrlKey || e.altKey) return false;
    if (this.$('.solo')) { if (k === 'Escape' || k === ' ' || k === 'Enter') { this.shut(); return true; } if (way?.[0]) { this.slide(way[0]); return true; } return false; }
    if (on?.matches?.('input')) return this.typedKey(e);
    if (k === 'z' || k === 'u') { this.$('.toast .b')?.click(); return true; }
    if (in1 && this.phone && way?.[0]) { this.throw(way[0]); return true; }
    if (in1 && !this.phone) { if (k === 'Enter' && (on.matches('.open') || !on.matches('button,a'))) { this.commit(); return true; } if ((k === ' ' || k === 'k') && on.matches('.open')) { this.mark(id); return true; } }
    if (this.s.one && way?.[0]) { this.slide(way[0]); return true; }
    if (way) { this.step(...way); return true; }
    if (k === '/') { this.ask(); return true; }
    if (k === 'Escape' || k === 'Backspace') { if (!this.dirty) return false; this.back(); return true; }
    if (k === 'i') { this.openInbox(); return true; }
    if (k === 's' && id) { this.toggle(id); return true; }
    if (k === 'c' && id) { this.copy(id); return true; }
    if (k === ' ' && id && !on?.matches?.('button:not(.open),a')) { this.solo(id); return true; }
    return false;
  }
  /** What the layer has to say. */
  draw() {} arrived() {} resized() {} loading() {} none() {} count() {} renew() {} moved() {} offer() {}
}
