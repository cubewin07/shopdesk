// Loaded with `electron -r`: macOS asks for the Keychain password and nobody answers for a while.
// The real prompt holds ShopDesk's main thread in the same way, and Chromium's helper processes quit
// after 15 s without an answer from it.
const { safeStorage } = require('electron');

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
