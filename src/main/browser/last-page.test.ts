import { expect, test } from 'vitest';
import { pageToReopen } from './last-page';

const SHOPEE = 'https://banhang.shopee.vn/';
const TIKTOK = 'https://seller-vn.tiktok.com/';
const LAZADA = 'https://sellercenter.lazada.vn/';

test.each([
  [SHOPEE, 'https://banhang.shopee.vn/portal/sale/order?type=toship&page=2'],
  [SHOPEE, 'https://banhang.shopee.vn/new-webchat/conversations'],
  [TIKTOK, 'https://seller-vn.tiktok.com/order/detail?order_no=1#items'],
  [TIKTOK, 'https://ads.tiktok.com/dashboard'],
  [LAZADA, 'https://sellercenter.lazada.vn/apps/order/list'],
  ['fake-seller://center/', 'fake-seller://center/orders.html'],
])('%s: %s can be reopened', (home, url) => {
  expect(pageToReopen(url, home)).toBe(url);
});

test.each([
  ['a blank page', 'about:blank'],
  ['no page yet', ''],
  ['the "Không tải được trang" page', 'data:text/html,x'],
  ['a file', 'file:///etc/hosts'],
  ['a page without encryption', 'http://banhang.shopee.vn/portal'],
  ['another site', 'https://example.com/portal'],
  ['a look-alike of the platform', 'https://evilshopee.vn/portal'],
  ['the platform name inside another site', 'https://banhang.shopee.vn.example.com/'],
  ['the login page', 'https://banhang.shopee.vn/account/signin?next=%2F'],
  ['the login site', 'https://accounts.shopee.vn/seller/home'],
  ['the verification page', 'https://banhang.shopee.vn/verify/captcha?scene=1'],
])('%s is not reopened', (_what, url) => {
  expect(pageToReopen(url, SHOPEE)).toBeNull();
});

test('a TikTok or Lazada login page is not reopened', () => {
  expect(pageToReopen('https://seller-vn.tiktok.com/account/login?redirect_url=x', TIKTOK)).toBeNull();
  expect(pageToReopen('https://sellercenter.lazada.vn/apps/seller/login', LAZADA)).toBeNull();
});

test('login keys in the address are left out, the rest of it stays', () => {
  expect(pageToReopen('https://banhang.shopee.vn/portal/sale/order?type=toship&SPC_CDS=abc&code=1&access_token=t', SHOPEE)).toBe('https://banhang.shopee.vn/portal/sale/order?type=toship');
  expect(pageToReopen('https://banhang.shopee.vn/portal/sale#access_token=t', SHOPEE)).toBe('https://banhang.shopee.vn/portal/sale');
});
