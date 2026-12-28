// What he sees on YouTube: a button on the thumbnail under the pointer, the picture of the video he is watching in the
// corner, and the panel: to choose when the video is testing several pictures, or to bring back one he deleted. One layer
// of its own over the page: it never touches YouTube's elements, so a change of theirs cannot break it.
(() => {
  document.getElementById('thumbnail-board')?.remove(); // what an older copy of the extension left on the page
  const YouTube = globalThis.tbYouTube;
  const host = document.createElement('div');
  host.id = 'thumbnail-board';
  const layer = host.attachShadow({ mode: 'open' });
  const style = new CSSStyleSheet();
  style.replaceSync(`
    :host { all: initial; position: fixed; inset: 0; z-index: 2147483000; pointer-events: none;
      --glass: rgba(46,47,52,.72); --blur: blur(18px) saturate(160%); --edge: rgba(255,255,255,.15); --shadow: 0 14px 36px rgba(0,0,0,.5);
      --fill: #2a2a2c; --over: #3a3a3d; --text: #fff; --ok: #4cc38a; --bad: #ff6b6b; --bad-text: #ffb3b3; --ink: #09090a; --curve: cubic-bezier(.2,.8,.2,1);
      font: 500 13px/1 Inter, -apple-system, BlinkMacSystemFont, system-ui, sans-serif; color: var(--text); }
    * { box-sizing: border-box; }
    button { all: unset; box-sizing: border-box; cursor: pointer; pointer-events: auto; }
    button:focus-visible { outline: 2px solid #fff; outline-offset: 2px; }
    svg { width: 18px; height: 18px; fill: none; stroke: currentColor; stroke-width: 2; stroke-linecap: round; stroke-linejoin: round; display: block; }
    .mark { height: 32px; min-width: 32px; padding: 0 7px; border-radius: 16px; display: flex; align-items: center; gap: 6px; white-space: nowrap;
      background: var(--glass); backdrop-filter: var(--blur); box-shadow: inset 0 0 0 1px var(--edge); transition: background .15s, color .15s; }
    .control { position: fixed; animation: in .15s; }
    .control:hover .mark { background: rgba(90,91,97,.8); }
    [data-state=busy] { cursor: progress; }
    [data-state=busy] svg { animation: turn .8s linear infinite; }
    [data-state=done] .mark { color: var(--ok); }
    [data-state=failed] .mark { color: var(--bad-text); padding-right: 12px; }
    .corner { right: 16px; bottom: 16px; width: 144px; height: 81px; border-radius: 10px; background: var(--ink) center/cover; box-shadow: var(--shadow), inset 0 0 0 1px var(--edge); }
    .corner .mark { position: absolute; right: 6px; bottom: 6px; }
    .panel { position: fixed; max-width: calc(100vw - 24px); padding: 10px; border-radius: 16px; pointer-events: auto; outline: none;
      background: var(--glass); backdrop-filter: var(--blur); box-shadow: var(--shadow), inset 0 0 0 1px var(--edge); animation: in .2s var(--curve); }
    .tiles { display: grid; gap: 8px; }
    .tile { position: relative; aspect-ratio: 16/9; border-radius: 8px; background: var(--ink) center/cover; box-shadow: inset 0 0 0 1px var(--edge); transition: box-shadow .15s; }
    .tile:not(.still):hover { box-shadow: 0 0 0 2px rgba(255,255,255,.4); }
    .tile[aria-checked=true] { box-shadow: 0 0 0 2px #fff; }
    .tile .mark { position: absolute; left: 6px; top: 6px; height: 24px; min-width: 24px; padding: 0 4px; visibility: hidden; }
    .tile .mark svg { width: 16px; height: 16px; stroke-width: 2.5; }
    .tile[aria-checked=true] .mark { visibility: visible; background: #fff; color: var(--ink); }
    .tile[aria-disabled=true] { cursor: default; box-shadow: inset 0 0 0 1px var(--edge); }
    .tile[aria-disabled=true] .mark { visibility: visible; color: var(--ok); }
    .waiting { cursor: progress; background: var(--fill); animation: wait 1s ease-in-out infinite alternate; }
    .foot { display: flex; justify-content: flex-end; align-items: center; gap: 8px; margin-top: 10px; }
    .foot span { margin: 0 auto 0 4px; }
    .foot button { height: 32px; padding: 0 14px; border-radius: 8px; display: flex; align-items: center; background: var(--fill); transition: background .15s; }
    .foot button:hover { background: var(--over); }
    .foot .main { background: #fff; color: var(--ink); }
    .foot .main:hover { background: #e3e4e6; }
    .foot [aria-disabled=true] { opacity: .4; pointer-events: none; }
    @keyframes in { from { opacity: 0; } }
    @keyframes turn { to { transform: rotate(1turn); } }
    @keyframes wait { from { opacity: .4; } }
    @media (prefers-reduced-motion: reduce) { .control, .panel { animation: none; } [data-state=busy] svg { animation: wait 1s ease-in-out infinite alternate; } }
  `);
  layer.adoptedStyleSheets = [style];
  document.documentElement.append(host);

  const ICONS = { idle: 'M12 5v14M5 12h14', busy: 'M21 12a9 9 0 1 1-6.2-8.6', done: 'M5 12.5l4.5 4.5L19 7.5', failed: 'M12 7v6M12 17v.01' };
  function icon(name) {
    const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
    svg.setAttribute('viewBox', '0 0 24 24');
    svg.append(document.createElementNS('http://www.w3.org/2000/svg', 'path'));
    svg.firstChild.setAttribute('d', ICONS[name]);
    return svg;
  }
  function make(tag, className, ...children) {
    const element = document.createElement(tag);
    element.className = className;
    element.append(...children);
    return element;
  }

  /** The background keeps the token and talks to the board. */
  async function ask(message) {
    try { return await chrome.runtime.sendMessage(message); } catch { throw new Error('Reload the page'); }
  }

  // ---- The buttons: one per picture he points at or is saving, and the corner of the video he watches.
  const controls = new Set();
  let panel = null;
  function control(id, seen, image) {
    const mark = make('span', 'mark');
    const element = make('button', image ? 'control' : 'control corner', mark);
    const c = { id, seen, image, element, state: 'idle' };
    c.show = (state, text) => {
      c.state = element.dataset.state = state;
      mark.replaceChildren(icon(state), ...(text ? [text] : []));
      element.setAttribute('aria-label', text || { idle: 'Save to the board', busy: 'Saving', done: 'On the board', failed: 'Not saved' }[state]);
    };
    c.remove = () => { element.remove(); controls.delete(c); };
    c.picture = (url) => { c.seen = url; element.style.backgroundImage = `url("${url}")`; };
    if (!image) c.picture(seen || `https://i.ytimg.com/vi/${id}/mqdefault.jpg`), (c.seen = seen);
    element.addEventListener('click', (event) => { event.preventDefault(); event.stopPropagation(); save(c); });
    c.show('idle');
    controls.add(c);
    layer.append(element);
    ask({ type: 'state', id }).then((s) => { if (s?.saved && c.state === 'idle') c.show('done'); if (s?.seen && !image && !c.seen) c.picture(s.seen); }, () => {});
    return c;
  }
  const working = (c) => c.state === 'busy' || c.state === 'failed' || panel?.control === c;

  function place() {
    for (const c of controls) {
      if (!c.image) continue;
      const box = c.image.isConnected && YouTube.pictureFrom(c.image.currentSrc || c.image.src)?.id === c.id && c.image.getBoundingClientRect();
      if (!box || !box.width) { if (working(c)) c.element.style.visibility = 'hidden'; else c.remove(); continue; }
      Object.assign(c.element.style, { visibility: '', left: `${box.left + 8}px`, top: `${box.bottom - 40}px` }); // the only corner nobody else uses
    }
    panel?.place();
  }

  /** The thumbnail under a point, also when YouTube's moving preview covers it. */
  function thumbnailAt(x, y) {
    for (const element of document.elementsFromPoint(x, y)) {
      const near = element.closest('ytd-thumbnail, yt-thumbnail-view-model, a') || element;
      for (const image of element.tagName === 'IMG' ? [element] : near.querySelectorAll('img')) {
        const url = image.currentSrc || image.src, picture = YouTube.pictureFrom(url), box = picture && image.getBoundingClientRect();
        if (box && box.width >= 120 && x >= box.left && x <= box.right && y >= box.top && y <= box.bottom) return { image, url, id: picture.id };
      }
    }
    return null;
  }

  let pointer = { x: 0, y: 0 };
  function point(event) {
    pointer = { x: event.clientX, y: event.clientY };
    if (event.composedPath().includes(host)) return;
    const over = thumbnailAt(pointer.x, pointer.y);
    for (const c of [...controls]) if (c.image && c.image !== over?.image && !working(c)) c.remove();
    if (over && ![...controls].some((c) => c.image === over.image && c.id === over.id)) control(over.id, over.url, over.image);
    if (over) place();
  }
  document.addEventListener('pointerover', point, { passive: true, capture: true });
  document.addEventListener('scroll', place, { passive: true, capture: true });
  addEventListener('resize', place, { passive: true });
  // The picture that made him open the video: on its page YouTube no longer shows it.
  document.addEventListener('pointerdown', (event) => {
    const over = !event.composedPath().includes(host) && thumbnailAt(event.clientX, event.clientY);
    if (over) ask({ type: 'seen', id: over.id, url: over.url }).catch(() => {});
  }, { passive: true, capture: true });

  function watch() {
    const id = location.pathname === '/watch' ? YouTube.videoIdFrom(location.href) : null;
    for (const c of [...controls]) if (!c.image && c.id !== id && c.state !== 'busy') c.remove();
    if (id && ![...controls].some((c) => !c.image && c.id === id)) control(id);
    place();
  }
  document.addEventListener('yt-navigate-finish', () => { panel?.leave(); watch(); });
  watch();

  // ---- Saving
  const base64 = (blob) => new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(reader.result.split(',')[1]);
    reader.onerror = () => reject(reader.error);
    reader.readAsDataURL(blob);
  });

  async function save(c) {
    if (panel?.control === c) return panel.box.focus({ preventScroll: true }); // it is already asking
    if (c.state === 'busy') return;
    panel?.leave();
    c.show('busy');
    try {
      const details = YouTube.details(c.id);
      const board = ask({ type: 'pictures', id: c.id }).then((urls) => Promise.all((urls || []).map((url) => YouTube.load(url)))).then((all) => all.filter(Boolean));
      let choice = null;
      const list = await YouTube.pictures(c.id, { seen: c.seen, changed: (found) => {
        if (found.length > 1) (choice ||= choose(c, board)).show(found);
      } });
      const there = await board;
      choice?.show(list, true);
      const chosen = choice ? await choice.answer : list.filter((p) => !there.some((q) => YouTube.same(p, q)));
      if (!chosen) return c.show(there.length ? 'done' : 'idle');
      if (chosen.length) {
        c.show('busy');
        const images = await Promise.all(chosen.map(async (p, i) => ({ data: await base64(p.blob), main: i === 0 })));
        const body = { video: c.id, ...(await details), images };
        let answer = await ask({ type: 'save', body });
        if (answer?.refused === 'deleted') {
          if (!(await bringBack(c, chosen))) return c.show(there.length ? 'done' : 'idle');
          answer = await ask({ type: 'save', body: { ...body, restore: true } });
        }
        if (!answer?.ok) throw new Error(answer?.msg || 'Not saved');
      }
      c.show(chosen.length || there.length ? 'done' : 'idle');
    } catch (error) {
      c.show('failed', error.message);
      setTimeout(() => { if (c.state === 'failed') c.show('idle'); }, 4000);
    } finally {
      const { x, y } = pointer;
      setTimeout(() => { watch(); if (c.image && !working(c) && thumbnailAt(x, y)?.image !== c.image) c.remove(); }, 1500);
    }
  }

  // ---- The panel, beside the button that opened it. Its promise says if he went ahead: Esc is no, and what a click
  // elsewhere or another page means is up to each one (`leaving`).
  const COLUMN = 'minmax(0, 208px)';
  function openPanel(c, box, ok, leaving) {
    return new Promise((resolve) => {
      const close = (yes) => {
        if (panel?.box !== box) return;
        panel = null;
        box.remove();
        document.removeEventListener('pointerdown', outside, true);
        resolve(yes);
      };
      const outside = (event) => { if (!event.composedPath().some((e) => e === box || e === c.element)) close(leaving); };
      ok.addEventListener('click', () => close(true));
      box.addEventListener('keydown', (event) => {
        event.stopPropagation(); // YouTube has a shortcut on almost every key
        if (event.key === 'Escape') close(false);
        if (event.key === 'Enter' && event.target === box) close(true);
      });
      box.tabIndex = -1;
      panel = { control: c, box, leave: () => close(leaving), place: () => {
        const from = (c.image || c.element).getBoundingClientRect(), { offsetWidth: w, offsetHeight: h } = box;
        const left = c.image ? from.left : from.right - w, top = c.image && from.bottom + h + 20 < innerHeight ? from.bottom + 8 : from.top - h - 8;
        box.style.left = `${Math.max(12, Math.min(left, innerWidth - w - 12))}px`;
        box.style.top = `${Math.max(12, Math.min(top, innerHeight - h - 12))}px`;
      } };
      layer.append(box);
      panel.place();
      box.focus({ preventScroll: true });
      document.addEventListener('pointerdown', outside, true);
    });
  }

  /** He deleted this video: only he can bring it back, so leaving means no. */
  function bringBack(c, pictures) {
    const tiles = make('div', 'tiles', ...pictures.map((p) => {
      const tile = make('div', 'tile still');
      tile.style.backgroundImage = `url("${p.url}")`;
      return tile;
    })), ok = make('button', 'main', 'Restore');
    tiles.style.gridTemplateColumns = `repeat(${pictures.length}, ${COLUMN})`;
    return openPanel(c, make('div', 'panel', tiles, make('div', 'foot', make('span', '', 'Deleted'), ok)), ok, false);
  }

  /** The pictures of a test. Leaving keeps what is ticked, so nothing he asked to save is lost. The first he ticks is the main one. */
  function choose(c, board) {
    const tiles = make('div', 'tiles'), all = make('button', '', 'All'), ok = make('button', 'main');
    const ticked = new Set(), drawn = new Map();
    let list = [], there = [], first = true, finished = false;
    const free = () => list.filter((p) => !there.some((q) => YouTube.same(p, q)));
    const chosen = () => { const left = free(); return [...ticked].filter((p) => left.includes(p)); };
    const draw = (complete) => {
      for (const p of list) {
        let tile = drawn.get(p);
        if (!tile) {
          drawn.set(p, (tile = make('button', 'tile', make('span', 'mark', icon('done')))));
          tile.setAttribute('role', 'checkbox');
          tile.addEventListener('click', () => { if (free().includes(p)) { if (!ticked.delete(p)) ticked.add(p); draw(finished); } });
          tiles.append(tile);
        }
        tile.style.backgroundImage = `url("${p.url}")`;
        tile.setAttribute('aria-disabled', !free().includes(p));
        tile.setAttribute('aria-checked', ticked.has(p) && free().includes(p));
        tile.setAttribute('aria-label', `Thumbnail ${list.indexOf(p) + 1}`);
      }
      const waiting = tiles.querySelector('.waiting');
      if (complete) finished = true;
      if (finished) waiting?.remove(); else tiles.append(waiting || make('div', 'tile waiting'));
      const count = tiles.children.length;
      tiles.style.gridTemplateColumns = `repeat(${count === 4 ? 2 : count}, ${COLUMN})`;
      const n = chosen().length;
      ok.textContent = n ? `Save ${n}` : 'Save';
      ok.setAttribute('aria-disabled', !n);
      all.setAttribute('aria-disabled', n === free().length);
      panel?.place();
    };
    all.addEventListener('click', () => { free().forEach((p) => ticked.add(p)); draw(finished); });
    const answer = openPanel(c, make('div', 'panel', tiles, make('div', 'foot', all, ok)), ok, true).then((yes) => (yes && chosen().length ? chosen() : null));
    board.then((pictures) => { there = pictures; draw(finished); }, () => {});
    return { answer, show: (found, complete) => { list = found; if (first && list.length) { ticked.add(list[0]); first = false; } draw(complete); } };
  }

  // ---- The toolbar button and the right-click menu
  chrome.runtime.onMessage.addListener((message, _, reply) => {
    if (message.type !== 'capture') return;
    const id = YouTube.videoIdFrom(message.url);
    if (id) {
      const over = YouTube.pictureFrom(message.url) && [...document.images].find((image) => (image.currentSrc || image.src) === message.url);
      const c = [...controls].find((k) => k.id === id && (!over || k.image === over)) || control(id, YouTube.pictureFrom(message.url) ? message.url : undefined, over);
      place();
      save(c);
    }
    reply({ ok: Boolean(id) });
  });
})();
