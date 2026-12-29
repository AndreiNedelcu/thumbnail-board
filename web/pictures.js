// Pictures: the light copies on the wall, the original only for the large one. On the phone the lightest comes first and
// the sharp one takes its place once he stops on it.
import { PICTURES } from './api.js';

const had = new Map(); // hash → the widest one already seen in this visit
export const original = (x) => (x.h ? `${PICTURES}/${x.h}.jpg` : `https://i.ytimg.com/vi/${x.v || x.id}/hqdefault.jpg`);
export const light = (x, width) => (x.l && x.h ? `${PICTURES}/w${width}/${x.h}.webp` : original(x));

/** The <img> of one, `width` device pixels wide. It stays see-through, over its colour, until it is there. */
export function picture(x, width, { high = false, later = false } = {}) {
  const img = new Image(), size = width > 340 ? 640 : 320; img.alt = x.t || ''; img.decoding = 'async'; img.draggable = false;
  img.onload = () => { img.classList.remove('wait'); had.set(x.h, Math.max(had.get(x.h) || 0, size)); };
  img.onerror = () => { const o = original(x); img.onerror = null; if (img.src !== o) img.src = o; };
  if (!had.has(x.h)) img.classList.add('wait');
  if (high) img.fetchPriority = 'high'; // the browser already puts first what is on the screen
  const url = light(x, size); if (later) img.dataset.src = url; else img.src = url;
  return img;
}
/** `later` leaves it without asking for it; this is when it is asked for. */
export function begin(img, high) { img.fetchPriority = high ? 'high' : 'low'; img.src = img.dataset.src; img.removeAttribute('data-src'); }
/** Leaves the ones that did not arrive before he went past. */
export function stop(root) { for (const img of root.querySelectorAll('img')) if (!img.complete && !img.dataset.src) { img.dataset.src = img.src; img.removeAttribute('src'); } }

/** Changes the picture for a better one when that one is whole: never a blank in between. */
function better(img, src, then) {
  const next = new Image(); next.alt = img.alt; next.draggable = img.draggable; next.fetchPriority = 'low'; next.src = src;
  next.done = next.decode().then(() => { if (img.parentNode) { img.replaceWith(next); then?.(); } }, () => {}); return next;
}
const sharpening = new Map(), line = navigator.connection;
export function sharpen(img, x) {
  if (!x.l || sharpening.has(img) || (had.get(x.h) || 0) >= 640 && img.src.includes('/w640/') || line?.saveData || /2g|3g/.test(line?.effectiveType)) return;
  const next = better(img, light(x, 640), () => had.set(x.h, 640)); sharpening.set(img, next); next.done.finally(() => sharpening.delete(img));
}
/** He moves on: what he is going to see now comes first. */
export function rest() { for (const next of sharpening.values()) next.removeAttribute('src'); sharpening.clear(); }
/** The large one: what is already here at once, and the original over it. */
export function large(x) {
  const small = x.l && had.get(x.h) === 320, img = picture(x, small ? 320 : 640, { high: true }); img.draggable = true; look(x); if (!x.l) return img;
  let now = img, whole = false; // the small one of the wall, then the medium one, then the original: whichever comes, never one step back
  const over = (src, last, first) => { const next = new Image(); next.alt = img.alt; next.draggable = true; next.fetchPriority = first; if (last && x.h) next.crossOrigin = 'anonymous'; next.src = src; next.decode().then(() => { if (whole || !now.parentNode) return; now.replaceWith(next); now = next; whole = last; if (!last) had.set(x.h, 640); }, () => {}); };
  if (small) over(light(x, 640), false, 'high'); over(original(x), true, 'high'); return img;
}
/** The original on its way before he opens it or takes it out: his mouse has stopped on it. Once here it lies unseen over the
 *  picture, because the browser puts the image itself inside a drag only when what is dragged is an <img>. */
export function ahead(x, over) {
  if (!x?.h || line?.saveData || !over || over.querySelector('.grab')) return; const img = new Image(); img.className = 'grab'; img.alt = ''; img.crossOrigin = 'anonymous'; img.fetchPriority = 'high'; img.src = original(x);
  img.decode().then(() => { for (const old of document.querySelectorAll('.grab')) if (!old.closest('.shot')) old.remove(); over.append(img); }, () => {});
}
/** What the original really is: all are kept as .jpg, but YouTube gives some as WebP or AVIF, and a file with the wrong ending does not open. */
const kinds = new Map(), mouse = matchMedia('(hover:hover)');
export function look(x) {
  if (!x?.h || !mouse.matches || kinds.has(x.h)) return; kinds.set(x.h, null);
  fetch(original(x), { method: 'HEAD' }).then((r) => { if (!r.ok) throw r; kinds.set(x.h, r.headers.get('content-type')); }).catch(() => kinds.delete(x.h));
}
/** Dragged out to another app, the original goes: as a file where files are taken, as an address everywhere else. With the image
 *  in the browser's hand there is nothing to add; DownloadURL would take its place with a promise, and some apps never ask for it. */
export function carry(data, x, name, from) {
  if (from?.tagName === 'IMG' && from.complete && from.src === original(x)) { data.effectAllowed = 'copy'; return; }
  const url = new URL(original(x), location.href).href, end = { 'image/webp': 'webp', 'image/avif': 'avif' }[kinds.get(x.h)], file = `${name}.${end || 'jpg'}`;
  data.effectAllowed = 'copy'; data.setData('DownloadURL', `image/${end || 'jpeg'}:${file}:${url}`); data.setData('text/uri-list', url); data.setData('text/plain', url); data.setData('text/html', `<img src="${url}">`);
}
export async function png(x) { // what the clipboard takes
  const bitmap = await createImageBitmap(await (await fetch(original(x))).blob()), canvas = document.createElement('canvas');
  canvas.width = bitmap.width; canvas.height = bitmap.height; canvas.getContext('2d').drawImage(bitmap, 0, 0);
  return new Promise((done) => canvas.toBlob(done, 'image/png'));
}
