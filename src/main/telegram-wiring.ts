import type { AuditLog } from '../core/audit';
import type { DutyRoster } from '../core/duty';
import type { EscalationsStore } from '../core/escalations/escalations-store';
import type { EventBus } from '../core/events';
import type { HandbookStore } from '../core/handbooks/handbook-store';
import type { InboxStore } from '../core/inbox/inbox-store';
import type { OrdersStore } from '../core/orders/orders-store';
import type { EventFeed } from '../core/replies/event-feed';
import type { ReplyService } from '../core/replies/reply-service';
import type { SecretStore } from '../core/secrets';
import type { Settings } from '../core/settings';
import type { Database } from '../core/store/db';
import type { ShopsRepo } from '../core/store/shops-repo';
import { startGrammyBot } from '../telegram/grammy-port';
import { TelegramNotifier } from '../telegram/notifier';
import { OwnerBot } from '../telegram/owner-bot';
import { PairingCodes } from '../telegram/pairing';
import { SwitchablePort } from '../telegram/switchable-port';
import { TelegramStore } from '../telegram/telegram-store';
import type { IpcMainLike } from './ipc';
import { TelegramHost } from './telegram-host';
import { registerTelegramIpc } from './telegram-ipc';

export interface TelegramWiringDeps {
  db: Database;
  ipc: IpcMainLike;
  secrets: SecretStore;
  bus: EventBus;
  audit: AuditLog;
  replies: ReplyService;
  escalations: EscalationsStore;
  inbox: InboxStore;
  orders: OrdersStore;
  shops: ShopsRepo;
  handbooks: HandbookStore;
  settings: Settings;
  feed: EventFeed;
  roster: DutyRoster;
  log: (msg: string) => void;
}

const TICK_MS = 60_000;

/** Builds the owner bot, its notifier and host (spec §6.7), registers IPC and starts the 60 s tick. */
export function wireTelegram(d: TelegramWiringDeps): { host: TelegramHost; notifier: TelegramNotifier } {
  const store = new TelegramStore(d.db);
  const pairing = new PairingCodes();
  const port = new SwitchablePort();
  const duty = () => ({ onDuty: d.feed.onDuty(), lastActivityAt: d.feed.lastActivityAt() });
  const bot = new OwnerBot({ port, store, pairing, replies: d.replies, escalations: d.escalations, inbox: d.inbox, orders: d.orders, shops: d.shops, handbooks: d.handbooks, settings: d.settings, audit: d.audit, bus: d.bus, duty, roster: d.roster });
  const notifier = new TelegramNotifier({ bot, bus: d.bus, escalations: d.escalations, store, settings: d.settings, port, shops: d.shops, inbox: d.inbox, duty, roster: d.roster, log: d.log });
  const host = new TelegramHost({
    secrets: d.secrets,
    store,
    pairing,
    port,
    audit: d.audit,
    bus: d.bus,
    makeBot: startGrammyBot,
    onUpdate: (u) => bot.handle(u),
    // Test-only: the e2e suite points the bot at a fake Bot API. Never set in normal use.
    apiRoot: process.env.SHOPDESK_TELEGRAM_API_ROOT || undefined,
    log: d.log,
  });
  registerTelegramIpc(d.ipc, host);
  notifier.start();
  setInterval(() => {
    if (host.isRunning()) void notifier.tick();
  }, TICK_MS);
  return { host, notifier };
}
