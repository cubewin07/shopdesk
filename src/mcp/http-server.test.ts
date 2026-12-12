import { request } from 'node:http';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { StreamableHTTPClientTransport } from '@modelcontextprotocol/sdk/client/streamableHttp.js';
import { afterEach, describe, expect, test } from 'vitest';
import { startMcpHttpServer } from './http-server';
import { mcpFixture } from './test-helpers';

const TOKEN = 'test-token-0123456789abcdef';
const stops: (() => Promise<void>)[] = [];
afterEach(async () => {
  while (stops.length) await stops.pop()!();
});

async function start(port = 0) {
  const f = mcpFixture();
  const srv = await startMcpHttpServer({ port, token: TOKEN, deps: f.deps });
  stops.push(async () => {
    await srv.close();
    f.feed.dispose();
  });
  return { f, srv };
}

/** Raw HTTP so tests can send any Host/Origin header. */
function raw(port: number, opts: { path?: string; method?: string; headers?: Record<string, string>; body?: string }): Promise<{ status: number; headers: Record<string, unknown> }> {
  return new Promise((resolve, reject) => {
    const req = request({ host: '127.0.0.1', port, path: opts.path ?? '/mcp', method: opts.method ?? 'POST', headers: opts.headers ?? {} }, (res) => {
      res.resume();
      res.on('end', () => resolve({ status: res.statusCode ?? 0, headers: res.headers }));
    });
    req.on('error', reject);
    req.end(opts.body);
  });
}

const INIT = JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'initialize', params: { protocolVersion: '2025-06-18', capabilities: {}, clientInfo: { name: 't', version: '0' } } });
const JSON_HEADERS = { 'content-type': 'application/json', accept: 'application/json, text/event-stream' };

describe('startMcpHttpServer', () => {
  test('an SDK client with the bearer token lists the tools', async () => {
    const { srv } = await start();
    expect(srv.url).toBe(`http://127.0.0.1:${srv.port}/mcp`);
    const client = new Client({ name: 't', version: '0' });
    await client.connect(new StreamableHTTPClientTransport(new URL(srv.url), { requestInit: { headers: { Authorization: `Bearer ${TOKEN}` } } }));
    expect((await client.listTools()).tools).toHaveLength(13);
    await client.close();
  });

  test('a missing or wrong token is 401', async () => {
    const { srv } = await start();
    const host = { host: `127.0.0.1:${srv.port}` };
    const none = await raw(srv.port, { headers: { ...JSON_HEADERS, ...host }, body: INIT });
    expect(none.status).toBe(401);
    expect(none.headers['www-authenticate']).toBe('Bearer');
    expect((await raw(srv.port, { headers: { ...JSON_HEADERS, ...host, authorization: 'Bearer nope' }, body: INIT })).status).toBe(401);
    expect((await raw(srv.port, { headers: { ...JSON_HEADERS, ...host, authorization: `Bearer ${TOKEN}x` }, body: INIT })).status).toBe(401);
  });

  test('a foreign Host or any Origin is 403, even with the token', async () => {
    const { srv } = await start();
    const auth = { ...JSON_HEADERS, authorization: `Bearer ${TOKEN}` };
    expect((await raw(srv.port, { headers: { ...auth, host: 'evil.com' }, body: INIT })).status).toBe(403);
    expect((await raw(srv.port, { headers: { ...auth, host: `evil.com:${srv.port}` }, body: INIT })).status).toBe(403);
    expect((await raw(srv.port, { headers: { ...auth, host: `127.0.0.1:${srv.port}`, origin: 'https://evil.com' }, body: INIT })).status).toBe(403);
    expect((await raw(srv.port, { headers: { ...auth, host: `localhost:${srv.port}` }, body: INIT })).status).toBe(200);
  });

  test('other paths are 404 and oversized bodies 413', async () => {
    const { srv } = await start();
    const auth = { ...JSON_HEADERS, host: `127.0.0.1:${srv.port}`, authorization: `Bearer ${TOKEN}` };
    expect((await raw(srv.port, { path: '/other', method: 'GET', headers: auth })).status).toBe(404);
    expect((await raw(srv.port, { headers: auth, body: 'x'.repeat(1_100_000) })).status).toBe(413);
  });

  test('binds 127.0.0.1 and reports a busy port as EADDRINUSE', async () => {
    const { srv } = await start();
    await expect(start(srv.port)).rejects.toMatchObject({ code: 'EADDRINUSE' });
  });
});

describe('GET /events (push for the channel server, issue #10)', () => {
  test('SSE rejects missing token', async () => {
    const { srv } = await start();
    expect((await raw(srv.port, { path: '/events', method: 'GET', headers: { host: `127.0.0.1:${srv.port}` } })).status).toBe(401);
    expect((await raw(srv.port, { path: '/events', method: 'GET', headers: { host: `127.0.0.1:${srv.port}`, origin: 'https://evil.example', authorization: `Bearer ${TOKEN}` } })).status).toBe(403);
  });

  test('streams feed events and keeps the session on duty while connected', async () => {
    const { f, srv } = await start();
    const ctrl = new AbortController();
    const res = await fetch(`http://127.0.0.1:${srv.port}/events`, { headers: { authorization: `Bearer ${TOKEN}` }, signal: ctrl.signal });
    expect(res.status).toBe(200);
    expect(res.headers.get('content-type')).toContain('text/event-stream');
    await expect.poll(() => f.feed.onDuty()).toBe(true);
    f.deps.settings.setPaused(true);
    const reader = res.body!.getReader();
    let text = '';
    while (!/data: .*\n\n/.test(text)) text += new TextDecoder().decode((await reader.read()).value);
    expect(JSON.parse(text.split('data: ')[1]!.split('\n')[0]!)).toEqual({ kind: 'paused', paused: true });
    ctrl.abort();
    await expect.poll(() => f.feed.onDuty()).toBe(false);
  });
});
