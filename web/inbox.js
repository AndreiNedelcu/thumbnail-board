// The inbox: what is waiting for him, best first. What he decides is sent when Undo goes; what he only looked at, when he leaves.
import { mine, token, hold, parting } from './api.js';

let items = [], by = new Map();
export let ready = false;
const decided = new Set(), looked = new Set(), told = new Set();
export const queue = () => items.filter((x) => !decided.has(x.id)).map((x) => x.id);
export const get = (id) => by.get(id);

/** Asks for it. What he has in front keeps its place: the new ones come behind. */
export async function load() {
  if (!token()) return false;
  const { items: now } = await mine('/inbox', undefined, true), fresh = new Map(now.map((x) => [x.id, x])), stay = items.filter((x) => fresh.has(x.id) || decided.has(x.id));
  const here = new Set(stay.map((x) => x.id)); items = [...stay, ...now.filter((x) => !here.has(x.id))]; by = new Map(items.map((x) => [x.id, x]));
  return ready = true;
}

export const see = (ids) => { for (const id of ids) looked.add(id); };
/** He leaves the inbox: what he saw and did not decide waits for him. */
export function leave() {
  const seen = [...looked].filter((id) => !decided.has(id) && !told.has(id) && !by.get(id)?.seen); if (!seen.length || !token()) return;
  for (const id of seen) told.add(id);
  parting('/inbox/decide', { seen }).catch(() => { for (const id of seen) told.delete(id); });
}
export const put = (id) => { items = [by.get(id), ...items.filter((x) => x.id !== id)]; }; // this one first

let last = null;
/** yes, no: ids. Gives back the way to undo it. */
export function decide(yes, no, { ms, sent, failed }) {
  last?.now(); // two decisions, two requests: only the last one can be undone
  const back = () => { for (const id of [...yes, ...no]) decided.delete(id); };
  for (const id of [...yes, ...no]) decided.add(id);
  const one = hold('/inbox/decide', { keep: yes, drop: no }, { ms, sent: () => sent(yes), failed: (error) => { back(); failed(error); } }); last = one;
  return () => { if (one.undo()) { back(); return true; } return false; };
}
