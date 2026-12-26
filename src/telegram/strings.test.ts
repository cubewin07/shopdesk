import { expect, test } from 'vitest';
import { tg } from './strings.vi';
import { telegramFixture } from './test-helpers';

/** Telegram rejects HTML messages with unknown tags; only <b> is used on purpose. */
const badTags = (s: string) => (s.match(/<\/?[^>]*>/g) ?? []).filter((t) => t !== '<b>' && t !== '</b>');

function allStrings(v: unknown): string[] {
  if (typeof v === 'string') return [v];
  if (typeof v === 'function') return [String((v as (...a: string[]) => unknown)('x', 'y', 'z'))];
  if (v && typeof v === 'object') return Object.values(v).flatMap(allStrings);
  return [];
}

test('every bot string is valid Telegram HTML', () => {
  for (const s of allStrings(tg)) expect(badTags(s), s).toEqual([]);
});

test('/start without a code from a stranger explains pairing in valid HTML', async () => {
  const t = telegramFixture();
  await t.pm('/start', '99');
  const reply = t.port.textsTo('99')[0]!;
  expect(reply).toContain('Tạo mã ghép nối');
  expect(badTags(reply)).toEqual([]);
});

test('the shadow digest says plainly that nothing was sent and what would have happened', () => {
  const text = tg.shadowDigest({ buyerMessages: 12, conversations: 5, unmatched: 1, wouldAutoSend: 4, ownerApproved: 2, escalated: 3, templates: 6 }, { runs: 9, usd: 0.4213 });
  expect(text).toContain('Chạy thử');
  expect(text).toContain('chưa gửi tin nào cho khách');
  expect(text).toContain('12 tin của khách trong 5 cuộc trò chuyện');
  expect(text).toContain('4 tin Claude sẽ tự gửi');
  expect(text).toContain('2 tin bạn đã duyệt');
  expect(text).toContain('3 tin chuyển bạn duyệt');
  expect(text).toContain('6 câu trả lời mẫu');
  expect(text).toContain('1 tin ShopManager không tìm thấy');
  expect(text).toContain('9 lượt Claude, khoảng $0.42');
});

test('a quiet shadow day says so, without a Claude line when Claude did not run', () => {
  const text = tg.shadowDigest({ buyerMessages: 0, conversations: 0, unmatched: 0, wouldAutoSend: 0, ownerApproved: 0, escalated: 0, templates: 0 }, null);
  expect(text).toContain('Hôm nay chưa có khách nhắn');
  expect(text).not.toContain('lượt Claude');
});

test('the approve-all digest shows how drafts were handled and the share sent unchanged', () => {
  const text = tg.approvalDigest({ drafts: 10, sentAsIs: 6, edited: 2, ignored: 1, expired: 0, waiting: 1, sent: 9, holdingSent: 2, failed: 1 }, { runs: 12, usd: 0.3 });
  expect(text).toContain('Duyệt hết');
  expect(text).toContain('10 nháp mới');
  expect(text).toContain('6/9 nháp gửi nguyên văn');
  expect(text).toContain('2 nháp bạn sửa rồi gửi');
  expect(text).toContain('1 nháp bỏ qua');
  expect(text).toContain('1 nháp đang chờ bạn');
  expect(text).toContain('9 tin đã gửi cho khách');
  expect(text).toContain('2 tin giữ khách');
  expect(text).toContain('1 tin gửi lỗi');
  expect(text).toContain('12 lượt Claude');
  expect(text).not.toContain('hết hạn');
});

test('a day with no drafts says so', () => {
  const text = tg.approvalDigest({ drafts: 0, sentAsIs: 0, edited: 0, ignored: 0, expired: 0, waiting: 0, sent: 0, holdingSent: 0, failed: 0 }, null);
  expect(text).toContain('Hôm nay không có nháp nào');
});
