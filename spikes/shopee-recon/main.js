// Phase 0 throwaway spike: open Shopee Seller Center (VN) in a persistent partition
// and record XHR/fetch responses + WebSocket frames to captures/*.jsonl.
// The human logs in. Login/auth/OTP traffic is NOT recorded. Cookies are never recorded.
const { app, BrowserWindow, session } = require('electron');
const fs = require('node:fs');
const path = require('node:path');

const START_URL = 'https://banhang.shopee.vn/';
const PARTITION = 'persist:recon-shopee';
const BODY_CAP = 200 * 1024;
const SENSITIVE_URL = /login|logout|auth|passport|account\/(security|verify)|otp|captcha|password|token|signin|signup|register/i;
const SHOPEE_HOST = /(^|\.)shopee\.(vn|com|sg|co\.id|com\.my|co\.th|ph|tw|com\.br)$|(^|\.)shopeemobile\.com$|(^|\.)susercontent\.com$/i;
const INTERESTING_TYPES = new Set(['XHR', 'Fetch', 'EventSource', 'Other']);

app.setName('shopdesk-recon');
const capturesDir = path.join(__dirname, 'captures');
fs.mkdirSync(capturesDir, { recursive: true });
const outFile = path.join(capturesDir, `${new Date().toISOString().replace(/[:.]/g, '-')}.jsonl`);
const out = fs.createWriteStream(outFile, { flags: 'a' });
const write = (obj) => out.write(JSON.stringify({ ts: new Date().toISOString(), ...obj }) + '\n');

function hostOf(url) { try { return new URL(url).hostname; } catch { return ''; } }
function isShopee(url) { return SHOPEE_HOST.test(hostOf(url)); }
function safeHeaders(h = {}) {
  // header names only; x-* values truncated to 12 chars (to spot signatures without storing them). Never cookies.
  const res = {};
  for (const [k, v] of Object.entries(h)) {
    const key = k.toLowerCase();
    if (key === 'cookie' || key === 'set-cookie' || key === 'authorization') { res[key] = '<redacted>'; continue; }
    res[key] = key.startsWith('x-') || key.startsWith('af-') ? String(v).slice(0, 12) + (String(v).length > 12 ? '…' : '') : '';
  }
  return res;
}

function chromeUA() {
  return app.userAgentFallback
    .replace(/\sElectron\/\S+/, '')
    .replace(new RegExp(`\\s${app.getName()}\\/\\S+`), '');
}

function attach(wc, label) {
  const dbg = wc.debugger;
  try { dbg.attach('1.3'); } catch (e) { console.error('attach failed', label, e.message); return; }
  const reqs = new Map(); // requestId -> meta
  const wsUrls = new Map();

  dbg.on('message', async (_e, method, p) => {
    try {
      switch (method) {
        case 'Network.requestWillBeSent': {
          const url = p.request.url;
          if (!isShopee(url) || SENSITIVE_URL.test(url)) return;
          reqs.set(p.requestId, {
            url, method: p.request.method, resourceType: p.type,
            reqHeaders: safeHeaders(p.request.headers),
            postData: p.request.postData ? p.request.postData.slice(0, BODY_CAP) : undefined,
          });
          break;
        }
        case 'Network.responseReceived': {
          const r = reqs.get(p.requestId);
          if (!r) return;
          r.status = p.response.status;
          r.mime = p.response.mimeType;
          r.resourceType = p.type || r.resourceType;
          break;
        }
        case 'Network.loadingFinished': {
          const r = reqs.get(p.requestId);
          reqs.delete(p.requestId);
          if (!r || !INTERESTING_TYPES.has(r.resourceType)) return;
          if (r.mime && !/json|text\/plain|protobuf|octet/i.test(r.mime)) return;
          let body;
          try {
            const res = await dbg.sendCommand('Network.getResponseBody', { requestId: p.requestId });
            body = res.base64Encoded ? `<base64 ${res.body.length} chars>` : res.body.slice(0, BODY_CAP);
          } catch { body = '<unavailable>'; }
          write({ type: 'http', view: label, page: wc.getURL(), ...r, body });
          break;
        }
        case 'Network.webSocketCreated':
          if (!isShopee(p.url)) return;
          wsUrls.set(p.requestId, p.url);
          write({ type: 'ws_open', view: label, url: p.url });
          break;
        case 'Network.webSocketFrameReceived':
        case 'Network.webSocketFrameSent': {
          const url = wsUrls.get(p.requestId);
          if (!url) return;
          const data = p.response.opcode === 1 ? p.response.payloadData.slice(0, BODY_CAP) : `<binary opcode=${p.response.opcode} ${p.response.payloadData.length} b64 chars> ${p.response.payloadData.slice(0, 2000)}`;
          write({ type: method.endsWith('Received') ? 'ws_recv' : 'ws_send', view: label, url, data });
          break;
        }
        case 'Network.webSocketClosed':
          if (wsUrls.has(p.requestId)) write({ type: 'ws_close', view: label, url: wsUrls.get(p.requestId) });
          break;
      }
    } catch (e) { console.error('capture error', e); }
  });
  dbg.sendCommand('Network.enable', { maxPostDataSize: BODY_CAP }).catch((e) => console.error(e));
  wc.on('did-navigate', (_e, url) => write({ type: 'nav', view: label, url: SENSITIVE_URL.test(url) ? '<auth page>' : url }));
}

let counter = 0;
app.on('web-contents-created', (_e, wc) => {
  // also captures popups / chat windows opened by Seller Center
  if (wc.getType() === 'window' || wc.getType() === 'webview') {
    const label = counter++ === 0 ? 'main' : `popup-${counter}`;
    wc.setWindowOpenHandler(() => ({ action: 'allow', overrideBrowserWindowOptions: { webPreferences: { partition: PARTITION } } }));
    attach(wc, label);
  }
});

app.whenReady().then(() => {
  const ses = session.fromPartition(PARTITION);
  ses.setUserAgent(chromeUA(), 'vi-VN,vi');
  const win = new BrowserWindow({
    width: 1400, height: 900, title: 'ShopDesk recon — Shopee',
    webPreferences: { partition: PARTITION, contextIsolation: true, sandbox: true },
  });
  win.loadURL(START_URL);
  console.log('Recording to', outFile);
});

app.on('window-all-closed', () => { out.end(); app.quit(); });
