import { describe, expect, test, vi } from 'vitest';
import { z } from 'zod';
import { ShopManagerClient, ShopManagerError } from './client';

const URL = 'http://127.0.0.1:23090/mcp';
const TOKEN = 'secret-token-value';
const Any = z.object({ items: z.array(z.unknown()) });

type Reply = { status?: number; body: string; headers?: Record<string, string> };

/** A fake MCP server: records requests and answers from a script keyed by JSON-RPC method. */
function fakeServer(script: (method: string, n: number) => Reply) {
  const calls: { method: string; headers: Record<string, string>; body: { method: string; params?: unknown } }[] = [];
  const fetchFn = vi.fn(async (_url: string | URL | Request, init?: RequestInit) => {
    const body = JSON.parse(String(init?.body)) as { method: string; params?: unknown };
    const headers = init?.headers as Record<string, string>;
    calls.push({ method: body.method, headers, body });
    const r = script(body.method, calls.filter((c) => c.method === body.method).length);
    return new Response(r.body, { status: r.status ?? 200, headers: r.headers ?? { 'content-type': 'application/json' } });
  });
  return { calls, fetchFn: fetchFn as unknown as typeof fetch };
}

const rpc = (result: unknown) => JSON.stringify({ jsonrpc: '2.0', id: 1, result });
const toolText = (data: unknown, isError = false) => rpc({ content: [{ type: 'text', text: typeof data === 'string' ? data : JSON.stringify(data) }], isError });
const init = (): Reply => ({ body: rpc({ protocolVersion: '2025-06-18', capabilities: { tools: {} }, serverInfo: { name: 'x', version: '1' } }), headers: { 'content-type': 'application/json', 'mcp-session-id': 'sess-1' } });
const ack = (): Reply => ({ status: 202, body: '' });

describe('ShopManagerClient', () => {
  test('initializes once and reuses the session id', async () => {
    const s = fakeServer((m) => (m === 'initialize' ? init() : m === 'notifications/initialized' ? ack() : { body: toolText({ items: [] }) }));
    const c = new ShopManagerClient({ url: URL, token: TOKEN, fetch: s.fetchFn });
    await c.call('sm_shopee_chat_search', {}, Any);
    await c.call('sm_shopee_chat_search', {}, Any);
    expect(s.calls.map((x) => x.method)).toEqual(['initialize', 'notifications/initialized', 'tools/call', 'tools/call']);
    expect(s.calls[2]!.headers['Mcp-Session-Id']).toBe('sess-1');
    expect(s.calls[3]!.headers['Mcp-Session-Id']).toBe('sess-1');
    expect(s.calls[2]!.headers.Authorization).toBe(`Bearer ${TOKEN}`);
  });

  test('parses an SSE body and a JSON body', async () => {
    const sse = `event: message\ndata: ${toolText({ items: [1, 2] })}\n\n`;
    const s = fakeServer((m, n) =>
      m === 'initialize' ? init() : m === 'notifications/initialized' ? ack() : n === 1 ? { body: sse, headers: { 'content-type': 'text/event-stream' } } : { body: toolText({ items: [3] }) },
    );
    const c = new ShopManagerClient({ url: URL, token: TOKEN, fetch: s.fetchFn });
    expect(await c.call('sm_shopee_chat_search', {}, Any)).toEqual({ items: [1, 2] });
    expect(await c.call('sm_shopee_chat_search', {}, Any)).toEqual({ items: [3] });
  });

  test('re-initializes once after a 404 session error', async () => {
    const s = fakeServer((m, n) =>
      m === 'initialize' ? init() : m === 'notifications/initialized' ? ack() : n === 1 ? { status: 404, body: '{"error":"session not found"}' } : { body: toolText({ items: [] }) },
    );
    const c = new ShopManagerClient({ url: URL, token: TOKEN, fetch: s.fetchFn });
    await expect(c.call('sm_shopee_chat_search', {}, Any)).resolves.toEqual({ items: [] });
    expect(s.calls.filter((x) => x.method === 'initialize')).toHaveLength(2);
  });

  describe('a key changed while running (AutoShopee re-login)', () => {
    /** Accepts only the new key. */
    const server = () => {
      const calls: string[] = [];
      const fetchFn = (async (_u: unknown, i?: RequestInit) => {
        const { method } = JSON.parse(String(i?.body)) as { method: string };
        calls.push(method);
        if (new Headers(i?.headers).get('authorization') !== 'Bearer new-key') return new Response('', { status: 401 });
        const r = method === 'initialize' ? init() : method === 'notifications/initialized' ? ack() : { body: toolText({ items: [] }) };
        return new Response(r.body, { status: 'status' in r ? r.status! : 200, headers: r.headers ?? {} });
      }) as unknown as typeof fetch;
      return { calls, fetchFn };
    };

    test('the key is read again and the call retried, also for calls made at the same time', async () => {
      const s = server();
      const c = new ShopManagerClient({ url: URL, token: 'old-key', reloadToken: () => 'new-key', fetch: s.fetchFn });
      const search = () => c.call('sm_shopee_chat_search', {}, Any);
      expect(await Promise.all([search(), search()])).toEqual([{ items: [] }, { items: [] }]);
      await expect(c.request('tools/list')).resolves.toBeDefined();
    });

    test('onAuth hears every refused call, and the first one that works; a key fixed by the reload is not a refusal', async () => {
      const s = server();
      let key = 'old-key';
      const heard: boolean[] = [];
      const c = new ShopManagerClient({ url: URL, token: 'old-key', reloadToken: () => key, onAuth: (ok) => heard.push(ok), fetch: s.fetchFn });
      expect(await c.health()).toBe(false);
      await expect(c.call('sm_shopee_chat_search', {}, Any)).rejects.toThrow();
      expect(heard).toEqual([false, false]);
      key = 'new-key';
      await c.call('sm_shopee_chat_search', {}, Any);
      await c.call('sm_shopee_chat_search', {}, Any);
      expect(heard).toEqual([false, false, true]);
    });

    test('an unchanged or missing key still fails as unauthorized, without a retry', async () => {
      for (const key of ['old-key', null]) {
        const s = server();
        const c = new ShopManagerClient({ url: URL, token: 'old-key', reloadToken: () => key, fetch: s.fetchFn });
        await expect(c.call('sm_shopee_chat_search', {}, Any)).rejects.toMatchObject({ code: 'unauthorized' });
        expect(s.calls).toEqual(['initialize']);
      }
    });
  });

  test('401 throws ShopManagerError code unauthorized', async () => {
    const s = fakeServer(() => ({ status: 401, body: '{"msg":"MCP_AUTH_TOKEN_REQUIRED"}' }));
    const c = new ShopManagerClient({ url: URL, token: TOKEN, fetch: s.fetchFn });
    await expect(c.call('sm_shopee_chat_search', {}, Any)).rejects.toMatchObject({ name: 'ShopManagerError', code: 'unauthorized' });
  });

  test('result.isError throws tool_error with the text truncated to 300 chars', async () => {
    const s = fakeServer((m) => (m === 'initialize' ? init() : m === 'notifications/initialized' ? ack() : { body: toolText('x'.repeat(500), true) }));
    const c = new ShopManagerClient({ url: URL, token: TOKEN, fetch: s.fetchFn });
    const err = await c.call('sm_shopee_chat_search', {}, Any).catch((e: unknown) => e);
    expect(err).toBeInstanceOf(ShopManagerError);
    expect((err as ShopManagerError).code).toBe('tool_error');
    expect((err as ShopManagerError).message.length).toBeLessThanOrEqual(300 + 'sm_shopee_chat_search: '.length);
  });

  test('refuses a tool outside the allow-list', async () => {
    const s = fakeServer(() => ({ body: '' }));
    const c = new ShopManagerClient({ url: URL, token: TOKEN, fetch: s.fetchFn });
    await expect(c.call('sm_shopee_chat_mark_all_read' as never, {}, Any)).rejects.toMatchObject({ code: 'tool_not_allowed' });
    expect(s.calls).toHaveLength(0);
  });

  test('health() is false when fetch rejects', async () => {
    const c = new ShopManagerClient({ url: URL, token: TOKEN, fetch: (() => Promise.reject(new Error('ECONNREFUSED'))) as unknown as typeof fetch });
    expect(await c.health()).toBe(false);
  });

  test('health() is true when sm_system_health says ok', async () => {
    const s = fakeServer((m) => (m === 'initialize' ? init() : m === 'notifications/initialized' ? ack() : { body: toolText({ ok: true, uptime: 1, version: '3.5' }) }));
    expect(await new ShopManagerClient({ url: URL, token: TOKEN, fetch: s.fetchFn }).health()).toBe(true);
  });

  test('without a key yet, an error is still readable', async () => {
    const c = new ShopManagerClient({ url: URL, token: '', fetch: (async () => Promise.reject(new Error('ECONNREFUSED'))) as unknown as typeof fetch });
    await expect(c.call('sm_shopee_chat_search', {}, Any)).rejects.toThrow('ShopManager unreachable: ECONNREFUSED');
  });

  test('Authorization header is never part of thrown messages', async () => {
    const s = fakeServer(() => ({ status: 500, body: `boom Bearer ${TOKEN}` }));
    const err = (await new ShopManagerClient({ url: URL, token: TOKEN, fetch: s.fetchFn }).call('sm_shopee_chat_search', {}, Any).catch((e: unknown) => e)) as Error;
    expect(err.message).not.toContain(TOKEN);
  });
});
