import { beforeEach, expect, test } from 'vitest';
import { InboxStore } from '../inbox/inbox-store';
import { openDb } from '../store/db';
import { ShopsRepo } from '../store/shops-repo';
import { ChatSyncStore } from './chat-sync-store';

let inbox: InboxStore;
let store: ChatSyncStore;
let shop: string;
const day = (n: number) => `2026-12-${String(n).padStart(2, '0')}T00:00:00.000Z`;
const chat = (n: number) => ({ lastMessageAt: day(n) });
const message = (n: number) => inbox.ingestMessage(shop, { platformMessageId: `m${n}`, platformConversationId: 'c', sender: 'buyer', kind: 'text', text: 'Nồi còn không', sentAt: day(n) });

beforeEach(() => {
  const db = openDb(':memory:');
  shop = new ShopsRepo(db).create({ platform: 'fake', displayName: 'A' }).id;
  inbox = new InboxStore(db);
  store = new ChatSyncStore(db);
});

test('a shop nobody read is missing; the first read reaches back to its oldest chat', () => {
  expect(store.reads()).toEqual([]);
  store.start(shop, new Date(day(20)))([chat(18), chat(9)]);
  expect(store.reads()).toEqual([{ shopId: shop, completeFrom: day(9), syncedAt: day(20) }]);
});

test('a later read keeps the older start when it reaches what was already stored, and not over a gap', () => {
  store.start(shop, new Date(day(10)))([chat(5)]);
  message(10);
  store.start(shop, new Date(day(15)))([chat(14), chat(9)]);
  expect(store.reads()[0]).toMatchObject({ completeFrom: day(5), syncedAt: day(15) });
  store.start(shop, new Date(day(25)))([chat(24), chat(20)]);
  expect(store.reads()[0]!.completeFrom).toBe(day(20));
});

test('what was stored is looked at before the read, not after it', () => {
  store.start(shop, new Date(day(10)))([chat(5)]);
  message(10);
  const done = store.start(shop, new Date(day(25)));
  message(24);
  done([chat(24), chat(20)]);
  expect(store.reads()[0]!.completeFrom).toBe(day(20));
});

test('a shop without chats is read all the same, and an empty list never forgets what is known', () => {
  store.start(shop, new Date(day(10)))([]);
  expect(store.reads()[0]!.completeFrom).toBe(day(10));
  store.start(shop, new Date(day(12)))([]);
  expect(store.reads()[0]).toMatchObject({ completeFrom: day(10), syncedAt: day(12) });
});
