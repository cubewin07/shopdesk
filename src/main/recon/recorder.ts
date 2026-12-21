import { createWriteStream, mkdirSync } from 'node:fs';
import path from 'node:path';
import { BODY_CAP, isRecordable, redactBody, safeHeaders } from './redact';

/**
 * Dev-only recon recorder (Phase 8): watches a shop view's network traffic through the Chrome
 * DevTools protocol and appends JSONL lines. It never sends requests or touches the page.
 */

export interface DebuggerLike {
  attach(version?: string): void;
  sendCommand(method: string, params?: Record<string, unknown>): Promise<unknown>;
  on(event: 'message', listener: (e: unknown, method: string, params: unknown) => void): unknown;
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
  const reqs = new Map<string, Pending>();
  const sockets = new Map<string, string>();

  dbg.on('message', (_e, method: string, params: unknown) => {
    const p = params as NetParams;
    switch (method) {
      case 'Network.requestWillBeSent': {
        const r = p.request!;
        if (!isRecordable(r.url)) return;
        reqs.set(p.requestId, {
          url: r.url,
          method: r.method,
          resourceType: p.type,
          reqHeaders: safeHeaders(r.headers),
          postData: r.postData === undefined ? undefined : redactBody(r.postData),
        });
        return;
      }
      case 'Network.responseReceived': {
        const r = reqs.get(p.requestId);
        if (!r) return;
        r.status = p.response?.status;
        r.mime = p.response?.mimeType;
        r.resourceType = p.type ?? r.resourceType;
        return;
      }
      case 'Network.loadingFinished': {
        const r = reqs.get(p.requestId);
        reqs.delete(p.requestId);
        if (!r || !BODY_TYPES.has(r.resourceType ?? '') || (r.mime && !BODY_MIME.test(r.mime))) return;
        void dbg
          .sendCommand('Network.getResponseBody', { requestId: p.requestId })
          .then((res) => {
            const b = res as { body: string; base64Encoded: boolean };
            return b.base64Encoded ? `<base64 ${b.body.length} chars>` : redactBody(b.body);
          })
          .catch(() => '<unavailable>')
          .then((body) => write({ type: 'http', view, page: wc.getURL(), ...r, body }));
        return;
      }
      case 'Network.webSocketCreated':
        if (!p.url || !isRecordable(p.url)) return;
        sockets.set(p.requestId, p.url);
        write({ type: 'ws_open', view, url: p.url });
        return;
      case 'Network.webSocketFrameReceived':
      case 'Network.webSocketFrameSent': {
        const url = sockets.get(p.requestId);
        if (!url) return;
        const payload = p.response?.payloadData ?? '';
        const data = p.response?.opcode === 1 ? redactBody(payload) : `<binary opcode=${p.response?.opcode} ${payload.length} b64 chars> ${payload.slice(0, 2000)}`;
        write({ type: method.endsWith('Received') ? 'ws_recv' : 'ws_send', view, url, data });
        return;
      }
      case 'Network.webSocketClosed':
        if (sockets.has(p.requestId)) write({ type: 'ws_close', view, url: sockets.get(p.requestId) });
        sockets.delete(p.requestId);
        return;
    }
  });
  void dbg.sendCommand('Network.enable', { maxPostDataSize: BODY_CAP }).catch(() => {});
  wc.on('did-navigate', (_e, url) => write({ type: 'nav', view, url: isRecordable(url) ? url : '<auth page>' }));
}

/** A JSONL writer in `dir`, one file per app run. */
export function openCaptureFile(dir: string): { file: string; write: (line: Line) => void } {
  mkdirSync(dir, { recursive: true });
  const file = path.join(dir, `${new Date().toISOString().replace(/[:.]/g, '-')}.jsonl`);
  const out = createWriteStream(file, { flags: 'a' });
  return { file, write: (line) => out.write(`${JSON.stringify({ ts: new Date().toISOString(), ...line })}\n`) };
}
