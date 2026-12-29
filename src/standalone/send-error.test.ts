import { describe, expect, test } from 'vitest';
import { explainSendError } from './send-error';

describe('explainSendError', () => {
  test('90309999 is Shopee asking for a captcha', () => {
    const e = explainSendError('sm_shopee_chat_reply: 90309999: Tool dispatch failed');
    expect(e.why).toContain('captcha');
    expect(e.maybeSent).toBe(false);
  });

  test('unauthorized is an expired Shopee chat login', () => {
    const e = explainSendError('sm_shopee_chat_reply: user_is_unauthorizedUser is unauthorized.: Tool dispatch failed');
    expect(e.why).toContain('đăng nhập chat Shopee');
    expect(e.maybeSent).toBe(false);
  });

  test("ShopManager refusing its own key is not mistaken for Shopee's chat login", () => {
    expect(explainSendError('ShopManager rejected the token').why).not.toContain('Shopee');
  });

  test('a refused TikTok send says so', () => {
    const e = explainSendError('sm_tiktok_chat_reply: TIKTOK_CHAT_ACTION_FAILED: Loopback HTTP error 502: TikTok chat action failed');
    expect(e.why).toContain('TikTok');
    expect(e.maybeSent).toBe(false);
  });

  test('ShopManager not answering', () => {
    expect(explainSendError('ShopManager unreachable: The operation was aborted due to timeout').why).toContain('không phản hồi');
  });

  test('unconfirmed may have reached the buyer', () => {
    expect(explainSendError('unconfirmed').maybeSent).toBe(true);
  });

  test('an unknown error is shown as it is', () => {
    expect(explainSendError('something new').why).toContain('something new');
  });
});
