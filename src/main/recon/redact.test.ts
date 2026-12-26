import { describe, expect, test } from 'vitest';
import { BODY_CAP, isRecordable, redactBody, safeHeaders, safeUrl } from './redact';

test('records Shopee seller and API hosts only', () => {
  expect(isRecordable('https://banhang.shopee.vn/api/v3/order/get_order_list')).toBe(true);
  expect(isRecordable('https://seller.shopee.vn/webchat/api/v1.2/conversations')).toBe(true);
  expect(isRecordable('wss://seller-push-ws.shopee.vn/socket.io/?EIO=3')).toBe(true);
  expect(isRecordable('https://cf.shopee.vn/file/abc')).toBe(true);
  expect(isRecordable('https://seller.shopee.sg/webchat/api/coreapi/v1.2/conversations')).toBe(true);
  expect(isRecordable('https://dem.shopee.com/x')).toBe(true);
  expect(isRecordable('https://www.google-analytics.com/collect')).toBe(false);
  expect(isRecordable('https://evil-shopee.vn/api')).toBe(false);
  expect(isRecordable('not a url')).toBe(false);
});

test('never records login, auth, OTP or captcha traffic', () => {
  for (const u of [
    'https://banhang.shopee.vn/api/v2/login/',
    'https://accounts.shopee.vn/seller/login',
    'https://banhang.shopee.vn/api/selleraccount/otp/send',
    'https://shopee.vn/api/v4/anti_fraud/captcha/generate',
    'https://banhang.shopee.vn/account/security/password',
    'https://banhang.shopee.vn/api/v1/auth/refresh_token',
  ]) expect(isRecordable(u), u).toBe(false);
});

test('headers keep names only; secrets are redacted, signed-looking values cut short', () => {
  expect(
    safeHeaders({
      Cookie: 'SPC_EC=abc',
      'set-cookie': 'x',
      Authorization: 'Bearer abc',
      'X-CSRFToken': 'abcdefabcdefabcdef',
      'x-sap-ri': '0123456789abcdefXYZ',
      'af-ac-enc-dat': 'short',
      'content-type': 'application/json',
    }),
  ).toEqual({
    cookie: '<redacted>',
    'set-cookie': '<redacted>',
    authorization: '<redacted>',
    'x-csrftoken': '<redacted>',
    'x-sap-ri': '0123456789ab…',
    'af-ac-enc-dat': 'short',
    'content-type': '',
  });
});

test('JSON bodies lose token, password, secret, cookie, csrf, session and OTP values at any depth', () => {
  const body = JSON.stringify({
    data: { shop_id: 7, token: 'T', list: [{ access_token: 'A', name: 'Nồi' }], SessionId: 's', csrf: 'c', otp_code: '1', password: 'p', client_secret: 'x', cookies: ['k'] },
  });
  expect(JSON.parse(redactBody(body))).toEqual({
    data: { shop_id: 7, token: '<redacted>', list: [{ access_token: '<redacted>', name: 'Nồi' }], SessionId: '<redacted>', csrf: '<redacted>', otp_code: '<redacted>', password: '<redacted>', client_secret: '<redacted>', cookies: '<redacted>' },
  });
});

test('non-JSON bodies pass through, and every body is capped', () => {
  expect(redactBody('42["msg",{"a":1}]')).toBe('42["msg",{"a":1}]');
  expect(redactBody('x'.repeat(BODY_CAP + 10))).toHaveLength(BODY_CAP);
});

test('socket.io frames (a numeric prefix before JSON) are redacted too', () => {
  expect(redactBody('42["login",{"token":"T","shop":1}]')).toBe('42["login",{"token":"<redacted>","shop":1}]');
});

describe('safeUrl', () => {
  test('redacts session and token query values, keeps the rest', () => {
    expect(safeUrl('https://banhang.shopee.vn/webchat/api/v1.2/mini/messages?_uid=123&csrf_token=abc&SPC_CDS_CHAT=u1&SPC_CDS=u2&SPC_CDS_VER=2&_v=1.2')).toBe(
      'https://banhang.shopee.vn/webchat/api/v1.2/mini/messages?_uid=123&csrf_token=%3Credacted%3E&SPC_CDS_CHAT=%3Credacted%3E&SPC_CDS=%3Credacted%3E&SPC_CDS_VER=2&_v=1.2',
    );
  });

  test('leaves URLs without such parameters alone, including unparsable ones', () => {
    expect(safeUrl('https://banhang.shopee.vn/api/x/?page=1')).toBe('https://banhang.shopee.vn/api/x/?page=1');
    expect(safeUrl('not a url')).toBe('not a url');
  });
});
