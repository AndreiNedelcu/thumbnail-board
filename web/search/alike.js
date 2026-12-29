// The files of pipeline/pack.py: a line of JSON that names the parts, and the parts one after another. And the smallest one: what is like what.

export function unbundle(file) {
  const bytes = new Uint8Array(file), first = new DataView(bytes.buffer, bytes.byteOffset).getUint32(0, true), text = new TextDecoder(), head = JSON.parse(text.decode(bytes.subarray(4, 4 + first))), part = {};
  let at = 4 + first; for (const [name, size] of Object.entries(head.parts)) { part[name] = bytes.subarray(at, at + size); at += size; }
  return { ...head, bytes: part, lines: (name) => (part[name].length ? text.decode(part[name]).split('\n') : []), whole(name) { const b = part[name], n = b.length / 2, out = new Uint16Array(n); for (let i = 0; i < n; i++) out[i] = b[i] | (b[n + i] << 8); return out; } };
}

/** What /similar answers, before looking at what is still on the board: id → [ids], the closest first. Null for one that the Mac has not looked at yet. */
export function openAlike(file) {
  const x = unbundle(file), ids = x.lines('ids'), at = new Map(ids.map((id, n) => [id, n])), of = x.whole('alike');
  return (id) => { const n = at.get(id); return n < x.lists ? Array.from(of.subarray(n * x.each, (n + 1) * x.each), (k) => ids[k]).filter(Boolean) : null; };
}
