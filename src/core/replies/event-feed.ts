import type { SessionState } from '../domain';
import type { EscalationStatus, EscalationsStore } from '../escalations/escalations-store';
import type { AppEvent, EventBus } from '../events';
import type { InboxStore } from '../inbox/inbox-store';

export type FeedEvent =
  | { kind: 'buyer_message'; shopId: string; conversationId: string }
  | { kind: 'owner_instruction'; escalationId: string; conversationId: string; text: string }
  | { kind: 'escalation_resolved'; escalationId: string; conversationId: string; status: EscalationStatus }
  | { kind: 'session_alert'; shopId: string; state: SessionState }
  | { kind: 'delivery_failed'; conversationId: string; reason: string }
  | { kind: 'paused'; paused: boolean };

export interface FeedResult {
  cursor: string;
  events: FeedEvent[];
  /** The cursor was unknown or too old (e.g. the app restarted): re-read with list_conversations. */
  reset: boolean;
}

interface Waiter {
  after: number;
  resolve: (r: FeedResult) => void;
}

/** In-memory, cursor-based long-poll feed for `wait_for_events` (spec §6.6). */
export class EventFeed {
  private seq = 0;
  private readonly buffer: { seq: number; event: FeedEvent }[] = [];
  private readonly waiters = new Set<Waiter>();
  /** Push subscribers (the channel server, issue #10). */
  private readonly subscribers = new Set<(e: FeedEvent) => void>();
  private readonly off: () => void;
  private lastActivity: string | null = null;
  /** Conversations with a buyer message newer than the reply being sent: announced once that reply is done. */
  private readonly held = new Set<string>();

  constructor(
    bus: EventBus,
    private readonly deps: {
      inbox: InboxStore;
      escalations: EscalationsStore;
      now?: () => Date;
      /**
       * True when the conversation's latest buyer message is already taken care of: answered by the
       * quick-reply template layer.
       */
      skipBuyerMessage?: (conversationId: string) => boolean;
      /** Replies to the conversation still being sent, and whether the buyer wrote again after what they answer. */
      outbox?: { pendingCount(conversationId: string): number; pendingOutdated(conversationId: string): boolean };
      /** Chats a person is typing in: announced when they stop, if still unanswered. */
      holds?: { active(conversationId: string): boolean };
    },
    private readonly capacity = 500,
  ) {
    this.off = bus.onAny((e) => {
      const fe = this.translate(e);
      if (fe) this.push(fe);
      if ((e.type === 'outbox.sent' || e.type === 'outbox.failed') && this.free(e.conversationId) && this.held.delete(e.conversationId))
        this.push({ kind: 'buyer_message', shopId: e.shopId, conversationId: e.conversationId });
    });
  }

  /** No reply is on its way there, and nobody is typing. */
  private free(conversationId: string): boolean {
    return !this.deps.outbox?.pendingCount(conversationId) && !this.deps.holds?.active(conversationId);
  }

  cursor(): string {
    return String(this.seq);
  }

  /** When Claude's duty session last started or finished a wait (spec §6.16 duty watchdog), or null if never. */
  lastActivityAt(): string | null {
    return this.lastActivity;
  }

  /** Whether a duty session is waiting for events right now, or subscribed for pushes. */
  onDuty(): boolean {
    return this.waiters.size > 0 || this.subscribers.size > 0;
  }

  /** Push mode: `fn` gets every new event until the returned function is called. */
  subscribe(fn: (e: FeedEvent) => void): () => void {
    this.subscribers.add(fn);
    this.touch();
    return () => {
      this.subscribers.delete(fn);
      this.touch();
    };
  }

  wait(cursor: string | undefined, timeoutMs: number, signal?: AbortSignal): Promise<FeedResult> {
    this.touch();
    const after = cursor === undefined ? this.seq : /^\d+$/.test(cursor) ? Number(cursor) : NaN;
    const oldest = this.buffer[0]?.seq ?? this.seq + 1;
    if (Number.isNaN(after) || after > this.seq || after < oldest - 1) return Promise.resolve({ cursor: this.cursor(), events: [], reset: true });
    const ready = this.since(after);
    if (ready.length || signal?.aborted) return Promise.resolve({ cursor: this.cursor(), events: ready, reset: false });

    return new Promise<FeedResult>((resolve) => {
      const finish = (r: FeedResult) => {
        clearTimeout(timer);
        signal?.removeEventListener('abort', onAbort);
        this.waiters.delete(waiter);
        this.touch();
        resolve(r);
      };
      const empty = () => finish({ cursor: String(after), events: [], reset: false });
      const onAbort = () => empty();
      const waiter: Waiter = { after, resolve: finish };
      const timer = setTimeout(empty, timeoutMs);
      signal?.addEventListener('abort', onAbort, { once: true });
      this.waiters.add(waiter);
    });
  }

  /** For tests: pending long-polls. */
  waiterCount(): number {
    return this.waiters.size;
  }

  dispose(): void {
    this.off();
    for (const w of this.waiters) w.resolve({ cursor: this.cursor(), events: [], reset: false });
  }

  private touch(): void {
    this.lastActivity = (this.deps.now?.() ?? new Date()).toISOString();
  }

  private since(after: number): FeedEvent[] {
    return this.buffer.filter((b) => b.seq > after).map((b) => b.event);
  }

  private push(event: FeedEvent): void {
    this.buffer.push({ seq: ++this.seq, event });
    if (this.buffer.length > this.capacity) this.buffer.shift();
    for (const w of this.waiters) w.resolve({ cursor: this.cursor(), events: this.since(w.after), reset: false });
    for (const fn of this.subscribers) {
      try {
        fn(event);
      } catch {
        // a broken subscriber must not stop the feed
      }
    }
  }

  private translate(e: AppEvent): FeedEvent | null {
    switch (e.type) {
      case 'inbox.updated': {
        const item = e.live ? this.deps.inbox.get(e.conversationId) : null;
        if (item?.lastMessageFrom !== 'buyer' || item.counterpart !== 'buyer' || this.deps.skipBuyerMessage?.(e.conversationId)) return null;
        if (this.deps.outbox?.pendingCount(e.conversationId)) {
          if (this.deps.outbox.pendingOutdated(e.conversationId)) this.held.add(e.conversationId);
          return null;
        }
        if (this.deps.holds?.active(e.conversationId)) return null;
        return { kind: 'buyer_message', shopId: e.shopId, conversationId: e.conversationId };
      }
      case 'chat.hold_ended': {
        if (!this.free(e.conversationId)) return null;
        // Refused as `held` during the hold, and no buyer message may follow: our holding message can be the last one.
        const instruction = this.deps.escalations.unusedInstruction(e.conversationId);
        if (instruction) return { kind: 'owner_instruction', escalationId: instruction.id, conversationId: e.conversationId, text: instruction.ownerText ?? '' };
        const crossed = this.held.delete(e.conversationId);
        return crossed || this.deps.inbox.get(e.conversationId)?.needsReply ? { kind: 'buyer_message', shopId: e.shopId, conversationId: e.conversationId } : null;
      }
      case 'escalation.changed': {
        if (e.status === 'pending') return null;
        if (e.status === 'instructed') {
          const text = this.deps.escalations.get(e.escalationId)?.ownerText ?? '';
          return { kind: 'owner_instruction', escalationId: e.escalationId, conversationId: e.conversationId, text };
        }
        return { kind: 'escalation_resolved', escalationId: e.escalationId, conversationId: e.conversationId, status: e.status };
      }
      case 'session.changed':
        return e.state === 'ok' ? null : { kind: 'session_alert', shopId: e.shopId, state: e.state };
      case 'outbox.failed':
        return { kind: 'delivery_failed', conversationId: e.conversationId, reason: e.reason };
      case 'claude.paused':
        return { kind: 'paused', paused: e.paused };
      default:
        return null;
    }
  }
}
