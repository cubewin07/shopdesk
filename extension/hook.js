// MAIN world, document_start, Sapo chat frames only. Passive: it reads Socket.IO frames the page
// receives and forwards only `social_notification` ones. It never sends on the socket.
(() => {
  const Native = window.WebSocket;
  function Hooked(url, protocols) {
    const ws = protocols === undefined ? new Native(url) : new Native(url, protocols);
    ws.addEventListener('message', (e) => {
      if (typeof e.data === 'string' && e.data.startsWith('42["social_notification"')) {
        document.dispatchEvent(new CustomEvent('shopdesk-frame', { detail: e.data }));
      }
    });
    return ws;
  }
  Hooked.prototype = Native.prototype;
  for (const k of ['CONNECTING', 'OPEN', 'CLOSING', 'CLOSED']) Hooked[k] = Native[k];
  window.WebSocket = Hooked;
})();
