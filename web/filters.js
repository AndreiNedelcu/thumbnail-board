// The filters: a funnel beside the search, one thin row under it, and a small panel for each word. What is picked lives in the
// step he is on (`f`, web/steps.js), so Back, a reload and a link keep it. What is applied goes inside the search, as words do.
import * as board from './board.js';
import { h, ico, btn, colour, COLOURS, toTone, toHex, tagName } from './parts.js';

const LOOK = [['people', 'People'], ['text', 'Text'], ['layout', 'Layout'], ['style', 'Style']], GREYS = ['ffffff', 'c4c4c6', '8a8a8d', '4a4a4d', '0c0c0e'];
const MENU = [['colour', 'Colour'], ['tags', 'Tags'], ['look', 'Look'], ['stars', 'Rating'], ['channels', 'Channel']];
export const stars = (n) => h('span.stars', { 'aria-label': `${n} stars` }, Array.from({ length: n }, () => ico('star')));

/** Drags inside `el`: move(x, y) from 0 to 1, and `end` when he lets go. */
export function drag(el, move, end) {
  const at = (e) => { const r = el.getBoundingClientRect(); move(Math.max(0, Math.min(1, (e.clientX - r.left) / r.width)), Math.max(0, Math.min(1, (e.clientY - r.top) / r.height))); };
  let on = false, from = null; // `from`: a finger that may be only passing, to scroll the page
  el.addEventListener('pointerdown', (e) => { if (e.button) return; if (e.pointerType === 'touch' && getComputedStyle(el).touchAction !== 'none') { from = e; return; } on = true; el.setPointerCapture(e.pointerId); at(e); e.preventDefault(); el.style.outline = 'none'; el.focus?.({ preventScroll: true }); });
  el.addEventListener('keydown', () => { el.style.outline = ''; });
  el.addEventListener('pointermove', (e) => { if (from && Math.abs(e.clientX - from.clientX) > 6 && Math.abs(e.clientX - from.clientX) > Math.abs(e.clientY - from.clientY)) { from = null; on = true; el.setPointerCapture(e.pointerId); } if (on) at(e); });
  for (const kind of ['pointerup', 'pointercancel']) el.addEventListener(kind, (e) => { if (from && kind === 'pointerup') { on = true; at(e); } from = null; if (on) { on = false; end(); } }); return el;
}

export class Filters {
  /** `app` gives the step (s.f) and takes the change: app.filter(f, how) with how = 'new', 'same' or 'live' (his finger is still on it). */
  constructor(app) {
    this.app = app; this.names = new Map(); this.badge = h('span.num', { hidden: true });
    this.funnel = h('button.ib.funnel', { 'aria-label': 'Filters', title: 'Filters', 'aria-expanded': 'false', onclick: (e) => { e.preventDefault(); this.toggle(); } }, ico('filter'), this.badge);
    this.menu = h('div.fmenu', {}, MENU.map(([k, w]) => h('button.fword', { 'data-k': k, 'aria-expanded': 'false', onclick: () => this.open(this.name === k ? null : k) }, k === 'colour' ? h('i.dot') : null, w, h('span.n1', { hidden: true })))); this.tokens = h('div.tokens');
    this.wipe = h('button.fclear', { onclick: () => { this.open(null); this.app.filter(null, 'new'); } }, 'Clear'); this.box = h('div.fpanel.glass', { hidden: true }); this.el = h('div.frow', { hidden: true }, this.menu, this.wipe, this.box);
    addEventListener('pointerdown', (e) => { if (this.name && !this.el.contains(e.target) && !this.tokens.contains(e.target)) this.open(null); });
  }
  get f() { return this.app.s.f || {}; }
  toggle(on = !this.on) { this.on = on; if (!on) this.open(null); this.paint(); this.app.settleTop(); if (on) for (const ask of [board.offers(this.app.s.q.trim(), this.app.s.f), board.colours()]) ask.catch(() => {}); }
  /** Esc: the panel first, then the row. */
  back() { if (this.name) { this.open(null); return true; } if (this.on && !this.app.s.f) { this.toggle(false); return true; } return false; }

  change(f, how) { this.app.filter(f, how || (this.fresh ? 'new' : 'same')); this.fresh = false; }
  /** The last one, as if it were the last word written. */
  pop() { const last = this.applied().at(-1); if (!last) return false; this.fresh = true; this.change(last[2]()); return true; }
  flip(kind, k) { const l = this.f[kind] || [], bare = k.replace(/^-/, ''), rest = l.filter((o) => o !== bare && o !== `-${bare}`); this.change({ ...this.f, [kind]: l.includes(k) ? rest : [...rest, k] }); }

  // ---------- the row ----------
  paint() {
    const f = this.f, list = this.applied(); this.el.hidden = !this.on; this.tokens.hidden = !list.length; this.wipe.hidden = !list.length; this.badge.textContent = list.length; this.badge.hidden = !list.length; this.funnel.setAttribute('aria-expanded', String(!!this.on)); this.funnel.classList.toggle('on', !!this.on || list.length > 0);
    for (const b of this.menu.children) {
      const k = b.dataset.k, n = k === 'look' ? LOOK.reduce((sum, [kind]) => sum + (f[kind]?.length || 0), 0) : k === 'colour' || k === 'stars' ? 0 : f[k]?.length || 0, tag = b.querySelector('.n1');
      tag.textContent = n; tag.hidden = !n; b.classList.toggle('on', n > 0 || !!f[k]); b.setAttribute('aria-expanded', String(this.name === k)); if (k === 'colour') { const dot = b.querySelector('.dot'); dot.style.background = f.colour ? `#${f.colour}` : ''; dot.classList.toggle('full', !!f.colour); }
    }
    this.tokens.replaceChildren(...list.map(([label, less, off, sign]) => h('button.tok', { 'data-less': less, 'aria-label': `Remove ${label}`, onclick: () => { this.fresh = true; this.change(off()); } }, sign, h('span', {}, label), ico('x'))));
    if (list.some(([label]) => label === '') || (list.length && !this.names.size)) this.learn(); if (this.name) this.refill();
  }
  /** Everything that is applied: what it says, whether it takes away, and what is left without it. */
  applied() {
    const f = this.f, out = []; if (f.colour) { const n = colour(f.colour); out.push([n[0].toUpperCase() + n.slice(1), false, () => ({ ...f, colour: '' }), h('i.dot.full', { style: `background:#${f.colour}` })]); }
    if (f.stars) out.push([f.stars < 5 ? `${f.stars} or more` : '5', false, () => ({ ...f, stars: 0 }), ico('star')]);
    for (const kind of ['tags', 'people', 'text', 'layout', 'style', 'channels']) for (const k of f[kind] || []) { const bare = k.replace(/^-/, ''); out.push([this.names.get(`${kind} ${bare}`) || (kind === 'channels' ? bare : tagName(bare)), bare !== k, () => ({ ...f, [kind]: f[kind].filter((o) => o !== k) }), bare !== k ? ico('minus') : null]); }
    return out;
  }
  learn() { if (this.learning) return; this.learning = true; board.offers('', null).then((all) => { this.name1(all); this.paint(); }, () => {}).finally(() => { this.learning = false; }); }
  name1(all) { for (const [kind, l] of Object.entries(all)) for (const { k, w } of l) if (w) this.names.set(`${kind} ${k}`, w); }

  // ---------- the panels ----------
  open(name) {
    this.name = name; this.fresh = true; this.typed = ''; this.box.hidden = !name; this.box.replaceChildren(); this.kept = null; this.box.dataset.k = name || ''; for (const b of this.menu.children) b.setAttribute('aria-expanded', String(b.dataset.k === name)); if (!name) return;
    if (name === 'colour') { board.colours().catch(() => {}); this.box.append(this.picker()); } else this.refill(); const b = [...this.menu.children].find((x) => x.dataset.k === name); this.box.style.left = `${Math.max(8, Math.min(b.offsetLeft - 8, this.el.clientWidth - this.box.offsetWidth - 8))}px`; this.box.querySelector('input:not([type=text])')?.focus({ preventScroll: true });
  }
  /** What is left changes with every pick, and the counts with it: the ones there were stay until the new ones are here. */
  refill() {
    if (this.name === 'colour') { this.shown?.(); return; } const asked = board.offers(this.app.s.q.trim(), this.app.s.f), draw = (all) => { this.kept = all; this.name1(all); if (this.name && this.name !== 'colour') this[`_${this.name}`](all); }, known = board.known(asked);
    if (known) draw(known); else { const last = this.kept || board.offered(); if (last) draw(last); else this.box.replaceChildren(h('div.wait1', {}, Array.from({ length: 7 }, () => h('i')))); asked.then((all) => { if (asked === board.offers(this.app.s.q.trim(), this.app.s.f)) draw(all); }, () => {}); }
  }
  _tags(all) { this.list(all, 'tags', 'Search tags'); }
  _channels(all) { this.list(all, 'channels', 'Search channels'); }
  list(all, kind, label) {
    this.box.querySelector('.wait1')?.remove(); let input = this.box.querySelector('input'), box = this.box.querySelector('.flist'); const mine = this.f[kind] || [];
    if (!box) { input = h('input', { type: 'search', 'aria-label': label, placeholder: 'Search', autocomplete: 'off', spellcheck: 'false', oninput: () => { this.typed = input.value.toLowerCase(); this.list(this.kept, kind, label); } }); box = h('div.flist.scroll'); this.box.append(h('label.fsearch', {}, ico('search'), input), box); }
    const rows = all[kind].filter(({ k, w, n }) => (n || mine.some((o) => o.replace(/^-/, '') === k)) && w.toLowerCase().includes(this.typed)), at = box.scrollTop, on = document.activeElement?.closest?.('.fitem')?.dataset.k;
    box.replaceChildren(...rows.map(({ k, w, n }) => { const yes = mine.includes(k), no = mine.includes(`-${k}`); return h('div.fitem', { 'data-k': k, 'data-on': yes ? 'yes' : no ? 'no' : null, oncontextmenu: (e) => { e.preventDefault(); this.flip(kind, `-${k}`); } }, h('button.fpick', { 'aria-pressed': String(yes), onclick: () => this.flip(kind, no ? `-${k}` : k) }, h('span.box', {}, ico(no ? 'minus' : 'check')), h('span.w', {}, w), h('span.c', {}, n.toLocaleString('en'))), h('button.fnot', { 'aria-label': `Without ${w}`, title: `Without ${w}`, 'aria-pressed': String(no), onclick: () => this.flip(kind, `-${k}`), html: ico('minus').innerHTML })); }));
    box.scrollTop = at; if (on) box.querySelector(`.fitem[data-k="${CSS.escape(on)}"] .fpick`)?.focus({ preventScroll: true });
  }
  _look(all) {
    const on = document.activeElement?.dataset?.id; this.box.replaceChildren(...LOOK.map(([kind, name]) => h('section', { 'aria-label': name }, h('h3', {}, name), h('div.pills', {}, all[kind].map(({ k, w, n }) => { const yes = (this.f[kind] || []).includes(k); return h('button.pill', { 'data-id': `${kind} ${k}`, 'aria-pressed': String(yes), disabled: !n && !yes, onclick: () => this.flip(kind, k) }, w, h('span', {}, n)); })))));
    if (on) [...this.box.querySelectorAll('.pill')].find((b) => b.dataset.id === on)?.focus({ preventScroll: true });
  }
  _stars(all) {
    this.box.replaceChildren(...[5, 4, 3, 2, 1].map((k) => ({ k, n: all.stars.find((s) => s.k === k)?.n || all.stars.findLast((s) => s.k > k)?.n || 0 })).map(({ k, n }) => h('button.frate', { disabled: !n && this.f.stars !== k, 'aria-pressed': String(this.f.stars === k), 'aria-label': k < 5 ? `${k} or more` : '5', onclick: () => this.change({ ...this.f, stars: this.f.stars === k ? 0 : k }) }, stars(k), k < 5 && h('span.plus', {}, 'or more'), h('span.c', {}, n))));
  }

  // ---------- any colour ----------
  picker() {
    let t = this.f.colour ? toTone(this.f.colour) : [4, 0.8, 0.85]; const bar = h('div.hue', { role: 'slider', tabindex: '0', 'aria-label': 'Tone', 'aria-valuemin': '0', 'aria-valuemax': '360' }, h('i')), square = h('div.shades', { tabindex: '0', role: 'slider', 'aria-label': 'Light and colour' }, h('i')), hex = h('input', { type: 'text', 'aria-label': 'Code', maxlength: '7', spellcheck: 'false', autocomplete: 'off' });
    const show = () => { const c = toHex(t), f = this.f.colour; bar.firstChild.style.left = `${t[0] / 3.6}%`; bar.firstChild.style.background = `#${toHex([t[0], 0.8, 0.85])}`; bar.setAttribute('aria-valuenow', Math.round(t[0])); square.style.setProperty('--tone', `hsl(${t[0]} 100% 50%)`); Object.assign(square.firstChild.style, { left: `${t[1] * 100}%`, top: `${(1 - t[2]) * 100}%`, background: `#${c}` }); if (document.activeElement !== hex) hex.value = f ? `#${f}` : ''; for (const b of box.querySelectorAll('.sw')) b.setAttribute('aria-pressed', String(b.dataset.c === f)); };
    const send = (how) => { show(); this.app.tint(toHex(t), how); }, live = () => send('live'), end = () => { send('end'); }, exact = (c) => { t = toTone(c); this.app.tint(c, 'end'); show(); };
    drag(bar, (x) => { t = [Math.min(359.9, x * 360), t[1] < 0.2 ? 0.8 : t[1], t[2] < 0.25 ? 0.85 : t[2]]; live(); }, end); drag(square, (x, y) => { t = [t[0], x, 1 - y]; live(); }, end);
    const step = (e, fn) => { const d = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, 1], ArrowDown: [0, -1] }[e.key]; if (!d) return; e.preventDefault(); e.stopPropagation(); fn(d); end(); }, keep = (v) => Math.max(0, Math.min(1, v)); bar.addEventListener('keydown', (e) => step(e, ([x, y]) => { t[0] = (t[0] + (x || y) * 6 + 360) % 360; })); square.addEventListener('keydown', (e) => step(e, ([x, y]) => { t[1] = keep(t[1] + x * 0.05); t[2] = keep(t[2] + y * 0.05); }));
    hex.addEventListener('keydown', (e) => { e.stopPropagation(); const c = hex.value.trim().replace(/^#/, '').toLowerCase(); if (e.key === 'Escape') { hex.blur(); this.open(null); } if (e.key === 'Enter' && /^[0-9a-f]{6}$/.test(c)) exact(c); });
    const sw = (c, name) => h('button.sw', { style: `background:#${c}`, 'data-c': c, 'aria-label': name, title: name, onclick: () => (this.f.colour === c ? this.app.tint('', 'end') : exact(c)) });
    const box = h('div.picker', {}, bar, square, h('div.sws', {}, COLOURS.slice(0, 8).map(([n, c]) => sw(c, n[0].toUpperCase() + n.slice(1)))), h('div.sws', {}, GREYS.map((c, n) => sw(c, ['White', 'Light grey', 'Grey', 'Dark grey', 'Black'][n]))), h('div.code', {}, h('label.hex', {}, hex), 'EyeDropper' in window && btn('drop', 'Pick from the screen', () => new EyeDropper().open().then(({ sRGBHex }) => { const c = sRGBHex.startsWith('#') ? sRGBHex.slice(1) : sRGBHex.match(/\d+/g).slice(0, 3).map((n) => (+n).toString(16).padStart(2, '0')).join(''); exact(c.toLowerCase()); }, () => {}))));
    this.shown = () => { if (!this.app.dragging && this.f.colour && this.f.colour !== toHex(t)) t = toTone(this.f.colour); show(); }; show(); return box;
  }
}
