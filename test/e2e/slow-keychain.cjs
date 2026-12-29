// Loaded with `electron -r`: macOS asks for the Keychain password and nobody answers for a while.
// The real prompt holds ShopDesk's main thread in the same way, and Chromium's helper processes quit
// after 15 s without an answer from it.
const { app, safeStorage } = require('electron');

const UNANSWERED_MS = 17_000;
const real = safeStorage.isEncryptionAvailable.bind(safeStorage);
let answered = false;
safeStorage.isEncryptionAvailable = () => {
  if (!answered) {
    answered = true;
    Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, UNANSWERED_MS);
    console.log('keychain answered');
  }
  return real();
};

// Shown when the test fails.
const from = Date.now();
const say = (what) => console.log(`${((Date.now() - from) / 1000).toFixed(1)} s ${what}`);
app.on('child-process-gone', (_e, d) => say(`${d.type} ${d.name ?? ''} gone: ${d.reason}`));
app.on('web-contents-created', (_e, wc) => {
  const { id } = wc;
  for (const event of ['did-start-navigation', 'did-navigate', 'dom-ready', 'did-finish-load', 'did-fail-load', 'render-process-gone']) wc.on(event, () => say(`page ${id} ${event}`));
});
