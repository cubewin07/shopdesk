import { expect, test } from 'vitest';
import type { Escalation } from '../core/escalations/escalations-store';
import { renderCard, type CardData } from './cards';

const esc = (over: Partial<Escalation> = {}): Escalation => ({
  id: 'e1',
  conversationId: 'c1',
  shopId: 's1',
  category: 'returns',
  reason: 'sensitive_topic',
  draftText: 'Dạ shop kiểm tra ạ',
  holdingSent: true,
  holdingDueAt: null,
  basedOnMessageId: null,
  status: 'pending',
  ownerText: null,
  createdAt: '2026-12-05T10:00:00.000Z',
  resolvedAt: null,
  ...over,
});

const data = (over: Partial<CardData> = {}): CardData => ({
  escalation: esc(),
  shopName: 'Shop Hà',
  platform: 'shopee',
  buyerName: 'Khách Hà',
  buyerTexts: ['em muốn hoàn tiền', 'áo bị rách'],
  orders: [{ platformOrderId: '2790', status: 'return_refund', total: 289000, items: 'QUẦN JEAN ỐNG SUÔNG ×1' }],
  ...over,
});

const keys = (k: ReturnType<typeof renderCard>['keyboard']) => k?.map((row) => row.map((b) => b.data)) ?? null;

test('a pending card shows the shop, buyer, reason, messages, order and draft with four actions', () => {
  const { text, keyboard } = renderCard(data());
  for (const part of ['🟠', 'Shop Hà', 'Khách Hà', 'Đổi trả/Hoàn tiền', 'Khách nhắc chủ đề nhạy cảm', 'em muốn hoàn tiền', 'áo bị rách', '#2790', '289.000đ', 'Trả hàng/Hoàn tiền', 'Dạ shop kiểm tra ạ']) {
    expect(text).toContain(part);
  }
  expect(keys(keyboard)).toEqual([
    ['a:send:e1', 'a:edit:e1'],
    ['a:instr:e1', 'a:ign:e1'],
  ]);
  expect(keyboard?.[0]?.map((b) => b.text)).toEqual(['✅ Gửi', '✏️ Sửa']);
  expect(keyboard?.[1]?.map((b) => b.text)).toEqual(['🤖 Bảo Claude', '❌ Bỏ qua']);
});

test('buyer text is HTML-escaped', () => {
  const { text } = renderCard(data({ buyerTexts: ['<b>x</b> & </code>'], escalation: esc({ draftText: '<i>nháp</i>' }) }));
  expect(text).toContain('&lt;b&gt;x&lt;/b&gt; &amp; &lt;/code&gt;');
  expect(text).toContain('&lt;i&gt;nháp&lt;/i&gt;');
  expect(text).not.toContain('<b>x');
});

test('huge buyer text is cut: last 10 lines, 300 chars each, card under 4000 chars', () => {
  const lines = Array.from({ length: 12 }, (_, i) => `L${i} ${'a'.repeat(5000)}`);
  const { text } = renderCard(data({ buyerTexts: lines, escalation: esc({ draftText: 'd'.repeat(5000) }) }));
  expect(text.length).toBeLessThanOrEqual(4000);
  expect(text).not.toContain('L0 ');
  expect(text).not.toContain('L1 ');
  expect(text).toContain('L11 ');
  for (const line of text.split('\n').filter((l) => l.startsWith('• '))) expect(line.length).toBeLessThanOrEqual(305);
});

test('no draft means no Gửi button', () => {
  expect(keys(renderCard(data({ escalation: esc({ draftText: null }) })).keyboard)).toEqual([['a:edit:e1'], ['a:instr:e1', 'a:ign:e1']]);
});

test('resolved cards show the outcome; edited and instructed offer Ghi nhớ', () => {
  const edited = renderCard(data({ escalation: esc({ status: 'sent_edited', ownerText: 'Dạ ok ạ' }) }));
  expect(edited.text).toContain('✏️ Đã gửi tin chủ shop sửa');
  expect(edited.text).toContain('Dạ ok ạ');
  expect(keys(edited.keyboard)).toEqual([['a:mem:e1']]);
  expect(edited.keyboard?.[0]?.[0]?.text).toBe('📌 Ghi nhớ');
  expect(keys(renderCard(data({ escalation: esc({ status: 'instructed', ownerText: 'Cho đổi' }) })).keyboard)).toEqual([['a:mem:e1']]);
  const expired = renderCard(data({ escalation: esc({ status: 'expired' }) }));
  expect(expired.text).toContain('⌛ Hết hạn, không gửi gì');
  expect(expired.keyboard).toBeNull();
  expect(renderCard(data({ escalation: esc({ status: 'sent_draft' }) })).text).toContain('✅ Đã gửi tin Claude soạn');
  expect(renderCard(data({ escalation: esc({ status: 'ignored' }) })).text).toContain('❌ Đã bỏ qua');
});

test('a pending card shows when the holding goes out', () => {
  const due = '2026-12-05T10:10:00.000Z';
  const hhmm = new Date(due).toLocaleTimeString('vi-VN', { hour: '2-digit', minute: '2-digit' });
  const { text } = renderCard(data({ escalation: esc({ holdingSent: false, holdingDueAt: due }) }));
  expect(text).toContain(`Tin giữ khách lúc ${hhmm} nếu chưa duyệt`);
  expect(text).not.toContain('Đã gửi tin giữ khách');
});

test("shows 'Đã gửi tin giữ khách' once sent, and nothing without a due time", () => {
  expect(renderCard(data()).text).toContain('Đã gửi tin giữ khách');
  const none = renderCard(data({ escalation: esc({ holdingSent: false, holdingDueAt: null }) })).text;
  expect(none).not.toContain('giữ khách');
});


test('card shows platform and Sapo tag', () => {
  const { text } = renderCard(data({ platform: 'tiktok', source: 'sapo', escalation: esc({ category: 'template:ship', reason: 'template' }) }));
  const first = text.split('\n')[0]!;
  expect(first).toContain('TikTok Shop');
  expect(first).toContain('qua Sapo');
  expect(first).toContain('Shop Hà');
  expect(text).toContain('Mẫu trả lời nhanh /ship');
});

test('urgent escalation card starts with 🚨', () => {
  expect(renderCard(data()).text.startsWith('🚨')).toBe(true); // returns = refund
  expect(renderCard(data({ escalation: esc({ category: 'template:loi', reason: 'template,complaints' }) })).text.startsWith('🚨')).toBe(true);
  expect(renderCard(data({ escalation: esc({ category: 'draft_only', reason: 'draft_only,sensitive_topic,urgent' }) })).text.startsWith('🚨')).toBe(true);
  expect(renderCard(data({ escalation: esc({ category: 'template:ship', reason: 'template' }) })).text.startsWith('🚨')).toBe(false);
});
