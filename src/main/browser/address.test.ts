import { expect, test } from 'vitest';
import { normalizeAddress } from './address';

test('bare domains get https', () => {
  expect(normalizeAddress('banhang.shopee.vn/portal/sale')).toBe('https://banhang.shopee.vn/portal/sale');
  expect(normalizeAddress('  shopee.vn  ')).toBe('https://shopee.vn/');
});

test('web and fake-seller urls are kept', () => {
  expect(normalizeAddress('https://x.vn/a?b=1')).toBe('https://x.vn/a?b=1');
  expect(normalizeAddress('http://x.vn')).toBe('http://x.vn/');
  expect(normalizeAddress('fake-seller://center/orders.html')).toBe('fake-seller://center/orders.html');
});

test('other schemes and garbage are rejected', () => {
  for (const bad of ['javascript:alert(1)', 'file:///etc/passwd', 'data:text/html,x', '', '   ', 'not a url with spaces', 'mailto:a@b.c']) {
    expect(normalizeAddress(bad), bad).toBeNull();
  }
});
