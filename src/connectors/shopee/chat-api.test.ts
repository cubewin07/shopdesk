import vm from 'node:vm';
import { describe, expect, test } from 'vitest';
import type { PageHandle } from '../types';
import { chatFetch, chatFetchScript } from './chat-api';

const TOKEN = 'tok-SECRET-123';
const CSRF = 'csrf-SECRET-456';
const CDS = 'cds-SECRET-789';
const SESSION = JSON.stringify({ token: TOKEN, user: { uid: 2000002, type: 'shop' } });

type Call = { url: string; init: { method: string; credentials: string; headers: Record<string, string>; body?: string } };

function fakePage(o: { session?: string | null; cookie?: string; status?: number; body?: unknown; fail?: boolean } = {}) {
  const calls: Call[] = [];
  const store: Record<string, string> = {};
  if (o.session !== null) store['mini-session'] = o.session ?? SESSION;
  const page: PageHandle = {
    url: () => 'https://banhang.shopee.vn/',
    loadURL: async () => {},
    onDomReady: () => () => {},
    executeJavaScript: async <T>(code: string) => {
      const ctx = vm.createContext({
        document: { cookie: o.cookie ?? `a=1; CTOKEN=${CSRF}; SPC_CDS_CHAT=${CDS}` },
        localStorage: { getItem: (k: string) => store[k] ?? null },
        URLSearchParams,
        JSON,
        fetch: async (url: string, init: Call['init']) => {
          calls.push({ url, init });
          if (o.fail) throw new TypeError('Failed to fetch');
          return { status: o.status ?? 200, text: async () => JSON.stringify(o.body ?? []) };
        },
      });
      return (await vm.runInContext(code, ctx)) as T;
    },
  };
  return { page, calls };
}

describe('chatFetch', () => {
  test("adds the chat session like Seller Center's chat does, and returns only status and JSON", async () => {
    const { page, calls } = fakePage({ body: [{ id: '1' }] });
    const r = await chatFetch(page, { method: 'GET', path: '/webchat/api/v1.2/mini/conversations/3000000000000001/messages', query: { shop_id: 1000001, limit: 20 } });
    const url = new URL(calls[0]!.url, 'https://banhang.shopee.vn');
    expect(url.pathname).toBe('/webchat/api/v1.2/mini/conversations/3000000000000001/messages');
    expect(Object.fromEntries(url.searchParams)).toEqual({ shop_id: '1000001', limit: '20', _uid: '2000002', csrf_token: CSRF, SPC_CDS_CHAT: CDS, 'x-shop-region': 'VN', _api_source: 'sc' });
    expect(calls[0]!.init).toMatchObject({ method: 'GET', credentials: 'include', headers: { Authorization: `Bearer ${TOKEN}`, 'x-shop-region': 'VN' } });
    expect(r).toEqual({ status: 200, json: [{ id: '1' }] });
  });

  test('the token and session cookies never come back to the main process', async () => {
    const { page } = fakePage({ status: 401, body: { error: 'x' } });
    const r = await chatFetch(page, { method: 'GET', path: '/webchat/api/v1.2/mini/user/setting' });
    for (const secret of [TOKEN, CSRF, CDS]) expect(JSON.stringify(r)).not.toContain(secret);
  });

  test('POST sends a JSON body', async () => {
    const { page, calls } = fakePage();
    await chatFetch(page, { method: 'POST', path: '/webchat/api/v1.2/mini/conversations', body: { direction: 'older', biz_id: 0 } });
    expect(calls[0]!.init).toMatchObject({ method: 'POST', body: '{"direction":"older","biz_id":0}', headers: { 'content-type': 'application/json' } });
  });

  test('without a chat session in the page it makes no request and never logs in', async () => {
    const { page, calls } = fakePage({ session: null });
    expect(await chatFetch(page, { method: 'GET', path: '/webchat/api/v1.2/mini/user/setting' })).toEqual({ status: 0, json: null, error: 'no_chat_session' });
    expect(calls).toHaveLength(0);
  });

  test('a session without a token counts as no session', async () => {
    const { page, calls } = fakePage({ session: JSON.stringify({ user: { uid: 1 } }) });
    expect((await chatFetch(page, { method: 'GET', path: '/webchat/api/v1.2/mini/user/setting' })).error).toBe('no_chat_session');
    expect(calls).toHaveLength(0);
  });

  test('a network failure is reported, not thrown', async () => {
    const { page } = fakePage({ fail: true });
    expect(await chatFetch(page, { method: 'GET', path: '/webchat/api/v1.2/mini/user/setting' })).toEqual({ status: 0, json: null, error: 'network' });
  });

  test.each([
    '/api/x',
    '/webchat/api/v1.2/mini/../login',
    '/webchat/api/coreapi/v1.2/mini/login/sc',
    '/webchat/api/v1.2/mini/conversation/open',
    '/webchat/api/v1.2/mini/conversation/enter',
    '/webchat/api/v1.2/mini/conversations/1/read',
    '/webchat/api/v1.2/mini/x?y=1',
    'https://evil.example/webchat/api/v1.2/mini/x',
  ])('refuses path %s', (path) => {
    expect(() => chatFetchScript({ method: 'GET', path })).toThrow();
  });
});
