import { EventEmitter } from 'node:events';
import { expect, test } from 'vitest';
import { attachRecorder, type DebuggerLike } from './recorder';

function fakeTarget(bodies: Record<string, string> = {}) {
  const dbg = Object.assign(new EventEmitter(), {
    attached: false,
    commands: [] as string[],
    attach() {
      this.attached = true;
    },
    async sendCommand(method: string, params?: Record<string, unknown>) {
      this.commands.push(method);
      if (method === 'Network.getResponseBody') return { body: bodies[String(params?.requestId)] ?? '', base64Encoded: false };
      return {};
    },
  }) satisfies DebuggerLike;
  const wc = Object.assign(new EventEmitter(), { debugger: dbg, getURL: () => 'https://banhang.shopee.vn/portal/webchat' });
  return { dbg, wc };
}

const tick = () => new Promise((r) => setTimeout(r, 0));

test('records a Shopee JSON response with safe headers and a redacted body', async () => {
  const lines: Record<string, unknown>[] = [];
  const { dbg, wc } = fakeTarget({ r1: '{"data":{"token":"T","conversations":[]}}' });
  attachRecorder(wc, 'Kimcook/workspace', (l) => lines.push(l));
  expect(dbg.attached).toBe(true);
  expect(dbg.commands).toContain('Network.enable');

  const url = 'https://banhang.shopee.vn/webchat/api/v1.2/conversations';
  dbg.emit('message', {}, 'Network.requestWillBeSent', { requestId: 'r1', type: 'XHR', request: { url, method: 'GET', headers: { Cookie: 'c', 'x-sap-ri': '0123456789abcdef' } } });
  dbg.emit('message', {}, 'Network.responseReceived', { requestId: 'r1', type: 'XHR', response: { status: 200, mimeType: 'application/json' } });
  dbg.emit('message', {}, 'Network.loadingFinished', { requestId: 'r1' });
  await tick();

  expect(lines).toEqual([
    expect.objectContaining({
      type: 'http',
      view: 'Kimcook/workspace',
      url,
      method: 'GET',
      status: 200,
      reqHeaders: { cookie: '<redacted>', 'x-sap-ri': '0123456789ab…' },
      body: '{"data":{"token":"<redacted>","conversations":[]}}',
    }),
  ]);
});

test('skips login traffic, other hosts and images; redacts posted bodies', async () => {
  const lines: Record<string, unknown>[] = [];
  const { dbg, wc } = fakeTarget({ ok: '{}' });
  attachRecorder(wc, 'v', (l) => lines.push(l));
  const send = (id: string, url: string, type: string, mime: string, postData?: string) => {
    dbg.emit('message', {}, 'Network.requestWillBeSent', { requestId: id, type, request: { url, method: postData ? 'POST' : 'GET', headers: {}, postData } });
    dbg.emit('message', {}, 'Network.responseReceived', { requestId: id, type, response: { status: 200, mimeType: mime } });
    dbg.emit('message', {}, 'Network.loadingFinished', { requestId: id });
  };
  send('a', 'https://banhang.shopee.vn/api/v2/login/', 'XHR', 'application/json');
  send('b', 'https://www.google-analytics.com/x', 'XHR', 'application/json');
  send('c', 'https://cf.shopee.vn/file/x.jpg', 'Image', 'image/jpeg');
  send('ok', 'https://banhang.shopee.vn/webchat/api/v1.2/messages', 'Fetch', 'application/json', '{"content":{"text":"Dạ"},"csrf_token":"z"}');
  await tick();
  expect(lines.filter((l) => l.type === 'http').map((l) => l.url)).toEqual(['https://banhang.shopee.vn/webchat/api/v1.2/messages']);
  // Skipped traffic leaves only its host, once per host, and nothing for sign-in pages.
  expect(lines.filter((l) => l.type === 'skipped')).toEqual([{ type: 'skipped', view: 'v', host: 'www.google-analytics.com' }]);
  expect(lines.find((l) => l.type === 'http')!.postData).toBe('{"content":{"text":"Dạ"},"csrf_token":"<redacted>"}');
});

test('records Shopee WebSocket frames, redacted, and navigation without auth pages', () => {
  const lines: Record<string, unknown>[] = [];
  const { dbg, wc } = fakeTarget();
  attachRecorder(wc, 'v', (l) => lines.push(l));
  dbg.emit('message', {}, 'Network.webSocketCreated', { requestId: 'w', url: 'wss://seller-push-ws.shopee.vn/socket.io/?SPC_CDS_CHAT=T' });
  dbg.emit('message', {}, 'Network.webSocketFrameReceived', { requestId: 'w', response: { opcode: 1, payloadData: '42["msg",{"token":"T"}]' } });
  dbg.emit('message', {}, 'Network.webSocketFrameSent', { requestId: 'w', response: { opcode: 1, payloadData: '2' } });
  dbg.emit('message', {}, 'Network.webSocketCreated', { requestId: 'x', url: 'wss://other.example/ws' });
  dbg.emit('message', {}, 'Network.webSocketFrameReceived', { requestId: 'x', response: { opcode: 1, payloadData: 'nope' } });
  wc.emit('did-navigate', {}, 'https://banhang.shopee.vn/account/signin');
  wc.emit('did-navigate', {}, 'https://banhang.shopee.vn/portal/sale/order');
  expect(lines.filter((l) => l.type !== 'skipped').map(({ type, data, url }) => ({ type, data, url }))).toEqual([
    { type: 'ws_open', data: undefined, url: 'wss://seller-push-ws.shopee.vn/socket.io/?SPC_CDS_CHAT=%3Credacted%3E' },
    { type: 'ws_recv', data: '42["msg",{"token":"<redacted>"}]', url: 'wss://seller-push-ws.shopee.vn/socket.io/?SPC_CDS_CHAT=%3Credacted%3E' },
    { type: 'ws_send', data: '2', url: 'wss://seller-push-ws.shopee.vn/socket.io/?SPC_CDS_CHAT=%3Credacted%3E' },
    { type: 'nav', data: undefined, url: '<auth page>' },
    { type: 'nav', data: undefined, url: 'https://banhang.shopee.vn/portal/sale/order' },
  ]);
});

test('a page that already has a debugger attached is left alone', () => {
  const { dbg, wc } = fakeTarget();
  dbg.attach = () => {
    throw new Error('Another debugger is already attached');
  };
  expect(() => attachRecorder(wc, 'v', () => {})).not.toThrow();
});

test('follows workers: auto-attaches, records their traffic under their session, and logs every target', async () => {
  const lines: Record<string, unknown>[] = [];
  const { dbg, wc } = fakeTarget({ w1: '{"conversations":[]}' });
  const calls: [string, unknown, string | undefined][] = [];
  const original = dbg.sendCommand.bind(dbg);
  dbg.sendCommand = async (method: string, params?: Record<string, unknown>, sessionId?: string) => {
    calls.push([method, params, sessionId]);
    return original(method, params);
  };
  attachRecorder(wc, 'v', (l) => lines.push(l));
  expect(calls.some(([m]) => m === 'Target.setAutoAttach')).toBe(true);

  dbg.emit('message', {}, 'Target.attachedToTarget', { sessionId: 'S1', targetInfo: { type: 'shared_worker', url: 'https://banhang.shopee.vn/webchat/worker.js' } });
  expect(calls).toContainEqual(['Network.enable', expect.anything(), 'S1']);
  const url = 'https://banhang.shopee.vn/webchat/api/v1.2/conversations';
  dbg.emit('message', {}, 'Network.requestWillBeSent', { requestId: 'w1', type: 'Fetch', request: { url, method: 'GET', headers: {} } }, 'S1');
  dbg.emit('message', {}, 'Network.responseReceived', { requestId: 'w1', type: 'Fetch', response: { status: 200, mimeType: 'application/json' } }, 'S1');
  dbg.emit('message', {}, 'Network.loadingFinished', { requestId: 'w1' }, 'S1');
  await tick();
  expect(calls).toContainEqual(['Network.getResponseBody', { requestId: 'w1' }, 'S1']);
  expect(lines).toEqual([
    { type: 'target', view: 'v', targetType: 'shared_worker', url: 'https://banhang.shopee.vn/webchat/worker.js' },
    expect.objectContaining({ type: 'http', view: 'v', target: 'shared_worker', url, body: '{"conversations":[]}' }),
  ]);
});

test('page-level commands carry no session argument at all (Electron rejects an undefined one)', async () => {
  const { dbg, wc } = fakeTarget({ r: '{}' });
  const arities: [string, number][] = [];
  const original = dbg.sendCommand.bind(dbg);
  dbg.sendCommand = async (...args: [string, Record<string, unknown>?, string?]) => {
    arities.push([args[0], args.length]);
    return original(args[0], args[1]);
  };
  attachRecorder(wc, 'v', () => {});
  dbg.emit('message', {}, 'Network.requestWillBeSent', { requestId: 'r', type: 'XHR', request: { url: 'https://banhang.shopee.vn/api/x', method: 'GET', headers: {} } });
  dbg.emit('message', {}, 'Network.responseReceived', { requestId: 'r', type: 'XHR', response: { status: 200, mimeType: 'application/json' } });
  dbg.emit('message', {}, 'Network.loadingFinished', { requestId: 'r' });
  await tick();
  expect(arities.every(([, n]) => n <= 2)).toBe(true);
  expect(arities.map(([m]) => m)).toContain('Network.getResponseBody');
});
