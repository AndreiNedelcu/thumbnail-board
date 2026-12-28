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
  img.fetchPriority = high ? 'high' : 'low';
  const url = light(x, size); if (later) img.dataset.src = url; else img.src = url;
  return img;
}
/** Starts the ones that were waiting for the page to slow down. */
export function start(root) { for (const img of root.querySelectorAll('img[data-src]')) { img.src = img.dataset.src; img.removeAttribute('data-src'); } }
/** Leaves the ones that did not arrive before he went past. */
export function stop(root) { for (const img of root.querySelectorAll('img')) if (!img.complete && !img.dataset.src) { img.dataset.src = img.src; img.removeAttribute('src'); } }

/** Changes the picture for a better one when that one is whole: never a blank in between. */
function better(img, src, then) {
  const next = new Image(); next.alt = img.alt; next.draggable = img.draggable; next.src = src;
  next.decode().then(() => { if (img.isConnected) { img.replaceWith(next); then?.(next); } }, () => {});
}
export function sharpen(img, x) {
  if (!x.l || img.dataset.sharp || had.get(x.h) >= 640 && img.src === light(x, 640)) return;
  img.dataset.sharp = 1; better(img, light(x, 640), (next) => { next.dataset.sharp = 1; had.set(x.h, 640); });
}
/** The large one: what is already here at once, and the original over it. */
export function large(x) {
  const img = picture(x, 640, { high: true }); img.draggable = true;
  if (x.l) better(img, original(x));
  return img;
}
export async function png(x) { // what the clipboard takes
  const bitmap = await createImageBitmap(await (await fetch(original(x))).blob()), canvas = document.createElement('canvas');
  canvas.width = bitmap.width; canvas.height = bitmap.height; canvas.getContext('2d').drawImage(bitmap, 0, 0);
  return new Promise((done) => canvas.toBlob(done, 'image/png'));
}
