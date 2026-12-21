import vm from 'node:vm';
import { describe, expect, test, vi } from 'vitest';
import { attachChatProbe, domScript, PROBE_PREFIX, PROBE_SCRIPT, probeLine, probeScript, type ProbeTarget } from './chat-probe';

const SECRET = 'tok-SECRET-123';
const TEXT = 'Dạ shop chào bạn ạ';

class FakeWebSocket {
  static OPEN = 1;
  static last: FakeWebSocket | null = null;
  sent: unknown[] = [];
  listeners: Record<string, ((e: { data: unknown }) => void)[]> = {};
  constructor(public url: string) {
    FakeWebSocket.last = this;
  }
  send(d: unknown) {
    this.sent.push(d);
  }
  addEventListener(t: string, cb: (e: { data: unknown }) => void) {
    (this.listeners[t] ??= []).push(cb);
  }
  receive(data: unknown) {
    for (const cb of this.listeners.message ?? []) cb({ data });
  }
}

function page(responseBody: string, script = PROBE_SCRIPT) {
  const logs: string[] = [];
  const fetched: unknown[] = [];
  class FakeResponse {
    constructor(
      public status: number,
      private body: string,
    ) {}
    clone() {
      return this;
    }
    text() {
      return Promise.resolve(this.body);
    }
  }
  class XHR {
    listeners: Record<string, (() => void)[]> = {};
    status = 0;
    responseText = '';
    open() {}
    setRequestHeader() {}
    send() {
      this.status = 200;
      this.responseText = responseBody;
      for (const cb of this.listeners.loadend ?? []) cb();
    }
    addEventListener(t: string, cb: () => void) {
      (this.listeners[t] ??= []).push(cb);
    }
  }
  const window: Record<string, unknown> = {
    fetch: (...args: unknown[]) => (fetched.push(args), Promise.resolve(new FakeResponse(200, responseBody))),
  };
  window.window = window;
  window.WebSocket = FakeWebSocket;
  const ctx = vm.createContext({ window, XMLHttpRequest: XHR, location: { href: 'https://banhang.shopee.vn/portal' }, console: { log: (m: string) => logs.push(m) }, URL, JSON, Object, Array, String, Promise, ArrayBuffer, RegExp });
  vm.runInContext(script, ctx);
  return { ctx, logs, fetched, run: (code: string) => vm.runInContext(code, ctx) as unknown };
}

const flush = () => new Promise((r) => setTimeout(r, 0));
const entries = (logs: string[]) => logs.filter((l) => l.startsWith(PROBE_PREFIX)).map((l) => JSON.parse(l.slice(PROBE_PREFIX.length)) as Record<string, unknown>);

describe('chat probe script', () => {
  const sendUrl = `https://banhang.shopee.vn/webchat/api/v1.2/mini/messages?_uid=1&csrf_token=${SECRET}&SPC_CDS_CHAT=${SECRET}&_v=1`;
  const body = JSON.stringify({ request_id: 'r-1', to_id: 2000001, type: 'text', content: { text: TEXT }, conversation_id: '3000000000000001' });
  const response = JSON.stringify({ id: '9000000000000001', request_id: 'r-1', status: 'sent', created_at: 1797836990 });

  test('reports a fetch send as shapes only', async () => {
    const p = page(response);
    (p.ctx as { body: string; url: string; secret: string }).body = body;
    Object.assign(p.ctx, { url: sendUrl, secret: SECRET });
    await (p.run(`window.fetch(url, { method: 'POST', headers: { Authorization: 'Bearer ' + secret, 'x-shop-region': 'VN' }, body })`) as Promise<unknown>);
    await flush();
    const [e] = entries(p.logs);
    expect(e).toEqual({
      via: 'fetch',
      method: 'POST',
      path: '/webchat/api/v1.2/mini/messages',
      query: ['_uid', 'csrf_token', 'SPC_CDS_CHAT', '_v'],
      headers: ['Authorization', 'x-shop-region'],
      body: { json: { request_id: 'string', to_id: 'number', type: 'string:text', content: { text: 'string' }, conversation_id: 'string' } },
      status: 200,
      response: { json: { id: 'string', request_id: 'string', status: 'string', created_at: 'number' } },
    });
    expect(p.logs.join('')).not.toContain(SECRET);
    expect(p.logs.join('')).not.toContain(TEXT);
    expect(p.fetched).toHaveLength(1);
  });

  test('reports the shape of a large JSON response (a conversation list)', async () => {
    const big = JSON.stringify(Array.from({ length: 400 }, (_, i) => ({ id: String(i), latest_message_content: { text: TEXT + ' '.repeat(100) }, unread_count: i })));
    expect(big.length).toBeGreaterThan(20000);
    const p = page(big);
    Object.assign(p.ctx, { url: 'https://banhang.shopee.vn/webchat/api/v1.2/conversations?_uid=1' });
    await (p.run(`window.fetch(url, { method: 'POST' })`) as Promise<unknown>);
    await flush();
    const [e] = entries(p.logs);
    expect(e?.response).toEqual({ json: [{ id: 'string', latest_message_content: { text: 'string' }, unread_count: 'number' }] });
    expect(p.logs.join('')).not.toContain(TEXT);
  });

  test('keeps paging values (direction, biz_id, offset, limit, cursor) but never secrets', async () => {
    const p = page('[]');
    const url = `https://banhang.shopee.vn/webchat/api/v1.2/mini/conversations/3000000000000001/messages?shop_id=77&offset=0&limit=20&direction=older&biz_id=0&on_message_received=false&csrf_token=${SECRET}&SPC_CDS_CHAT=${SECRET}`;
    const body = JSON.stringify({ next_timestamp_nano: '0', direction: 'older', biz_id: 0, on_message_received: false, to_id: 123456 });
    Object.assign(p.ctx, { url, body });
    await (p.run(`window.fetch(url, { method: 'POST', body })`) as Promise<unknown>);
    await flush();
    const [e] = entries(p.logs);
    expect(e?.queryValues).toEqual({ offset: '0', limit: '20', direction: 'older', biz_id: '0', on_message_received: 'false' });
    expect(e?.body).toEqual({ json: { next_timestamp_nano: 'string:0', direction: 'string:older', biz_id: 'number:0', on_message_received: 'boolean:false', to_id: 'number' } });
    expect(p.logs.join('')).not.toContain(SECRET);
    expect(p.logs.join('')).not.toContain('3000000000000001');
  });

  test('conversation list census: per chat only its id and small status fields, never names or text', async () => {
    const list = [
      { id: '9001', to_id: 5, to_name: 'Some Brand Official', to_shop_id: 44, shop_id: 77, user_role: 1, opposite_user_role: 2, label_info: { label_type: 3 }, official_chat: { official_conv_type: 0 }, entry_point: 'crm', flag: 'x', status: 'normal', latest_message_type: 'text', latest_message_source: 'crm', latest_message_content: { text: TEXT } },
      { id: '9002', to_name: TEXT, to_shop_id: 0, entry_point: 'a'.repeat(40) },
    ];
    const p = page(JSON.stringify(list));
    Object.assign(p.ctx, { url: 'https://banhang.shopee.vn/webchat/api/v1.2/mini/conversations?_uid=1' });
    await (p.run(`window.fetch(url, { method: 'POST' })`) as Promise<unknown>);
    await flush();
    const census = entries(p.logs).find((e) => e.kind === 'conv_census');
    expect(census?.chats).toEqual([
      { id: '9001', to_shop_id_set: true, user_role: 1, opposite_user_role: 2, label_type: 3, official_conv_type: 0, entry_point: 'crm', flag: 'x', status: 'normal', latest_message_type: 'text', latest_message_source: 'crm' },
      { id: '9002', to_shop_id_set: false, entry_point: '…' },
    ]);
    expect(p.logs.join('')).not.toContain(TEXT);
    expect(p.logs.join('')).not.toContain('Some Brand');
  });

  test('reports an XHR send the same way', async () => {
    const p = page(response);
    Object.assign(p.ctx, { url: sendUrl, body, secret: SECRET });
    p.run(`(() => { const x = new XMLHttpRequest(); x.open('POST', url); x.setRequestHeader('Authorization', 'Bearer ' + secret); x.send(body); })()`);
    await flush();
    const [e] = entries(p.logs);
    expect(e).toMatchObject({ via: 'xhr', method: 'POST', path: '/webchat/api/v1.2/mini/messages', headers: ['Authorization'], status: 200 });
    expect(p.logs.join('')).not.toContain(SECRET);
    expect(p.logs.join('')).not.toContain(TEXT);
  });

  test('ignores calls outside the chat API and installs once', async () => {
    const p = page('{}');
    await (p.run(`window.fetch('https://banhang.shopee.vn/api/selleraccount/shop_info/')`) as Promise<unknown>);
    p.run(PROBE_SCRIPT);
    await (p.run(`window.fetch('https://banhang.shopee.vn/webchat/api/v1.2/conversations?x=1')`) as Promise<unknown>);
    await flush();
    expect(entries(p.logs).map((e) => e.path)).toEqual(['/webchat/api/v1.2/conversations']);
  });
});

describe('chat probe for other platforms', () => {
  test('a custom path filter picks which calls are recorded', async () => {
    const p = page('{}', probeScript('/api/v1/im/'));
    await (p.run(`window.fetch('https://seller-vn.tiktok.com/api/v1/im/conversation/list?token=x')`) as Promise<unknown>);
    await (p.run(`window.fetch('https://banhang.shopee.vn/webchat/api/v1.2/conversations')`) as Promise<unknown>);
    await flush();
    expect(entries(p.logs).map((e) => e.path)).toEqual(['/api/v1/im/conversation/list']);
  });

  test('WebSocket frames are recorded as direction, kind, size and JSON key shapes, never text', () => {
    const p = page('{}');
    p.run(`window.__ws = new window.WebSocket('wss://im-ws.tiktok.com/ws/v2?token=${SECRET}')`);
    const ws = FakeWebSocket.last!;
    p.run(`window.__ws.send(JSON.stringify({ cmd: 'send', type: 'text', body: { text: ${JSON.stringify(TEXT)} } }))`);
    ws.receive(new ArrayBuffer(12));
    ws.receive(JSON.stringify({ type: 'ack', id: 7 }));
    expect(ws.sent).toHaveLength(1);
    const ev = entries(p.logs);
    expect(ev).toEqual([
      { via: 'ws', event: 'open', host: 'im-ws.tiktok.com', path: '/ws/v2' },
      { via: 'ws', dir: 'out', host: 'im-ws.tiktok.com', path: '/ws/v2', kind: 'text', size: expect.any(Number), shape: { json: { cmd: 'string:send', type: 'string:text', body: { text: 'string' } } } },
      { via: 'ws', dir: 'in', host: 'im-ws.tiktok.com', path: '/ws/v2', kind: 'binary', size: 12 },
      { via: 'ws', dir: 'in', host: 'im-ws.tiktok.com', path: '/ws/v2', kind: 'text', size: expect.any(Number), shape: { json: { type: 'string:ack', id: 'number' } } },
    ]);
    expect(p.logs.join('')).not.toContain(SECRET);
    expect(p.logs.join('')).not.toContain(TEXT);
  });
});

describe('attachChatProbe', () => {
  test('installs on dom-ready and writes only prefixed lines, from either console signature', () => {
    const handlers: Record<string, ((...a: unknown[]) => void)[]> = {};
    const scripts: string[] = [];
    const wc: ProbeTarget = {
      executeJavaScript: (c: string) => (scripts.push(c), Promise.resolve()),
      on: (ev: string, cb: (...a: unknown[]) => void) => ((handlers[ev] ??= []).push(cb), wc),
    } as ProbeTarget;
    const lines: unknown[] = [];
    attachChatProbe(wc, 'Kimcook/workspace', (l) => lines.push(l));
    handlers['dom-ready']![0]!();
    expect(scripts).toEqual([PROBE_SCRIPT]);
    const fire = (...a: unknown[]) => handlers['console-message']![0]!(...a);
    fire({ message: `${PROBE_PREFIX}{"path":"/webchat/api/v1.2/mini/messages"}` });
    fire({}, 1, `${PROBE_PREFIX}{"path":"/webchat/api/v1.2/conversations"}`);
    fire({ message: 'unrelated page log' });
    fire({ message: `${PROBE_PREFIX}not json` });
    expect(lines).toEqual([
      { type: 'chat_probe', view: 'Kimcook/workspace', path: '/webchat/api/v1.2/mini/messages' },
      { type: 'chat_probe', view: 'Kimcook/workspace', path: '/webchat/api/v1.2/conversations' },
    ]);
  });

  test('probeLine returns null for other messages', () => {
    expect(probeLine([{ message: 'hello' }])).toBeNull();
    expect(probeLine([null, 1, 2])).toBeNull();
  });
});

describe('domScript', () => {
  test('embeds the marker safely and records no free text', () => {
    const code = domScript('cube"win');
    expect(code).toContain(JSON.stringify('cube"win'));
    expect(code).not.toContain('innerText');
    expect(code).toContain('ownTextLength');
  });

  test('a marker snapshot is written once per change', async () => {
    vi.useFakeTimers();
    const handlers: Record<string, ((...a: unknown[]) => void)[]> = {};
    let n = 0;
    const wc = {
      executeJavaScript: (c: string) => Promise.resolve(c.includes('MARK') ? [{ el: 'div.header', isMarker: n++ > 1 }] : undefined),
      on: (ev: string, cb: (...a: unknown[]) => void) => ((handlers[ev] ??= []).push(cb), wc),
    } as unknown as ProbeTarget;
    const lines: { type: string }[] = [];
    attachChatProbe(wc, 'Kimcook/workspace', (l) => lines.push(l as { type: string }), { marker: 'cubewin', everyMs: 1000 });
    for (let i = 0; i < 4; i++) await vi.advanceTimersByTimeAsync(1000);
    vi.useRealTimers();
    expect(lines.filter((l) => l.type === 'chat_dom')).toHaveLength(2);
  });
});
