import { createWriteStream, mkdirSync } from 'node:fs';
import path from 'node:path';
import { BODY_CAP, isRecordable, redactBody, safeHeaders, safeUrl } from './redact';

/**
 * Dev-only recon recorder (Phase 8): watches a shop view's network traffic through the Chrome
 * DevTools protocol and appends JSONL lines. It never sends requests or touches the page.
 */

export interface DebuggerLike {
  attach(version?: string): void;
  sendCommand(method: string, params?: Record<string, unknown>, sessionId?: string): Promise<unknown>;
  on(event: 'message', listener: (e: unknown, method: string, params: unknown, sessionId?: string) => void): unknown;
}

export interface RecordedTarget {
  debugger: DebuggerLike;
  getURL(): string;
  on(event: 'did-navigate', listener: (e: unknown, url: string) => void): unknown;
}

export type Line = Record<string, unknown>;

const BODY_TYPES = new Set(['XHR', 'Fetch', 'EventSource', 'Other']);
const BODY_MIME = /json|text\/plain|protobuf|octet/i;

interface Pending {
  url: string;
  method: string;
  resourceType?: string;
  reqHeaders: Record<string, string>;
  postData?: string;
  status?: number;
  mime?: string;
}

interface NetParams {
  requestId: string;
  sessionId?: string;
  targetInfo?: { type: string; url: string };
  type?: string;
  url?: string;
  request?: { url: string; method: string; headers?: Record<string, unknown>; postData?: string };
  response?: { status?: number; mimeType?: string; opcode?: number; payloadData?: string };
}

export function attachRecorder(wc: RecordedTarget, view: string, write: (line: Line) => void): void {
  const dbg = wc.debugger;
  try {
    dbg.attach('1.3');
  } catch {
    return; // DevTools or another recorder holds it; never fight over the page
  }
  recordSession(dbg, view, write, { root: true, page: () => wc.getURL() });
  wc.on('did-navigate', (_e, url) => write({ type: 'nav', view, url: isRecordable(url) ? safeUrl(url) : '<auth page>' }));
}

/**
 * Records the Network traffic of a DevTools connection and of every target it attaches to.
 * `root: false` leaves the connection's own target alone (a browser-level connection has no
 * Network and must not auto-attach to every page); only targets attached to it are recorded.
 */
export function recordSession(dbg: Pick<DebuggerLike, 'sendCommand' | 'on'>, view: string, write: (line: Line) => void, opts: { root: boolean; page?: () => string }): void {
  // Electron rejects an explicit `undefined` session: pass one only for attached targets.
  const send = (method: string, params: Record<string, unknown>, sessionId?: string) =>
    sessionId ? dbg.sendCommand(method, params, sessionId) : dbg.sendCommand(method, params);
  const reqs = new Map<string, Pending & { target?: string }>();
  const sockets = new Map<string, string>();
  // Shopee's chat runs in workers, which are separate DevTools targets: follow them (flat sessions).
  const targets = new Map<string, string>();
  const AUTO_ATTACH = { autoAttach: true, waitForDebuggerOnStart: false, flatten: true };
  // Where unrecorded traffic goes: host only, once per host. Sign-in pages on Shopee leave nothing.
  const skippedHosts = new Set<string>();
  const noteSkipped = (url: string, target?: string) => {
    let host = '';
    try {
      host = new URL(url).hostname;
    } catch {
      return;
    }
    if (!host || /(^|\.)shopee\.(vn|sg|com)$/i.test(host) || skippedHosts.has(host)) return;
    skippedHosts.add(host);
    write({ type: 'skipped', view, ...(target ? { target } : {}), host });
  };
  const enable = (sessionId?: string) => {
    void send('Network.enable', { maxPostDataSize: BODY_CAP }, sessionId).catch(() => {});
    void send('Target.setAutoAttach', AUTO_ATTACH, sessionId).catch(() => {});
  };

  dbg.on('message', (_e, method: string, params: unknown, sessionId?: string) => {
    const p = params as NetParams;
    const key = `${sessionId ?? ''}:${p.requestId}`;
    const target = sessionId ? targets.get(sessionId) : undefined;
    switch (method) {
      case 'Target.attachedToTarget': {
        const info = p.targetInfo!;
        targets.set(p.sessionId!, info.type);
        write({ type: 'target', view, targetType: info.type, url: isRecordable(info.url) ? safeUrl(info.url) : '<other>' });
        enable(p.sessionId);
        return;
      }
      case 'Network.requestWillBeSent': {
        const r = p.request!;
        if (!isRecordable(r.url)) {
          noteSkipped(r.url, target);
          return;
        }
        reqs.set(key, {
          ...(target ? { target } : {}),
          url: safeUrl(r.url),
          method: r.method,
          resourceType: p.type,
          reqHeaders: safeHeaders(r.headers),
          postData: r.postData === undefined ? undefined : redactBody(r.postData),
        });
        return;
      }
      case 'Network.responseReceived': {
        const r = reqs.get(key);
        if (!r) return;
        r.status = p.response?.status;
        r.mime = p.response?.mimeType;
        r.resourceType = p.type ?? r.resourceType;
        return;
      }
      case 'Network.loadingFinished': {
        const r = reqs.get(key);
        reqs.delete(key);
        if (!r || !BODY_TYPES.has(r.resourceType ?? '') || (r.mime && !BODY_MIME.test(r.mime))) return;
        void send('Network.getResponseBody', { requestId: p.requestId }, sessionId)
          .then((res) => {
            const b = res as { body: string; base64Encoded: boolean };
            return b.base64Encoded ? `<base64 ${b.body.length} chars>` : redactBody(b.body);
          })
          .catch(() => '<unavailable>')
          .then((body) => write({ type: 'http', view, ...(opts.page ? { page: safeUrl(opts.page()) } : {}), ...r, body }));
        return;
      }
      case 'Network.webSocketCreated':
        if (!p.url || !isRecordable(p.url)) {
          if (p.url) noteSkipped(p.url, target);
          return;
        }
        sockets.set(key, safeUrl(p.url));
        write({ type: 'ws_open', view, ...(target ? { target } : {}), url: safeUrl(p.url) });
        return;
      case 'Network.webSocketFrameReceived':
      case 'Network.webSocketFrameSent': {
        const url = sockets.get(key);
        if (!url) return;
        const payload = p.response?.payloadData ?? '';
        const data = p.response?.opcode === 1 ? redactBody(payload) : `<binary opcode=${p.response?.opcode} ${payload.length} b64 chars> ${payload.slice(0, 2000)}`;
        write({ type: method.endsWith('Received') ? 'ws_recv' : 'ws_send', view, url, data });
        return;
      }
      case 'Network.webSocketClosed':
        if (sockets.has(key)) write({ type: 'ws_close', view, url: sockets.get(key) });
        sockets.delete(key);
        return;
    }
  });
  if (opts.root) enable();
}

/** A JSONL writer in `dir`, one file per app run. */
export function openCaptureFile(dir: string, prefix = ''): { file: string; write: (line: Line) => void } {
  mkdirSync(dir, { recursive: true });
  const file = path.join(dir, `${prefix}${new Date().toISOString().replace(/[:.]/g, '-')}.jsonl`);
  const out = createWriteStream(file, { flags: 'a' });
  return { file, write: (line) => out.write(`${JSON.stringify({ ts: new Date().toISOString(), ...line })}\n`) };
}
