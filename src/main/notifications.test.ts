import { beforeEach, describe, expect, test, vi } from 'vitest';
import type { Message } from '../connectors/types';
import { EventBus } from '../core/events';
import { InboxStore } from '../core/inbox/inbox-store';
import { openDb } from '../core/store/db';
import type { UnusualReason } from '../core/orders/unusual';
import { ShopsRepo } from '../core/store/shops-repo';
import { startNotifications } from './notifications';

let bus: EventBus;
let inbox: InboxStore;
let shopId: string;
let notify: ReturnType<typeof vi.fn<(title: string, body: string) => void>>;
let focused: boolean;

const msg = (over: Partial<Message> = {}): Message => ({
  platformMessageId: `m${Math.random()}`,
  platformConversationId: 'c1',
  sender: 'buyer',
  kind: 'text',
  text: 'Shop ơi còn size M không ạ?',
  sentAt: new Date().toISOString(),
  ...over,
});

beforeEach(() => {
  const db = openDb(':memory:');
  const repo = new ShopsRepo(db);
  shopId = repo.create({ platform: 'fake', displayName: 'Shop thử' }).id;
  inbox = new InboxStore(db);
  bus = new EventBus();
  notify = vi.fn();
  focused = false;
  startNotifications(bus, { inbox, repo, notify, isFocused: () => focused });
});

const arrive = (m: Message, live: boolean) => {
  const { conversationId } = inbox.ingestMessage(shopId, m);
  bus.emit({ type: 'inbox.updated', shopId, conversationId, live });
};

describe('startNotifications', () => {
  test('a live buyer message notifies once with shop, buyer and truncated text', () => {
    arrive(msg({ text: 'x'.repeat(100) }), true);
    expect(notify).toHaveBeenCalledOnce();
    expect(notify).toHaveBeenCalledWith('Shop thử: c1', `${'x'.repeat(79)}…`);
  });

  test('backfilled messages do not notify', () => {
    arrive(msg(), false);
    expect(notify).not.toHaveBeenCalled();
  });

  test('nothing while the app is focused', () => {
    focused = true;
    arrive(msg(), true);
    expect(notify).not.toHaveBeenCalled();
  });

  test('our own replies do not notify', () => {
    arrive(msg({ sender: 'seller_human', text: 'Dạ ạ' }), true);
    expect(notify).not.toHaveBeenCalled();
  });

  test('a logged-out shop notifies even when focused', () => {
    focused = true;
    bus.emit({ type: 'session.changed', shopId, state: 'logged_out' });
    expect(notify).toHaveBeenCalledWith('ShopDesk', 'Shop Shop thử cần đăng nhập lại');
  });
});

test('an unusual order says which shop, which order and why, even when focused', () => {
  focused = true;
  bus.emit({ type: 'order.unusual', shopId, orders: [{ platformOrderId: '2781', reason: 'late_to_ship', detail: 'Khách đặt đã 4 ngày mà shop chưa gửi hàng (báo từ 3 ngày)' }] });
  expect(notify.mock.calls).toEqual([['Shop thử: chưa gửi hàng', 'Đơn #2781: Khách đặt đã 4 ngày mà shop chưa gửi hàng (báo từ 3 ngày)']]);
});

test('several unusual orders are one notification, by reason with their number', () => {
  const some = (n: number, reason: UnusualReason) => Array.from({ length: n }, (_, i) => ({ platformOrderId: `${reason}${i}`, reason, detail: 'd' }));
  bus.emit({ type: 'order.unusual', shopId, orders: [...some(1, 'cancel_rate'), ...some(2, 'low_price'), ...some(12, 'late_to_ship')] });
  expect(notify.mock.calls).toEqual([['Shop thử: 15 đơn bất thường', '12 đơn chưa gửi hàng, 2 đơn bán giá quá thấp, đơn hủy tăng nhanh']]);
});

test('one order with two reasons is one notification with both', () => {
  bus.emit({ type: 'order.unusual', shopId, orders: [{ platformOrderId: '9', reason: 'low_price', detail: 'Rẻ quá' }, { platformOrderId: '9', reason: 'large_order', detail: 'Lớn quá' }] });
  expect(notify.mock.calls).toEqual([['Shop thử: giá quá thấp, đơn lớn bất thường', 'Đơn #9: Rẻ quá. Lớn quá']]);
});

test('a message in a non-buyer conversation raises no notification', () => {
  inbox.ingestConversation(shopId, { platformConversationId: 'c9', buyerId: 'shop_x', buyerName: 'HAHA Store', lastMessageAt: new Date().toISOString(), lastMessageFrom: 'buyer', unreadCount: 0, counterpart: 'non_buyer' });
  arrive(msg({ platformConversationId: 'c9', text: 'Giảm 50%!' }), true);
  expect(notify).not.toHaveBeenCalled();
});
