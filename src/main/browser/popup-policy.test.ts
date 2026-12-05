import { expect, test } from 'vitest';
import { popupAction } from './popup-policy';

test('web pages and blank pop-ups from the workspace open as windows', () => {
  expect(popupAction('https://banhang.shopee.vn/portal/sale/123', 'workspace')).toBe('window');
  expect(popupAction('http://x.vn', 'workspace')).toBe('window');
  expect(popupAction('fake-seller://center/orders.html', 'workspace')).toBe('window');
  expect(popupAction('', 'workspace')).toBe('window');
  expect(popupAction('about:blank', 'workspace')).toBe('window');
  expect(popupAction('https://x.vn', 'popup')).toBe('window');
});

test('other schemes are denied, never opened outside the app', () => {
  for (const url of ['mailto:a@b.c', 'javascript:x', 'zalo://chat', 'file:///etc/passwd', 'data:text/html,x']) {
    expect(popupAction(url, 'workspace'), url).toBe('deny');
  }
});

test('the hidden worker never opens windows', () => {
  expect(popupAction('https://x.vn', 'worker')).toBe('deny');
  expect(popupAction('', 'worker')).toBe('deny');
});
