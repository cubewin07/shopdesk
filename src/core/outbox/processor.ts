import type { SendResult } from '../../connectors/types';
import type { InboxStore } from '../inbox/inbox-store';
import type { PlatformPolicy } from '../policy/config';
import { isFresh } from './freshness';
import type { Outbox, OutboxItem } from './outbox';
import { isAi } from './person-replies';

export interface OutboxProcessorDeps {
  outbox: Outbox;
  inbox: InboxStore;
  /** The one place a connector's sendText is reached (wired in main). */
  send: (shopId: string, platformConversationId: string, text: string) => Promise<SendResult>;
  policyFor: (shopId: string) => PlatformPolicy;
  sleep: (ms: number) => Promise<void>;
  random: () => number;
  maxAttempts?: number;
  /** The shop is in Chạy thử (phase 7): its replies are recorded as `dry_run`, never handed to a connector. */
  dryRun?: (shopId: string) => boolean;
  /** A person is typing in this chat: Claude's reply isn't tried again. */
  chatHeld?: (conversationId: string) => boolean;
  /** Simulated typing time per character (default 40 ms); 0 disables it. */
  typingMsPerChar?: number;
}

const TYPING_MS_PER_CHAR = 40;
const MAX_TYPING_MS = 6000;
/**
 * Chat-box refusals (Shopee, Phase 10) happen before anything is sent; retrying in seconds would fail
 * the same way, so the owner sees the real cause and can press Thử lại. A verification prompt must
 * never be retried automatically.
 */
const CHAT_BOX_ERRORS = ['verification_required', 'chat_not_found', 'wrong_chat', 'text_mismatch', 'layout_changed', 'logged_out'];
/**
 * Outcomes that no retry changes; the item fails at once with that cause. `dry_run` is the shadow
 * week (a ShopManager or Sapo engine in dry run; a shop in Chạy thử never gets this far): the reply is
 * recorded and never sent. `unconfirmed`: it may have reached the buyer, so a retry could send it twice.
 */
const PERMANENT_ERRORS = new Set(['conversation_locked', 'dry_run', 'unconfirmed', ...CHAT_BOX_ERRORS]);
const BACKOFF_MS = 2000;

/** Delivers queued replies one at a time per shop, paced like a human (spec §6.4 steps 3–5). */
export class OutboxProcessor {
  private readonly draining = new Map<string, Promise<void>>();
  private readonly attempting = new Set<Promise<void>>();
  private held = false;

  constructor(private readonly deps: OutboxProcessorDeps) {}

  /** Drain a shop's queue. Concurrent kicks share the running drain, which picks up new items. */
  kick(shopId: string): Promise<void> {
    const running = this.draining.get(shopId);
    if (running) return running;
    const run = this.drain(shopId);
    this.draining.set(shopId, run);
    return run;
  }

  /**
   * Before a restart: start no new send. Resolves once every reply already on its way has finished,
   * retries included. The others stay queued, and go out after `release()` or the next start.
   */
  async hold(): Promise<void> {
    this.held = true;
    await Promise.allSettled(this.attempting);
  }

  /** The restart didn't happen. The caller kicks each shop again. */
  release(): void {
    this.held = false;
  }

  private async drain(shopId: string): Promise<void> {
    await Promise.resolve(); // let kick() register this drain first
    try {
      for (;;) {
        const item = this.held ? null : this.deps.outbox.next(shopId);
        // Unregister in the same tick as the empty check, so a later kick starts a fresh drain.
        if (!item) return void this.draining.delete(shopId);
        await this.deliver(item);
      }
    } catch (err) {
      this.draining.delete(shopId);
      throw err;
    }
  }

  private async deliver(item: OutboxItem): Promise<void> {
    const { outbox, inbox, sleep } = this.deps;
    const policy = this.deps.policyFor(item.shopId);
    const gap = policy.minGapMs + this.deps.random() * (policy.maxGapMs - policy.minGapMs);
    await sleep(Math.round(gap + Math.min((this.deps.typingMsPerChar ?? TYPING_MS_PER_CHAR) * item.text.length, MAX_TYPING_MS)));

    if (this.held) return; // still queued
    if (outbox.get(item.id)?.status !== 'queued') return; // dropped while we waited
    if (this.beaten(item)) return outbox.supersede(item.id, 'person_replied');
    if (!isFresh(inbox.messages(item.conversationId, 1000), item.basedOnMessageId)) {
      outbox.markFailed(item.id, 'stale');
      return;
    }

    const attempt = this.attempt(item);
    this.attempting.add(attempt);
    try {
      await attempt;
    } finally {
      this.attempting.delete(attempt);
    }
  }

  /** A person answered the buyer after Claude wrote this reply (R2). */
  private beaten(item: OutboxItem): boolean {
    return isAi(item.origin) && this.deps.outbox.personAnswered(item.conversationId, item.basedOnMessageId);
  }

  private async attempt(item: OutboxItem): Promise<void> {
    const { outbox, inbox, send, sleep } = this.deps;
    const maxAttempts = this.deps.maxAttempts ?? 3;
    for (let attempt = 1; attempt <= maxAttempts; attempt++) {
      if (attempt > 1) {
        await sleep(BACKOFF_MS * (attempt - 1));
        if (outbox.get(item.id)?.status !== 'sending') return; // dropped during backoff
        if (this.beaten(item)) return outbox.supersede(item.id, 'person_replied');
        if (isAi(item.origin) && this.deps.chatHeld?.(item.conversationId)) return outbox.supersede(item.id, 'typing');
      }
      // Chạy thử is enforced here, before any connector, so no connector can forget it. Checked on every
      // try: the owner may have moved the shop to Chạy thử during the backoff.
      if (this.deps.dryRun?.(item.shopId)) return outbox.markFailed(item.id, 'dry_run');
      outbox.markSending(item.id);
      let result: SendResult;
      try {
        result = await send(item.shopId, item.platformConversationId, item.text);
      } catch (err) {
        result = { ok: false, error: err instanceof Error ? err.message : String(err) };
      }
      if (result.ok) {
        outbox.markSent(item.id, result.platformMessageId);
        const sender = isAi(item.origin) ? 'seller_ai' : 'seller_human';
        inbox.setSender(item.shopId, result.platformMessageId, sender);
        return;
      }
      outbox.noteError(item.id, result.error);
      if (PERMANENT_ERRORS.has(result.error)) return outbox.markFailed(item.id, result.error);
    }
    outbox.markFailed(item.id, 'send_failed');
  }
}
