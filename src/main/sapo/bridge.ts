import { timingSafeEqual } from 'node:crypto';
import { createServer, type IncomingMessage, type ServerResponse } from 'node:http';
import type { AddressInfo } from 'node:net';
import { z } from 'zod';
import type { SapoHub } from '../../connectors/sapo/hub';

const HOST = '127.0.0.1';
const MAX_BODY = 4_000_000;
const MAX_WAIT_S = 25;

export interface SapoBridge {
  port: number;
  close(): Promise<void>;
}

const FramesSchema = z.object({ frames: z.array(z.string().max(1_000_000)).max(500) });
const ResultSchema = z.object({ id: z.string().min(1), ok: z.boolean(), platformMessageId: z.string().optional(), error: z.string().max(500).optional() });

const sameSecret = (a: string, b: string): boolean => {
  const x = Buffer.from(a);
  const y = Buffer.from(b);
  return x.length === y.length && timingSafeEqual(x, y);
};

const reply = (res: ServerResponse, status: number, body?: unknown) => {
  if (body === undefined) res.writeHead(status).end();
  else res.writeHead(status, { 'content-type': 'application/json' }).end(JSON.stringify(body));
};

function readJson(req: IncomingMessage): Promise<unknown> {
  return new Promise((resolve) => {
    const chunks: Buffer[] = [];
    let size = 0;
    req.on('data', (c: Buffer) => {
      size += c.length;
      if (size > MAX_BODY) return resolve(undefined);
      chunks.push(c);
    });
    req.on('end', () => {
      try {
        resolve(JSON.parse(Buffer.concat(chunks).toString('utf8')));
      } catch {
        resolve(undefined);
      }
    });
    req.on('error', () => resolve(undefined));
  });
}

/**
 * The Chrome extension's link to ShopDesk: HTTP on 127.0.0.1 only, bearer token required, and only
 * requests from a Chrome extension origin (never a web page, never DNS-rebinding hosts).
 */
/** What the bridge needs from the hub; the terminal runner (src/standalone) supplies its own. */
export type SapoBridgeHub = Pick<SapoHub, 'dryRun' | 'pages' | 'ingestFrames' | 'waitForCommands' | 'result'>;

export function startSapoBridge(opts: { port: number; token: string; hub: SapoBridgeHub; log?: (msg: string) => void }): Promise<SapoBridge> {
  let port = opts.port;
  let lastExt = '';
  const handle = async (req: IncomingMessage, res: ServerResponse) => {
    const url = new URL(req.url ?? '/', `http://${HOST}`);
    if (!url.pathname.startsWith('/sapo/')) return reply(res, 404, { error: 404 });
    const host = req.headers.host ?? '';
    const origin = req.headers.origin ?? '';
    // An extension's background worker that holds host permission sends no Origin at all; it is
    // accepted only with our custom header, which no web page can add without a CORS preflight
    // (and a preflight carries the page's Origin, refused here).
    const fromExtension = /^chrome-extension:\/\/[a-p]{32}$/.test(origin) || (origin === '' && req.headers['x-shopdesk-ext'] !== undefined);
    if (host !== `${HOST}:${port}` && host !== `localhost:${port}`) {
      opts.log?.(`sapo bridge refused ${req.method} ${url.pathname}: wrong host (403)`);
      return reply(res, 403, { error: 403 });
    }
    if (!fromExtension) {
      opts.log?.(`sapo bridge refused ${req.method} ${url.pathname}: origin ${origin ? origin.slice(0, 60) : 'none'} is not the extension (403)`);
      return reply(res, 403, { error: 403 });
    }
    // Chrome checks CORS and local-network access before an extension page may call 127.0.0.1: answer
    // its preflight (it carries no key) and name the extension on every response. The key is still
    // required for every real request below.
    if (origin) res.setHeader('access-control-allow-origin', origin);
    res.setHeader('vary', 'origin');
    if (req.method === 'OPTIONS') {
      res.setHeader('access-control-allow-methods', 'GET, POST');
      res.setHeader('access-control-allow-headers', 'authorization, content-type, x-shopdesk-ext');
      res.setHeader('access-control-allow-private-network', 'true');
      res.setHeader('access-control-max-age', '600');
      return reply(res, 204);
    }
    const auth = req.headers.authorization ?? '';
    if (!auth.startsWith('Bearer ') || !sameSecret(auth.slice(7), opts.token)) {
      opts.log?.(`sapo bridge refused ${req.method} ${url.pathname}: wrong key (401)`);
      return reply(res, 401, { error: 401 });
    }
    const ext = String(req.headers['x-shopdesk-ext'] ?? '?').slice(0, 20);
    if (ext !== lastExt) {
      lastExt = ext;
      opts.log?.(`sapo extension connected (v${ext})`);
    }

    const route = `${req.method} ${url.pathname}`;
    switch (route) {
      case 'GET /sapo/health':
        return reply(res, 200, { ok: true, dryRun: opts.hub.dryRun, pages: opts.hub.pages() });
      case 'POST /sapo/frames': {
        const body = FramesSchema.safeParse(await readJson(req));
        if (!body.success) return reply(res, 400, { error: 400 });
        opts.hub.ingestFrames(body.data.frames);
        return reply(res, 204);
      }
      case 'GET /sapo/commands': {
        const wait = Math.min(Math.max(Number(url.searchParams.get('wait') ?? 0) || 0, 0), MAX_WAIT_S);
        return reply(res, 200, { commands: await opts.hub.waitForCommands(wait * 1000) });
      }
      case 'POST /sapo/results': {
        const body = ResultSchema.safeParse(await readJson(req));
        if (!body.success) return reply(res, 400, { error: 400 });
        opts.hub.result(body.data);
        return reply(res, 204);
      }
      default:
        return reply(res, 404, { error: 404 });
    }
  };

  const http = createServer((req, res) => {
    handle(req, res).catch((err: unknown) => {
      opts.log?.(`sapo bridge request failed: ${err instanceof Error ? err.message : String(err)}`);
      if (!res.headersSent) reply(res, 500, { error: 500 });
    });
  });
  return new Promise((resolve, reject) => {
    http.once('error', reject);
    http.listen(opts.port, HOST, () => {
      http.off('error', reject);
      port = (http.address() as AddressInfo).port;
      resolve({
        port,
        close: () =>
          new Promise<void>((done) => {
            http.closeAllConnections();
            http.close(() => done());
          }),
      });
    });
  });
}
