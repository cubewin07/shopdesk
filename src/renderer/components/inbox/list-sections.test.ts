import { expect, test } from 'vitest';
import type { InboxItem } from '../../../core/inbox/inbox-store';
import { listSections } from './list-sections';

const NOW = Date.parse('2026-12-29T10:00:00.000Z');
const chat = (id: string, minutesAgo: number, over: Partial<InboxItem> = {}) =>
  ({ id, lastMessageAt: new Date(NOW - minutesAgo * 60_000).toISOString(), needsReply: false, state: 'open', counterpart: 'buyer', ...over }) as InboxItem;
const ids = (items: InboxItem[]) => {
  const s = listSections(items, NOW);
  return [s.waiting, s.answered, s.others].map((l) => l.map((i) => i.id));
};

test('waiting buyers, answered ones newest first, then chats that are not from buyers', () => {
  expect(ids([chat('old', 90), chat('ad', 1, { counterpart: 'non_buyer' }), chat('w', 5, { needsReply: true }), chat('new', 2)])).toEqual([['w'], ['new', 'old'], ['ad']]);
});

test('a chat given twice is listed once, as its first copy says', () => {
  expect(ids([chat('a', 1), chat('a', 5, { needsReply: true })])).toEqual([[], ['a'], []]);
});

test('a chat without any message comes last', () => {
  expect(ids([chat('empty', 0, { lastMessageAt: null }), chat('a', 500)])).toEqual([[], ['a', 'empty'], []]);
});
