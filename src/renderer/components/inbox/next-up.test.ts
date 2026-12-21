import { expect, test } from 'vitest';
import type { InboxItem } from '../../../core/inbox/inbox-store';
import { nextAfter, nextUp } from './next-up';

const NOW = new Date('2026-12-22T10:00:00.000Z').getTime();
const chat = (id: string, minutesAgo: number, over: Partial<InboxItem> = {}): InboxItem => ({
  id,
  shopId: 's1',
  platformConversationId: id,
  buyerId: id,
  buyerName: id,
  lastMessageAt: new Date(NOW - minutesAgo * 60_000).toISOString(),
  lastMessageFrom: 'buyer',
  lastText: 'Còn hàng không shop?',
  unreadCount: 1,
  needsReply: true,
  state: 'open',
  counterpart: 'buyer',
  ...over,
});
const ids = (items: InboxItem[]) => nextUp(items, NOW).map((i) => i.id);

test('drafts to approve come first, then the longest wait', () => {
  expect(ids([chat('5m', 5), chat('40m', 40), chat('draft', 1, { state: 'waiting_owner' })])).toEqual(['draft', '40m', '5m']);
});

test("months-old chats never outrank today's buyers", () => {
  expect(ids([chat('90d', 90 * 1440), chat('2d', 2 * 1440), chat('5m', 5)])).toEqual(['5m', '2d', '90d']);
});

test('next walks down the queue and wraps; alone in the queue, there is no next', () => {
  const queue = [chat('a', 30), chat('b', 20), chat('c', 10)];
  const walk = (open: string | null) => nextAfter(queue, open)?.id;
  expect([walk(null), walk('a'), walk('b'), walk('c'), walk('answered')]).toEqual(['a', 'b', 'c', 'a', 'a']);
  expect(nextAfter([chat('a', 1)], 'a')).toBeUndefined();
  expect(nextAfter([], null)).toBeUndefined();
});

test('answered chats and non-buyers are left out, and a chat in both lists counts once', () => {
  const draft = chat('draft', 3, { state: 'waiting_owner' });
  expect(ids([chat('done', 5, { needsReply: false }), chat('promo', 5, { counterpart: 'non_buyer' }), draft, draft])).toEqual(['draft']);
});
