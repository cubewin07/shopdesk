import { beforeEach, expect, test } from 'vitest';
import { InboxStore } from '../inbox/inbox-store';
import { openDb } from '../store/db';
import { ShopsRepo } from '../store/shops-repo';
import { ChatSyncStore } from './chat-sync-store';
import { Questions } from './questions';

let inbox: InboxStore;
let chats: ChatSyncStore;
let questions: Questions;
let shop: string;
let n = 0;
const T = Date.parse('2026-12-22T02:00:00.000Z');
const scope = (from = T, to = T + 3_600_000) => ({ from, to, shopIds: [shop], everything: true });
const ask = (chat: string, text: string, sender: 'buyer' | 'seller_human' = 'buyer') =>
  inbox.ingestMessage(shop, { platformMessageId: `m${++n}`, platformConversationId: chat, sender, kind: 'text', text, sentAt: new Date(T + n * 1000).toISOString() }).conversationId;

beforeEach(() => {
  n = 0;
  const db = openDb(':memory:');
  shop = new ShopsRepo(db).create({ platform: 'fake', displayName: 'A' }).id;
  inbox = new InboxStore(db);
  chats = new ChatSyncStore(db);
  questions = new Questions(db, chats);
});

test('counts chats, not messages, and only what buyers wrote', () => {
  chats.start(shop)([]);
  const a = ask('c1', 'Nồi dùng bếp từ được không');
  ask('c1', 'bep tu loai nao cung duoc ha shop');
  ask('c1', 'Dạ bếp từ, bếp gas đều được, phí ship 0đ ạ', 'seller_human');
  const b = ask('c2', 'Chảo có dùng bếp từ không, phí ship bao nhiêu');
  ask('c3', 'Shop ơi');
  expect(questions.counts(scope())).toEqual({ chats: 3, topics: [{ topic: 'induction', chats: 2 }, { topic: 'shipping_fee', chats: 1 }] });
  expect(questions.about('induction', scope(), 10)).toMatchObject([{ conversationId: b }, { conversationId: a, text: 'bep tu loai nao cung duoc ha shop', shopId: shop }]);
  expect(questions.about('induction', scope(), 1)).toHaveLength(1);
  expect(questions.counts(scope(T + 3_600_000, T + 7_200_000))).toEqual({ chats: 0, topics: [] });
});

test('chats that are not with a buyer are left out', () => {
  chats.start(shop)([]);
  ask('ads', 'Gói giảm giá phí ship cho shop');
  inbox.ingestConversation(shop, { platformConversationId: 'ads', buyerId: 'x', buyerName: 'Quảng cáo', lastMessageAt: '', lastMessageFrom: 'buyer', unreadCount: 0, counterpart: 'non_buyer' });
  expect(questions.counts(scope())).toEqual({ chats: 0, topics: [] });
});

test('chats nobody reads are not known', () => {
  expect(questions.counts(scope())).toBeNull();
});
