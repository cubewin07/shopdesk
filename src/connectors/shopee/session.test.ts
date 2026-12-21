import { describe, expect, test } from 'vitest';
import type { PageResponse } from './page-api';
import { identityOf, sessionStateOf, SHOP_INFO } from './session';

const ok = (json: unknown, extra: Partial<PageResponse> = {}): PageResponse => ({ status: 200, redirected: false, finalUrl: 'https://banhang.shopee.vn/api/selleraccount/shop_info/', json, ...extra });

describe('Shopee session', () => {
  test('reads shop_info', () => expect(SHOP_INFO).toEqual({ method: 'GET', path: '/api/selleraccount/shop_info/' }));

  test('shop_info with a shop id means logged in', () => {
    expect(sessionStateOf(ok({ code: 0, data: { shop_id: 1000001, name: 'Shop Test' } }))).toBe('ok');
  });

  test.each([
    ['a redirect away from the API', { status: 0, redirected: true, redirect: true, finalUrl: '', json: null }],
    ['401', { status: 401, redirected: false, finalUrl: '', json: null }],
    ['403', { status: 403, redirected: false, finalUrl: '', json: { code: 2 } }],
  ])('%s means logged out', (_, r) => expect(sessionStateOf(r as PageResponse)).toBe('logged_out'));

  test('ending on a verification page means verification required', () => {
    expect(sessionStateOf(ok(null, { redirected: true, finalUrl: 'https://banhang.shopee.vn/verify/captcha' }))).toBe('verification_required');
  });

  test.each([
    ['a network failure', { status: 0, redirected: false, finalUrl: '', json: null, error: 'network' }],
    ['a server error', { status: 500, redirected: false, finalUrl: '', json: null }],
    ['an unexpected body', ok({ code: 0, data: {} })],
    ['a non-zero code', ok({ code: 7, data: { shop_id: 1 } })],
  ])('%s is unknown, never a guess', (_, r) => expect(sessionStateOf(r as PageResponse)).toBe('unknown'));

  test('identity is the shop id and name', () => {
    expect(identityOf(ok({ code: 0, data: { shop_id: 1000001, name: 'Shop Test' } }))).toEqual({ platformShopId: '1000001', name: 'Shop Test' });
    expect(() => identityOf(ok({ code: 0, data: {} }))).toThrow();
  });
});
