import globalHandbook from '../../../config/handbooks/global.vi.md?raw';
import type { Message, Order } from '../../connectors/types';
import { AnswersStore } from '../answers/answers-store';
import { AuditLog } from '../audit';
import { EscalationsStore } from '../escalations/escalations-store';
import { EventBus, type AppEvent } from '../events';
import { HandbookStore } from '../handbooks/handbook-store';
import { InboxStore } from '../inbox/inbox-store';
import { OrdersStore } from '../orders/orders-store';
import { ProductsStore } from '../orders/products-store';
import { Outbox, type EnqueueInput } from '../outbox/outbox';
import { Settings } from '../settings';
import { openDb } from '../store/db';
import { ShopsRepo } from '../store/shops-repo';
import { ChatHolds } from './chat-holds';
import { ReplyService } from './reply-service';

/** Test fixture: one fake shop in `auto` mode with real stores and the real outbox behind ReplyService. */
export function replyFixture(opts: { now?: () => Date } = {}) {
  const db = openDb(':memory:');
  const repo = new ShopsRepo(db);
  const shop = repo.update(repo.create({ platform: 'fake', displayName: 'Shop Hà' }).id, { mode: 'auto' });
  const bus = new EventBus();
  const events: AppEvent[] = [];
  bus.onAny((e) => events.push(e));
  const audit = new AuditLog(db);
  const inbox = new InboxStore(db);
  const outbox = new Outbox({ db, inbox, bus, audit, platformOf: (id) => repo.get(id)?.platform ?? null });
  const escalations = new EscalationsStore(db, inbox, opts.now);
  const handbooks = new HandbookStore(db);
  handbooks.ensureDefaults(globalHandbook);
  const settings = new Settings(db, bus);
  const orders = new OrdersStore(db);
  const products = new ProductsStore(db);
  const sent: EnqueueInput[] = [];
  const answers = new AnswersStore(db, opts.now);
  const holds = new ChatHolds({ bus, inbox, outbox });
  const replies = new ReplyService({
    inbox,
    escalations,
    handbooks,
    settings,
    orders,
    answers,
    audit,
    bus,
    shopOf: (id) => repo.get(id),
    send: (req) => {
      sent.push(req);
      return outbox.enqueue(req);
    },
    outbox,
    holds,
    now: opts.now,
  });

  let n = 0;
  const start = Date.now() - 600_000;
  const message = (over: Partial<Message> = {}): Message => ({
    platformMessageId: `m${++n}`,
    platformConversationId: 'c1',
    sender: 'buyer',
    kind: 'text',
    text: 'Shop ơi',
    sentAt: new Date(start + n * 1000).toISOString(),
    ...over,
  });
  /** Ingest a buyer message; returns its conversation and message ids. */
  const buyer = (text: string, platformConversationId = 'c1', counterpart: 'buyer' | 'non_buyer' = 'buyer') => {
    inbox.ingestConversation(shop.id, { platformConversationId, buyerId: `buyer_${platformConversationId}`, buyerName: 'Khách Hà', lastMessageAt: new Date().toISOString(), lastMessageFrom: 'buyer', unreadCount: 0, counterpart });
    const m = message({ text, platformConversationId });
    return { conversationId: inbox.ingestMessage(shop.id, m).conversationId, messageId: m.platformMessageId };
  };
  const order = (platformConversationId: string, over: Partial<Order> = {}): Order => {
    const o: Order = {
      platformOrderId: `o${++n}`,
      buyerId: `buyer_${platformConversationId}`,
      status: 'shipping',
      platformStatus: 'shipping',
      total: 129000,
      currency: 'VND',
      items: [{ name: 'ÁO THUN', quantity: 1, price: 129000 }],
      createdAt: new Date(start).toISOString(),
      updatedAt: new Date(start + n).toISOString(),
      ...over,
    };
    orders.upsert(shop.id, o);
    return o;
  };
  /** Stand-in for OutboxProcessor + echo: mark every queued reply sent and ingest it as a seller_ai message. */
  const deliverAll = () => {
    for (let item = outbox.next(shop.id); item; item = outbox.next(shop.id)) {
      const m = message({ platformConversationId: item.platformConversationId, sender: 'seller_ai', text: item.text });
      inbox.ingestMessage(shop.id, m);
      outbox.markSent(item.id, m.platformMessageId);
    }
  };
  return { holds, answers, deliverAll, db, repo, shop, bus, events, audit, inbox, outbox, escalations, handbooks, settings, orders, products, replies, sent, message, buyer, order };
}
