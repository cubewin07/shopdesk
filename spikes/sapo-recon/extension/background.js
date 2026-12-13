// Forwards recon items to the local recorder only.
chrome.runtime.onMessage.addListener((msg) => {
  if (!Array.isArray(msg?.items)) return;
  fetch('http://127.0.0.1:47819/record', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(msg.items) }).catch(() => {});
});
