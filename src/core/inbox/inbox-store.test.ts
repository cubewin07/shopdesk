import { beforeEach, describe, expect, test } from 'vitest';
import type { Message } from '../../connectors/types';
import { openDb, type Database } from '../store/db';
import { ShopsRepo } from '../store/shops-repo';
import { InboxStore } from './inbox-store';

let db: Database;
let inbox: InboxStore;
let shopId: string;
let n = 0;

const msg = (over: Partial<Message> = {}): Message => ({
  platformMessageId: `m${++n}`,
  platformConversationId: 'c1',
  sender: 'buyer',
  kind: 'text',
  text: 'alo shop',
  sentAt: new Date(Date.UTC(2026, 11, 5, 10, 0, n)).toISOString(),
  ...over,
});

beforeEach(() => {
  db = openDb(':memory:');
  shopId = new ShopsRepo(db).create({ platform: 'fake', displayName: 'S' }).id;
  inbox = new InboxStore(db);
  n = 0;
});

describe('InboxStore.ingestMessage', () => {
  test('ingesting the same message twice stores one row', () => {
    const m = msg();
    expect(inbox.ingestMessage(shopId, m).inserted).toBe(true);
    expect(inbox.ingestMessage(shopId, m).inserted).toBe(false);
    const [item] = inbox.list({ view: 'all' });
    expect(inbox.messages(item!.id)).toHaveLength(1);
  });

  test('a buyer message needs a reply and is unread; a later human reply clears needsReply', () => {
    const { conversationId } = inbox.ingestMessage(shopId, msg());
    expect(inbox.get(conversationId)).toMatchObject({ needsReply: true, unreadCount: 1, lastText: 'alo shop' });
    inbox.ingestMessage(shopId, msg({ sender: 'seller_human', text: 'Dạ ạ' }));
    expect(inbox.get(conversationId)).toMatchObject({ needsReply: false, lastMessageFrom: 'seller_human' });
  });

  test('a platform bot message after the buyer does not count as a reply', () => {
    const { conversationId } = inbox.ingestMessage(shopId, msg());
    inbox.ingestMessage(shopId, msg({ sender: 'platform_bot', text: 'Tin tự động' }));
    expect(inbox.get(conversationId)!.needsReply).toBe(true);
  });

  test('an older message arriving late does not overwrite the latest', () => {
    const late = msg({ sentAt: '2026-12-01T00:00:00.000Z', text: 'cũ' });
    const { conversationId } = inbox.ingestMessage(shopId, msg({ text: 'mới' }));
    inbox.ingestMessage(shopId, late);
    expect(inbox.get(conversationId)).toMatchObject({ lastText: 'mới' });
  });

  test('ingestConversation keeps the buyer name', () => {
    const id = inbox.ingestConversation(shopId, {
      platformConversationId: 'c1',
      buyerId: 'b1',
      buyerName: 'Khách Hà',
      lastMessageAt: '2026-12-05T10:00:00.000Z',
      lastMessageFrom: 'buyer',
      unreadCount: 0,
    });
    inbox.ingestMessage(shopId, msg());
    expect(inbox.get(id)!.buyerName).toBe('Khách Hà');
    expect(inbox.get(id)!.buyerId).toBe('b1');
  });
});

describe('InboxStore queries', () => {
  test('a reply made anywhere means the buyer was read; what they write next is unread again', () => {
    const { conversationId } = inbox.ingestMessage(shopId, msg());
    inbox.ingestMessage(shopId, msg());
    expect(inbox.get(conversationId)!.unreadCount).toBe(2);
    inbox.ingestMessage(shopId, msg({ sender: 'platform_bot' }));
    expect(inbox.get(conversationId)!.unreadCount).toBe(2);
    inbox.ingestMessage(shopId, msg({ sender: 'seller_human' }));
    expect(inbox.get(conversationId)!.unreadCount).toBe(0);
    inbox.ingestMessage(shopId, msg());
    expect(inbox.get(conversationId)!.unreadCount).toBe(1);
  });

  test('older messages read later, below a reply, are not unread', () => {
    const early = msg();
    const { conversationId } = inbox.ingestMessage(shopId, msg({ sender: 'seller_human' }));
    inbox.ingestMessage(shopId, early);
    expect(inbox.get(conversationId)!.unreadCount).toBe(0);
  });

  test('chats the shop can no longer reach wait for nobody, but stay readable', () => {
    const gone = inbox.ingestMessage(shopId, msg({ platformConversationId: 'old-uuid' })).conversationId;
    const draft = inbox.ingestMessage(shopId, msg({ platformConversationId: 'old-draft' })).conversationId;
    inbox.setState(draft, 'waiting_owner');
    const live = inbox.ingestMessage(shopId, msg({ platformConversationId: '123' })).conversationId;
    expect(inbox.retireUnreachable(shopId, (id) => /^\d+$/.test(id))).toBe(1);
    expect(inbox.get(gone)).toMatchObject({ state: 'handled', needsReply: false, unreadCount: 0 });
    expect(inbox.get(draft)!.state).toBe('waiting_owner');
    expect(inbox.get(live)).toMatchObject({ needsReply: true, unreadCount: 1 });
    expect(inbox.retireUnreachable(shopId, (id) => /^\d+$/.test(id))).toBe(0);
  });

  test('markRead says whether anything was unread; markUnread puts a chat back, keeping a higher count', () => {
    const { conversationId } = inbox.ingestMessage(shopId, msg());
    inbox.ingestMessage(shopId, msg());
    inbox.markUnread(conversationId);
    expect(inbox.get(conversationId)!.unreadCount).toBe(2);
    expect(inbox.markRead(conversationId)).toBe(true);
    expect(inbox.markRead(conversationId)).toBe(false);
    inbox.markUnread(conversationId);
    expect(inbox.get(conversationId)!.unreadCount).toBe(1);
  });

  test('markRead zeroes unread', () => {
    const { conversationId } = inbox.ingestMessage(shopId, msg());
    inbox.markRead(conversationId);
    expect(inbox.get(conversationId)!.unreadCount).toBe(0);
  });

  test('list filters by view and shop, newest first, and hides soft-deleted shops', () => {
    const repo = new ShopsRepo(db);
    const other = repo.create({ platform: 'fake', displayName: 'T' }).id;
    const a = inbox.ingestMessage(shopId, msg({ platformConversationId: 'a' })).conversationId;
    const b = inbox.ingestMessage(other, msg({ platformConversationId: 'b' })).conversationId;
    const c = inbox.ingestMessage(shopId, msg({ platformConversationId: 'c' })).conversationId;
    inbox.ingestMessage(shopId, msg({ platformConversationId: 'c', sender: 'seller_human' }));
    inbox.markRead(a);
    expect(inbox.list({ view: 'all' }).map((i) => i.id)).toEqual([c, b, a]);
    expect(inbox.list({ view: 'needs_reply' }).map((i) => i.id)).toEqual([b, a]);
    expect(inbox.list({ view: 'unread' }).map((i) => i.id)).toEqual([b]);
    expect(inbox.list({ view: 'all', shopId: other }).map((i) => i.id)).toEqual([b]);
    repo.remove(other);
    expect(inbox.list({ view: 'all' }).map((i) => i.id)).toEqual([c, a]);
  });

  test('counts returns totals matching list rules, ignores deleted shops, and exceeds the 200 list cap', () => {
    expect(inbox.counts()).toEqual({ all: 0, unread: 0, needs_reply: 0, waiting_owner: 0 });

    const repo = new ShopsRepo(db);
    const other = repo.create({ platform: 'fake', displayName: 'T' }).id;
    const a = inbox.ingestMessage(shopId, msg({ platformConversationId: 'a' })).conversationId;
    const b = inbox.ingestMessage(other, msg({ platformConversationId: 'b' })).conversationId;
    inbox.ingestMessage(shopId, msg({ platformConversationId: 'c' }));
    inbox.ingestMessage(shopId, msg({ platformConversationId: 'c', sender: 'seller_human' }));
    inbox.setState(b, 'waiting_owner');
    inbox.markRead(a);

    expect(inbox.counts()).toEqual({ all: 3, unread: 1, needs_reply: 1, waiting_owner: 1 });
    expect(inbox.counts(shopId)).toEqual({ all: 2, unread: 0, needs_reply: 1, waiting_owner: 0 });
    expect(inbox.counts(other)).toEqual({ all: 1, unread: 1, needs_reply: 0, waiting_owner: 1 });

    expect(inbox.countsByShop()).toEqual({ [shopId]: inbox.counts(shopId), [other]: inbox.counts(other) });

    repo.remove(other);
    expect(Object.keys(inbox.countsByShop())).toEqual([shopId]);
    expect(inbox.counts()).toEqual({ all: 2, unread: 0, needs_reply: 1, waiting_owner: 0 });

    db.transaction(() => {
      for (let i = 0; i < 205; i++) {
        inbox.ingestMessage(shopId, msg({ platformConversationId: `bulk-${i}` }));
      }
    })();
    expect(inbox.list({ view: 'all' })).toHaveLength(200);
    expect(inbox.counts().all).toBe(207);
  });

  test('stats counts seller messages since the last buyer message', () => {
    const { conversationId } = inbox.ingestMessage(shopId, msg());
    const b2 = msg();
    inbox.ingestMessage(shopId, b2);
    const s1 = msg({ sender: 'seller_human' });
    inbox.ingestMessage(shopId, s1);
    inbox.ingestMessage(shopId, msg({ sender: 'seller_ai' }));
    inbox.ingestMessage(shopId, msg({ sender: 'platform_bot' }));
    const last = msg({ sender: 'seller_human' });
    inbox.ingestMessage(shopId, last);
    expect(inbox.stats(conversationId)).toEqual({
      lastBuyerMessageAt: b2.sentAt,
      sellerMessagesSinceBuyer: 3,
      latestBuyerMessageId: b2.platformMessageId,
      latestMessageId: last.platformMessageId,
    });
  });

  test('setSender relabels a message sent by the app', () => {
    const { conversationId } = inbox.ingestMessage(shopId, msg({ sender: 'seller_human', platformMessageId: 'x1' }));
    inbox.setSender(shopId, 'x1', 'seller_ai');
    expect(inbox.messages(conversationId)[0]).toMatchObject({ sender: 'seller_ai', origin: 'sent_by_app' });
  });
});

describe('InboxStore conversation state', () => {
  test('handled clears needsReply; a new buyer message reopens it', () => {
    const { conversationId } = inbox.ingestMessage(shopId, msg());
    inbox.setState(conversationId, 'handled', 'khách chỉ cảm ơn');
    expect(inbox.get(conversationId)).toMatchObject({ state: 'handled', needsReply: false });
    inbox.ingestMessage(shopId, msg({ text: 'shop ơi còn hàng không' }));
    expect(inbox.get(conversationId)).toMatchObject({ state: 'open', needsReply: true });
  });

  test('a seller message does not reopen a handled conversation', () => {
    const { conversationId } = inbox.ingestMessage(shopId, msg());
    inbox.setState(conversationId, 'handled');
    inbox.ingestMessage(shopId, msg({ sender: 'seller_human', text: 'Dạ ạ' }));
    expect(inbox.get(conversationId)?.state).toBe('handled');
  });

  test('waiting_owner stays waiting_owner after a new buyer message, without needing a reply', () => {
    const { conversationId } = inbox.ingestMessage(shopId, msg());
    inbox.setState(conversationId, 'waiting_owner');
    inbox.ingestMessage(shopId, msg({ text: 'shop ơi' }));
    expect(inbox.get(conversationId)).toMatchObject({ state: 'waiting_owner', needsReply: false });
  });

  test('back to open recomputes needsReply from the last message', () => {
    const { conversationId } = inbox.ingestMessage(shopId, msg());
    inbox.setState(conversationId, 'waiting_owner');
    inbox.setState(conversationId, 'open');
    expect(inbox.get(conversationId)?.needsReply).toBe(true);
  });

  test('the waiting_owner view lists only those conversations', () => {
    const a = inbox.ingestMessage(shopId, msg()).conversationId;
    inbox.ingestMessage(shopId, msg({ platformConversationId: 'c2' }));
    inbox.setState(a, 'waiting_owner');
    expect(inbox.list({ view: 'waiting_owner' }).map((i) => i.id)).toEqual([a]);
  });

  test('buyerMessagesSinceShopReply returns buyer messages after the last seller message', () => {
    const { conversationId } = inbox.ingestMessage(shopId, msg({ text: 'cũ' }));
    inbox.ingestMessage(shopId, msg({ sender: 'seller_ai', text: 'Dạ ạ' }));
    inbox.ingestMessage(shopId, msg({ text: 'size M' }));
    inbox.ingestMessage(shopId, msg({ sender: 'platform_bot', text: 'auto' }));
    inbox.ingestMessage(shopId, msg({ text: 'màu đen' }));
    expect(inbox.buyerMessagesSinceShopReply(conversationId).map((m) => m.text)).toEqual(['size M', 'màu đen']);
  });

  test('buyerMessagesSinceShopReply returns all buyer messages when the shop never replied', () => {
    const { conversationId } = inbox.ingestMessage(shopId, msg({ text: 'a' }));
    inbox.ingestMessage(shopId, msg({ text: 'b' }));
    expect(inbox.buyerMessagesSinceShopReply(conversationId)).toHaveLength(2);
  });
});

describe('non-buyer conversations', () => {
  const promo = { platformConversationId: 'c9', buyerId: 'shop_x', buyerName: 'HAHA Official Store', lastMessageAt: '2026-12-05T10:00:00.000Z', lastMessageFrom: 'buyer' as const, unreadCount: 1, counterpart: 'non_buyer' as const };

  test('are handled and never need a reply, even when they write again', () => {
    const id = inbox.ingestConversation(shopId, promo);
    inbox.ingestMessage(shopId, msg({ platformConversationId: 'c9', text: 'Giảm 50% hôm nay!' }));
    inbox.ingestMessage(shopId, msg({ platformConversationId: 'c9', text: 'Còn 2 giờ nữa!' }));
    expect(inbox.get(id)).toMatchObject({ counterpart: 'non_buyer', state: 'handled', needsReply: false, unreadCount: 0 });
    expect(inbox.list({ view: 'needs_reply' })).toEqual([]);
    expect(inbox.list({ view: 'unread' })).toEqual([]);
    expect(inbox.list({ view: 'all' }).map((c) => c.id)).toContain(id);
  });

  test('a conversation learned to be non-buyer after its first message stops needing a reply', () => {
    const { conversationId } = inbox.ingestMessage(shopId, msg({ platformConversationId: 'c9' }));
    expect(inbox.get(conversationId)?.needsReply).toBe(true);
    inbox.ingestConversation(shopId, promo);
    expect(inbox.get(conversationId)).toMatchObject({ counterpart: 'non_buyer', needsReply: false, state: 'handled' });
  });

  test('the last message kind is listed, so a photo can be previewed', () => {
    const { conversationId } = inbox.ingestMessage(shopId, msg({ kind: 'image', text: null }));
    expect(inbox.get(conversationId)).toMatchObject({ lastText: null, lastKind: 'image' });
  });

  test('conversations are buyers unless the connector says otherwise', () => {
    const { conversationId } = inbox.ingestMessage(shopId, msg());
    expect(inbox.get(conversationId)?.counterpart).toBe('buyer');
  });
});
