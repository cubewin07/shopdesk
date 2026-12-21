import vm from 'node:vm';
import { describe, expect, test } from 'vitest';
import type { PageHandle } from '../types';
import { pageFetch, pageFetchScript } from './page-api';

type Call = { url: string; init: { method: string; credentials: string; headers: Record<string, string>; body?: string } };

/** Runs a generated script the way executeJavaScript would, against a fake page. */
function fakePage(response: { status: number; redirected?: boolean; url?: string; body: unknown; type?: string; fail?: boolean }, cookie = 'a=1; SPC_CDS=uuid-123; b=2') {
  const calls: Call[] = [];
  const page: PageHandle = {
    url: () => 'https://banhang.shopee.vn/',
    loadURL: async () => {},
    onDomReady: () => () => {},
    executeJavaScript: async <T>(code: string) => {
      const ctx = vm.createContext({
        document: { cookie },
        location: { origin: 'https://banhang.shopee.vn' },
        URLSearchParams,
        JSON,
        fetch: async (url: string, init: Call['init']) => {
          calls.push({ url, init });
          if (response.fail) throw new TypeError('Failed to fetch');
          return { type: response.type ?? 'basic', status: response.status, redirected: response.redirected ?? false, url: response.url ?? `https://banhang.shopee.vn${url}`, text: async () => JSON.stringify(response.body) };
        },
      });
      return (await vm.runInContext(code, ctx)) as T;
    },
  };
  return { page, calls };
}

describe('pageFetch', () => {
  test("adds Seller Center's session parameters and returns only status, redirect and JSON", async () => {
    const { page, calls } = fakePage({ status: 200, body: { code: 0, data: { shop_id: 1 } } });
    const r = await pageFetch(page, { method: 'GET', path: '/api/selleraccount/shop_info/', query: { page_size: 12 } });
    expect(calls[0]!.url).toBe('/api/selleraccount/shop_info/?page_size=12&SPC_CDS=uuid-123&SPC_CDS_VER=2');
    expect(calls[0]!.init).toMatchObject({ method: 'GET', credentials: 'include' });
    expect(r).toEqual({ status: 200, redirected: false, finalUrl: 'https://banhang.shopee.vn/api/selleraccount/shop_info/?page_size=12', json: { code: 0, data: { shop_id: 1 } } });
  });

  test('the session value never comes back to the main process', async () => {
    const { page } = fakePage({ status: 200, url: 'https://banhang.shopee.vn/api/x/?SPC_CDS=uuid-123&SPC_CDS_VER=2', body: {} });
    const r = await pageFetch(page, { method: 'GET', path: '/api/x/' });
    expect(JSON.stringify(r)).not.toContain('uuid-123');
  });

  test('a redirect (to the login site) is reported, not followed', async () => {
    const { page, calls } = fakePage({ status: 0, type: 'opaqueredirect', body: undefined });
    const r = await pageFetch(page, { method: 'GET', path: '/api/x/' });
    expect(calls[0]!.init).toMatchObject({ redirect: 'manual' });
    expect(r).toEqual({ status: 0, redirected: true, redirect: true, finalUrl: '', json: null });
  });

  test('a network failure is reported, not thrown', async () => {
    const { page } = fakePage({ status: 0, fail: true, body: undefined });
    expect(await pageFetch(page, { method: 'GET', path: '/api/x/' })).toMatchObject({ status: 0, error: 'network' });
  });

  test('POST sends a JSON body', async () => {
    const { page, calls } = fakePage({ status: 200, body: {} });
    await pageFetch(page, { method: 'POST', path: '/api/v3/order/search_order_list_index', body: { a: 1 } });
    expect(calls[0]!.init).toMatchObject({ method: 'POST', body: '{"a":1}', headers: { 'content-type': 'application/json' } });
  });

  test('without the cookie it still calls, without session parameters', async () => {
    const { page, calls } = fakePage({ status: 401, body: {} }, 'a=1');
    const r = await pageFetch(page, { method: 'GET', path: '/api/x/' });
    expect(calls[0]!.url).toBe('/api/x/');
    expect(r.status).toBe(401);
  });

  test('a body that is not JSON comes back as null', async () => {
    const { page } = fakePage({ status: 302, body: undefined });
    expect((await pageFetch(page, { method: 'GET', path: '/api/x/' })).json).toBeNull();
  });

  test.each(['https://evil.example/api/x', '//evil.example/api/x', '/portal/x', '/api/../x', '/api/x?y=1'])('refuses path %s', (path) => {
    expect(() => pageFetchScript({ method: 'GET', path })).toThrow();
  });
});
