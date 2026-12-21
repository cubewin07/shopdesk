import type { Line } from './recorder';

/**
 * Dev-only probe of Shopee's chat HTTP calls, from inside the page (Phase 10, Task 1). A debugger on a
 * shop page triggers Shopee's verification prompt, so this wraps `fetch` and `XMLHttpRequest` instead.
 * It reports only shapes: paths without queries, query and header *names*, and body/response key names
 * with value types. The only values kept are short ones under `type`-like keys (e.g. "text").
 */
export const PROBE_PREFIX = '__shopdesk_probe__';

export const PROBE_SCRIPT = `(() => {
  if (window.__shopdeskProbe) return;
  Object.defineProperty(window, '__shopdeskProbe', { value: true });
  const PREFIX = ${JSON.stringify(PROBE_PREFIX)};
  const KEEP = /^(type|message_type|msg_type|content_type|biz|source)$/i;
  const MATCH = /\\/webchat\\/api\\//;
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
      if ((t.startsWith('{') || t.startsWith('[')) && t.length < 20000) {
        try { return { json: shape(JSON.parse(t), key, depth + 1) }; } catch (e) {}
      }
      return KEEP.test(key) && v.length <= 24 ? 'string:' + v : 'string';
    }
    if (typeof v === 'number') return KEEP.test(key) ? 'number:' + v : 'number';
    return typeof v;
  };
  const bodyShape = (b) => {
    if (b == null) return null;
    if (typeof b === 'string') return shape(b, '', 0);
    return 'non-string body';
  };
  const parse = (u) => {
    try { const url = new URL(String(u), location.href); return { path: url.pathname, query: Array.from(url.searchParams.keys()) }; }
    catch (e) { return { path: '<unparsable>', query: [] }; }
  };
  const emit = (entry) => { try { console.log(PREFIX + JSON.stringify(entry)); } catch (e) {} };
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
        res.clone().text().then((t) => emit({ ...base, status: res.status, response: shape(t, '', 0) }), () => emit({ ...base, status: res.status, response: 'unreadable' }));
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
})();`;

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

export function attachChatProbe(wc: ProbeTarget, view: string, write: (line: Line) => void): void {
  const install = () => void wc.executeJavaScript(PROBE_SCRIPT).catch(() => undefined);
  wc.on('dom-ready', install);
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
