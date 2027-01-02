import type { OrderStatus } from '../connectors/types';
import type { NavState } from './browser';
import type { DutyHolder } from './duty';
import type { UnusualReason } from './orders/unusual';
import type { SessionState, Shop } from './domain';
import type { BadProduct } from './reviews/bad-ratings';
import type { ImportKind } from './import/types';
import type { UpdateState } from './update/update-flow';
import type { AlertTarget } from './owner-alerts/types';
import type { EscalationStatus } from './escalations/escalations-store';

/** Why the autopilot needs the owner's attention (spec §6.11). */
export type AutopilotAlert = 'invalid_key' | 'unreachable' | 'daily_limit' | 'rejected';

export type AppEvent =
  | { type: 'shop.added'; shop: Shop }
  | { type: 'shop.removed'; shopId: string }
  | { type: 'shop.updated'; shop: Shop }
  | { type: 'session.changed'; shopId: string; state: SessionState }
  | { type: 'connector.error'; shopId: string; error: string }
  | { type: 'inbox.updated'; shopId: string; conversationId: string; live: boolean }
  /** The owner read a chat, or marked it unread. No message came: only the screens care. */
  | { type: 'inbox.read'; shopId: string; conversationId: string }
  | { type: 'outbox.sent'; shopId: string; conversationId: string; outboxId: string }
  | { type: 'browser.state'; state: NavState }
  | { type: 'order.updated'; shopId: string; platformOrderId: string; status: OrderStatus }
  | { type: 'orders.synced'; shopId: string }
  /**
   * Orders of a shop became unusual (issue #23): everything one look found, or what waited for the end of quiet hours.
   * Each order and reason once, never for what the first look found.
   */
  | { type: 'order.unusual'; shopId: string; orders: { platformOrderId: string; reason: UnusualReason; detail: string }[] }
  /** Which orders are unusual changed, or what is said about them. */
  | { type: 'orders.unusual_changed' }
  | { type: 'reviews.synced'; shopId: string }
  /** A shop's returns were read, or what was done about one of its orders changed. */
  | { type: 'returns.changed'; shopId: string }
  /** Buyers nobody has answered within the limit. One per wait; several together after quiet hours or a restart. */
  | { type: 'buyer.waiting'; minutes: number; waits: { shopId: string; conversationId: string; since: string }[] }
  /** Products that have just collected too many low ratings. Once until they recover and get worse again. */
  | { type: 'product.badlyRated'; products: BadProduct[] }
  /** Stock on hand, what is held back, or which goods a listing is. */
  | { type: 'stock.changed' }
  | { type: 'import.done'; kind: ImportKind }
  | { type: 'download.done'; shopId: string; downloadId: string; filename: string; state: 'completed' | 'cancelled' | 'interrupted' }
  | {
      type: 'outbox.failed';
      shopId: string;
      conversationId: string;
      outboxId: string;
      reason: string;
      /** Who the reply was from (OutboxOrigin); lets the owner hear about his own shadow-week approvals. */
      origin?: 'ai_auto' | 'ai_after_instruction' | 'human_app' | 'owner_telegram';
    }
  /** A person beat Claude to it: this reply of Claude's is never sent, and nothing failed. */
  | { type: 'outbox.superseded'; shopId: string; conversationId: string; outboxId: string }
  /** Nobody is typing in this chat any more: Claude may take it if it still needs a reply. `dropped`: Claude's queued texts the typing stopped. */
  | { type: 'chat.hold_ended'; shopId: string; conversationId: string; dropped: string[] }
  | { type: 'outbox.dismissed'; shopId: string; conversationId: string; outboxId: string }
  | { type: 'claude.paused'; paused: boolean }
  | { type: 'escalation.changed'; escalationId: string; conversationId: string; status: EscalationStatus }
  | { type: 'telegram.changed' }
  | { type: 'duty.changed'; shopId: string; holder: DutyHolder }
  | { type: 'autopilot.alert'; kind: AutopilotAlert }
  | { type: 'autopilot.changed' }
  /** What needs the owner changed: the list behind Tổng quan and the notifications. */
  | { type: 'alerts.changed' }
  /** The owner clicked a notification: show what it is about. */
  | { type: 'alert.open'; target: AlertTarget }
  | { type: 'update.changed'; state: UpdateState };

type Listener = (e: AppEvent) => void;

export class EventBus {
  private readonly listeners = new Map<AppEvent['type'] | '*', Set<Listener>>();

  constructor(private readonly onListenerError: (err: unknown, e: AppEvent) => void = (err) => console.error('[EventBus] listener failed', err)) {}

  on<T extends AppEvent['type']>(type: T, fn: (e: Extract<AppEvent, { type: T }>) => void): () => void {
    return this.add(type, fn as Listener);
  }

  onAny(fn: Listener): () => void {
    return this.add('*', fn);
  }

  emit(e: AppEvent): void {
    for (const key of [e.type, '*'] as const) {
      for (const fn of this.listeners.get(key) ?? []) {
        try {
          fn(e);
        } catch (err) {
          this.onListenerError(err, e);
        }
      }
    }
  }

  private add(key: AppEvent['type'] | '*', fn: Listener): () => void {
    const set = this.listeners.get(key) ?? new Set<Listener>();
    set.add(fn);
    this.listeners.set(key, set);
    return () => set.delete(fn);
  }
}
