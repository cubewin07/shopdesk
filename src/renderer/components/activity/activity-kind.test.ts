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
  expect(shortDetails({ conversationIds: ['2c8c20a8-b22c-4c51-aa84-186206166e16'], platform: 'fake' })).toBe('platform: fake');
  expect(shortDetails({ outboxId: 'o1', text: 'x'.repeat(200) })).toHaveLength(80);
  expect(shortDetails(null)).toBe('');
});

test('escalation details read in plain Vietnamese', () => {
  expect(shortDetails({ category: 'returns', reason: 'draft_only,sensitive_topic', holding: 'scheduled' })).toBe(
    'Đổi trả/Hoàn tiền · Shop đang ở chế độ chỉ soạn nháp, Khách nhắc chủ đề nhạy cảm',
  );
});

test('guard reasons read in plain Vietnamese', () => {
  expect(shortDetails({ origin: 'human_app', reasons: ['phone', 'reply_window'] })).toBe('Có số điện thoại, Đã quá thời hạn trả lời tin này');
});
