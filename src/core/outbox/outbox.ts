import { randomUUID } from 'node:crypto';
import type { AuditActor, AuditLog } from '../audit';
import type { OnlinePlatform } from '../domain';
import type { EventBus } from '../events';
import type { InboxStore, StoredMessage } from '../inbox/inbox-store';
import { checkContent, type GuardReason } from '../policy/guard';
import type { Database } from '../store/db';
import { isFresh, isFreshForAi } from './freshness';
import { isAi, personAnswered, shopReplies, type ReplyRow } from './person-replies';

export type OutboxOrigin = 'ai_auto' | 'ai_after_instruction' | 'human_app' | 'owner_telegram';

/** Who the audit log credits for a message of this origin. */
const ACTOR_OF: Record<OutboxOrigin, AuditActor> = { ai_auto: 'claude', ai_after_instruction: 'claude', human_app: 'operator', owner_telegram: 'owner' };

export interface EnqueueInput {
  conversationId: string;
  text: string;
  origin: OutboxOrigin;
  /** Platform id of the newest message the sender had seen when writing this reply. */
  basedOnMessageId: string | null;
  /** Send each non-empty line as its own message (spec §6.4 step 4). All lines pass or none is queued. */
  splitLines?: boolean;
}

export type EnqueueResult =
  | { status: 'queued'; outboxId: string; outboxIds: string[] }
  | { status: 'blocked'; reasons: GuardReason[] }
  | { status: 'stale' }
  | { status: 'invalid'; error: string };

/** Why Claude's reply was dropped: a person sent one here, replied on the platform, or is typing. */
export type SupersedeCause = 'person_sent' | 'person_replied' | 'typing';

export interface OutboxItem {
  id: string;
  shopId: string;
  conversationId: string;
  platformConversationId: string;
  text: string;
  origin: OutboxOrigin;
  status: 'queued' | 'sending' | 'sent' | 'failed' | 'blocked' | 'superseded';
  basedOnMessageId: string | null;
  attempts: number;
}

/** A reply not delivered yet, as the chat shows it: on its way, or failed with a cause. */
export interface UnsentMessage {
  id: string;
  text: string;
  origin: OutboxOrigin;
  status: 'queued' | 'sending' | 'failed';
  /** Why it failed (`conversation_locked`, `stale`, `interrupted`, `shop_removed`, `send_failed`, …), else null. */
  error: string | null;
  createdAt: string;
}

interface OutboxDeps {
  db: Database;
  inbox: InboxStore;
  bus: EventBus;
  audit: AuditLog;
  platformOf: (shopId: string) => OnlinePlatform | null;
  now?: () => Date;
}

interface Row {
  id: string;
  shop_id: string;
  conversation_id: string;
  platform_conversation_id: string;
  text: string;
  origin: OutboxOrigin;
  status: OutboxItem['status'];
  based_on_message_id: string | null;
  attempts: number;
}

/** Guard reasons about what the text says (as opposed to length and timing limits). */
const CONTENT_REASONS: GuardReason[] = ['phone', 'url', 'email', 'banned_word'];

/**
 * SQL over `outbox`: a reply the buyer has, or may have, received. `send_failed` and `verification_required`
 * can follow a send that did go out (Sapo's confirmation timed out, Shopee asked after Enter), and so
 * can a reply dropped between two tries.
 */
export const MAY_HAVE_REACHED = `(status IN ('sending','sent') OR (status = 'superseded' AND attempts > 0)
  OR (status = 'failed' AND error IN ('unconfirmed','interrupted','send_failed','verification_required')))`;

const SELECT = `SELECT o.*, c.shop_id, c.platform_conversation_id FROM outbox o JOIN conversations c ON c.id = o.conversation_id`;
const toItem = (r: Row): OutboxItem => ({
  id: r.id,
  shopId: r.shop_id,
  conversationId: r.conversation_id,
  platformConversationId: r.platform_conversation_id,
  text: r.text,
  origin: r.origin,
  status: r.status,
  basedOnMessageId: r.based_on_message_id,
  attempts: r.attempts,
});

/** The only door to buyers (spec §6.4): guard → freshness → queue. Delivery is OutboxProcessor's job. */
export class Outbox {
  private readonly now: () => Date;

  constructor(private readonly deps: OutboxDeps) {
    this.now = deps.now ?? (() => new Date());
  }

  enqueue(input: EnqueueInput): EnqueueResult {
    const { db, inbox, audit } = this.deps;
    const text = input.text.trim();
    const owner = inbox.shopOf(input.conversationId);
    const platform = owner ? this.deps.platformOf(owner.shopId) : null;
    if (!owner || !platform) return { status: 'invalid', error: 'unknown_conversation' };
    const parts = input.splitLines ? text.split('\n').map((l) => l.trim()).filter(Boolean) : [text];
    if (!text || !parts.length) return { status: 'invalid', error: 'empty' };

    const stats = inbox.stats(input.conversationId);
    const waiting = this.pendingRows(input.conversationId);
    // A person's reply cancels Claude's queued ones (R1), so those don't count against it.
    const beaten = isAi(input.origin) ? [] : waiting.filter((r) => r.status === 'queued' && isAi(r.origin));
    const ahead = waiting.filter((r) => !beaten.includes(r));
    const reasons = new Set<GuardReason>();
    const matches: string[] = [];
    parts.forEach((part, i) => {
      const guard = checkContent({
        platform,
        text: part,
        sellerMessagesSinceBuyer: stats.sellerMessagesSinceBuyer + ahead.length + i,
        lastBuyerMessageAt: stats.lastBuyerMessageAt,
        now: this.now(),
      });
      if (!guard.ok) {
        guard.reasons.forEach((r) => reasons.add(r));
        matches.push(...guard.matches);
      }
    });
    const messages = inbox.messages(input.conversationId, 1000);
    // The buyer reads our messages in a row, so a phone number or link split over several lines or
    // sends must not slip past: also check our recent replies, the queue and this reply glued together.
    const earlier = [...this.sentSinceBuyer(messages), ...ahead.map((r) => r.text)];
    if (earlier.length + parts.length > 1) {
      const glued = checkContent({ platform, text: [...earlier, ...parts].join(''), sellerMessagesSinceBuyer: 0, lastBuyerMessageAt: stats.lastBuyerMessageAt, now: this.now() });
      if (!glued.ok) {
        glued.reasons.filter((r) => CONTENT_REASONS.includes(r)).forEach((r) => reasons.add(r));
        matches.push(...glued.matches);
      }
    }
    const base = { shopId: owner.shopId, conversationId: input.conversationId };
    if (reasons.size) {
      const blocked = { ok: false, reasons: [...reasons], matches };
      this.insert(input, text, 'blocked', JSON.stringify(blocked));
      audit.record({ actor: ACTOR_OF[input.origin], action: 'outbox.blocked', ...base, details: { origin: input.origin, reasons: blocked.reasons } });
      return { status: 'blocked', reasons: blocked.reasons };
    }
    const fresh = isAi(input.origin) ? isFreshForAi(messages, input.basedOnMessageId, ahead.length) : isFresh(messages, input.basedOnMessageId);
    if (!fresh) {
      audit.record({ actor: ACTOR_OF[input.origin], action: 'outbox.stale', ...base, details: { origin: input.origin } });
      return { status: 'stale' };
    }
    const outboxIds = db.transaction(() => {
      this.setSuperseded(beaten);
      return parts.map((part) => this.insert(input, part, 'queued', null));
    })();
    this.announceSuperseded(beaten, 'person_sent', ACTOR_OF[input.origin], base);
    audit.record({ actor: ACTOR_OF[input.origin], action: 'outbox.enqueue', ...base, details: { origin: input.origin, outboxIds } });
    return { status: 'queued', outboxId: outboxIds[0]!, outboxIds };
  }

  /** Replies to this conversation still waiting to be sent. */
  pendingCount(conversationId: string): number {
    return (this.deps.db.prepare("SELECT COUNT(*) AS n FROM outbox WHERE conversation_id = ? AND status IN ('queued','sending')").get(conversationId) as { n: number }).n;
  }

  /** A person has answered the buyer's last message, with a reply newer than `sinceMessageId`. Claude's own replies never count. */
  personAnswered(conversationId: string, sinceMessageId: string | null = null): boolean {
    return personAnswered(this.deps.inbox.messages(conversationId, 1000), this.reached(conversationId), sinceMessageId);
  }

  /**
   * Buyer messages no reply of ours has taken into account: also one that arrived just before a reply
   * landed, which `buyerMessagesSinceShopReply` misses because the reply comes after it.
   */
  openQuestions(conversationId: string): StoredMessage[] {
    const messages = this.deps.inbox.messages(conversationId, 1000);
    const covered = Math.max(-1, ...shopReplies(messages, this.reached(conversationId)).map((r) => r.covers));
    return messages.filter((m, i) => i > covered && m.sender === 'buyer');
  }

  /** A person's reply to this conversation is on its way. */
  personPending(conversationId: string): boolean {
    return this.pendingRows(conversationId).some((r) => !isAi(r.origin));
  }

  /**
   * A person's reply that covers the buyer's last message was sent, whether or not its copy is in the
   * inbox yet: some platforms bring that in a while later, under another id.
   */
  personSent(conversationId: string): boolean {
    const row = this.deps.db
      .prepare("SELECT based_on_message_id AS id FROM outbox WHERE conversation_id = ? AND status = 'sent' AND origin NOT IN ('ai_auto','ai_after_instruction') ORDER BY created_at DESC, rowid DESC LIMIT 1")
      .get(conversationId) as { id: string | null } | undefined;
    return row !== undefined && isFresh(this.deps.inbox.messages(conversationId, 1000), row.id);
  }

  /** The text of Claude's reply that is leaving right now and can't be recalled, or null. */
  claudeSending(conversationId: string): string | null {
    return this.pendingRows(conversationId).find((r) => r.status === 'sending' && isAi(r.origin))?.text ?? null;
  }

  /** A reply is still waiting to be sent, but the buyer wrote again after the message it answers. */
  pendingOutdated(conversationId: string): boolean {
    const row = this.deps.db
      .prepare("SELECT based_on_message_id AS id FROM outbox WHERE conversation_id = ? AND status IN ('queued','sending') ORDER BY created_at DESC, rowid DESC LIMIT 1")
      .get(conversationId) as { id: string | null } | undefined;
    return row !== undefined && !isFresh(this.deps.inbox.messages(conversationId, 1000), row.id);
  }

  /** Oldest queued item of a shop, or null. */
  next(shopId: string): OutboxItem | null {
    const row = this.deps.db.prepare(`${SELECT} WHERE c.shop_id = ? AND o.status = 'queued' ORDER BY o.created_at, o.rowid LIMIT 1`).get(shopId) as Row | undefined;
    return row ? toItem(row) : null;
  }

  get(id: string): OutboxItem | null {
    const row = this.deps.db.prepare(`${SELECT} WHERE o.id = ?`).get(id) as Row | undefined;
    return row ? toItem(row) : null;
  }

  markSending(id: string): void {
    this.deps.db.prepare("UPDATE outbox SET status = 'sending', attempts = attempts + 1 WHERE id = ?").run(id);
  }

  /** Record a failed attempt that will be retried; the item stays 'sending'. */
  noteError(id: string, error: string): void {
    this.deps.db.prepare('UPDATE outbox SET error = ? WHERE id = ?').run(error, id);
  }

  markSent(id: string, platformMessageId: string | null): void {
    const item = this.get(id);
    if (!item) return;
    this.deps.db.prepare("UPDATE outbox SET status = 'sent', sent_at = ?, platform_message_id = ?, error = NULL WHERE id = ?").run(this.now().toISOString(), platformMessageId, id);
    this.deps.audit.record({ actor: ACTOR_OF[item.origin], action: 'outbox.sent', shopId: item.shopId, conversationId: item.conversationId, details: { outboxId: id } });
    this.deps.bus.emit({ type: 'outbox.sent', shopId: item.shopId, conversationId: item.conversationId, outboxId: id });
  }

  /** The chat's replies not delivered yet: queued, sending, or failed and not dismissed. Oldest first. */
  unsent(conversationId: string): UnsentMessage[] {
    return this.deps.db
      .prepare(
        `SELECT id, text, origin, status, CASE WHEN status = 'failed' THEN error END AS error, created_at AS createdAt FROM outbox
         WHERE conversation_id = ? AND (status IN ('queued','sending') OR (status = 'failed' AND dismissed_at IS NULL))
         ORDER BY created_at, rowid`,
      )
      .all(conversationId) as UnsentMessage[];
  }

  /** The owner put a failed reply aside. Only failed replies can be dismissed. */
  dismiss(id: string): void {
    const item = this.get(id);
    if (item?.status !== 'failed') return;
    this.deps.db.prepare('UPDATE outbox SET dismissed_at = ? WHERE id = ?').run(this.now().toISOString(), id);
    this.deps.audit.record({ actor: 'operator', action: 'outbox.dismissed', shopId: item.shopId, conversationId: item.conversationId, details: { outboxId: id } });
    this.deps.bus.emit({ type: 'outbox.dismissed', shopId: item.shopId, conversationId: item.conversationId, outboxId: id });
  }

  markFailed(id: string, reason: string): void {
    const item = this.get(id);
    if (!item) return;
    this.deps.db.prepare("UPDATE outbox SET status = 'failed', error = ?, failed_at = ? WHERE id = ?").run(reason, this.now().toISOString(), id);
    this.deps.audit.record({ actor: ACTOR_OF[item.origin], action: 'outbox.failed', shopId: item.shopId, conversationId: item.conversationId, details: { outboxId: id, cause: reason } });
    this.deps.bus.emit({ type: 'outbox.failed', shopId: item.shopId, conversationId: item.conversationId, outboxId: id, reason, origin: item.origin });
  }

  /** Drop one of Claude's replies because a person got there first. Not a failure: nobody has to act on it. */
  supersede(id: string, cause: SupersedeCause): void {
    const item = this.get(id);
    if (!item) return;
    this.setSuperseded([item]);
    this.announceSuperseded([item], cause, 'system', { shopId: item.shopId, conversationId: item.conversationId });
  }

  /** Drop every reply of Claude's to this conversation that hasn't started to leave. Returns their texts, oldest first. */
  supersedeQueued(conversationId: string, cause: SupersedeCause): string[] {
    const owner = this.deps.inbox.shopOf(conversationId);
    if (!owner) return [];
    const rows = this.pendingRows(conversationId).filter((r) => r.status === 'queued' && isAi(r.origin));
    this.setSuperseded(rows);
    this.announceSuperseded(rows, cause, 'operator', { shopId: owner.shopId, conversationId });
    return rows.map((r) => r.text);
  }

  /**
   * Startup: items caught mid-send by a quit or crash may or may not have reached the buyer, so
   * they are never resent automatically; the user sees them as failed instead.
   */
  failInterrupted(): void {
    const ids = this.deps.db.prepare("SELECT id FROM outbox WHERE status = 'sending'").all() as { id: string }[];
    for (const { id } of ids) this.markFailed(id, 'interrupted');
  }

  /** Fail everything still waiting for a shop (removed, logged out, paused). */
  dropShop(shopId: string, reason: string): void {
    const ids = this.deps.db
      .prepare("SELECT o.id FROM outbox o JOIN conversations c ON c.id = o.conversation_id WHERE c.shop_id = ? AND o.status IN ('queued','sending')")
      .all(shopId) as { id: string }[];
    for (const { id } of ids) this.markFailed(id, reason);
  }

  /**
   * Texts this app sent since the buyer's last message. Messages typed straight into the seller
   * site are left out: they never passed the guard and must not block our replies.
   */
  private sentSinceBuyer(messages: readonly StoredMessage[]): string[] {
    const lastBuyer = messages.findLastIndex((m) => m.sender === 'buyer');
    return messages.slice(lastBuyer + 1).flatMap((m) => (m.origin === 'sent_by_app' && m.text ? [m.text] : []));
  }

  /** Replies the buyer has, or may have, received. Oldest first. */
  private reached(conversationId: string): ReplyRow[] {
    return this.deps.db
      .prepare(
        `SELECT origin, text, based_on_message_id AS basedOnMessageId, platform_message_id AS platformMessageId FROM outbox
         WHERE conversation_id = ? AND ${MAY_HAVE_REACHED}
         ORDER BY created_at, rowid`,
      )
      .all(conversationId) as ReplyRow[];
  }

  private pendingRows(conversationId: string): { id: string; text: string; origin: OutboxOrigin; status: 'queued' | 'sending' }[] {
    return this.deps.db
      .prepare("SELECT id, text, origin, status FROM outbox WHERE conversation_id = ? AND status IN ('queued','sending') ORDER BY created_at, rowid")
      .all(conversationId) as { id: string; text: string; origin: OutboxOrigin; status: 'queued' | 'sending' }[];
  }

  private setSuperseded(rows: readonly { id: string }[]): void {
    const stmt = this.deps.db.prepare("UPDATE outbox SET status = 'superseded', error = NULL WHERE id = ?");
    for (const { id } of rows) stmt.run(id);
  }

  private announceSuperseded(rows: readonly { id: string }[], cause: SupersedeCause, actor: AuditActor, base: { shopId: string; conversationId: string }): void {
    for (const { id } of rows) {
      this.deps.audit.record({ actor, action: 'outbox.superseded', ...base, details: { outboxId: id, why: cause } });
      this.deps.bus.emit({ type: 'outbox.superseded', ...base, outboxId: id });
    }
  }

  private insert(input: EnqueueInput, text: string, status: 'queued' | 'blocked', guardJson: string | null): string {
    const id = randomUUID();
    this.deps.db
      .prepare('INSERT INTO outbox (id, conversation_id, text, origin, status, guard_result_json, created_at, based_on_message_id) VALUES (?, ?, ?, ?, ?, ?, ?, ?)')
      .run(id, input.conversationId, text, input.origin, status, guardJson, this.now().toISOString(), input.basedOnMessageId);
    return id;
  }
}
