// What the three directions share: the look of Reel Studio, the data, the search, the record of a thumbnail and the
// keyboard. Each direction is a custom element that adapts to its own box, so the same one is the computer and the phone.
window.TB = (() => {
  const BASE = 'prototypes/';
  let D = null; const by = new Map(), docs = new Map();

  // ---------- data ----------
  async function load() {
    if (D) return D;
    const d = await fetch(BASE + 'data.json').then((r) => r.json());
    for (const x of [...d.items, ...d.inbox]) by.set(x.id, x);
    const [onBoard, inInbox] = [['plN7JMbadRg', 'q6fgVVmdpgY'], ['_c2e1NcI3Sc']];
    const test = (id, like) => { const t = d.tests[id]; return t.v.map((v, n) => { const near = by.get(like); const x = { ...near, id: v, video: id, ab: 'ABC'[n], all: t.v, t: t.t, c: t.c, n: t.n, s: 0, g: [], w: '', r: null, sim: [near.id, ...near.sim] }; by.set(v, x); return x; }); };
    const people = d.items.filter((x) => (x.r?.people || []).length || x.g.includes('mood-happy')).map((x) => x.id);
    onBoard.forEach((id, n) => d.items.splice(9 + n * 14, 0, ...test(id, people[n] || d.items[n].id)));
    inInbox.forEach((id) => d.inbox.splice(3, 0, ...test(id, people[2] || d.items[2].id)));
    for (const x of by.values()) index(x);
    return (D = d);
  }
  const get = (id) => by.get(id);
  // the pictures travel in packs, small ones and the 1280 copies, because the page they are published in takes few files
  const packs = new Map(), here = new Map();
  const pack = (name) => { if (!packs.has(name)) packs.set(name, fetch(`${BASE}img/${name}.json`).then((r) => r.json()).then((p) => { if (name[0] === 's') for (const i in p) here.set(i, p[i]); return p; }).catch(() => ({}))); return packs.get(name); };
  const small = async (id) => here.get(id) || (await pack(`small-${D.small[id]}`))[id];
  const big = async (id) => (D.big[id] === undefined ? null : (await pack(`big-${D.big[id]}`))[id]); // where there is one
  const fill = (img, id) => { const u = here.get(id); if (u) img.src = u; else small(id).then((u) => { if (u && !img.getAttribute('src')) img.src = u; }); };

  // ---------- search: Spanish or English, words on the picture, things in it, colours ----------
  const fold = (s) => String(s || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();
  const stem = (w) => (w.length > 4 ? w.replace(/(ando|iendo|ings?|ed|adas?|ados?|es|as|os|s|a|o|e)$/, '') : w);
  const STOP = new Set('un una unos unas en de del con su a que y the with el la los las al an of on in and to is por para'.split(' '));
  const COLOURS = [['red', 'e5383b', 'rojo roja rojos rojas red'], ['orange', 'f3722c', 'naranja naranjas orange'], ['yellow', 'f9c80e', 'amarillo amarilla amarillos amarillas yellow'], ['green', '43aa5b', 'verde verdes green'],
    ['blue', '2f7fe0', 'azul azules blue'], ['purple', '8a4fd8', 'morado morada violeta purple'], ['pink', 'ee6fa8', 'rosa rosas pink'], ['brown', '8a5a3b', 'marron marrones brown'], ['white', 'f2f2f3', 'blanco blanca blancos blancas white'], ['black', '17171a', 'negro negra negros negras black']];
  const colourOf = new Map(COLOURS.flatMap(([n, , w]) => w.split(' ').map((x) => [x, n])));
  function nameOf(hex) {
    const [r, g, b] = [0, 2, 4].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255), M = Math.max(r, g, b), m = Math.min(r, g, b), c = M - m, l = (M + m) / 2;
    if (M < .17) return 'black'; if (c < .12) return l > .82 ? 'white' : l < .2 ? 'black' : 'grey';
    let h = M === r ? ((g - b) / c) % 6 : M === g ? (b - r) / c + 2 : (r - g) / c + 4; h = (h * 60 + 360) % 360; const s = c / M;
    if (h < 14 || h >= 345) return s > .58 ? 'red' : h >= 345 || l > .8 ? 'pink' : 'brown'; if (h < 42) return M < .62 || s < .45 ? 'brown' : 'orange';
    if (h < 68) return M < .5 ? 'brown' : 'yellow'; if (h < 170) return 'green'; if (h < 252) return 'blue'; if (h < 300) return 'purple'; return l > .55 ? 'pink' : 'purple';
  }
  const tagName = (t) => { const s = t.replace(/^[a-z]+-/, '').replace(/-/g, ' '); return s[0].toUpperCase() + s.slice(1); };
  function index(x) {
    const r = x.r || {}, words = new Map(), add = (text, w) => { for (const t of fold(text).match(/[a-z0-9]+/g) || []) { const k = stem(t); words.set(k, Math.max(words.get(k) || 0, w)); } };
    add(x.t, .6); add(x.c, .6); add(x.g.map(tagName).join(' '), 1.2); add(r.find, 1.6); add([r.idea, r.background, ...(r.style || []), ...(r.mood || []), ...(r.marks || [])].join(' ').replace(/_/g, ' '), 1.2);
    add([r.what, ...(r.objects || []), ...(r.people || [])].join(' '), 2.4); add(x.w, 2.2); add((r.text || []).join(' '), 3);
    const colour = {}; for (const [hex, share] of x.p) { const n = nameOf(hex); colour[n] = (colour[n] || 0) + share; }
    docs.set(x.id, { words, colour });
  }
  function search(q, among) {
    const ids = among || D.items.map((x) => x.id), all = (fold(q).match(/[a-z0-9]+/g) || []).filter((w) => !STOP.has(w));
    if (!all.length) return ids;
    const cols = all.filter((w) => colourOf.has(w)).map((w) => colourOf.get(w)), words = all.filter((w) => !colourOf.has(w)).map(stem);
    const df = words.map((w) => ids.filter((i) => hit(docs.get(i).words, w)).length);
    const scored = ids.map((i, n) => {
      const d = docs.get(i); let s = 0, found = 0;
      words.forEach((w, k) => { const h = hit(d.words, w); if (h) { found++; s += h * Math.log(1 + ids.length / (1 + df[k])); } });
      cols.forEach((c) => { const v = d.colour[c] || 0, named = hit(d.words, stem(c)); if (v > .1 || (words.length && named)) { found++; s += v * 6 + (words.length ? named : 0); } });
      return [i, found === all.length ? s : 0, n];
    });
    return scored.filter((r) => r[1] > .9).sort((a, b) => b[1] - a[1] || a[2] - b[2]).map((r) => r[0]);
  }
  const hit = (m, w) => { if (m.has(w)) return m.get(w); if (w.length < 4) return 0; for (const [k, v] of m) if (k.startsWith(w)) return v * .7; return 0; };
  const WORDS = ['Arrow', 'Before after', 'Chart', 'Phone', 'Money', 'Eye', 'Illustration', 'Laptop', 'Minimal', 'Logo', 'Brain', 'Whiteboard', 'Fire', 'Question'];
  const words = (n = 8) => WORDS.map((w) => [w, search(w)]).filter(([, r]) => r.length > 3).slice(0, n);

  // ---------- pieces ----------
  const I = {
    search: '<circle cx="11" cy="11" r="7"/><path d="m20 20-4-4"/>', save: '<path d="m19 21-7-4-7 4V5a2 2 0 0 1 2-2h10a2 2 0 0 1 2 2z"/>', x: '<path d="M18 6 6 18M6 6l12 12"/>', left: '<path d="m15 18-6-6 6-6"/>', right: '<path d="m9 18 6-6-6-6"/>',
    inbox: '<path d="M22 12h-6l-2 3h-4l-2-3H2"/><path d="M5.5 5.1 2 12v6a2 2 0 0 0 2 2h16a2 2 0 0 0 2-2v-6l-3.5-6.9A2 2 0 0 0 16.8 4H7.2a2 2 0 0 0-1.7 1.1z"/>', copy: '<rect x="8" y="8" width="13" height="13" rx="2"/><path d="M4 16a2 2 0 0 1-1-1.7V5a2 2 0 0 1 2-2h9.3A2 2 0 0 1 16 4"/>',
    trash: '<path d="M4 6h16M18.5 6v13a2 2 0 0 1-2 2h-9a2 2 0 0 1-2-2V6M9 6V4a1 1 0 0 1 1-1h4a1 1 0 0 1 1 1v2"/>', check: '<path d="M20 6 9 17l-5-5"/>', plus: '<path d="M5 12h14M12 5v14"/>', minus: '<path d="M5 12h14"/>', large: '<path d="M15 3h6v6M9 21H3v-6M21 3l-7 7M3 21l7-7"/>',
    shuffle: '<path d="M2 18h1.4c1.3 0 2.5-.6 3.3-1.7l6.1-8.6c.7-1.1 2-1.7 3.3-1.7H22M18 2l4 4-4 4M2 6h1.9c1.5 0 2.9.9 3.6 2.2M22 18h-5.9c-1.3 0-2.6-.7-3.3-1.8l-.5-.8M18 14l4 4-4 4"/>',
    clock: '<circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 2"/>', down: '<path d="m6 9 6 6 6-6"/>',
    grid: '<rect x="3" y="4" width="8" height="7" rx="1.5"/><rect x="13" y="4" width="8" height="7" rx="1.5"/><rect x="3" y="13" width="8" height="7" rx="1.5"/><rect x="13" y="13" width="8" height="7" rx="1.5"/>',
  };
  const icon = (n) => n === 'youtube' ? '<svg class="i" viewBox="0 0 24 24" aria-hidden="true"><rect x="1" y="4" width="22" height="16" rx="5" fill="#f03"/><path d="m10 8.5 6 3.5-6 3.5z" fill="#fff"/></svg>' : `<svg class="i" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${I[n]}</svg>`;
  function h(sel, props = {}, ...kids) {
    const [tag, ...cls] = sel.split('.'), e = document.createElement(tag || 'div'); if (cls.length) e.className = cls.join(' ');
    for (const [k, v] of Object.entries(props)) { if (v === undefined || v === null || v === false) continue; if (k.startsWith('on')) e.addEventListener(k.slice(2), v); else if (k === 'html') e.innerHTML = v; else if (k === 'style') e.style.cssText = v; else if (k in e && k !== 'list' && typeof v !== 'string') e[k] = v; else e.setAttribute(k, v === true ? '' : v); }
    e.append(...kids.flat(9).filter((k) => k !== null && k !== undefined && k !== false)); return e;
  }
  const btn = (name, label, fn, cls = '') => h('button.ib' + cls, { type: 'button', 'aria-label': label, title: label, html: icon(name), onclick: fn });
  function pic(id, late) { // late: whoever asks for it fills it when it comes into sight
    const i = h('img', { alt: get(id).t, decoding: 'async', draggable: 'false' }); if (late) i.dataset.late = id; else fill(i, id);
    if (late || !i.getAttribute('src') || !i.complete) { i.classList.add('wait'); i.addEventListener('load', () => i.classList.remove('wait'), { once: true }); } return i;
  }
  function large(id) { const i = pic(id); big(id).then((b) => { if (!b) return; const n = new Image(); n.src = b; n.decode().then(() => { i.src = b; }, () => {}); }); return i; }

  // ---------- the look: Reel Studio's values, by name ----------
  const CSS = `
:host{display:block;position:relative;overflow:hidden;color-scheme:dark;
--bg:#09090a;--panel:#121213;--area:#161617;--fill-1:#1a1a1c;--fill-2:#222224;--fill-3:#2a2a2c;--fill-4:#3a3a3d;--line:#232326;--line-2:#2b2b2e;--line-strong:#3a3a3d;--edge:rgba(255,255,255,.15);
--text:#fff;--text-2:#e3e4e6;--text-3:#959597;--text-4:#626366;--accent:#fff;--on-accent:#09090a;--ok:#4cc38a;--ok-soft:#16302a;--bad:#ff6b6b;--bad-text:#ffb3b3;
--glass:rgba(46,47,52,.72);--glass-dense:rgba(56,57,62,.9);--blur:blur(18px) saturate(160%);--glass-hover:rgba(255,255,255,.1);--shadow:0 14px 36px rgba(0,0,0,.5);--scrim:rgba(0,0,0,.62);--play:rgba(9,9,10,.72);
--quick:.15s;--move:.2s;--curve:cubic-bezier(.2,.8,.2,1)}
*{box-sizing:border-box;min-width:0}[hidden]{display:none!important}
.app{position:absolute;inset:0;container:app/size;overflow:hidden;background:var(--bg);color:var(--text);font:400 13px/18px -apple-system,BlinkMacSystemFont,"SF Pro Text","Inter","Segoe UI",sans-serif;letter-spacing:-.01em;-webkit-font-smoothing:antialiased;text-align:left}
.app>.fit{position:absolute;inset:0}
button,input{font:inherit;letter-spacing:inherit;color:inherit}button{margin:0;padding:0;border:0;background:none;cursor:pointer;-webkit-tap-highlight-color:transparent;touch-action:manipulation}
h1,h2,h3,p,dl,dd,dt{margin:0;font:inherit}img{display:block;min-height:0;overflow:hidden;color:transparent;-webkit-user-drag:none;user-select:none}
:focus{outline:0}:focus-visible{outline:2px solid var(--accent);outline-offset:2px}
.i{width:16px;height:16px;display:block;flex:none}
.scroll{overflow-y:auto;overscroll-behavior:contain;scrollbar-width:thin;scrollbar-color:var(--fill-4) transparent}
.ib{display:grid;place-items:center;flex:none;width:32px;height:32px;border-radius:8px;color:var(--text-2);transition:background var(--quick),color var(--quick)}
.ib:hover{background:var(--fill-3);color:var(--text)}.ib:active{background:var(--fill-4)}.ib.on .i{fill:currentColor}.ib.on{color:var(--text)}
.b{display:inline-flex;align-items:center;justify-content:center;gap:6px;height:32px;padding:0 12px;border-radius:8px;background:var(--fill-3);color:var(--text-2);font-weight:500;white-space:nowrap;font-variant-numeric:tabular-nums;transition:background var(--quick),color var(--quick),transform .12s var(--curve)}
.b:hover{background:var(--fill-4);color:var(--text)}.b:active{transform:scale(.97)}.b.go{background:var(--accent);color:var(--on-accent)}.b.go:hover{background:var(--text-2)}.b:disabled{opacity:.45;pointer-events:none}
.glass{background:var(--glass);backdrop-filter:var(--blur);-webkit-backdrop-filter:var(--blur);border:1px solid var(--edge);box-shadow:var(--shadow)}
.glass .ib:hover,.glass .b:not(.go):hover{background:var(--glass-hover)}.glass .ib:active{background:rgba(255,255,255,.18)}
.count{display:inline-block;min-width:18px;height:18px;padding:0 6px;border-radius:999px;background:var(--accent);color:var(--on-accent);font-size:12px;font-weight:600;line-height:18px;text-align:center;font-variant-numeric:tabular-nums}
/* a thumbnail */
.t{position:relative;display:block;width:100%;aspect-ratio:16/9;overflow:hidden;border-radius:var(--r,6px);background:var(--fill-1)}
.t img{width:100%;height:100%;object-fit:cover;transition:opacity var(--quick)}
.t .open{position:absolute;inset:0;border-radius:inherit;z-index:1}.t .open:focus-visible{outline-offset:-4px;outline-width:2px;box-shadow:inset 0 0 0 2px var(--accent),inset 0 0 0 4px #09090a}
.t .open::after{content:"";position:absolute;inset:0;border-radius:inherit;box-shadow:inset 0 0 0 1px rgba(255,255,255,.07);transition:box-shadow var(--quick)}.t:hover .open::after{box-shadow:inset 0 0 0 2px rgba(255,255,255,.9)}
.t .keep{position:absolute;z-index:2;top:8px;right:8px;width:32px;height:32px;border-radius:8px;background:var(--play);color:var(--text);opacity:0}.t .keep:hover{background:#09090a}.t:hover .keep,.t .keep:focus-visible,.t .keep.on{opacity:1}
.t .ab{position:absolute;z-index:2;left:8px;top:8px;height:20px;min-width:20px;padding:0 6px;border-radius:6px;background:var(--play);color:var(--text);font-size:12px;font-weight:600;line-height:20px;text-align:center;pointer-events:none}
.t img.wait,.hold .t img,.hold .hero img,.hold .card img{opacity:0}
.x{position:absolute;z-index:2;left:8px;bottom:8px;height:20px;padding:0 6px;border-radius:6px;background:var(--ok-soft);color:var(--ok);font-size:12px;font-weight:600;line-height:20px;font-variant-numeric:tabular-nums;pointer-events:none}.x.low{background:var(--fill-3);color:var(--text-3)}
/* the record of one */
.rec{display:flex;flex-direction:column;gap:20px}.rec h2{font-size:18px;font-weight:600;line-height:24px;letter-spacing:-.02em;text-wrap:pretty;overflow-wrap:anywhere}
.by{display:flex;justify-content:space-between;gap:16px;margin-top:6px;color:var(--text-3)}.by button{color:inherit;text-align:left;border-radius:4px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}.by button:hover{color:var(--text)}.by span{flex:none;font-variant-numeric:tabular-nums}
.acts{display:flex;gap:8px;align-items:center}.acts .ib{background:var(--fill-3)}.acts .ib:hover{background:var(--fill-4)}.acts .end{margin-left:auto}
.pal{display:flex;height:32px;gap:2px;border-radius:8px;overflow:hidden}.pal button{flex:1 1 0;min-width:24px;position:relative}.pal button::before{content:"";position:absolute;inset:0;box-shadow:inset 0 0 0 1px rgba(255,255,255,.12)}.pal button:first-child::before{border-radius:8px 0 0 8px}.pal button:last-child::before{border-radius:0 8px 8px 0}.pal button:hover::after{content:"";position:absolute;inset:0;box-shadow:inset 0 0 0 2px #fff}.pal button:focus-visible{outline-offset:-4px;box-shadow:inset 0 0 0 2px #fff}
.vars{display:grid;grid-template-columns:repeat(3,1fr);gap:8px}.vars button{position:relative;border-radius:6px;aspect-ratio:16/9;overflow:hidden;opacity:.6;transition:opacity var(--quick)}.vars button:hover{opacity:1}.vars [aria-current=true]{opacity:1;box-shadow:0 0 0 2px var(--accent)}.vars img{width:100%;height:100%;object-fit:cover}
.tags{display:flex;flex-wrap:wrap;gap:6px}.tag{display:inline-flex;align-items:center;height:28px;border-radius:999px;background:var(--fill-3);color:var(--text-2);font-weight:500}.tag:hover{background:var(--fill-4)}.tag>button:first-child{height:28px;padding:0 10px;border-radius:999px}.tag .del{display:grid;place-items:center;width:24px;height:28px;margin-left:-8px;border-radius:999px;color:var(--text-3)}.tag .del:hover{color:var(--text)}.tag .del .i{width:12px;height:12px}
.tag.add{background:none;box-shadow:inset 0 0 0 1px var(--line-strong)}.tag.add input{width:72px;height:28px;padding:0 12px;border:0;background:none;outline:0;border-radius:999px}.tag.add input::placeholder{color:var(--text-3)}.tag.add:focus-within{box-shadow:inset 0 0 0 2px var(--accent)}
.facts{display:grid;grid-template-columns:88px 1fr;gap:8px 12px}.facts dt{color:var(--text-3)}.facts dd{color:var(--text-2);text-wrap:pretty}.facts+.facts{padding-top:16px;border-top:1px solid var(--line-2)}
.facts dd button{display:inline-block;max-width:100%;padding:6px 0;margin:-6px 0;text-align:left;border-radius:4px;text-decoration:underline transparent;text-underline-offset:3px;transition:color var(--quick),text-decoration-color var(--quick)}.facts dd button:hover{color:var(--text);text-decoration-color:currentColor}
.rcs{display:flex;gap:6px;overflow:hidden}.rc{display:flex;align-items:center;gap:6px;height:28px;padding:0 10px 0 8px;border-radius:999px;background:rgba(255,255,255,.1);color:var(--text-2);font-weight:500;white-space:nowrap}.rc:hover{background:rgba(255,255,255,.18);color:var(--text)}.rc:focus-visible{outline-offset:-2px}.rc .i{width:14px;height:14px;color:var(--text-3)}
/* the inbox: a screenful on the computer, one at a time on the phone */
.sheet .t{transition:opacity var(--quick)}.sheet.some .t:not(.yes){opacity:.35}.sheet .t.yes .open::after{box-shadow:inset 0 0 0 3px var(--accent)}.t .ok{position:absolute;z-index:2;top:12px;right:12px;display:none;place-items:center;width:24px;height:24px;border-radius:50%;background:var(--accent);color:var(--on-accent);pointer-events:none}.t.yes .ok{display:grid}.t .ok .i{stroke-width:2.5}
.cand{position:relative;width:100%;border-radius:12px;touch-action:pan-y;will-change:transform}.cand img{width:100%;aspect-ratio:16/9;object-fit:cover;border-radius:inherit;pointer-events:none}.cand .x{left:12px;bottom:12px}
.cand::before,.cand::after{position:absolute;z-index:3;top:16px;padding:4px 12px;border-radius:8px;font-size:15px;font-weight:600;line-height:24px;opacity:0}.cand::before{content:"Keep";left:16px;background:var(--accent);color:var(--on-accent);opacity:var(--yes,0)}.cand::after{content:"Drop";right:16px;background:var(--on-accent);color:var(--text);opacity:var(--no,0)}
.what h2{font-weight:600;font-size:18px;line-height:24px;letter-spacing:-.02em;text-wrap:pretty}.what p{color:var(--text-3)}
/* the search box */
.find{display:flex;align-items:center;gap:8px}.find input{flex:1;height:100%;border:0;outline:0;background:none;color:var(--text)}.find input::placeholder{color:var(--text-3)}.find input::-webkit-search-cancel-button{display:none}
.sw{width:28px;height:28px;border-radius:50%;box-shadow:inset 0 0 0 1px rgba(255,255,255,.22);transition:transform .12s var(--curve)}.sw:hover{box-shadow:inset 0 0 0 2px #fff}.sw:active{transform:scale(.94)}
.none{position:absolute;inset:0;display:flex;flex-direction:column;align-items:center;justify-content:center;gap:16px;font-size:15px;font-weight:500;color:var(--text-2);pointer-events:none}.none>*{pointer-events:auto}
.toast{position:absolute;z-index:40;left:50%;bottom:var(--toast,88px);transform:translateX(-50%);display:flex;align-items:center;gap:12px;height:44px;padding:0 6px 0 16px;border-radius:12px;font-weight:500;white-space:nowrap;animation:up var(--move) var(--curve)}
@keyframes up{from{opacity:0;transform:translate(-50%,8px)}}@keyframes in{from{opacity:0}}
/* one, alone, as large as it goes */
.solo{position:absolute;inset:0;z-index:50;display:grid;place-items:center;background:var(--bg);cursor:zoom-out;animation:in var(--quick)}.solo img{max-width:100%;max-height:100%;width:100%;height:100%;object-fit:contain;background:none!important}
@container app (max-width:760px){.app>*{font-size:16px;line-height:22px}.ib{width:44px;height:44px;border-radius:12px}.ib .i{width:20px;height:20px}.b{height:44px;padding:0 16px;border-radius:12px}.t .keep{display:none}.tag,.tag>button:first-child,.tag .del,.tag.add input{height:36px}.tag .del{width:32px}.tag.add input{font-size:16px;width:84px;padding:0 12px}.pal{height:44px}.sw{width:44px;height:44px}.rec h2{font-size:20px;line-height:26px}.facts{grid-template-columns:104px 1fr;gap:12px}.rcs{gap:8px}.rc{height:44px;padding:0 16px 0 12px;gap:8px}.by{font-size:15px}.count{height:20px;line-height:20px;min-width:20px}}
@media(hover:none){.t:hover .open::after{box-shadow:inset 0 0 0 1px rgba(255,255,255,.07)}}
@media(prefers-reduced-motion:reduce){*,*::before,*::after{animation:none!important;transition-property:background,color,opacity!important}}
`;

  // ---------- what every direction does ----------
  let active = null; const BLANK = { view: 'board', q: '', trail: [], one: null, saved: false, base: null };
  class App extends HTMLElement {
    s = { ...BLANK }; past = []; asked = ['flecha roja', 'before after', 'white']; gone = new Set(); yes = new Set(); decided = new Map(); recent = []; #ready;
    connectedCallback() {
      if (this.shadowRoot) return;
      const root = this.attachShadow({ mode: 'open' }); root.innerHTML = `<style>${CSS}${this.constructor.css}</style>`; this.app = h('.app'); root.append(this.app);
      this.addEventListener('pointerdown', () => { active = this; }, true); this.addEventListener('focusin', () => { active = this; }); active = this;
      this.#ready = load().then(() => { this.saved = new Set(D.items.filter((x) => x.s).map((x) => x.id)); this.build(); this.draw(); new ResizeObserver(() => { const n = this.app.clientWidth; if (n !== this.width) { this.width = n; this.resized?.(); } }).observe(this.app); });
    }
    get phone() { return this.app.clientWidth <= 760; }
    get zoomed() { return this.app.getBoundingClientRect().width / this.app.clientWidth || 1; } // the page to choose from shows it smaller
    fly(b) { // the one he picked goes to its place; everything else is at once where it ends
      const a = this.from; this.from = null; if (!b || !a || matchMedia('(prefers-reduced-motion:reduce)').matches) return; const z = b.getBoundingClientRect(), k = this.zoomed;
      b.animate([{ transformOrigin: '0 0', transform: `translate(${(a.left - z.left) / k}px,${(a.top - z.top) / k}px) scale(${a.width / z.width},${a.height / z.height})` }, { transformOrigin: '0 0', transform: 'none' }], { duration: 200, easing: 'cubic-bezier(.2,.8,.2,1)' });
    }
    $(sel) { return this.app.querySelector(sel); }
    // where we are, and the way back
    go(next, keep) { if (keep) this.past.push({ ...this.s, at: this.where?.() }); this.s = { ...this.s, ...next }; if (keep && next.q) this.remember(next.q); this.draw(); if (keep) this.onstep?.(); }
    stepped(before) { this.past.push(before); this.remember(this.s.q); this.onstep?.(); } // a search that was typed is one step, not one per letter
    back(n = 1) { if (this.past.length && this.onback) { this.onback(Math.min(n, this.past.length)); return true; } while (n--) this.pop(); return true; }
    pop() { const p = this.past.pop(); this.s = p || { ...BLANK }; this.draw(true); this.goTo?.(p?.at); }
    home() { if (this.dirty) this.go({ ...BLANK }, true); else this.draw(); this.goTo?.(0); }
    remember(q) { if (q?.trim()) this.asked = [q.trim(), ...this.asked.filter((a) => a !== q.trim())].slice(0, 6); }
    get address() { const { view, trail, one, saved, q } = this.s, id = one || trail.at(-1), w = encodeURIComponent; return view === 'inbox' ? 'inbox' : id ? id + (q ? '?' + w(q) : '') : q ? 'q=' + w(q) : saved ? 'saved' : ''; }
    async visit(address) { await this.#ready; const [id, w] = address.split('?'), q = decodeURIComponent(address.startsWith('q=') ? address.slice(2) : w || ''); this.past = []; this.s = { ...BLANK, view: address === 'inbox' ? 'inbox' : 'board', saved: address === 'saved', trail: by.has(id) ? [id] : [], q }; this.goTo?.(0); this.opened = null; this.draw(); }
    pick(id) { this.recent = [id, ...this.recent.filter((r) => r !== id)].slice(0, 6); this.go({ view: 'board', trail: [...this.s.trail.filter((t) => t !== id), id], one: null, q: '' }, true); }
    cut(n) { this.go({ trail: this.s.trail.slice(0, n), one: null }, true); }
    list() { // what the page shows, best first
      const { q, trail, saved } = this.s; let ids = trail.length ? get(trail.at(-1)).sim.filter((i) => i !== trail.at(-1)) : D.items.map((x) => x.id);
      if (saved && !trail.length) ids = ids.filter((i) => this.saved.has(i)); ids = ids.filter((i) => !this.gone.has(i)); if (!q.trim()) return ids; if (!trail.length) return search(q, ids);
      const has = search(q).filter((i) => i !== trail.at(-1) && !this.gone.has(i)), set = new Set(has); return [...ids.filter((i) => set.has(i)), ...has.filter((i) => !ids.includes(i))]; // a picture and words: what has the words, the most alike first
    }
    queue() { return D.inbox.filter((x) => !this.decided.has(x.id)).map((x) => x.id); }
    decide(map, text) { for (const [i, v] of map) this.decided.set(i, v); this.draw(); this.say(text, () => { for (const [i] of map) this.decided.delete(i); this.draw(); }); }
    toggle(id) { this.saved.has(id) ? this.saved.delete(id) : this.saved.add(id); for (const b of this.app.querySelectorAll(`[data-save="${CSS_escape(id)}"]`)) { b.classList.toggle('on', this.saved.has(id)); b.setAttribute('aria-pressed', this.saved.has(id)); } this.changed?.(id); }
    remove(id) { this.gone.add(id); const s = this.s; if (s.one === id || s.trail.at(-1) === id) this.back(); else this.draw(true); this.say('Deleted', () => { this.gone.delete(id); if (s.trail.length || s.one) this.go(s, true); else this.draw(true); }); }
    say(text, undo) { this.$('.toast')?.remove(); clearTimeout(this.saying); const t = h('.toast.glass', { role: 'status' }, text, h('button.b', { type: 'button', onclick: () => { t.remove(); undo(); } }, 'Undo')); if (!undo) { t.lastChild.remove(); t.style.paddingRight = '16px'; } this.app.append(t); this.saying = setTimeout(() => t.remove(), 5000); }
    async copy(id) { try { const c = h('canvas'), i = new Image(); i.src = (await big(id)) || (await small(id)); await i.decode(); c.width = i.naturalWidth; c.height = i.naturalHeight; c.getContext('2d').drawImage(i, 0, 0); await navigator.clipboard.write([new ClipboardItem({ 'image/png': new Promise((r) => c.toBlob(r, 'image/png')) })]); this.say('Copied'); } catch { this.say('Not copied'); } }
    solo(id) { const was = this.$('.solo'); if (!was) this.kept = this.shadowRoot.activeElement; const box = h('.solo', { role: 'dialog', 'aria-label': get(id).t, tabindex: '-1', onclick: () => this.shut() }, large(id)); was?.remove(); this.app.append(box); box.focus({ preventScroll: true }); }
    shut() { this.$('.solo')?.remove(); if (this.kept?.isConnected) this.kept.focus({ preventScroll: true, focusVisible: true }); this.kept = null; } // back to where the keyboard was
    wait(ms = 900) { this.app.classList.add('hold'); clearTimeout(this.waiting); if (ms) this.waiting = setTimeout(() => this.app.classList.remove('hold'), ms); }
    // the pieces a screen is made of
    tile(id, open, extra) { const x = get(id); return h('.t', { 'data-id': id, style: `background:#${x.k}` }, pic(id, this.late), h('button.open', { type: 'button', 'aria-label': x.t, onclick: (e) => open(id, e) }), x.ab && h('span.ab', {}, x.ab), extra === undefined ? this.keeper(id) : extra); }
    outlier(id) { const o = get(id).o; return o && h(`span.x${o < 1.2 ? '.low' : ''}`, {}, `${o < 10 ? o.toFixed(1) : Math.round(o)}×`); }
    shuffle() { const a = D.items; for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; } this.home(); }
    keeper(id, cls = '.keep') { const b = btn('save', 'Save', (e) => { e.stopPropagation(); this.toggle(id); }, cls); b.dataset.save = id; b.classList.toggle('on', this.saved.has(id)); b.setAttribute('aria-pressed', this.saved.has(id)); return b; }
    acts(id, more) { const x = get(id); return h('.acts', {}, this.keeper(id, ''), btn('copy', 'Copy image', () => this.copy(id)), h('a.ib', { href: `https://www.youtube.com/watch?v=${x.video || id}`, target: '_blank', rel: 'noopener', 'aria-label': 'Open on YouTube', title: 'Open on YouTube', html: icon('youtube') }), more, h('span.end', {}, btn('trash', 'Delete', () => this.remove(id)))); }
    palette(id) { return h('.pal', {}, get(id).p.map(([hex, share]) => { const n = nameOf(hex); return h('button', { type: 'button', style: `background:#${hex};flex-grow:${share}`, 'aria-label': n, title: n, onclick: () => this.go({ q: n === 'grey' ? 'black' : n, trail: [], one: null, view: 'board' }, true) }); })); }
    variants(id, open) { const x = get(id); return x.all && h('.vars', {}, x.all.map((v) => h('button', { type: 'button', 'aria-label': `Thumbnail ${get(v).ab}`, 'aria-current': String(v === id), onclick: () => open(v) }, pic(v), h('span.ab', { style: 'position:absolute;left:6px;top:6px' }, '')))); }
    tags(id) {
      const x = get(id), box = h('.tags'), find = (t) => this.go({ q: tagName(t), trail: [], one: null, view: 'board' }, true);
      const fill = () => { box.replaceChildren(...x.g.map((t) => h('span.tag', {}, h('button', { type: 'button', onclick: () => find(t) }, tagName(t)), h('button.del', { type: 'button', 'aria-label': `Remove ${tagName(t)}`, html: icon('x'), onclick: () => { x.g = x.g.filter((g) => g !== t); fill(); } }))), h('span.tag.add', {}, h('input', { placeholder: 'Add tag', 'aria-label': 'Add tag', onkeydown: (e) => { e.stopPropagation(); if (e.key === 'Escape') e.target.blur(); if (e.key === 'Enter' && e.target.value.trim()) { x.g = [...x.g, 'x-' + e.target.value.trim().toLowerCase().replace(/ /g, '-')]; fill(); box.querySelector('input').focus(); } } }))); }; fill(); return box;
    }
    facts(id) {
      const r = get(id).r; if (!r) return []; const cap = (t) => t[0].toUpperCase() + t.slice(1), list = (v) => [v].flat().filter((t) => /[\p{L}\p{N}]/u.test(t || '')).map((t) => t.replace(/_/g, ' '));
      const find = (q) => { this.go({ q, trail: [], one: null, saved: false, view: 'board' }, true); this.goTo?.(0); };
      const say = (k, v) => list(v).length > 0 && [h('dt', {}, k), h('dd', {}, cap(list(v).join(', ')))], row = (k, v, by = ',') => list(v).length > 0 && [h('dt', {}, k), h('dd', {}, list(v).map((t, n, l) => [h('button', { type: 'button', 'aria-label': t, onclick: () => find(t) }, n ? t : cap(t), n < l.length - 1 && by), ' ']))];
      return [h('dl.facts', { 'aria-label': 'Seen' }, row('Text', r.text, ' /'), say('People', r.people), row('Objects', r.objects), row('Background', r.background), row('Layout', r.layout), row('Marks', r.marks)), h('dl.facts', { 'aria-label': 'Read' }, say('Idea', r.idea), row('Style', r.style), row('Mood', r.mood))];
    }
    head(id) { const x = get(id); return h('div', {}, h('h2', {}, x.t), h('.by', {}, h('button', { type: 'button', onclick: () => this.go({ q: x.c, trail: [], one: null, view: 'board' }, true) }, x.c), h('span', {}, x.n && `${x.n} views`))); }
    record(id, open, more) { return h('section.rec', {}, this.head(id), this.acts(id, more), this.palette(id), this.variants(id, open), this.tags(id), this.facts(id)); }
    swatches(fn) { return COLOURS.map(([n, hex]) => h('button.sw', { type: 'button', style: `background:#${hex}`, 'aria-label': n, title: n[0].toUpperCase() + n.slice(1), onclick: () => fn(n) })); }
    recents(fn, n = 3) { return this.asked.length > 0 && h('.rcs', {}, this.asked.slice(0, n).map((q) => h('button.rc', { type: 'button', onclick: () => fn(q) }, h('span', { style: 'display:contents', html: icon('clock') }), q))); }
    // the inbox. On the computer, a screenful: the good ones marked, one key for the rest. On the phone, one at a time
    fit(W, H, [least, most], gap, high = (w) => w * .5625) { let best = [0, 1, 1, Math.min(W, most)]; for (let n = 1; n < 10; n++) for (let r = 1; r < 10; r++) { let w = Math.floor((W - (n - 1) * gap) / n); while (w > least && r * high(w) + (r - 1) * gap > H) w -= 2; if (w >= least && w <= most && r * high(w) + (r - 1) * gap <= H && w * w * n * r > best[0]) best = [w * w * n * r, n, r, w]; } return best.slice(1); } // the one that wastes least
    choice(id) { const t = this.tile(id, () => this.mark(id), h('span.ok', { html: icon('check') })); t.append(this.outlier(id) || ''); t.classList.toggle('yes', this.yes.has(id)); return t; }
    mark(id) { this.yes.has(id) ? this.yes.delete(id) : this.yes.add(id); this.marks(); this.marked?.(id); }
    marks() { const box = this.$('.sheet'); for (const t of box.querySelectorAll('.t')) { t.classList.toggle('yes', this.yes.has(t.dataset.id)); t.querySelector('.open').setAttribute('aria-pressed', this.yes.has(t.dataset.id)); } box.classList.toggle('some', this.page_.some((i) => this.yes.has(i))); }
    get verdict() { const n = this.page_.length, k = this.page_.filter((i) => this.yes.has(i)).length; return k ? `Keep ${k}, drop ${n - k}` : `Drop ${n}`; }
    commit() { const n = this.page_.length, k = this.page_.filter((i) => this.yes.has(i)).length; if (!n) return; this.decide(this.page_.map((i) => [i, this.yes.has(i)]), k ? `Kept ${k}, dropped ${n - k}` : `Dropped ${n}`); this.focusables()[0]?.focus({ preventScroll: true }); }
    single(id) { const c = h('.cand', { style: `background:#${get(id).k}` }, large(id), this.outlier(id)); this.drag(c); return c; }
    what(id) { const x = get(id); return h('.what', {}, h('h2', {}, x.t), h('p', {}, x.c)); }
    two(keep = 'Keep') { return [h('button.b', { type: 'button', html: icon('x') + 'Drop', onclick: () => this.throw(-1) }), h('button.b.go', { type: 'button', html: icon('check') + keep, onclick: () => this.throw(1) })]; }
    throw(way) {
      const card = this.$('.cand'), set = this.set || this.queue().slice(0, 1), map = set.map((i) => [i, way > 0 && (!this.ticked || this.ticked.has(i))]), done = () => { this.ticked = null; this.decide(map, way > 0 ? 'Kept' : 'Dropped'); }; if (!card || this.leaving) return;
      if (matchMedia('(prefers-reduced-motion:reduce)').matches) return done(); this.leaving = true; card.style.setProperty(way > 0 ? '--yes' : '--no', 1);
      card.animate([{}, { transform: `translateX(${way * 40}%) rotate(${way * 3}deg)`, opacity: 0 }], { duration: 140, easing: 'cubic-bezier(.2,.8,.2,1)', fill: 'forwards' }).finished.then(() => { this.leaving = false; done(); });
    }
    drag(card) {
      let x0 = null, t0 = 0; const move = (d) => { card.style.transform = d ? `translateX(${d}px) rotate(${d / 40}deg)` : ''; card.style.setProperty('--yes', Math.max(0, Math.min(1, d / 90))); card.style.setProperty('--no', Math.max(0, Math.min(1, -d / 90))); };
      card.addEventListener('pointerdown', (e) => { x0 = e.clientX; t0 = e.timeStamp; card.setPointerCapture(e.pointerId); }); card.addEventListener('pointermove', (e) => { if (x0 !== null) move((e.clientX - x0) / this.zoomed); });
      const end = (e) => { if (x0 === null) return; const d = (e.clientX - x0) / this.zoomed, v = d / (e.timeStamp - t0 || 1); x0 = null; if (e.type === 'pointerup' && (Math.abs(d) > 90 || (Math.abs(v) > .5 && Math.abs(d) > 24))) this.throw(Math.sign(d)); else { move(0); if (e.type === 'pointerup' && Math.abs(d) < 4) this.solo(this.shown && this.set?.includes(this.shown) ? this.shown : this.queue()[0]); } };
      card.addEventListener('pointerup', end); card.addEventListener('pointercancel', end);
    }
    sort(e) {
      const k = e.key, on = this.shadowRoot.activeElement, id = on?.closest?.('.t')?.dataset.id; if (k === 'z' || k === 'u') { this.$('.toast .b')?.click(); return true; }
      if (this.phone) { if (k === 'ArrowRight' || k === 'k') { this.throw(1); return true; } if (k === 'ArrowLeft' || k === 'd') { this.throw(-1); return true; } return; }
      if (k === 'Enter' && (!on || id || !on.matches?.('button'))) { this.commit(); return true; } if ((k === ' ' || k === 'k') && id) { this.mark(id); return true; }
    }
    empty(text, label, fn) { return h('.none', {}, text, h('button.b', { type: 'button', onclick: fn }, label)); }
    // the keyboard: the same keys in the three
    focusables() { return [...this.app.querySelectorAll('.t .open')].filter((b) => b.offsetParent && !b.closest('[inert]')); }
    step(dx, dy) { // to the nearest thumbnail that way, whatever the layout
      const all = this.focusables(); if (!all.length) return; const now = this.shadowRoot.activeElement, from = all.includes(now) ? now.getBoundingClientRect() : null;
      if (!from) return this.see(all.find((b) => { const r = b.getBoundingClientRect(), a = this.app.getBoundingClientRect(); return r.bottom > a.top + 40 && r.right > a.left + 40; }) || all[0]);
      const c = (r) => [(r.left + r.right) / 2, (r.top + r.bottom) / 2], [x, y] = c(from); let best = null, low = 1e9;
      for (const b of all) { if (b === now) continue; const [u, v] = c(b.getBoundingClientRect()), a = (u - x) * dx + (v - y) * dy, o = Math.abs((u - x) * dy) + Math.abs((v - y) * dx); if (a < 6) continue; const k = a + o * 2.5; if (k < low) { low = k; best = b; } }
      if (best) this.see(best);
    }
    see(b) { b.focus({ preventScroll: true, focusVisible: true }); b.scrollIntoView({ block: 'nearest' }); }
    now() { return this.shadowRoot.activeElement?.closest?.('.t')?.dataset.id || this.s.one || this.s.trail.at(-1); }
    key(e) {
      const typing = this.shadowRoot.activeElement?.matches?.('input'); if (e.metaKey && e.key === 'k') { this.ask(); return true; } if (e.metaKey || e.ctrlKey || e.altKey) return;
      if (this.$('.solo')) { if (['Escape', ' ', 'Enter'].includes(e.key)) { this.shut(); return true; } if (/^Arrow(Left|Right)$/.test(e.key)) return this.slide?.(e.key === 'ArrowRight' ? 1 : -1), true; return; }
      if (typing) return this.typed?.(e); if (this.s.view === 'inbox' && this.sort?.(e)) return true;
      const way = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] }[e.key]; if (way) { this.step(...way); return true; }
      const id = this.now();
      switch (e.key) { case '/': this.ask(); return true; case 'Escape': case 'Backspace': if (!this.dirty) return; return this.back(); case 's': case 'S': if (id) this.toggle(id); return true; case 'c': case 'C': if (id) this.copy(id); return true; case 'i': case 'I': this.go({ view: 'inbox', one: null, q: '', trail: [] }, true); return true; case ' ': if (id && !this.shadowRoot.activeElement?.matches?.('button:not(.open)')) { this.solo(id); return true; } }
    }
    get dirty() { const s = this.s; return !!(s.q || s.trail.length || s.one || s.saved || s.view !== 'board'); }
    // the states of the page to choose from
    async show(name) {
      await this.#ready; this.$('.solo')?.remove(); this.$('.toast')?.remove(); this.app.classList.remove('hold'); this.close?.(); this.past = []; this.yes.clear(); this.s = { ...BLANK }; this.goTo?.(0); const A = (D.items.find((x) => x.r && x.t.includes('Shy')) || D.items.find((x) => x.r && x.t.startsWith('Famous Rapper')) || D.items[0]).id;
      const to = { board: () => this.draw(), search: () => { this.draw(); this.ask(); }, results: () => this.go({ q: 'red' }, true), similar: () => this.pick(A), one: () => { this.pick(A); this.look?.(A); }, test: () => { this.pick('plN7JMbadRg.1'); this.look?.('plN7JMbadRg.1'); }, inbox: () => this.go({ view: 'inbox' }, true), saved: () => this.go({ saved: true }, true), empty: () => this.go({ q: 'submarine' }, true), loading: () => { this.draw(); this.wait(0); } }; (to[name] || to.board)();
    }
  }
  const CSS_escape = (s) => CSS_native.escape(s), CSS_native = window.CSS;
  addEventListener('keydown', (e) => { const inside = active?.isConnected && active.offsetParent !== null, t = e.composedPath()[0]; if (!inside || (t.matches?.('input,textarea,select') && !active.shadowRoot.contains(t))) return; if (active.key(e)) e.preventDefault(); });
  return { App, load, get, h, btn, pic, large, icon, search, words, small, fill, COLOURS, nameOf, get data() { return D; }, set active(a) { active = a; } };
})();
