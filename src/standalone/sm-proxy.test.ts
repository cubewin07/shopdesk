import { describe, expect, test, vi } from 'vitest';
import { createProxy } from './sm-proxy';

const tool = (name: string) => ({ name, description: `${name} desc`, inputSchema: { type: 'object' } });

function upstream() {
  const pages: Record<string, { tools: unknown[]; nextCursor?: string }> = {
    '': { tools: [tool('sm_shopee_product_search'), tool('sm_shopee_chat_reply')], nextCursor: 'p2' },
    p2: { tools: [tool('sm_shopee_order_get'), tool('sm_app_click')] },
  };
  return {
    request: vi.fn(async (method: string, params: Record<string, unknown> | undefined) => {
      if (method === 'tools/list') return pages[String(params?.cursor ?? '')];
      if (method === 'tools/call') return { content: [{ type: 'text', text: `{"called":"${String(params?.name)}"}` }] };
      throw new Error(`unexpected ${method}`);
    }),
  };
}

const ALLOWED = ['sm_shopee_product_search', 'sm_shopee_order_get'];

describe('read-only ShopManager proxy for Claude', () => {
  test('initialize answers with tools capability and the client protocol version', async () => {
    const p = createProxy(upstream(), ALLOWED);
    expect(await p.handle({ jsonrpc: '2.0', id: 1, method: 'initialize', params: { protocolVersion: '2025-06-18' } })).toMatchObject({
      id: 1,
      result: { protocolVersion: '2025-06-18', capabilities: { tools: {} } },
    });
  });

  test('tools/list shows only the allowed tools, across upstream pages, with their real schemas', async () => {
    const p = createProxy(upstream(), ALLOWED);
    const r = (await p.handle({ jsonrpc: '2.0', id: 2, method: 'tools/list' })) as { result: { tools: { name: string }[] } };
    expect(r.result.tools.map((t) => t.name)).toEqual(['sm_shopee_product_search', 'sm_shopee_order_get']);
    expect(r.result.tools[0]).toEqual(tool('sm_shopee_product_search'));
  });

  test('tools/call forwards an allowed tool unchanged', async () => {
    const up = upstream();
    const p = createProxy(up, ALLOWED);
    const r = await p.handle({ jsonrpc: '2.0', id: 3, method: 'tools/call', params: { name: 'sm_shopee_order_get', arguments: { orderSn: 'X' } } });
    expect(up.request).toHaveBeenCalledWith('tools/call', { name: 'sm_shopee_order_get', arguments: { orderSn: 'X' } });
    expect(r).toMatchObject({ id: 3, result: { content: [{ text: '{"called":"sm_shopee_order_get"}' }] } });
  });

  test('tools/call refuses anything else (send, browser) without calling ShopManager', async () => {
    const up = upstream();
    const p = createProxy(up, ALLOWED);
    const r = await p.handle({ jsonrpc: '2.0', id: 4, method: 'tools/call', params: { name: 'sm_shopee_chat_reply', arguments: { text: 'x' } } });
    expect(r).toMatchObject({ id: 4, result: { isError: true } });
    expect(up.request).not.toHaveBeenCalledWith('tools/call', expect.anything());
  });

  test('notifications get no answer; unknown methods get a JSON-RPC error', async () => {
    const p = createProxy(upstream(), ALLOWED);
    expect(await p.handle({ jsonrpc: '2.0', method: 'notifications/initialized' })).toBeNull();
    expect(await p.handle({ jsonrpc: '2.0', id: 5, method: 'resources/list' })).toMatchObject({ id: 5, error: { code: -32601 } });
  });

  test('an upstream failure becomes a tool error, not a crash', async () => {
    const up = { request: vi.fn(async () => Promise.reject(new Error('ShopManager unreachable'))) };
    const p = createProxy(up, ALLOWED);
    const r = await p.handle({ jsonrpc: '2.0', id: 6, method: 'tools/call', params: { name: 'sm_shopee_order_get', arguments: {} } });
    expect(r).toMatchObject({ id: 6, result: { isError: true, content: [{ text: expect.stringContaining('unreachable') }] } });
  });
});
