// Inspiration for a video: he gives a script and gets visual ideas, each with thumbnails of his own board. His Mac does the work
// (tools/v2-inspire.py): this asks, waits and shows. What he writes and what comes back stay in memory: nothing of it is kept in the browser.
import { mine, hold } from './api.js';
import * as board from './board.js';
import { h, ico, btn } from './parts.js';
import { picture, begin } from './pictures.js';

const still = matchMedia('(prefers-reduced-motion:reduce)'), ROWS = 3, EVERY = 1300, OFF = 8000;
const asks = new Map(), WHY = { limit: 'Claude limit reached', gone: 'Script not found' }; // what is known of each one; and why it failed, when there is something to say
/** The thumbnails of one idea, or null while they are not here. */
export const idea = (id, n) => asks.get(id)?.ideas[n] || null;
export const answer = async (id) => { const a = await mine(`/inspire?id=${encodeURIComponent(id)}`); asks.set(id, a); return a; };
/** Too long to be a search: a script. */
export const long = (text) => text.trim().length > 280;

// ---- A file: plain text, or what a .docx says ----
export const readable = (item) => item.kind === 'file' && (!item.type || /^text\/|wordprocessingml/.test(item.type));
export async function words(file) {
  const title = file.name.replace(/\.[^.]+$/, ''), kind = file.name.split('.').pop().toLowerCase(); if (!/^(txt|md|srt|vtt|docx)$/.test(kind)) throw new Error('kind');
  return { title, text: kind === 'docx' ? await docx(await file.arrayBuffer()) : await file.text() };
}
async function docx(buffer) { // a zip: its list is at the end, and the text in word/document.xml
  const b = new DataView(buffer), two = (p) => b.getUint16(p, true), four = (p) => b.getUint32(p, true); let end = b.byteLength - 22; while (end > 0 && four(end) !== 0x06054b50) end--;
  for (let at = four(end + 16), n = two(end + 10); n--; at += 46 + two(at + 28) + two(at + 30) + two(at + 32)) {
    if (new TextDecoder().decode(new Uint8Array(buffer, at + 46, two(at + 28))) !== 'word/document.xml') continue;
    const from = four(at + 42), start = from + 30 + two(from + 26) + two(from + 28), part = new Blob([buffer.slice(start, start + four(at + 20))]);
    const xml = new DOMParser().parseFromString(await new Response(two(at + 10) ? part.stream().pipeThrough(new DecompressionStream('deflate-raw')) : part).text(), 'text/xml');
    return [...xml.getElementsByTagName('w:p')].map((p) => [...p.getElementsByTagName('*')].map((e) => ({ 'w:t': e.textContent, 'w:tab': '\t', 'w:br': '\n' })[e.nodeName] || '').join('')).join('\n');
  }
  throw new Error('docx');
}

function when(at) {
  if (!at) return '';
  const d = new Date(/^\d{4}-\d\d-\d\d$/.test(at) ? `${at}T00:00` : at), days = Math.round((new Date().setHours(0, 0, 0, 0) - new Date(d).setHours(0, 0, 0, 0)) / 864e5); if (Number.isNaN(days)) return '';
  return days < 1 ? 'Today' : days < 2 ? 'Yesterday' : new Intl.DateTimeFormat('en', { day: 'numeric', month: 'short', ...(d.getFullYear() !== new Date().getFullYear() && { year: 'numeric' }) }).format(d);
}

export class Inspire {
  constructor(app) {
    this.app = app; this.all = null; this.at = 0; this.gone = new Set(); this.every = false; this.names = []; // gone: taken away, while it can be undone. every: all of his videos, not only the last ones
    this.text = h('textarea', { 'aria-label': 'Script', placeholder: 'Script', spellcheck: 'false', oninput: () => this.ready() }); this.send = h('button.b.go', { disabled: true, onclick: () => this.give({ text: this.text.value }, this.send) }, 'Find ideas');
    this.file = h('input', { type: 'file', accept: '.txt,.md,.srt,.vtt,.docx', hidden: true, onchange: () => { this.take(this.file.files[0]); this.file.value = ''; } }); this.off = h('span.off1', { hidden: true }, 'Mac off'); this.videos = h('section.ivids'); this.before = h('section.ibefore');
    this.desk = h('div.desk', {}, h('h1', {}, 'Ideas', this.off), h('div.iway', {}, this.videos, h('div.script', {}, this.text, h('div.ibar', {}, btn('file', 'Open a file', () => this.file.click()), this.file, this.send))), this.before);
    this.sheet = h('div.irows', { 'aria-live': 'polite' }); this.el = h('main.inspire', { hidden: true }, this.desk, this.sheet); this.head = h('header.ihead', { hidden: true }); this.dropping();
  }
  get s() { return this.app.s; }
  get on() { return this.s.view === 'inspire'; }

  // ---------- giving it ----------
  ready() { this.send.disabled = !this.text.value.trim(); }
  async give(body, from) {
    if (this.giving || (body.text !== undefined && !body.text.trim())) return; this.giving = true; from?.classList.add('giving');
    try {
      const { id } = await mine('/inspire', body); if (!asks.has(id)) asks.set(id, { id, title: body.title || '', state: 'waiting', video: '', ideas: [] }); if (body.text === this.text.value) { this.text.value = ''; this.ready(); }
      this.app.asked1(id);
    } catch (error) { if (error.status !== 401) error.status === 413 ? this.app.say('Too long') : this.app.say(error.status ? 'Not sent' : 'No connection', () => this.give(body, from), 'Retry'); } finally { this.giving = false; from?.classList.remove('giving'); }
  }
  /** Once more, one that failed. */
  async again(id) {
    if (this.giving) return; this.giving = true; try { await mine('/inspire', { again: id }); asks.set(id, { ...asks.get(id), state: 'waiting', error: undefined, ideas: [] }); if (this.s.ask === id) this.show(); }
    catch (error) { if (error.status !== 401) this.app.say(error.status ? 'Not sent' : 'No connection', () => this.again(id), 'Retry'); } finally { this.giving = false; }
  }
  async take(file) { if (!file) return; let found; try { found = await words(file); } catch (error) { this.app.say(error.message === 'kind' ? 'Only .txt, .md, .srt, .vtt or .docx' : 'Not readable'); return; } if (found.text.trim()) this.give(found, this.send); else this.app.say('It is empty'); }
  /** A script dropped anywhere on the page, or pasted where nothing else is being written. */
  dropping() {
    const root = this.app.root, ours = (e) => [...(e.dataTransfer?.items || [])].some(readable), clear = () => root.classList.remove('dropping');
    addEventListener('dragover', (e) => { if (!ours(e)) return; e.preventDefault(); e.dataTransfer.dropEffect = 'copy'; root.classList.add('dropping'); clearTimeout(this.over); this.over = setTimeout(clear, 400); });
    addEventListener('drop', (e) => { if (!ours(e)) return; e.preventDefault(); clear(); this.take([...e.dataTransfer.files][0]); });
    addEventListener('paste', (e) => { const to = e.target, text = e.clipboardData?.getData('text/plain') || ''; if (!long(text) || (to.matches?.('input,textarea') && to !== this.app.input)) return; e.preventDefault(); if (this.app.asking) this.app.close(true); this.give({ text }, this.app.seek); });
  }

  // ---------- on the screen ----------
  show(y) {
    const id = this.s.ask; this.el.hidden = false; this.desk.hidden = !!id; this.sheet.hidden = !id; clearTimeout(this.next);
    if (!id) { this.lists(); this.load(); } else { this.rows(); if (y && !asks.get(id)?.ideas.length) this.y = y; this.follow(id); }
  }
  hide() { this.el.hidden = true; clearTimeout(this.next); this.calm(); }
  async load() { try { this.all = await mine('/inspire'); this.at = Date.now(); } catch (error) { if (error.status === 401 && this.on) this.app.home(); else if (this.on && !this.all) this.app.say('No connection', () => this.load(), 'Retry'); return; } this.off.hidden = this.all.on !== false; if (this.on && !this.s.ask) this.lists(); }
  lists() {
    const { videos = [], items: all = [] } = this.all || {}, items = all.filter((x) => !this.gone.has(x.id)), few = this.app.phone ? 4 : 8, some = this.every || videos.length <= few + 1 ? videos : videos.slice(0, few - 1), row = (cls, w, at, fn, ...more) => h(`div.iline${cls}`, {}, h('button.w', { onclick: (e) => fn(e.currentTarget) }, h('span', {}, w), h('span.at', {}, at)), ...more);
    this.videos.replaceChildren(...(videos.length ? [h('h2', {}, 'Your videos'), h('div.ilist', {}, some.map((v) => row('', v.w, when(v.at), (b) => this.give({ video: v.k }, b))), some.length < videos.length && h('div.iline', {}, h('button.w.more2', { onclick: () => { this.every = true; this.lists(); this.videos.querySelectorAll('.w')[some.length]?.focus({ preventScroll: true }); } }, h('span', {}, 'More'), h('span.at', {}, videos.length - some.length))))] : [])); this.desk.classList.toggle('bare', !!this.all && !videos.length);
    this.before.replaceChildren(...(items.length ? [h('h2', {}, 'Before'), h('div.ilist', {}, items.map((x) => row(`.${x.state}`, x.title || 'Untitled', { waiting: 'Waiting', working: 'Working', failed: 'Failed' }[x.state] || when(x.at), () => this.app.go({ ask: x.id }), btn('x', 'Take away', () => this.forget(x.id), '.gone1'))))] : []));
  }
  /** Out of the list at once, and gone for good when he can no longer undo it. */
  forget(id) {
    const line = [...this.before.querySelectorAll('.gone1')].indexOf(document.activeElement), back = () => { this.gone.delete(id); if (this.on && !this.s.ask) this.lists(); }; this.gone.add(id); this.lists(); if (line >= 0) { const l = this.before.querySelectorAll('.gone1'); l[Math.min(line, l.length - 1)]?.focus({ preventScroll: true }); }
    const held = hold('/inspire/forget', { id }, { ms: 5000, sent: () => asks.delete(id), failed: (error) => { back(); if (error.status !== 401) this.app.say('Not taken away'); } }); this.app.say('Taken away', () => { if (held.undo()) back(); });
  }

  /** Asks again until it has ended. When his Mac is off there is no hurry. */
  async follow(id) {
    const now = () => this.on && this.s.ask === id, over = (a) => a && /done|failed/.test(a.state); if (over(asks.get(id))) return; if (document.hidden) { this.next = setTimeout(() => this.follow(id), EVERY); return; }
    try { const a = await answer(id); if (!over(a) && Date.now() - this.at > 4000) await this.load(); } catch (error) { if (now() && error.status === 401) { this.app.home(); return; } if (now() && /400|404/.test(error.status)) { this.app.go({ ask: null }, true); return; } }
    if (!now()) return; this.rows(); if (this.y && asks.get(id)?.ideas.length) { scrollTo(0, this.y); this.y = 0; } if (!over(asks.get(id))) this.next = setTimeout(() => this.follow(id), this.all?.on === false ? OFF : EVERY);
  }
  rows() {
    const id = this.s.ask, a = asks.get(id) || { title: '', video: '', ideas: [], state: 'waiting' }, key = `${id} ${this.app.columns} ${board.edition}`, names = a.ideas.map((x) => x.name), fresh = this.key !== key || this.names.some((w, i) => w !== names[i]); this.names = names; if (fresh) { this.key = key; this.shown = 0; this.pools = []; this.sets = []; this.top = h('header.itop'); this.sheet.replaceChildren(this.top); }
    const says = `${a.title}|${a.video}`; if (this.top.dataset.says !== says) { this.top.dataset.says = says; this.top.replaceChildren(h('h1', {}, a.title), h('p', {}, a.video)); }
    const quick = fresh || still.matches; // an idea already on the screen, with more thumbnails now
    for (let i = 0; i < this.shown; i++) if (this.sets[i] !== a.ideas[i].ids.join()) this.sheet.querySelector(`[data-idea="${i}"]`)?.replaceWith(this.row(a.ideas[i], i));
    for (; this.shown < a.ideas.length; this.shown++) { const row = this.row(a.ideas[this.shown], this.shown), old = this.sheet.querySelector('.iwait'); old ? old.replaceWith(row) : this.sheet.append(row); if (!quick) [...row.querySelectorAll('.t')].slice(0, this.app.columns).forEach((t, i) => t.animate([{ opacity: 0, transform: 'scale(.94)' }, { opacity: 1, transform: 'none' }], { duration: 220, delay: i * 30, easing: 'cubic-bezier(.2,.8,.2,1)', fill: 'backwards' })); }
    const over = /done|failed/.test(a.state), want = over ? 0 : Math.max(1, ROWS - a.ideas.length), left = [...this.sheet.querySelectorAll('.iwait')]; left.slice(want).forEach((e) => e.remove()); for (let i = left.length; i < want; i++) this.sheet.append(this.wait());
    const off = !over && this.all?.on === false; this.sheet.classList.toggle('mac', off); const first = this.sheet.querySelector('.iwait'); if (first) first.firstChild.textContent = off ? 'Mac off' : '';
    this.sheet.querySelector('.inone')?.remove(); if (over && !a.ideas.length) this.sheet.append(h('div.inone', {}, h('h2', {}, WHY[a.error] || 'No ideas'), a.state === 'failed' && h('button.b', { onclick: () => this.again(id) }, 'Try again')));
    over || off ? this.calm() : this.look();
  }
  row({ name, why, ids }, n) {
    this.sets[n] = ids.join(); const pool = this.pools[n] ||= new Map(), here = ids.filter((id) => board.get1(id));
    return h('section.idea1', { 'data-idea': n, 'aria-label': name, hidden: board.whole && !here.length }, h('button.ihd', { onclick: () => this.app.go({ view: 'board', idea: n }) }, h('h2', {}, name), h('p', {}, why), h('span.all1', {}, here.length, ico('right'))),
      h('div.irow', {}, here.slice(0, 12).map((id) => { const e = this.app.tile(id, pool), img = e.querySelector('img[data-src]'); if (img) { img.loading = 'lazy'; begin(img); } return e; })));
  }

  // ---------- the wait: his own board going by, as if somebody were looking through it ----------
  wait() { this.row1 = []; for (let i = 0; i < this.app.columns; i++) this.row1.push(this.passing(h('div.t'))); const row = h('section.iwait', { 'aria-hidden': 'true' }, h('div.ihd'), h('div.irow', {}, this.row1)); this.row1 = null; return row; }
  passing(e) {
    const all = board.all(); if (!all.length) return e; if (this.deck?.length !== 48) this.deck = Array.from({ length: 48 }, () => all[Math.floor(Math.random() * all.length)]); // always the same few: they are light and already here
    const there = new Set([...this.sheet.querySelectorAll('.iwait .t'), ...(this.row1 || [])].map((t) => t.dataset.n)), free = this.deck.map((_, i) => i).filter((i) => !there.has(String(i))), i = free[Math.floor(Math.random() * free.length)] ?? 0, x = this.deck[i], img = picture({ ...x, t: '' }, 320); e.dataset.n = i; e.style.background = `#${x.k || '1a1a1c'}`; e.replaceChildren(img); return e;
  }
  look() {
    if (this.looking || still.matches) return; let last = null; this.looking = setInterval(() => {
      if (document.hidden) return; const all = [...this.sheet.querySelectorAll('.iwait .t')], e = all.filter((t) => t !== last)[Math.floor(Math.random() * (all.length - 1))]; if (!e) return; last?.classList.remove('now1'); this.passing(e).classList.add('now1'); last = e;
    }, 260);
  }
  calm() { clearInterval(this.looking); this.looking = 0; }

  // ---------- one idea on the wall ----------
  crown() { const { ask, idea: n } = this.s, a = ask && n !== null && this.el.hidden ? idea(ask, n) : null; this.head.hidden = !a; if (a) this.head.replaceChildren(h('h1', {}, a.name), h('p', {}, a.why)); }
  /** The arrows of the keyboard, from one thumbnail to another. */
  step(x, y) {
    const rows = [...this.sheet.querySelectorAll('.idea1:not([hidden])')].map((r) => [...r.querySelectorAll('.t > .open')].slice(0, this.app.columns)), on = document.activeElement, r = rows.findIndex((l) => l.includes(on)), c = r < 0 ? 0 : rows[r].indexOf(on), to = r < 0 ? rows[0]?.[0] : rows[r + y]?.[Math.min(c + x, (rows[r + y]?.length || 1) - 1)];
    if (to) { to.focus({ preventScroll: true }); to.scrollIntoView({ block: 'nearest' }); }
  }
}
