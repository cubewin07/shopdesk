import { describe, expect, test } from 'vitest';
import { FAKE_SELLER_ORIGIN, fakeSiteResponse } from './fake-site';

describe('fakeSiteResponse', () => {
  test('serves the seller center at the root', () => {
    const r = fakeSiteResponse(`${FAKE_SELLER_ORIGIN}/`);
    expect(r.status).toBe(200);
    expect(r.contentType).toMatch(/^text\/html/);
    expect(r.body).toContain('fake-seller-center');
  });

  test('serves the orders page', () => {
    const body = fakeSiteResponse(`${FAKE_SELLER_ORIGIN}/orders.html`).body;
    expect(body).toContain('fake-orders');
    expect(body).toContain('CHẢO CHỐNG DÍNH VÂN ĐÁ');
  });

  test('the export is an attachment download', () => {
    const r = fakeSiteResponse(`${FAKE_SELLER_ORIGIN}/export.csv`);
    expect(r.status).toBe(200);
    expect(r.contentType).toMatch(/^text\/csv/);
    expect(r.headers?.['Content-Disposition']).toBe('attachment; filename="export.csv"');
    expect(r.body).toContain('CHẢO CHỐNG DÍNH VÂN ĐÁ');
  });

  test('unknown paths are 404', () => {
    expect(fakeSiteResponse(`${FAKE_SELLER_ORIGIN}/nope`).status).toBe(404);
  });

  test('query strings and hashes do not affect routing', () => {
    expect(fakeSiteResponse(`${FAKE_SELLER_ORIGIN}/orders.html?x=1#o1`).body).toContain('fake-orders');
    expect(fakeSiteResponse(`${FAKE_SELLER_ORIGIN}/?a=b#chat`).body).toContain('fake-seller-center');
  });
});
