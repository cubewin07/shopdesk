import type { Line } from './recorder';

/**
 * Dev-only probe of a platform's chat calls, from inside the page (Phase 10 Task 1; any platform since
 * Phase 11). A debugger on a shop page triggers Shopee's verification prompt, so this wraps `fetch`,
 * `XMLHttpRequest` and `WebSocket` instead.
 * It reports only shapes: paths without queries, query and header *names*, and body/response key names
 * with value types. The only values kept are short ones under `type`-like keys (e.g. "text").
 */
export const PROBE_PREFIX = '__shopdesk_probe__';

/** Shopee's chat API; other platforms pass their own filter (SHOPDESK_CHAT_PROBE_MATCH). */
export const DEFAULT_PROBE_MATCH = '/webchat/api/';

/**
 * The probe for one platform. `match` is a regular expression for the fetch/XHR URLs to record.
 * WebSockets are always recorded: host and path, direction, frame kind and size, and the key shape of
 * JSON text frames. Binary frames are never decoded.
 */
export function probeScript(match = DEFAULT_PROBE_MATCH): string {
  return `(() => {
  if (window.__shopdeskProbe) return;
  Object.defineProperty(window, '__shopdeskProbe', { value: true });
  const PREFIX = ${JSON.stringify(PROBE_PREFIX)};
  const KEEP = /^(type|message_type|msg_type|content_type|biz|source|cmd|method|event)$/i;
  // Paging settings, never secrets or personal data: kept as values so requests can be rebuilt exactly.
  const PAGING = /^(direction|biz_id|offset|limit|on_message_received|next_timestamp_nano)$/;
  const keep = (k) => KEEP.test(k) || PAGING.test(k);
  const MATCH = new RegExp(${JSON.stringify(match)});
  const shape = (v, key, depth) => {
    if (depth > 6) return '…';
    if (v === null) return 'null';
    if (Array.isArray(v)) return v.length ? [shape(v[0], '', depth + 1)] : [];
    if (typeof v === 'object') {
      const o = {};
      for (const k of Object.keys(v).slice(0, 60)) o[k] = shape(v[k], k, depth + 1);
      return o;
    }
    if (typeof v === 'string') {
      const t = v.trim();
      if ((t.startsWith('{') || t.startsWith('[')) && t.length < 5000000) {
        try { return { json: shape(JSON.parse(t), key, depth + 1) }; } catch (e) {}
      }
      return keep(key) && v.length <= 24 ? 'string:' + v : 'string';
    }
    if (typeof v === 'number') return keep(key) ? 'number:' + v : 'number';
    if (typeof v === 'boolean') return PAGING.test(key) ? 'boolean:' + v : 'boolean';
    return typeof v;
  };
  const bodyShape = (b) => {
    if (b == null) return null;
    if (typeof b === 'string') return shape(b, '', 0);
    return 'non-string body';
  };
  const parse = (u) => {
    try {
      const url = new URL(String(u), location.href);
      const out = { path: url.pathname.replace(/\\/\\d{6,}(?=\\/|$)/g, '/<id>'), query: Array.from(url.searchParams.keys()) };
      const values = {};
      for (const [k, v] of url.searchParams) if (PAGING.test(k) && v.length <= 24) values[k] = v;
      if (Object.keys(values).length) out.queryValues = values;
      return out;
    }
    catch (e) { return { path: '<unparsable>', query: [] }; }
  };
  const emit = (entry) => { try { console.log(PREFIX + JSON.stringify(entry)); } catch (e) {} };
  // Q13 (which field marks a non-buyer chat): per conversation only its id and small status fields,
  // never names, avatars or message text.
  const census = (path, t) => {
    if (!String(path).endsWith('/mini/conversations')) return;
    let list; try { list = JSON.parse(t); } catch (e) { return; }
    if (!Array.isArray(list)) return;
    const small = (v) => (typeof v === 'number' || typeof v === 'boolean' ? v : typeof v === 'string' ? (v.length <= 24 ? v : '…') : undefined);
    const chats = list.slice(0, 200).map((c) => {
      const o = { id: String(c && c.id), to_shop_id_set: Boolean(c && c.to_shop_id) };
      const f = { user_role: c.user_role, opposite_user_role: c.opposite_user_role, label_type: c.label_info && c.label_info.label_type, official_conv_type: c.official_chat && c.official_chat.official_conv_type, entry_point: c.entry_point, flag: c.flag, status: c.status, latest_message_type: c.latest_message_type, latest_message_source: c.latest_message_source };
      for (const [k, v] of Object.entries(f)) { const x = small(v); if (x !== undefined) o[k] = x; }
      return o;
    });
    emit({ kind: 'conv_census', chats });
  };
  const origFetch = window.fetch;
  if (origFetch) {
    window.fetch = function (input, init) {
      const url = typeof input === 'string' ? input : (input && input.url) || '';
      if (!MATCH.test(url)) return origFetch.apply(this, arguments);
      const method = (init && init.method) || (input && input.method) || 'GET';
      const h = init && init.headers;
      const headers = !h ? [] : typeof h.forEach === 'function' && !Array.isArray(h) ? (() => { const n = []; h.forEach((_, k) => n.push(k)); return n; })() : Array.isArray(h) ? h.map((p) => p[0]) : Object.keys(h);
      const base = { via: 'fetch', method: String(method).toUpperCase(), ...parse(url), headers, body: bodyShape(init && init.body) };
      return origFetch.apply(this, arguments).then((res) => {
        res.clone().text().then((t) => { emit({ ...base, status: res.status, response: shape(t, '', 0) }); census(base.path, t); }, () => emit({ ...base, status: res.status, response: 'unreadable' }));
        return res;
      }, (err) => { emit({ ...base, status: 0, error: 'network' }); throw err; });
    };
  }
  const XO = XMLHttpRequest.prototype.open;
  const XH = XMLHttpRequest.prototype.setRequestHeader;
  const XS = XMLHttpRequest.prototype.send;
  XMLHttpRequest.prototype.open = function (method, url) {
    this.__sdp = MATCH.test(String(url)) ? { via: 'xhr', method: String(method).toUpperCase(), ...parse(url), headers: [] } : null;
    return XO.apply(this, arguments);
  };
  XMLHttpRequest.prototype.setRequestHeader = function (name) {
    if (this.__sdp) this.__sdp.headers.push(String(name));
    return XH.apply(this, arguments);
  };
  XMLHttpRequest.prototype.send = function (body) {
    const p = this.__sdp;
    if (p) {
      p.body = bodyShape(body);
      this.addEventListener('loadend', () => {
        let response = 'unreadable';
        try { response = shape(this.responseText, '', 0); } catch (e) {}
        emit({ ...p, status: this.status, response });
      });
    }
    return XS.apply(this, arguments);
  };
  const OWS = window.WebSocket;
  if (OWS) {
    const where = (u) => { try { const url = new URL(String(u), location.href); return { host: url.host, path: url.pathname }; } catch (e) { return { host: '?', path: '<unparsable>' }; } };
    const frame = (d) => {
      if (typeof d === 'string') return { kind: 'text', size: d.length, shape: shape(d, '', 0) };
      if (d && typeof d.byteLength === 'number') return { kind: 'binary', size: d.byteLength };
      if (d && typeof d.size === 'number') return { kind: 'blob', size: d.size };
      return { kind: typeof d };
    };
    const W = function (url, protocols) {
      const ws = protocols === undefined ? new OWS(url) : new OWS(url, protocols);
      const at = where(url);
      emit({ via: 'ws', event: 'open', ...at });
      ws.addEventListener('message', (ev) => emit({ via: 'ws', dir: 'in', ...at, ...frame(ev.data) }));
      return ws;
    };
    W.prototype = OWS.prototype;
    for (const k of ['CONNECTING', 'OPEN', 'CLOSING', 'CLOSED']) if (k in OWS) W[k] = OWS[k];
    const OS = OWS.prototype.send;
    OWS.prototype.send = function (d) {
      emit({ via: 'ws', dir: 'out', ...where(this.url), ...frame(d) });
      return OS.apply(this, arguments);
    };
    window.WebSocket = W;
  }
})();`;
}

export const PROBE_SCRIPT = probeScript();

export interface ProbeTarget {
  executeJavaScript(code: string): Promise<unknown>;
  on(event: 'dom-ready', listener: () => void): unknown;
  on(event: 'console-message', listener: (...args: unknown[]) => void): unknown;
}

/** Reads the prefixed line from either Electron console-message signature. */
export function probeLine(args: unknown[]): string | null {
  const [first, , third] = args;
  const msg = typeof (first as { message?: unknown } | null)?.message === 'string' ? (first as { message: string }).message : typeof third === 'string' ? third : null;
  return msg && msg.startsWith(PROBE_PREFIX) ? msg.slice(PROBE_PREFIX.length) : null;
}

export function attachChatProbe(wc: ProbeTarget, view: string, write: (line: Line) => void, opts: { marker?: string; everyMs?: number; match?: string } = {}): void {
  const script = opts.match ? probeScript(opts.match) : PROBE_SCRIPT;
  const install = () => void wc.executeJavaScript(script).catch(() => undefined);
  wc.on('dom-ready', install);
  if (opts.marker) {
    let last = '';
    const snap = () =>
      void wc.executeJavaScript(domScript(opts.marker!)).then(
        (els) => {
          const key = JSON.stringify(els);
          if (key !== last) write({ type: 'chat_dom', view, elements: els });
          last = key;
        },
        () => undefined,
      );
    setInterval(snap, opts.everyMs ?? 15_000).unref?.();
  }
  wc.on('console-message', (...args: unknown[]) => {
    const raw = probeLine(args);
    if (!raw) return;
    try {
      write({ type: 'chat_probe', view, ...(JSON.parse(raw) as Record<string, unknown>) } as Line);
    } catch {
      /* not ours */
    }
  });
}

/**
 * Read-only layout snapshot of the chat panel (Phase 10, Task 3). It lists inputs, editable boxes,
 * buttons and any element whose own text is exactly `marker` (our test buyer's name), each with its
 * ancestor chain of tag.class names. No other text is recorded.
 */
export function domScript(marker: string): string {
  return `(() => {
    const MARK = ${JSON.stringify(marker)};
    const visible = (el) => { const r = el.getBoundingClientRect(); return r.width > 0 && r.height > 0; };
    const cls = (el) => (typeof el.className === 'string' ? el.className : '').trim().split(/\\s+/).filter(Boolean).slice(0, 4).join('.');
    const id = (el) => el.tagName.toLowerCase() + (cls(el) ? '.' + cls(el) : '');
    const chain = (el) => { const out = []; let e = el.parentElement; for (let i = 0; e && i < 8; i++, e = e.parentElement) out.push(id(e)); return out; };
    const own = (el) => Array.from(el.childNodes).filter((n) => n.nodeType === 3).map((n) => n.textContent).join('').trim();
    const attrs = (el) => { const o = {}; for (const a of Array.from(el.attributes)) if (/^(role|aria-label|placeholder|type|contenteditable|data-[\\w-]+)$/.test(a.name)) o[a.name] = /^data-/.test(a.name) ? (a.value.length <= 24 ? a.value : '…') : a.value.slice(0, 40); return o; };
    const pick = new Set();
    for (const el of Array.from(document.querySelectorAll('textarea, input, [contenteditable="true"], button, [role="button"]'))) if (visible(el)) pick.add(el);
    for (const el of Array.from(document.querySelectorAll('body *'))) if (own(el) === MARK && visible(el)) pick.add(el);
    return Array.from(pick).slice(0, 200).map((el) => {
      const r = el.getBoundingClientRect();
      return { el: id(el), attrs: attrs(el), isMarker: own(el) === MARK, ownTextLength: own(el).length, rect: [Math.round(r.x), Math.round(r.y), Math.round(r.width), Math.round(r.height)], chain: chain(el) };
    });
  })()`;
}
