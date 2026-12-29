// Loaded with `electron -r`: ShopDesk's own window loads later than the shop's page, as on a busy Mac.
const { app } = require('electron');

const LATE_MS = 2_000;
let own = true;
app.on('browser-window-created', (_e, window) => {
  if (!own) return;
  own = false;
  const load = window.loadFile.bind(window);
  window.loadFile = (...args) => new Promise((done) => setTimeout(done, LATE_MS)).then(() => load(...args));
});
