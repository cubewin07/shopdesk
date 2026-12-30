import { beforeEach, describe, expect, test } from 'vitest';
import type { Message } from '../../connectors/types';
import { openDb, type Database } from '../store/db';
import { ShopsRepo } from '../store/shops-repo';
import { InboxStore } from './inbox-store';

const HELLO = '🌻 Shop kính chào Quý khách 🌻';
let db: Database;
let inbox: InboxStore;
let shopId: string;
let n: number;

beforeEach(() => {
  db = openDb(':memory:');
  shopId = new ShopsRepo(db).create({ platform: 'fake', displayName: 'S' }).id;
  inbox = new InboxStore(db);
  n = 0;
});

/** `at` in seconds. Returns the chat's id. */
const say = (chat: string, sender: Message['sender'], text: string | null, at: number, over: Partial<Message> = {}, shop = shopId) =>
  inbox.ingestMessage(shop, { platformMessageId: `m${++n}`, platformConversationId: chat, sender, kind: 'text', text, sentAt: new Date(Date.UTC(2026, 11, 5, 10, 0, at)).toISOString(), ...over }).conversationId;
/** Another buyer was greeted the same way before. */
const greetedBefore = () => {
  say('old', 'buyer', 'alo', 0);
  say('old', 'seller_human', HELLO, 1);
};
const lastSender = (id: string) => inbox.messages(id).at(-1)?.sender;

describe("the shop's automatic messages, which platforms label as a person's", () => {
  test("a greeting is the platform's, and the buyer still waits", () => {
    greetedBefore();
    say('c', 'buyer', 'em muốn hoàn tiền', 100);
    const id = say('c', 'seller_human', HELLO, 101);
    expect(lastSender(id)).toBe('platform_bot');
    expect(inbox.get(id)).toMatchObject({ needsReply: true, unreadCount: 1 });
    say('c', 'buyer', 'alo shop', 110);
    expect(inbox.buyerMessagesSinceShopReply(id).map((m) => m.text)).toEqual(['em muốn hoàn tiền', 'alo shop']);
  });

  test('the third buyer too, now that the stored ones are labelled', () => {
    greetedBefore();
    for (const [chat, at] of [['c', 100], ['d', 200]] as const) {
      say(chat, 'buyer', 'alo', at);
      expect(lastSender(say(chat, 'seller_human', HELLO, at + 1))).toBe('platform_bot');
    }
  });

  test('a card of an unknown kind, sent at once', () => {
    say('c', 'buyer', 'alo', 100);
    expect(lastSender(say('c', 'seller_human', null, 101, { kind: 'other' }))).toBe('platform_bot');
  });

  test.each([
    ['a text no other buyer got', 'dạ còn ạ', 101, {}],
    ['the same text, but slower', HELLO, 104, {}],
    ['a photo, whose kind is known', null, 101, { kind: 'image' as const }],
    ['a card sent later', null, 160, { kind: 'other' as const }],
  ])("stays a person's: %s", (_name, text, at, over) => {
    greetedBefore();
    say('c', 'buyer', 'alo', 100);
    const id = say('c', 'seller_human', text, at, over);
    expect(lastSender(id)).toBe('seller_human');
    expect(inbox.get(id)?.needsReply).toBe(false);
  });

  test("stays a person's: the text went out fast before, but in this same chat or in another shop", () => {
    const other = new ShopsRepo(db).create({ platform: 'fake', displayName: 'T' }).id;
    say('x', 'buyer', 'alo', 0, {}, other);
    say('x', 'seller_human', HELLO, 1, {}, other);
    say('c', 'buyer', 'alo', 10);
    say('c', 'seller_human', HELLO, 11);
    say('c', 'buyer', 'alo', 100);
    expect(lastSender(say('c', 'seller_human', HELLO, 101))).toBe('seller_human');
  });

  test("a reply ShopDesk is sending there is ours, even when the buyer wrote just before it", () => {
    greetedBefore();
    const id = say('c', 'buyer', 'alo', 100);
    db.prepare("INSERT INTO outbox (id, conversation_id, text, origin, status, created_at) VALUES ('o', ?, ?, 'ai_auto', 'sending', 't')").run(id, HELLO);
    say('c', 'seller_human', HELLO, 101);
    expect(lastSender(id)).toBe('seller_human');
  });
});
