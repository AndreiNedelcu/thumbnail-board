// The pieces every screen is made of. No words that explain anything: a name for each control, and what each thumbnail says.
const I = {
  search: '<circle cx="11" cy="11" r="7"/><path d="m20 20-4-4"/>', save: '<path d="m19 21-7-4-7 4V5a2 2 0 0 1 2-2h10a2 2 0 0 1 2 2z"/>', x: '<path d="M18 6 6 18M6 6l12 12"/>', left: '<path d="m15 18-6-6 6-6"/>',
  inbox: '<path d="M22 12h-6l-2 3h-4l-2-3H2"/><path d="M5.5 5.1 2 12v6a2 2 0 0 0 2 2h16a2 2 0 0 0 2-2v-6l-3.5-6.9A2 2 0 0 0 16.8 4H7.2a2 2 0 0 0-1.7 1.1z"/>',
  copy: '<rect x="8" y="8" width="13" height="13" rx="2"/><path d="M4 16a2 2 0 0 1-1-1.7V5a2 2 0 0 1 2-2h9.3A2 2 0 0 1 16 4"/>',
  trash: '<path d="M4 6h16M18.5 6v13a2 2 0 0 1-2 2h-9a2 2 0 0 1-2-2V6M9 6V4a1 1 0 0 1 1-1h4a1 1 0 0 1 1 1v2"/>', check: '<path d="M20 6 9 17l-5-5"/>', undo: '<path d="M9 14 4 9l5-5"/><path d="M4 9h10.5a5.5 5.5 0 0 1 0 11H11"/>', clock: '<circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 2"/>',
  filter: '<path d="M3 5h18l-7 8.5V19l-4 2v-7.5z"/>', minus: '<path d="M5 12h14"/>', drop: '<path d="m13.5 6.5 4 4M12 8l4 4-8 8H4v-4zM14.5 5.5a2.1 2.1 0 0 1 3 0l1 1a2.1 2.1 0 0 1 0 3l-2 2-4-4z"/>',
  up: '<path d="M12 20V4M5 11l7-7 7 7"/>', right: '<path d="m9 18 6-6-6-6"/>', info: '<circle cx="12" cy="12" r="9"/><path d="M12 11v5M12 8h.01"/>',
  bulb: '<path d="M9.5 18h5M10.5 21h3M8.6 14.6a6 6 0 1 1 6.8 0c-.6.5-.9 1.1-.9 1.9h-5c0-.8-.3-1.4-.9-1.9z"/>', file: '<path d="M14 3H7a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2V8zM14 3v5h5M9 13h6M9 17h4"/>',
  shuffle: '<path d="M2 18h1.4c1.3 0 2.5-.6 3.3-1.7l6.1-8.6c.7-1.1 2-1.7 3.3-1.7H22M18 2l4 4-4 4M2 6h1.9c1.5 0 2.9.9 3.6 2.2M22 18h-5.9c-1.3 0-2.6-.7-3.3-1.8l-.5-.8M18 14l4 4-4 4"/>',
};
const STAR = '<svg class="i star" viewBox="0 0 24 24" aria-hidden="true"><path fill="currentColor" d="M12 2.6l2.8 5.9 6.4.8-4.7 4.4 1.2 6.4L12 17l-5.7 3.1 1.2-6.4L2.8 9.3l6.4-.8z"/></svg>';
export const icon = (n) => (n === 'star' ? STAR : n === 'youtube' ? '<svg class="i" viewBox="0 0 24 24" aria-hidden="true"><rect x="1" y="4" width="22" height="16" rx="5" fill="#f03"/><path d="m10 8.5 6 3.5-6 3.5z" fill="#fff"/></svg>'
  : `<svg class="i" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${I[n]}</svg>`);

/** h('button.b.go', { onclick, 'aria-label': … }, …children) */
export function h(name, props = {}, ...kids) {
  const [tag, ...cls] = name.split('.'), e = document.createElement(tag); if (cls.length) e.className = cls.join(' ');
  if (tag === 'button') e.type = 'button';
  for (const [k, v] of Object.entries(props)) {
    if (v === undefined || v === null || v === false) continue;
    if (k.startsWith('on')) e.addEventListener(k.slice(2), v); else if (k === 'html') e.innerHTML = v; else e.setAttribute(k, v === true ? '' : v);
  }
  e.append(...kids.flat(9).filter((k) => k !== null && k !== undefined && k !== false)); return e;
}
export const ico = (name) => h('span.ico', { html: icon(name) });
export const btn = (name, label, onclick, cls = '') => h(`button.ib${cls}`, { 'aria-label': label, title: label, html: icon(name), onclick });

/** A finger that goes sideways on it is ours: Safari scrolls with it, whatever touch-action says, unless it is told at the first move. */
export function sideways(el) {
  let x, y, ours; el.addEventListener('touchstart', (e) => { ({ clientX: x, clientY: y } = e.touches[0]); ours = null; }, { passive: true });
  el.addEventListener('touchmove', (e) => { const t = e.touches[0]; ours ??= e.touches.length === 1 && Math.abs(t.clientX - x) > Math.abs(t.clientY - y); if (ours && e.cancelable) e.preventDefault(); }, { passive: false });
  return el;
}

// ---- Colours: the ten of the search box, and the name of any other ----
export const COLOURS = [['red', 'e5383b'], ['orange', 'f3722c'], ['yellow', 'f9c80e'], ['green', '43aa5b'], ['blue', '2f7fe0'], ['purple', '8a4fd8'], ['pink', 'ee6fa8'], ['brown', '8a5a3b'], ['white', 'f2f2f3'], ['black', '17171a']];
const rgb = (hex) => [0, 2, 4].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255);
/** A tone as turn (0–360), how much colour and how much light (0–1), and back. */
export function toTone(hex) { const [r, g, b] = rgb(hex), M = Math.max(r, g, b), c = M - Math.min(r, g, b); const t = !c ? 0 : M === r ? ((g - b) / c) % 6 : M === g ? (b - r) / c + 2 : (r - g) / c + 4; return [(t * 60 + 360) % 360, M ? c / M : 0, M]; }
export function toHex([turn, much, light]) { return [5, 3, 1].map((n) => { const k = (n + turn / 60) % 6, v = light - light * much * Math.max(0, Math.min(k, 4 - k, 1)); return Math.round(v * 255).toString(16).padStart(2, '0'); }).join(''); }
export function colour(hex) {
  const [r, g, b] = [0, 2, 4].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255), M = Math.max(r, g, b), m = Math.min(r, g, b), c = M - m, l = (M + m) / 2;
  if (M < 0.17) return 'black';
  if (c < 0.12) return l > 0.82 ? 'white' : l < 0.2 ? 'black' : 'gray';
  const s = c / M, turn = M === r ? ((g - b) / c) % 6 : M === g ? (b - r) / c + 2 : (r - g) / c + 4, hue = (turn * 60 + 360) % 360;
  if (hue < 14 || hue >= 345) return s > 0.58 ? 'red' : hue >= 345 || l > 0.8 ? 'pink' : 'brown';
  if (hue < 42) return M < 0.62 || s < 0.45 ? 'brown' : 'orange';
  if (hue < 68) return M < 0.5 ? 'brown' : 'yellow';
  return hue < 170 ? 'green' : hue < 252 ? 'blue' : hue < 300 || l <= 0.55 ? 'purple' : 'pink';
}

// ---- Tags put by hand: `element-in-motion` reads “In motion” ----
const FAMILY = /^(style|mood|text|element|camera|subject|formation|topic|callout|backdrop|channel)-(?=.)/;
const cap = (t) => t[0].toUpperCase() + t.slice(1);
export const tagName = (tag) => cap(tag.replace(FAMILY, '').replace(/-/g, ' '));
export const slug = (text) => text.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 60);

// ---- The record: what is seen apart from what is interpreted. `find` searches for the word he clicks ----
const plain = (v) => [v].flat().filter((t) => /[\p{L}\p{N}]/u.test(t || '')).map((t) => t.replace(/_/g, ' '));
const strongest = (grades, n) => Object.entries(grades || {}).filter(([, v]) => v >= 2).sort((a, b) => b[1] - a[1]).slice(0, n).map(([k]) => k);
export function facts(record, find) {
  const { seen, read } = record || {}; if (!seen || !read) return [];
  const says = (name, value) => { const l = plain(value); return l.length > 0 && [h('dt', {}, name), h('dd', {}, cap(l.join(', ')))]; };
  const words = (name, value, by = ',') => { const l = plain(value); return l.length > 0 && [h('dt', {}, name), h('dd', {}, l.map((t, n) => [h('button', { 'aria-label': t, onclick: () => find(t) }, n ? t : cap(t), n < l.length - 1 && by), ' ']))]; };
  const lists = [['Seen', words('Text', seen.text?.slice(0, 4).map((t) => t.literal), ' /'), says('People', seen.people?.main?.map((p) => p.en)), words('Objects', seen.objects?.slice(0, 5).map((o) => o.en)), words('Background', seen.background?.en), words('Layout', seen.layout?.type), words('Marks', seen.marks)],
    ['Read', says('Idea', read.en), words('Style', strongest(read.style, 3)), words('Mood', strongest(read.mood, 2))]];
  return lists.map(([name, ...rows]) => h('dl.facts', { 'aria-label': name }, rows)).filter((dl) => dl.children.length);
}
