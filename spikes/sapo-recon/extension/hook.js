// MAIN world, document_start: observe WebSocket traffic of the Sapo chat app. Read-only:
// it never calls send() itself and never changes the data the page sees.
(() => {
  const CAP = 200_000;
  const report = (detail) => document.dispatchEvent(new CustomEvent('shopdesk-recon', { detail: JSON.stringify(detail) }));
  const text = (d) => (typeof d === 'string' ? d.slice(0, CAP) : `<binary ${d?.byteLength ?? d?.size ?? '?'}>`);
  const isPing = (d) => d === '2' || d === '3';
  const Native = window.WebSocket;
  function Hooked(url, protocols) {
    const ws = protocols === undefined ? new Native(url) : new Native(url, protocols);
    report({ kind: 'ws_open', url: String(url).split('?')[0] });
    ws.addEventListener('message', (e) => { if (!isPing(e.data)) report({ kind: 'ws_recv', url: String(url).split('?')[0], data: text(e.data) }); });
    const send = ws.send.bind(ws);
    ws.send = (d) => { if (!isPing(d)) report({ kind: 'ws_send', url: String(url).split('?')[0], data: text(d) }); return send(d); };
    return ws;
  }
  Hooked.prototype = Native.prototype;
  for (const k of ['CONNECTING', 'OPEN', 'CLOSING', 'CLOSED']) Hooked[k] = Native[k];
  window.WebSocket = Hooked;
  report({ kind: 'note', note: 'hook installed', href: location.pathname, top: window.top === window });
})();
