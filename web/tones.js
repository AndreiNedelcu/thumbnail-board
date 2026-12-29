// The bar of colours, worked out here while he drags: the same answer as /search?colour=, without asking the server each time.
// const tones = openTones((await read('/palettes')).items); tones(['1fb5ad']) → ids, best first; tones([...], new Set(ids)) → only those.
// The numbers are the ones of `tone` in supabase/migrations/202612290001_v2_filters.sql: change them together.
const line = (v) => (v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4), root = (t) => (t > 0.008856 ? Math.cbrt(t) : 7.787 * t + 16 / 116);
function lab(hex) {
  const [r, g, b] = [0, 2, 4].map((i) => line(parseInt(hex.slice(i, i + 2), 16) / 255));
  const x = root((0.4124564 * r + 0.3575761 * g + 0.1804375 * b) / 0.95047), y = root(0.2126729 * r + 0.7151522 * g + 0.072175 * b), z = root((0.0193339 * r + 0.119192 * g + 0.9503041 * b) / 1.08883);
  return [116 * y - 16, 500 * (x - y), 200 * (y - z)];
}

export function openTones(items) {
  const of = [], L = [], A = [], B = [], C = [], S = [], known = new Map();
  items.forEach(([, tones], n) => { for (let i = 0; i < tones.length; i += 9) {
    const hex = tones.slice(i, i + 6), [l, a, b] = known.get(hex) || known.set(hex, lab(hex).map(Math.fround)).get(hex);
    of.push(n); L.push(l); A.push(a); B.push(b); C.push(Math.hypot(a, b)); S.push(Math.fround(parseInt(tones.slice(i + 6, i + 9), 16) / 1000));
  } });
  const much = (hex, itself) => { // how much of the tone each picture has; `itself`, without the same hue lighter or darker
    const [l, a, b] = lab(hex), c = Math.hypot(a, b), sc = (1 + 0.045 * c) ** 2, sh = (1 + 0.015 * c) ** 2, out = new Float64Array(items.length);
    for (let i = 0; i < of.length; i++) {
      const dl = L[i] - l, dc = C[i] - c, dh = 2 * (C[i] * c - A[i] * a - B[i] * b);
      const near = Math.max(0, 1 - (dl * dl / 1.69 + dc * dc / sc + dh / sh) / 196);
      const kin = itself || c <= 8 || C[i] <= 0.3 * c ? 0 : 0.1 * Math.min(1, (c - 8) / 16) * Math.min(1, (C[i] / c - 0.3) / 0.3);
      const same = kin ? Math.max(0, 1 - (dl * dl / 12.25 + dh * c / (C[i] * sh)) / 196) : 0;
      out[of[i]] += S[i] * (near * near + kin * same * same);
    }
    return out;
  };
  return Object.assign((colours, within) => {
    if (!colours.length) return [];
    const each = colours.map((c) => much(c)), scores = items.map((_, n) => Math.exp(each.reduce((sum, m) => sum + Math.log(m[n] > 0.0065 ? Math.max(0.03, Math.min(1, m[n] / 0.8) ** 0.25) : 0.03), 0) / each.length));
    const best = scores.reduce((a, b) => Math.max(a, b), 0);
    return items.map(([id], n) => [id, scores[n], n]).filter(([, s]) => s >= 0.3 && s >= 0.5 * best).sort((x, y) => y[1] - x[1] || x[2] - y[2])
      .filter(([id, s], place) => (place < 24 || s >= 0.523) && (!within || within.has(id))).map(([id]) => id);
  }, { much });
}
