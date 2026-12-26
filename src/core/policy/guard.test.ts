import { describe, expect, test } from 'vitest';
import { checkContent, type GuardReason } from './guard';
import { loadPolicy } from './config';
import { normalizeVi } from './normalize';

const now = new Date('2026-12-05T10:00:00Z');
const daysAgo = (d: number) => new Date(now.getTime() - d * 86_400_000).toISOString();
const base: { platform: 'shopee'; sellerMessagesSinceBuyer: number; lastBuyerMessageAt: string | null; now: Date } = { platform: 'shopee', sellerMessagesSinceBuyer: 0, lastBuyerMessageAt: daysAgo(0), now };
const check = (text: string, extra: Partial<typeof base> = {}) => checkContent({ ...base, ...extra, text });
const reasonsOf = (text: string, extra: Partial<typeof base> = {}): GuardReason[] => {
  const r = check(text, extra);
  return r.ok ? [] : r.reasons;
};

describe('normalizeVi', () => {
  test('lowercases, strips diacritics including đ, collapses spaces', () => {
    expect(normalizeVi('  Đơn   HÀNG Zálô ')).toBe('don hang zalo');
  });
});

describe('loadPolicy', () => {
  test('loads Shopee limits from YAML', () => {
    expect(loadPolicy().platforms.shopee).toMatchObject({ maxLength: 600, maxConsecutiveSellerMessages: 5, replyWindowDays: 7 });
    expect(loadPolicy().platforms.fake.maxLength).toBe(600);
  });
});

describe('checkContent blocks', () => {
  test.each([
    ['0901234567', 'phone'],
    ['090 123 4567', 'phone'],
    ['0 9 0 1. 234. 567', 'phone'],
    ['gọi em +84 901 234 567 nha', 'phone'],
    ['84901234567', 'phone'],
    // Other digits right before or after must not hide the number.
    ['1. 0901234567', 'phone'],
    ['đơn 5 0901 234 567', 'phone'],
    ['lúc 14:30\n0901.234.567 gọi lại', 'phone'],
    ['0901234567 2 lần', 'phone'],
    ['0901 234 567 0987 654 321', 'phone'],
    ['đơn 5 +84 901 234 567', 'phone'],
    ['xem https://x.vn nhé', 'url'],
    ['www.abc.com', 'url'],
    ['vào shopabc.com nha', 'url'],
    ['mail a@b.vn ạ', 'email'],
    ['nhắn zalo nhé', 'banned_word'],
    ['Zalo', 'banned_word'],
    ['inbox FB em', 'banned_word'],
    ['facebook.com/x', 'banned_word'],
  ] as const)('%s → %s', (text, reason) => {
    expect(reasonsOf(text)).toContain(reason);
  });
});

describe('checkContent allows', () => {
  test.each(['Dạ áo giá 129.000đ ạ', 'Đơn #2781 đang giao ạ', 'size 29 còn 5 cái ạ', 'Dạ em cảm ơn ạ', 'Dạ giá 1.290.000đ ạ', 'Dạ 2 nồi 0.5 1.5 2.5 3.5 4.5 5.5 lít ạ', 'Mã đơn 240901234567 ạ', 'Dạ từ 84.900.000 - 120.000đ ạ'])('%s', (text) => {
    expect(check(text)).toEqual({ ok: true });
  });
});

describe('checkContent limits', () => {
  test('600 chars ok, 601 too_long on Shopee', () => {
    expect(check('a'.repeat(600))).toEqual({ ok: true });
    expect(reasonsOf('a'.repeat(601))).toEqual(['too_long']);
  });

  test('consecutive limit at 5 seller messages since the buyer', () => {
    expect(check('Dạ ạ', { sellerMessagesSinceBuyer: 4 })).toEqual({ ok: true });
    expect(reasonsOf('Dạ ạ', { sellerMessagesSinceBuyer: 5 })).toEqual(['consecutive_limit']);
  });

  test('reply window: 6 days ok, 8 days or no buyer message blocked', () => {
    expect(check('Dạ ạ', { lastBuyerMessageAt: daysAgo(6) })).toEqual({ ok: true });
    expect(reasonsOf('Dạ ạ', { lastBuyerMessageAt: daysAgo(8) })).toEqual(['reply_window']);
    expect(reasonsOf('Dạ ạ', { lastBuyerMessageAt: null })).toEqual(['reply_window']);
  });

  test('reports every reason together', () => {
    const r = reasonsOf('zalo 0901234567 ' + 'a'.repeat(600), { sellerMessagesSinceBuyer: 9 });
    expect(r).toEqual(expect.arrayContaining(['phone', 'banned_word', 'too_long', 'consecutive_limit']));
  });
});
