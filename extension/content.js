// Isolated world in each Sapo chat frame: batches frames to the background worker and runs
// send commands it is given (only in the frame that has the chat composer).
const batch = [];
document.addEventListener('shopdesk-frame', (e) => {
  if (typeof e.detail === 'string') batch.push(e.detail);
});
setInterval(() => {
  if (batch.length) chrome.runtime.sendMessage({ type: 'frames', frames: batch.splice(0, 200) }).catch(() => {});
}, 500);

chrome.runtime.onMessage.addListener((msg, _sender, reply) => {
  if (msg?.type !== 'send') return false;
  globalThis
    .shopdeskSend(document, msg.command)
    .then(reply, (err) => reply({ ok: false, error: `sender_crashed:${String(err).slice(0, 200)}` }));
  return true;
});
