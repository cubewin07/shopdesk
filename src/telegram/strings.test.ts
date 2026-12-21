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
