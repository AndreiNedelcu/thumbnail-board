// What the extension knows about YouTube: which video, which picture, and what else is being tested.
// It runs inside youtube.com, because YouTube refuses requests that come from an extension.
(() => {
  const ID = /^[\w-]{11}$/;
  // Thumbnails only: not the frames of a chapter, a short or a moving preview.
  const PICTURE = /^https:\/\/i\d*\.ytimg\.com\/vi(?:_webp)?\/([\w-]{11})\/((?:0|default|(?:mq|hq|sd|maxres)default|hq720)(?:_live|_custom_\w+)?)\.(?:jpg|webp)/;
  const MAIN = ['maxresdefault', 'hq720', 'sddefault', 'hqdefault'];
  const LOOKS = [2, 4, 4]; // visits per round: two tell whether there is a test, ten find its three pictures 95% of the time
  const MAX_IN_TEST = 3;
  const PATIENCE = 2500; // a visit takes under a second; when YouTube is refusing it takes nine, and he is waiting
  const REST = 5 * 60_000; // after a refusal YouTube is left alone, and saving does not wait for it
  const SAME = 16; // measured: one picture in two sizes differs by up to 6, two pictures of a test by more than 145

  /** The video and the file name behind a thumbnail's address, or null. */
  function pictureFrom(url) {
    const m = PICTURE.exec(url || '');
    return m && { id: m[1], name: m[2] };
  }

  /** The video behind a watch, youtu.be, shorts, live or embed link, or a thumbnail address. */
  function videoIdFrom(url) {
    let u;
    try { u = new URL(url); } catch { return null; }
    const host = u.hostname.replace(/^www\.|^m\./, '');
    const parts = u.pathname.split('/').filter(Boolean);
    let id = null;
    if (host === 'youtu.be') id = parts[0];
    else if (host.endsWith('youtube.com')) id = u.searchParams.get('v') || (['shorts', 'live', 'embed'].includes(parts[0]) ? parts[1] : null);
    else if (host.endsWith('ytimg.com')) id = parts[0]?.startsWith('vi') ? parts[1] : null;
    return id && ID.test(id) ? id : null;
  }

  // Without cookies, so each request is a new visitor and nothing touches his account or history.
  async function ask(endpoint, body, fetcher) {
    const response = await fetcher(`https://www.youtube.com/youtubei/v1/${endpoint}?prettyPrint=false`, {
      method: 'POST', credentials: 'omit', headers: { 'Content-Type': 'application/json' }, signal: AbortSignal.timeout(PATIENCE),
      body: JSON.stringify({ context: { client: { clientName: 'WEB', clientVersion: '2.20261215.01.00', hl: 'en' } }, ...body }),
    });
    if (!response.ok) throw new Error(`YouTube refused (${response.status})`);
    return JSON.parse(await response.text());
  }

  function shortViews(n) {
    if (n >= 1e6) return (n / 1e6).toFixed(1).replace(/\.0$/, '') + 'M';
    if (n >= 1e3) return (n / 1e3).toFixed(1).replace(/\.0$/, '') + 'K';
    return String(n);
  }

  /** Title, channel and views. Nice to have: the board fills in later what is missing. */
  async function details(id, fetcher = fetch) {
    try {
      const { videoDetails: v = {}, microformat } = await ask('player', { videoId: id }, fetcher);
      const channelUrl = String(microformat?.playerMicroformatRenderer?.ownerProfileUrl || '').replace(/^http:/, 'https:');
      const info = { title: v.title, channel: v.author, channelId: v.channelId, channelUrl, channelHandle: channelUrl.match(/\/(@[^/?]+)/)?.[1], views: Number(v.viewCount) > 0 ? shortViews(Number(v.viewCount)) : '' };
      return Object.fromEntries(Object.entries(info).filter(([, value]) => value));
    } catch { return {}; }
  }

  /** One visit: the address of the picture under test that YouTube shows this time, at its largest, or null. */
  async function look(id, query, fetcher) {
    let best = null;
    const walk = (node) => {
      if (!node || typeof node !== 'object') return;
      const picture = typeof node.url === 'string' && pictureFrom(node.url);
      if (picture && picture.id === id && picture.name.includes('_custom_') && (node.width || 0) > (best?.width || 0)) best = { url: node.url, width: node.width };
      for (const child of Object.values(node)) walk(child);
    };
    walk(await ask('search', { query }, fetcher));
    return best?.url || null;
  }

  const patience = { until: 0 };

  /**
   * Every picture of the video's A/B test, told one by one to `found` as they appear.
   * No test costs two visits. It stops at the first refusal and does not try again for a while.
   */
  async function test(id, { seen, found = () => {}, fetcher = fetch, rest = patience } = {}) {
    if (Date.now() < rest.until) return 0;
    const names = new Set();
    const add = (url) => {
      const name = pictureFrom(url)?.name;
      if (!name?.includes('_custom_') || names.has(name.match(/_custom_\w+/)[0])) return;
      names.add(name.match(/_custom_\w+/)[0]);
      found(url);
    };
    // Neither way of searching finds every video, so they take turns.
    const queries = [`"${id}"`, `https://www.youtube.com/watch?v=${id}`];
    let known = pictureFrom(seen)?.name.includes('_custom_');
    for (const visits of LOOKS) {
      const answers = await Promise.allSettled(Array.from({ length: visits }, (_, i) => look(id, queries[i % 2], fetcher).then((url) => { if (url) { known = true; add(url); } })));
      const refused = answers.some((a) => a.status === 'rejected');
      if (refused) rest.until = Date.now() + REST;
      if (!known || names.size >= MAX_IN_TEST || refused) break;
    }
    return names.size;
  }

  /** The bytes of a picture, its size and a tiny copy to compare it with others. Null when there is none. */
  async function load(url, cache = 'default') {
    try {
      const response = await fetch(url, { cache, credentials: 'omit', signal: AbortSignal.timeout(8000) });
      if (!response.ok) return null;
      const blob = await response.blob();
      const image = await createImageBitmap(blob);
      const { width, height } = image;
      // The old 4:3 files are the same picture between two black bars.
      const inner = Math.min(height, Math.round((width * 9) / 16));
      const canvas = new OffscreenCanvas(320, 180);
      const context = canvas.getContext('2d', { willReadFrequently: true });
      context.imageSmoothingQuality = 'high';
      context.drawImage(image, 0, (height - inner) / 2, width, inner, 0, 0, 320, 180);
      image.close();
      return { url, blob, width, height, tiny: tiny(context.getImageData(0, 0, 320, 180).data) };
    } catch { return null; }
  }

  /** The picture YouTube gives as the video's own, in its best size. */
  async function main(id, read = load) {
    for (const name of MAIN) {
      const picture = await read(`https://i.ytimg.com/vi/${id}/${name}.jpg`);
      if (picture) return picture;
    }
    return null;
  }

  // 32 x 18 mean colours: the size and the compression of the file average out, a changed word does not.
  function tiny(pixels) {
    const cells = new Float32Array(32 * 18 * 3);
    for (let y = 0; y < 180; y++) for (let x = 0; x < 320; x++) for (let c = 0; c < 3; c++)
      cells[(Math.floor(y / 10) * 32 + Math.floor(x / 10)) * 3 + c] += pixels[(y * 320 + x) * 4 + c] / 100;
    return cells;
  }

  /** How different two tiny copies are in the places where they differ most: 0 to 255. */
  function distance(a, b) {
    const cells = Array.from({ length: a.length / 3 }, (_, i) => (Math.abs(a[i * 3] - b[i * 3]) + Math.abs(a[i * 3 + 1] - b[i * 3 + 1]) + Math.abs(a[i * 3 + 2] - b[i * 3 + 2])) / 3);
    return cells.sort((p, q) => q - p).slice(0, 6).reduce((p, q) => p + q) / 6;
  }

  const same = (a, b) => distance(a.tiny, b.tiny) < SAME;

  /**
   * The different pictures of a video, each in its best version: first the one he sees, then the others when it is in a
   * test. `changed` gets the list every time it grows, so the first ones can be shown while the rest arrive.
   */
  async function pictures(id, { seen, changed = () => {}, fetcher = fetch, read = load, rest } = {}) {
    const list = [], waiting = [];
    const add = (picture) => {
      const twin = picture && list.find((p) => same(p, picture));
      if (twin && picture.width > twin.width) Object.assign(twin, picture);
      if (!picture || twin) return;
      list.push(picture);
      changed(list);
    };
    const own = main(id, read);
    // From the browser's cache: the very file on his screen, even if YouTube has just changed it.
    const first = (seen && (await read(seen, 'force-cache'))) || (await own);
    if (!first) throw new Error('No picture');
    add(first);
    const begin = () => { if (!waiting.length) waiting.push(own.then(add)); };
    if (pictureFrom(seen)?.name.includes('_custom_')) begin();
    await test(id, { seen, fetcher, rest, found: (url) => { begin(); waiting.push(read(url).then(add)); } });
    // Without a test the video's own picture only counts as a better copy of the one he sees.
    if (!waiting.length && (await own) && same(first, await own)) add(await own);
    await Promise.all(waiting);
    return list;
  }

  globalThis.tbYouTube = { pictureFrom, videoIdFrom, details, test, load, distance, same, pictures };
})();
