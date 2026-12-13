import { describe, expect, test, vi } from 'vitest';
import { readSse, runChannel, toChannelNotification } from './channel';

const stream = (...chunks: string[]) =>
  new ReadableStream<Uint8Array>({
    start(c) {
      for (const x of chunks) c.enqueue(new TextEncoder().encode(x));
      c.close();
    },
  });

describe('toChannelNotification', () => {
  test('forwards buyer_message as channel notification', () => {
    expect(toChannelNotification({ kind: 'buyer_message', shopId: 's1', conversationId: 'c1' })).toEqual({
      content: expect.stringContaining('list_conversations'),
      meta: { kind: 'buyer_message', shop_id: 's1', conversation_id: 'c1' },
    });
  });

  test('owner instructions carry the owner’s words and ids', () => {
    expect(toChannelNotification({ kind: 'owner_instruction', escalationId: 'e1', conversationId: 'c1', text: 'giảm 10k' })).toEqual({
      content: expect.stringContaining('giảm 10k'),
      meta: { kind: 'owner_instruction', escalation_id: 'e1', conversation_id: 'c1' },
    });
  });

  test('pause is announced', () => {
    expect(toChannelNotification({ kind: 'paused', paused: true }).meta).toEqual({ kind: 'paused', paused: 'true' });
  });
});

describe('readSse', () => {
  test('yields data lines across chunk boundaries and skips comments', async () => {
    const out: string[] = [];
    for await (const d of readSse(stream(': connected\n\n', 'data: {"a"', ':1}\n\n: ping\n\ndata: 2\n\n'))) out.push(d);
    expect(out).toEqual(['{"a":1}', '2']);
  });
});

describe('runChannel', () => {
  test('sends one notification per event and reconnects when the stream ends', async () => {
    const sent: unknown[] = [];
    let calls = 0;
    const ctrl = new AbortController();
    const fetchImpl = vi.fn(async (_url: string, init: RequestInit) => {
      calls++;
      expect((init.headers as Record<string, string>).authorization).toBe('Bearer tok');
      if (calls === 2) ctrl.abort();
      return new Response(stream(`data: ${JSON.stringify({ kind: 'buyer_message', shopId: 's', conversationId: `c${calls}` })}\n\n`), { status: 200 });
    });
    await runChannel({ url: 'http://127.0.0.1:1/events', token: 'tok', notify: async (n) => void sent.push(n), fetchImpl, retryMs: 1, signal: ctrl.signal, log: () => {} });
    expect(sent.map((n) => (n as { meta: { conversation_id: string } }).meta.conversation_id)).toEqual(['c1', 'c2']);
  });

  test('a rejected token is reported and retried', async () => {
    const logs: string[] = [];
    const ctrl = new AbortController();
    const fetchImpl = vi.fn(async () => {
      ctrl.abort();
      return new Response('{}', { status: 401 });
    });
    await runChannel({ url: 'http://x/events', token: 'bad', notify: async () => {}, fetchImpl, retryMs: 1, signal: ctrl.signal, log: (m) => logs.push(m) });
    expect(logs.join(' ')).toContain('401');
  });
});
