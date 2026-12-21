import type { Shop } from '../core/domain';
import type { DutyHolder } from '../core/duty';
import type { EscalationsStore } from '../core/escalations/escalations-store';
import type { AppEvent, EventBus } from '../core/events';
import type { InboxStore } from '../core/inbox/inbox-store';
import type { Settings } from '../core/settings';
import { escapeHtml } from './cards';
import type { OwnerBot } from './owner-bot';
import type { TelegramPort } from './port';
import { tg } from './strings.vi';
import type { TelegramStore } from './telegram-store';

export interface NotifierDeps {
  bot: OwnerBot;
  bus: EventBus;
  escalations: EscalationsStore;
  store: TelegramStore;
  settings: Settings;
  port: TelegramPort;
  shops: { get(id: string): Shop | null; list(): Shop[] };
  inbox: InboxStore;
  /** EventFeed's view of Claude's duty session. */
  duty: () => { onDuty: boolean; lastActivityAt: string | null };
  /** Who answers each shop: the watchdog only cares about shops the MCP session serves. */
  roster: { holder(shopId: string): DutyHolder };
  log: (msg: string) => void;
  now?: () => Date;
}

const DEFAULT_REMINDER_MINUTES = 30;
const DEFAULT_DUTY_ALERT_MINUTES = 10;
const ALERT_THROTTLE_MS = 15 * 60_000;

const hhmm = (iso: string) => new Date(iso).toLocaleTimeString('vi-VN', { hour: '2-digit', minute: '2-digit', hour12: false });
const TOKEN_SHAPED = /\d{5,15}:[A-Za-z0-9_-]{30,}/g;

/** A positive number from a setting, or the default. */
export function minutesSetting(settings: Settings, key: string, fallback: number): number {
  const n = Number(settings.get(key));
  return Number.isFinite(n) && n > 0 ? n : fallback;
}

/**
 * Pushes escalations and alerts to the owner's Telegram (spec §6.4, §6.7). Telegram calls run one
 * at a time, so an event and a tick never send the same card twice. Failures are logged, never thrown;
 * a card that could not be sent is retried by the next tick. Nothing here ever sends to a buyer.
 */
export class TelegramNotifier {
  private queue: Promise<void> = Promise.resolve();
  private readonly unsubscribe: (() => void)[] = [];
  private readonly lastAlert = new Map<string, number>();
  private dutyAlerted = false;

  constructor(private readonly d: NotifierDeps) {}

  start(): void {
    this.unsubscribe.push(
      this.d.bus.on('escalation.changed', (e) => void this.run(() => this.d.bot.refreshCards(e.escalationId))),
      this.d.bus.onAny((e) => void this.onEvent(e)),
    );
  }

  /** The host is about to sleep, or has its network back (main process signals). */
  host(event: 'suspending' | 'online_again', since?: string): Promise<void> {
    return this.alert(event === 'suspending' ? tg.alerts.suspending : tg.alerts.onlineAgain(since ? hhmm(since) : '?'));
  }

  dispose(): void {
    for (const off of this.unsubscribe.splice(0)) off();
  }

  /** Resolves once every queued Telegram call has finished. */
  idle(): Promise<void> {
    return this.queue;
  }

  /** Every minute: the duty watchdog, missing cards, then reminders. */
  tick(): Promise<void> {
    void this.watchDuty();
    return this.run(async () => {
      if (this.d.store.chats().length === 0) return;
      for (const e of this.d.escalations.pending()) {
        if (!this.d.store.cardsFor(e.id).some((c) => this.d.store.isAllowed(c.chatId))) await this.d.bot.sendCard(e.id);
      }
      const minutes = minutesSetting(this.d.settings, 'telegram.reminderMinutes', DEFAULT_REMINDER_MINUTES);
      for (const e of this.d.escalations.dueForReminder(minutes * 60_000)) await this.remind(e.id, e.createdAt);
    });
  }

  /** Sends `text` to every paired chat. */
  alert(text: string): Promise<void> {
    return this.run(async () => {
      for (const chat of this.d.store.chats()) await this.d.port.send(chat.chatId, text);
    });
  }

  private onEvent(e: AppEvent): Promise<void> | void {
    const shop = 'shopId' in e && typeof e.shopId === 'string' ? escapeHtml(this.d.shops.get(e.shopId)?.displayName ?? '') : '';
    switch (e.type) {
      case 'session.changed':
        if (e.state === 'ok') return;
        return this.throttled(`session:${e.shopId}`, tg.alerts[e.state](shop));
      case 'connector.error':
        return this.throttled(`connector:${e.shopId}`, tg.alerts.connector(shop));
      case 'autopilot.alert':
        return this.throttled(`autopilot:${e.kind}`, tg.alerts.autopilot[e.kind]);
      case 'outbox.failed': {
        const buyer = escapeHtml(this.d.inbox.get(e.conversationId)?.buyerName ?? '');
        // Shadow week: a dry run is the expected outcome, not a failure. Only the owner's own approval is confirmed.
        if (e.reason === 'dry_run') return e.origin === 'owner_telegram' ? this.throttled(`dry_run:${e.outboxId}`, tg.alerts.dryRunRecorded(buyer, shop)) : undefined;
        return this.throttled(`failed:${e.outboxId}`, tg.alerts.sendFailed(buyer, shop, tg.alerts.sendFailedCause[e.reason]));
      }
      default:
        return;
    }
  }

  /** The same alert key at most once per 15 minutes. */
  private throttled(key: string, text: string): Promise<void> | void {
    const now = this.nowMs();
    const last = this.lastAlert.get(key);
    if (last !== undefined && now - last < ALERT_THROTTLE_MS) return;
    this.lastAlert.set(key, now);
    return this.alert(text);
  }

  /** Spec §6.7: alert when Claude's duty session has gone quiet; say so once it is back. */
  private watchDuty(): Promise<void> | void {
    const mcpShops = this.d.shops.list().filter((s) => s.mode !== 'off' && this.d.roster.holder(s.id) === 'mcp');
    if (mcpShops.length === 0) return; // every active shop is on autopilot: nobody expects an MCP session
    const duty = this.d.duty();
    if (this.dutyAlerted && duty.onDuty) {
      this.dutyAlerted = false;
      return this.alert(tg.alerts.dutyBack);
    }
    const minutes = minutesSetting(this.d.settings, 'telegram.dutyAlertMinutes', DEFAULT_DUTY_ALERT_MINUTES);
    if (this.dutyAlerted || duty.onDuty || !duty.lastActivityAt || this.d.settings.isPaused()) return;
    if (this.nowMs() - Date.parse(duty.lastActivityAt) <= minutes * 60_000) return;
    this.dutyAlerted = true;
    return this.alert(tg.alerts.dutyStopped(minutes));
  }

  private nowMs(): number {
    return (this.d.now?.() ?? new Date()).getTime();
  }

  private run(fn: () => Promise<void>): Promise<void> {
    this.queue = this.queue.then(fn).catch((err: unknown) => this.d.log(`telegram: ${String(err instanceof Error ? err.message : err).replace(TOKEN_SHAPED, '[token]')}`));
    return this.queue;
  }

  private async remind(escalationId: string, createdAt: string): Promise<void> {
    const data = this.d.bot.cardData(escalationId);
    if (!data) return;
    const waited = Math.floor((this.nowMs() - Date.parse(createdAt)) / 60_000);
    const text = tg.reminder(escapeHtml(data.buyerName), escapeHtml(data.shopName), waited);
    const cards = this.d.store.cardsFor(escalationId);
    for (const chat of this.d.store.chats()) {
      const replyTo = cards.find((c) => c.chatId === chat.chatId)?.messageId;
      await this.d.port.send(chat.chatId, text, null, replyTo === undefined ? {} : { replyTo });
    }
    this.d.escalations.markReminded(escalationId);
  }
}
