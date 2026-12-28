// The page he chose: the home and the similar ones of layout 1, with the capsule of 2 (web/ui1.js). ?ui=2 and ?ui=3 still open the other two.
const asked = new URLSearchParams(location.search).get('ui'), { Wall } = await import(`./ui${/^[23]$/.test(asked) ? asked : 1}.js`);
new Wall(document.getElementById('app'));
