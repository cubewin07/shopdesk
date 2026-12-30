import type { EventBus } from '../events';
import type { InboxStore } from '../inbox/inbox-store';
import type { Outbox } from '../outbox/outbox';

/** How long Claude keeps out of a chat after the last keystroke. */
export const HOLD_MS = 2 * 60_000;

export interface ChatHoldsDeps {
  bus: EventBus;
  inbox: InboxStore;
  outbox: Pick<Outbox, 'supersedeQueued'>;
}

/**
 * Chats a person is typing in (R6): Claude neither sends nor drafts there. In memory only: a restart
 * drops them, and the next keystroke brings them back.
 */
export class ChatHolds {
  private readonly timers = new Map<string, ReturnType<typeof setTimeout>>();
  /** What each hold dropped of Claude's queued replies. */
  private readonly dropped = new Map<string, string[]>();

  constructor(private readonly deps: ChatHoldsDeps) {}

  /** Start or renew. Starting drops Claude's queued replies, so a held chat never blocks the shop's queue. */
  hold(conversationId: string): void {
    if (!this.deps.inbox.shopOf(conversationId)) return;
    const running = this.timers.get(conversationId);
    clearTimeout(running);
    this.timers.set(conversationId, setTimeout(() => this.release(conversationId), HOLD_MS));
    if (running === undefined) this.dropped.set(conversationId, this.deps.outbox.supersedeQueued(conversationId, 'typing'));
  }

  release(conversationId: string): void {
    const running = this.timers.get(conversationId);
    if (running === undefined) return;
    clearTimeout(running);
    this.timers.delete(conversationId);
    const dropped = this.dropped.get(conversationId) ?? [];
    this.dropped.delete(conversationId);
    const owner = this.deps.inbox.shopOf(conversationId);
    if (owner) this.deps.bus.emit({ type: 'chat.hold_ended', shopId: owner.shopId, conversationId, dropped });
  }

  active(conversationId: string): boolean {
    return this.timers.has(conversationId);
  }
}
