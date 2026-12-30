import { randomUUID } from 'node:crypto';
import type { ConversationState, InboxStore } from '../inbox/inbox-store';
import type { Database } from '../store/db';

export type EscalationStatus = 'pending' | 'sent_draft' | 'sent_edited' | 'instructed' | 'ignored' | 'expired' | 'answered';

export interface Escalation {
  id: string;
  conversationId: string;
  shopId: string;
  category: string;
  reason: string;
  draftText: string | null;
  holdingSent: boolean;
  /** When the holding message goes out if the owner hasn't answered; null when none is planned. */
  holdingDueAt: string | null;
  /** Newest message of the conversation when the draft was written or the owner last saw it. */
  basedOnMessageId: string | null;
  status: EscalationStatus;
  ownerText: string | null;
  createdAt: string;
  resolvedAt: string | null;
}

interface Row {
  id: string;
  conversation_id: string;
  shop_id: string;
  category: string;
  reason: string;
  draft_text: string | null;
  holding_sent: number;
  holding_due_at: string | null;
  based_on_message_id: string | null;
  status: EscalationStatus;
  owner_text: string | null;
  created_at: string;
  resolved_at: string | null;
}

const SELECT = `SELECT e.*, c.shop_id FROM escalations e JOIN conversations c ON c.id = e.conversation_id`;
const LIVE_SHOP = `JOIN shops s ON s.id = c.shop_id AND s.deleted_at IS NULL`;

const toEscalation = (r: Row): Escalation => ({
  id: r.id,
  conversationId: r.conversation_id,
  shopId: r.shop_id,
  category: r.category,
  reason: r.reason,
  draftText: r.draft_text,
  holdingSent: r.holding_sent === 1,
  holdingDueAt: r.holding_due_at,
  basedOnMessageId: r.based_on_message_id,
  status: r.status,
  ownerText: r.owner_text,
  createdAt: r.created_at,
  resolvedAt: r.resolved_at,
});

/** Conversation state after an escalation is resolved (spec §6.4 escalation behaviour). */
const STATE_AFTER: Record<Exclude<EscalationStatus, 'pending'>, ConversationState> = {
  sent_draft: 'open',
  sent_edited: 'open',
  instructed: 'open',
  ignored: 'handled',
  expired: 'open',
  answered: 'open',
};

/** Escalations hand a conversation to the owner. At most one is pending per conversation. */
export class EscalationsStore {
  private readonly now: () => Date;

  constructor(
    private readonly db: Database,
    private readonly inbox: InboxStore,
    now?: () => Date,
  ) {
    this.now = now ?? (() => new Date());
  }

  /** A pending escalation is updated in place; its holding due time is set only when it is created. */
  open(input: { conversationId: string; category: string; reason: string; draftText: string | null; holdingDueAt?: string | null }): { escalation: Escalation; created: boolean } {
    return this.db.transaction(() => {
      const existing = this.pendingFor(input.conversationId);
      const basedOn = this.inbox.stats(input.conversationId).latestMessageId;
      if (existing) {
        this.db
          .prepare('UPDATE escalations SET category = ?, reason = ?, draft_text = ?, based_on_message_id = ? WHERE id = ?')
          .run(input.category, input.reason, input.draftText, basedOn, existing.id);
        return { escalation: this.get(existing.id)!, created: false };
      }
      const id = randomUUID();
      this.db
        .prepare('INSERT INTO escalations (id, conversation_id, category, reason, draft_text, based_on_message_id, created_at, holding_due_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)')
        .run(id, input.conversationId, input.category, input.reason, input.draftText, basedOn, this.now().toISOString(), input.holdingDueAt ?? null);
      this.inbox.setState(input.conversationId, 'waiting_owner');
      return { escalation: this.get(id)!, created: true };
    })();
  }

  /**
   * What the buyer said for this escalation: buyer messages after the last shop reply that came
   * before it. Replies the app sent once the escalation opened (the holding message) don't count.
   */
  buyerTexts(id: string): string[] {
    const esc = this.get(id);
    if (!esc) return [];
    const rows = this.db
      .prepare(
        `SELECT m.sender, m.text FROM messages m
         WHERE m.conversation_id = ? AND m.platform_message_id NOT IN (
           SELECT platform_message_id FROM outbox WHERE conversation_id = ? AND created_at >= ? AND platform_message_id IS NOT NULL)
         ORDER BY m.sent_at, m.rowid`,
      )
      .all(esc.conversationId, esc.conversationId, esc.createdAt) as { sender: string; text: string | null }[];
    let lastShop = -1;
    rows.forEach((r, i) => {
      if (r.sender === 'seller_human' || r.sender === 'seller_ai') lastShop = i;
    });
    return rows.slice(lastShop + 1).filter((r) => r.sender === 'buyer').map((r) => r.text ?? '');
  }

  /** The owner has now been shown the conversation up to `messageId`. */
  markSeen(id: string, messageId: string | null): void {
    this.db.prepare('UPDATE escalations SET based_on_message_id = ? WHERE id = ?').run(messageId, id);
  }

  markHoldingSent(id: string): void {
    this.db.prepare('UPDATE escalations SET holding_sent = 1, holding_due_at = NULL WHERE id = ?').run(id);
  }

  /** Pending escalations of live shops whose holding message is due and not yet sent, oldest first. */
  holdingDue(now: Date): Escalation[] {
    return (
      this.db.prepare(`${SELECT} ${LIVE_SHOP} WHERE e.status = 'pending' AND e.holding_sent = 0 AND e.holding_due_at IS NOT NULL AND e.holding_due_at <= ? ORDER BY e.holding_due_at, e.rowid`).all(now.toISOString()) as Row[]
    ).map(toEscalation);
  }

  clearHoldingDue(id: string): void {
    this.db.prepare('UPDATE escalations SET holding_due_at = NULL WHERE id = ?').run(id);
  }

  get(id: string): Escalation | null {
    const row = this.db.prepare(`${SELECT} WHERE e.id = ?`).get(id) as Row | undefined;
    return row ? toEscalation(row) : null;
  }

  /** Pending escalations of non-deleted shops, oldest first. */
  pending(): Escalation[] {
    return (this.db.prepare(`${SELECT} ${LIVE_SHOP} WHERE e.status = 'pending' ORDER BY e.created_at, e.rowid`).all() as Row[]).map(toEscalation);
  }

  pendingFor(conversationId: string): Escalation | null {
    const row = this.db.prepare(`${SELECT} WHERE e.conversation_id = ? AND e.status = 'pending' LIMIT 1`).get(conversationId) as Row | undefined;
    return row ? toEscalation(row) : null;
  }

  resolve(id: string, status: Exclude<EscalationStatus, 'pending'>, ownerText?: string): Escalation {
    return this.db.transaction(() => {
      const current = this.get(id);
      if (!current) throw new Error(`unknown escalation ${id}`);
      if (current.status !== 'pending') throw new Error(`escalation ${id} is already ${current.status}`);
      this.db.prepare('UPDATE escalations SET status = ?, owner_text = ?, resolved_at = ? WHERE id = ?').run(status, ownerText ?? null, this.now().toISOString(), id);
      this.inbox.setState(current.conversationId, STATE_AFTER[status]);
      return this.get(id)!;
    })();
  }

  /** The owner's latest "Bảo Claude" instruction for a conversation that Claude has not acted on yet. */
  unusedInstruction(conversationId: string): Escalation | null {
    const row = this.db
      .prepare(`${SELECT} WHERE e.conversation_id = ? AND e.status = 'instructed' AND e.instruction_used_at IS NULL ORDER BY e.resolved_at DESC, e.rowid DESC LIMIT 1`)
      .get(conversationId) as Row | undefined;
    return row ? toEscalation(row) : null;
  }

  markInstructionUsed(id: string): void {
    this.db.prepare('UPDATE escalations SET instruction_used_at = ? WHERE id = ?').run(this.now().toISOString(), id);
  }

  /** Pending escalations of live shops older than `ms` that have not been reminded about yet (spec §6.4 reminders). */
  dueForReminder(ms: number): Escalation[] {
    const cutoff = new Date(this.now().getTime() - ms).toISOString();
    return (
      this.db.prepare(`${SELECT} ${LIVE_SHOP} WHERE e.status = 'pending' AND e.reminded_at IS NULL AND e.created_at <= ? ORDER BY e.created_at, e.rowid`).all(cutoff) as Row[]
    ).map(toEscalation);
  }

  markReminded(id: string): void {
    this.db.prepare('UPDATE escalations SET reminded_at = ? WHERE id = ?').run(this.now().toISOString(), id);
  }

  /** Expire pending escalations older than `ms`. Nothing is sent (spec §6.4: never auto-send on timeout). */
  expireOlderThan(ms: number): Escalation[] {
    const cutoff = new Date(this.now().getTime() - ms).toISOString();
    const ids = this.db.prepare("SELECT id FROM escalations WHERE status = 'pending' AND created_at < ?").all(cutoff) as { id: string }[];
    return ids.map(({ id }) => this.resolve(id, 'expired'));
  }
}
