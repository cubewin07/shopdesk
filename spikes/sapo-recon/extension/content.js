// Isolated world: relays hook reports and sends a DOM outline every 30 s. Read-only.
const queue = [];
document.addEventListener('shopdesk-recon', (e) => { try { queue.push(JSON.parse(e.detail)); } catch {} });
setInterval(() => { if (queue.length) chrome.runtime.sendMessage({ items: queue.splice(0) }); }, 2000);

function outline(root, maxLines = 4000) {
  const lines = [];
  const walk = (el, depth) => {
    if (lines.length >= maxLines || depth > 40) return;
    const attrs = [...el.attributes].filter((a) => /^(data-|aria-|role$|placeholder$|contenteditable$|type$|name$|id$)/.test(a.name)).map((a) => `${a.name}=${JSON.stringify(a.value.slice(0, 60))}`);
    const own = [...el.childNodes].filter((n) => n.nodeType === 3).map((n) => n.textContent.trim()).join(' ').slice(0, 40);
    const cls = typeof el.className === 'string' ? el.className.trim().replace(/\s+/g, '.') : '';
    lines.push(`${'  '.repeat(depth)}${el.tagName.toLowerCase()}${cls ? '.' + cls : ''}${attrs.length ? ' [' + attrs.join(' ') + ']' : ''}${own ? ' "' + own + '"' : ''}`);
    for (const c of el.children) walk(c, depth + 1);
  };
  walk(root, 0);
  return lines.join('\n');
}
let last = '';
setInterval(() => {
  if (!document.body) return;
  const dom = outline(document.body);
  if (dom === last) return;
  last = dom;
  const anchors = {};
  for (const [name, needle] of Object.entries({ shopLine: 'Tin nhắn trên', sentBy: 'Được gửi bởi', orders: 'Đơn hàng' })) {
    const el = [...document.querySelectorAll('body *')].find((n) => n.children.length === 0 && n.textContent.includes(needle));
    anchors[name] = el ? outline(el.parentElement?.parentElement ?? el, 60) : null;
  }
  const composer = document.querySelector('textarea, [contenteditable="true"], input[placeholder*="tin nh"]');
  anchors.composer = composer ? outline(composer.parentElement?.parentElement?.parentElement ?? composer, 80) : null;
  chrome.runtime.sendMessage({ items: [{ kind: 'dom', href: location.pathname + location.search.replace(/hmac=[^&]+/, 'hmac=…'), anchors, dom }] });
}, 30_000);
