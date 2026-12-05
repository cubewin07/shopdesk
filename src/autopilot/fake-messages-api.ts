import { createServer, type IncomingMessage } from 'node:http';
import type { AddressInfo } from 'node:net';

export interface FakeReply {
  status?: number;
  headers?: Record<string, string>;
  json: unknown;
}

export interface FakeMessagesApi {
  baseURL: string;
  requests: { method: string; path: string; body: any; headers: Record<string, string> }[];
  /** Decide the answer to each POST /v1/messages; the default answers with an empty end_turn message. */
  script(fn: (body: any, index: number) => FakeReply): void;
  /** Answer GET /v1/models/:id with this status (default 200). */
  modelsStatus(status: number): void;
  close(): Promise<void>;
}

const read = (req: IncomingMessage) =>
  new Promise<string>((resolve) => {
    let data = '';
    req.on('data', (c: Buffer) => (data += c.toString('utf8')));
    req.on('end', () => resolve(data));
  });

export const authError = (): FakeReply => ({ status: 401, json: { type: 'error', error: { type: 'authentication_error', message: 'invalid x-api-key' } } });

/** A fake Anthropic Messages API on 127.0.0.1 for tests and e2e. Never forwards anything. */
export async function startFakeMessagesApi(): Promise<FakeMessagesApi> {
  const requests: FakeMessagesApi['requests'] = [];
  let fn: (body: any, index: number) => FakeReply = () => ({ json: message([{ type: 'text', text: '' }]) });
  let models = 200;
  let posts = 0;
  const server = createServer((req, res) => {
    void (async () => {
      const raw = await read(req);
      const body = raw ? (JSON.parse(raw) as unknown) : null;
      const path = (req.url ?? '').split('?')[0] ?? '';
      requests.push({ method: req.method ?? '', path, body, headers: req.headers as Record<string, string> });
      let reply: FakeReply;
      if (req.method === 'GET' && path.startsWith('/v1/models/')) {
        reply = models === 200 ? { json: { type: 'model', id: path.slice('/v1/models/'.length), display_name: 'Fake', created_at: '2026-01-01T00:00:00Z' } } : { ...authError(), status: models };
      } else if (req.method === 'POST' && path === '/v1/messages') {
        reply = fn(body, posts++);
      } else {
        reply = { status: 404, json: { type: 'error', error: { type: 'not_found_error', message: 'not found' } } };
      }
      res.writeHead(reply.status ?? 200, { 'content-type': 'application/json', ...reply.headers });
      res.end(JSON.stringify(reply.json));
    })();
  });
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  const { port } = server.address() as AddressInfo;
  return {
    baseURL: `http://127.0.0.1:${port}`,
    requests,
    script: (f) => (fn = f),
    modelsStatus: (s) => (models = s),
    close: () => new Promise<void>((resolve) => server.close(() => resolve())),
  };
}

let n = 0;
/** A Messages API response body. */
export function message(content: unknown[], over: Record<string, unknown> = {}): Record<string, unknown> {
  return {
    id: `msg_fake_${++n}`,
    type: 'message',
    role: 'assistant',
    model: 'claude-opus-5-5',
    content,
    stop_reason: content.some((b) => (b as { type: string }).type === 'tool_use') ? 'tool_use' : 'end_turn',
    stop_sequence: null,
    usage: { input_tokens: 100, output_tokens: 20, cache_read_input_tokens: 50, cache_creation_input_tokens: 10 },
    ...over,
  };
}

/** A final message whose text is the given decision as JSON. */
export const decisionMessage = (decision: unknown, over: Record<string, unknown> = {}) => message([{ type: 'text', text: JSON.stringify(decision) }], over);
