// Three layouts to choose from, on trial: ?ui=1, ?ui=2, ?ui=3, and the browser remembers. Without any, the wall of always.
const asked = new URLSearchParams(location.search).get('ui'), local = { get: (k) => { try { return localStorage.getItem(k); } catch { return null; } }, set: (k, v) => { try { localStorage.setItem(k, v); } catch { /* it keeps nothing */ } } };
if (/^[123]$/.test(asked)) { if (asked !== local.get('tb2-ui')) local.set('tb2-ui', asked); }
const ui = /^[123]$/.test(asked) ? asked : local.get('tb2-ui'), { Wall } = await import(ui ? `./ui${ui}.js` : './wall.js');
new Wall(document.getElementById('app'));
