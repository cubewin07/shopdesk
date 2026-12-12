import { describe, expect, test } from 'vitest';
import { checkContent } from './guard';
import { checkSensitivity } from './sensitivity';

// Rules ported from the owner's CSKH skills (mau-tin-nhan-nhanh-shop tu-cam.md, Mau tin nhan nhanh CSKH.xlsx).
const now = new Date('2026-12-12T10:00:00Z');
const guard = (text: string) => checkContent({ platform: 'shopee', text, sellerMessagesSinceBuyer: 0, lastBuyerMessageAt: now.toISOString(), now });
const gate = (t: string) => checkSensitivity({ mode: 'auto', buyerTexts: [t], linkedOrderStatuses: [] });

describe('owner banned words (tu-cam groups 1, 2, 4)', () => {
  test.each([
    ['Dạ anh/chị chuyển khoản cho shop nhé', 'chuyen khoan'],
    ['anh/chị kết bạn Za lô giúp shop', 'za lo'],
    ['shop gửi STK cho anh/chị ạ', 'stk'],
    ['anh/chị đặt cọc trước giúp shop', 'dat coc'],
    ['anh/chị đánh giá 5 sao giúp shop nha', '5 sao'],
    ['gọi hotline shop nhé', 'hotline'],
  ])('blocks %s', (text, match) => {
    const r = guard(text);
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.matches).toContain(match);
  });

  test('approved quick reply passes', () => {
    expect(guard('Dạ phí ship được sàn tính tự động theo địa chỉ nhận hàng, anh/chị xem chính xác ở bước thanh toán nhé 😊')).toEqual({ ok: true });
  });
});

describe('owner escalation lexicon', () => {
  test('peeling coating is the owner’s decision', () => {
    expect(gate('lớp chống dính bị tróc hết rồi')).toMatchObject({ escalate: true, categories: expect.arrayContaining(['owner_decides']) });
  });
  test('refused delivery is the owner’s decision', () => {
    expect(gate('em đã từ chối nhận hàng, khi nào hoàn tiền')).toMatchObject({ escalate: true, categories: expect.arrayContaining(['owner_decides']) });
  });
  test('angry buyer is urgent', () => {
    expect(gate('quá tệ, tôi rất thất vọng')).toMatchObject({ escalate: true, categories: expect.arrayContaining(['urgent']) });
  });
  test('"thực tế" and "kiện hàng" are not urgent', () => {
    expect(gate('kiện hàng thực tế có mấy cái nồi')).toEqual({ escalate: false });
  });
});

describe('per-platform banned words (config/policy/rules)', () => {
  const on = (platform: 'shopee' | 'tiktok', text: string) => checkContent({ platform, text, sellerMessagesSinceBuyer: 0, lastBuyerMessageAt: now.toISOString(), now });
  test('naming another marketplace is blocked', () => {
    expect(on('shopee', 'Dạ bên TikTok shop cũng có bán ạ')).toMatchObject({ ok: false });
    expect(on('tiktok', 'Dạ anh/chị qua Shopee đặt nhé')).toMatchObject({ ok: false });
  });
  test('a platform may name itself', () => {
    expect(on('shopee', 'Dạ anh/chị đặt trên Shopee giúp shop nhé')).toEqual({ ok: true });
  });
});
