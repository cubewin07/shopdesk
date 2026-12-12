import { timingSafeEqual } from 'node:crypto';
import { createServer, type IncomingMessage, type ServerResponse } from 'node:http';
import type { AddressInfo } from 'node:net';
import { StreamableHTTPServerTransport } from '@modelcontextprotocol/sdk/server/streamableHttp.js';
import type { McpDeps } from './deps';
import { createMcpServer } from './server';

const HOST = '127.0.0.1';
const MAX_BODY = 1_000_000;

export interface McpHttpServer {
  port: number;
  url: string;
  close(): Promise<void>;
}

const sameSecret = (a: string, b: string): boolean => {
  const x = Buffer.from(a);
  const y = Buffer.from(b);
  return x.length === y.length && timingSafeEqual(x, y);
};

function deny(res: ServerResponse, status: number, headers: Record<string, string> = {}): void {
  res.writeHead(status, { 'content-type': 'application/json', ...headers }).end(JSON.stringify({ error: status }));
}

function readBody(req: IncomingMessage): Promise<string | null> {
  return new Promise((resolve, reject) => {
    const chunks: Buffer[] = [];
    let size = 0;
    req.on('data', (c: Buffer) => {
      size += c.length;
      if (size > MAX_BODY) {
        resolve(null);
        req.removeAllListeners('data');
        req.resume();
        return;
      }
      chunks.push(c);
    });
    req.on('end', () => resolve(Buffer.concat(chunks).toString('utf8')));
    req.on('error', reject);
  });
}

/** Server-sent events of the duty feed, for the stdio channel server (issue #10). */
function streamEvents(req: IncomingMessage, res: ServerResponse, deps: McpDeps): void {
  res.writeHead(200, { 'content-type': 'text/event-stream', 'cache-control': 'no-cache', connection: 'keep-alive' });
  res.write(': connected\n\n');
  const off = deps.feed.subscribe((e) => res.write(`data: ${JSON.stringify(e)}\n\n`));
  const ping = setInterval(() => res.write(': ping\n\n'), 25_000);
  req.on('close', () => {
    clearInterval(ping);
    off();
  });
}

/**
 * ShopDesk's MCP endpoint (spec §6.6, §6.10): Streamable HTTP on 127.0.0.1 only, bearer token
 * required, browser-originated and DNS-rebinding requests refused. Stateless: one MCP server per request.
 */
export function startMcpHttpServer(opts: { port: number; token: string; deps: McpDeps; log?: (msg: string) => void }): Promise<McpHttpServer> {
  const log = opts.log ?? (() => {});
  let port = opts.port;

  const handle = async (req: IncomingMessage, res: ServerResponse) => {
    const path = (req.url ?? '').split('?')[0];
    if (path !== '/mcp' && path !== '/events') return deny(res, 404);
    const host = req.headers.host ?? '';
    if ((host !== `${HOST}:${port}` && host !== `localhost:${port}`) || req.headers.origin !== undefined) return deny(res, 403);
    const auth = req.headers.authorization ?? '';
    if (!auth.startsWith('Bearer ') || !sameSecret(auth.slice('Bearer '.length), opts.token)) return deny(res, 401, { 'www-authenticate': 'Bearer' });
    if (path === '/events') return req.method === 'GET' ? streamEvents(req, res, opts.deps) : deny(res, 405);

    let body: unknown;
    if (req.method === 'POST') {
      const text = await readBody(req);
      if (text === null) return deny(res, 413);
      try {
        body = JSON.parse(text);
      } catch {
        return deny(res, 400);
      }
    }
    const server = createMcpServer(opts.deps);
    const transport = new StreamableHTTPServerTransport({ sessionIdGenerator: undefined, enableJsonResponse: true });
    res.on('close', () => {
      void transport.close();
      void server.close();
    });
    await server.connect(transport);
    await transport.handleRequest(req, res, body);
  };

  const http = createServer((req, res) => {
    handle(req, res).catch((err: unknown) => {
      log(`mcp request failed: ${err instanceof Error ? err.message : String(err)}`);
      if (!res.headersSent) deny(res, 500);
      else res.end();
    });
  });

  return new Promise((resolve, reject) => {
    http.once('error', reject);
    http.listen(opts.port, HOST, () => {
      http.off('error', reject);
      port = (http.address() as AddressInfo).port;
      resolve({
        port,
        url: `http://${HOST}:${port}/mcp`,
        close: () =>
          new Promise<void>((done) => {
            http.closeAllConnections();
            http.close(() => done());
          }),
      });
    });
  });
}
