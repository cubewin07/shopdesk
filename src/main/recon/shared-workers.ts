import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { recordSession, type DebuggerLike, type Line } from './recorder';
import { isRecordable } from './redact';

/**
 * Shopee's Seller Center runs its chat in a shared worker (`/chateasy/worker.js`), which a page's own
 * debugger cannot reach. In recon mode the app opens a local-only DevTools port; this attaches
 * through it to Shopee's shared workers only (never pages, never other sites) and records them.
 */

type Cdp = Pick<DebuggerLike, 'sendCommand' | 'on'>;

interface TargetInfo {
  targetId: string;
  type: string;
  url: string;
  attached?: boolean;
}

/** Returns a stop function. Shopee restarts the chat worker when the page navigates, so also poll. */
export function watchShopeeSharedWorkers(cdp: Cdp, write: (line: Line) => void, opts: { pollMs?: number } = {}): () => void {
  const seen = new Set<string>();
  recordSession(cdp, 'shopee/shared_worker', write, { root: false });
  const consider = (info: TargetInfo) => {
    if (info.type !== 'shared_worker' || !isRecordable(info.url) || info.attached || seen.has(info.targetId)) return;
    seen.add(info.targetId);
    void cdp.sendCommand('Target.attachToTarget', { targetId: info.targetId, flatten: true }).catch(() => seen.delete(info.targetId));
  };
  cdp.on('message', (_e, method, params) => {
    if (method === 'Target.targetCreated' || method === 'Target.targetInfoChanged') consider((params as { targetInfo: TargetInfo }).targetInfo);
  });
  void cdp.sendCommand('Target.setDiscoverTargets', { discover: true }).catch(() => {});
  const timer = setInterval(() => {
    void cdp
      .sendCommand('Target.getTargets')
      .then((r) => {
        for (const t of (r as { targetInfos?: TargetInfo[] }).targetInfos ?? []) consider(t);
      })
      .catch(() => {});
  }, opts.pollMs ?? 5000);
  timer.unref?.();
  return () => clearInterval(timer);
}

/** A minimal DevTools client over the browser's WebSocket endpoint (flat sessions). */
export function connectCdp(wsUrl: string): Promise<Cdp & { close(): void }> {
  const ws = new WebSocket(wsUrl);
  const listeners: ((e: unknown, method: string, params: unknown, sessionId?: string) => void)[] = [];
  const pending = new Map<number, { resolve: (v: unknown) => void; reject: (e: Error) => void }>();
  let next = 1;
  ws.addEventListener('message', (ev) => {
    const msg = JSON.parse(String(ev.data)) as { id?: number; result?: unknown; error?: { message: string }; method?: string; params?: unknown; sessionId?: string };
    if (msg.id !== undefined) {
      const p = pending.get(msg.id);
      pending.delete(msg.id);
      if (msg.error) p?.reject(new Error(msg.error.message));
      else p?.resolve(msg.result);
    } else if (msg.method) for (const l of listeners) l({}, msg.method, msg.params, msg.sessionId);
  });
  const cdp = {
    sendCommand(method: string, params?: Record<string, unknown>, sessionId?: string) {
      const id = next++;
      ws.send(JSON.stringify({ id, method, params: params ?? {}, ...(sessionId ? { sessionId } : {}) }));
      return new Promise<unknown>((resolve, reject) => pending.set(id, { resolve, reject }));
    },
    on(_event: 'message', listener: (e: unknown, method: string, params: unknown, sessionId?: string) => void) {
      listeners.push(listener);
      return cdp;
    },
    close: () => ws.close(),
  };
  return new Promise((resolve, reject) => {
    ws.addEventListener('open', () => resolve(cdp), { once: true });
    ws.addEventListener('error', () => reject(new Error('devtools connection failed')), { once: true });
  });
}

/** The browser endpoint Chromium writes to `<userData>/DevToolsActivePort` when the port is 0. */
export async function browserEndpoint(userDataDir: string): Promise<string> {
  const [port, wsPath] = (await readFile(path.join(userDataDir, 'DevToolsActivePort'), 'utf8')).split('\n');
  return `ws://127.0.0.1:${port}${wsPath}`;
}
