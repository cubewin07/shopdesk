import { expect, test } from 'vitest';
import { activityKind, shortDetails } from './activity-kind';

test('actions fall into the kinds the owner filters by', () => {
  expect(activityKind('outbox.sent')).toBe('sent');
  expect(activityKind('escalation.sent_edited')).toBe('sent');
  expect(activityKind('escalation.opened')).toBe('escalated');
  expect(activityKind('escalate')).toBe('escalated');
  expect(activityKind('outbox.blocked')).toBe('problem');
  expect(activityKind('shop.ready_failed')).toBe('problem');
  expect(activityKind('shop.add')).toBe('settings');
  expect(activityKind('telegram.paired')).toBe('settings');
  expect(activityKind('something.new')).toBe('other');
});

test('details drop internal ids and stay short', () => {
  expect(shortDetails({ conversationIds: ['2c8c20a8-b22c-4c51-aa84-186206166e16'], platform: 'fake' })).toBe('');
  expect(shortDetails({ outboxId: 'o1', text: 'x'.repeat(200) })).toHaveLength(80);
  expect(shortDetails(null)).toBe('');
});

test('settings changes read as the labels the owner picked, never as codes', () => {
  expect(shortDetails({ stage: 'approve_all' })).toBe('Duyệt hết');
  expect(shortDetails({ holder: 'autopilot' })).toBe('Tự động');
  expect(shortDetails({ value: '10' })).toBe('10 phút');
  expect(shortDetails({ deleteData: false })).toBe('');
  expect(shortDetails({ note: null })).toBe('');
  expect(shortDetails({ platform: 'fake', name: 'Shop thử' }, 'Shop thử')).toBe('');
  expect(shortDetails({ brandNew: 3 })).toBe('brandNew: 3');
});

test('escalation details read in plain Vietnamese', () => {
  expect(shortDetails({ category: 'returns', reason: 'draft_only,sensitive_topic', holding: 'scheduled' })).toBe(
    'Đổi trả/Hoàn tiền · Shop đang ở chế độ Duyệt hết, Khách nhắc chủ đề nhạy cảm',
  );
});

test('guard reasons read in plain Vietnamese', () => {
  expect(shortDetails({ origin: 'human_app', reasons: ['phone', 'reply_window'] })).toBe('Có số điện thoại, Đã quá thời hạn trả lời tin này');
});

test('a failed send names its cause in plain Vietnamese', () => {
  expect(shortDetails({ outboxId: '11346e72-4852-4ef4-b78d-9022333e254c', cause: 'conversation_locked' })).toBe('sàn đã khóa cuộc trò chuyện này');
  expect(shortDetails({ cause: 'weird_code' })).toBe('sàn không nhận tin');
});

test('a shadow-week dry run reads as recorded, not sent', () => {
  expect(shortDetails({ cause: 'dry_run' })).toBe('chạy thử, chưa gửi cho khách');
});

test('an unconfirmed send tells the owner to look on the platform before resending', () => {
  expect(shortDetails({ cause: 'unconfirmed' })).toBe('chưa chắc đã gửi — xem trên sàn trước khi gửi lại');
});

test("a dropped reply of Claude's says why, not that the platform refused it", () => {
  expect(shortDetails({ outboxId: 'x', why: 'person_replied' })).toBe('đã trả lời trên sàn');
});

test('a payout matched by hand reads as what was matched to what', () => {
  expect(shortDetails({ payoutRef: 'P1', payoutAmount: 440_000, bankAmount: 435_000, bankText: 'SHOPEE CK', platform: 'shopee' })).toBe('Lần trả P1 · 440.000 ₫ · ngân hàng ghi 435.000 ₫ · SHOPEE CK');
  expect(shortDetails({ tolerance: 5_000, overdueDays: 21 })).toBe('bỏ qua chênh lệch đến 5.000 ₫ · quá hạn sau 21 ngày');
  expect(activityKind('settings.reconcile')).toBe('settings');
  expect(['reconcile.matched', 'reconcile.unmatched'].map(activityKind)).toEqual(['money', 'money']);
});

test('an import says what came in from which file', () => {
  expect(activityKind('import.done')).toBe('money');
  expect(shortDetails({ import: { kind: 'orders', file: 'don-12.xlsx', added: 1200, known: 30, skipped: 2 }, platform: 'shopee' })).toBe('Đơn hàng: 1.200 mới, 30 đã có, 2 bỏ qua · don-12.xlsx');
});

test('an exported file says what it holds, how many rows and what it is called', () => {
  expect(shortDetails({ export: { what: 'orders', format: 'xlsx', covers: 'Mọi ngày, Shopee', file: 'don-hang-2026-12-29.xlsx', rows: 1250 } })).toBe('Đơn hàng · Mọi ngày, Shopee · 1.250 dòng · don-hang-2026-12-29.xlsx');
  expect(shortDetails({ export: { what: 'report', format: 'pdf', covers: 'Tháng này, 01/12/2026 đến 29/12/2026, Tất cả sàn và shop', file: 'bao-cao.pdf', rows: null } })).toBe('Báo cáo bán hàng · Tháng này, 01/12/2026 đến 29/12/2026, Tất cả sàn và shop · bao-cao.pdf');
});
