import type { Message } from '../../connectors/types';
import { AuditLog } from '../audit';
import { EventBus, type AppEvent } from '../events';
import { InboxStore } from '../inbox/inbox-store';
import { openDb } from '../store/db';
import { ShopsRepo } from '../store/shops-repo';
import { Outbox } from './outbox';

/** Test fixture: a fake shop with one conversation where the buyer just wrote. */
export function outboxFixture() {
  const db = openDb(':memory:');
  const repo = new ShopsRepo(db);
  const shop = repo.create({ platform: 'fake', displayName: 'S' });
  const inbox = new InboxStore(db);
  const bus = new EventBus();
  const events: AppEvent[] = [];
  bus.onAny((e) => events.push(e));
  let n = 0;
  const now = new Date('2026-12-05T10:00:00.000Z');
  const message = (over: Partial<Message> = {}): Message => ({
    platformMessageId: `m${++n}`,
    platformConversationId: 'c1',
    sender: 'buyer',
    kind: 'text',
    text: 'Shop ơi còn size M không ạ?',
    sentAt: new Date(now.getTime() - 60_000 + n * 1000).toISOString(),
    ...over,
  });
  const first = message();
  const { conversationId } = inbox.ingestMessage(shop.id, first);
  const audit = new AuditLog(db);
  const outbox = new Outbox({ db, inbox, bus, audit, platformOf: (id) => repo.get(id)?.platform ?? null, now: () => now });
  return { db, repo, shop, inbox, bus, events, audit, outbox, conversationId, first, message, now };
}
