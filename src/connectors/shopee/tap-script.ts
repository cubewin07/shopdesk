/**
 * In-page scripts for the shop's hidden worker view (docs/superpowers/plans/2026-12-21-phase-9-shopee-reading.md, Task 5).
 *
 * Seller Center's chat SDK creates a SharedWorker at `/chateasy/worker.js?v=…`; the worker forwards every
 * socket.io "message" event to all connected ports (its public source, docs/platforms/shopee.md). The tap
 * adds a listener to the page's own port, so it only hears what the page already receives. It never posts
 * to that port: the worker re-broadcasts unknown events and acts on `connect`/`emit`.
 */

export interface TapDrain {
  frames: unknown[];
  /** The chat worker the page created, once seen. */
  seen: { url: string; name: string } | null;
  /** Set when the fallback joined the worker itself; `connections` is the worker's own count (1 = only us: wrong worker). */
  own: { url: string; name: string; connections: number | null } | null;
  dropped: number;
}

const KEY = '__shopdeskTap';
const CAP = 500;

export const INSTALL_SCRIPT = `(() => {
  const w = window;
  if (w.${KEY}) return true;
  const tap = { buf: [], dropped: 0, seen: null, own: null, Orig: w.SharedWorker };
  Object.defineProperty(w, '${KEY}', { value: tap, enumerable: false });
  tap.push = (d) => { tap.buf.push(d); if (tap.buf.length > ${CAP}) { tap.buf.shift(); tap.dropped += 1; } };
  const Orig = tap.Orig;
  if (typeof Orig !== 'function') return true;
  const Wrapped = function (url, opts) {
    const sw = Reflect.construct(Orig, [url, opts], new.target && new.target !== Wrapped ? new.target : Orig);
    try {
      if (String(url).includes('/chateasy/worker.js')) {
        tap.seen = { url: String(new URL(String(url), location.href)), name: typeof opts === 'string' ? opts : (opts && opts.name) || '' };
        sw.port.addEventListener('message', (e) => tap.push(e.data));
      }
    } catch (e) {}
    return sw;
  };
  Wrapped.prototype = Orig.prototype;
  w.SharedWorker = Wrapped;
  return true;
})()`;

export const DRAIN_SCRIPT = `(() => {
  const tap = window.${KEY};
  if (!tap) return null;
  return { frames: tap.buf.splice(0), seen: tap.seen, own: tap.own, dropped: tap.dropped };
})()`;

const CHAT_WORKER = /^https:\/\/banhang\.shopee\.vn\/chateasy\/worker\.js(\?v=[\w.]+)?$/;

/**
 * Fallback when the page created its worker before the tap was installed: join the same worker by URL and
 * name. The only message posted is `calcConnections`, which the worker answers to this port alone.
 */
export function joinScript(target: { url: string; name: string }): string {
  if (!CHAT_WORKER.test(target.url)) throw new Error(`refusing to join ${target.url}`);
  const spec = JSON.stringify(target);
  return `(() => {
  const tap = window.${KEY};
  if (!tap || tap.own || typeof tap.Orig !== 'function') return false;
  const spec = ${spec};
  const sw = new tap.Orig(spec.url, spec.name);
  tap.own = { url: spec.url, name: spec.name, connections: null };
  sw.port.addEventListener('message', (e) => {
    const d = e.data;
    if (d && d.worker_event === 'reportConnections') { tap.own.connections = d.payload; return; }
    tap.push(d);
  });
  sw.port.start();
  sw.port.postMessage({ event: 'calcConnections' });
  return true;
})()`;
}
