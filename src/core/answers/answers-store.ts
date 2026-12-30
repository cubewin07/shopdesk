import { randomUUID } from 'node:crypto';
import type { Database } from '../store/db';

/** How an answer reached the buyer: directly, the owner approved the draft, edited it, or Claude followed his instruction. */
export type AnswerKind = 'auto' | 'approved' | 'edited' | 'instructed';
export type AnswerStatus = 'sending' | 'sent' | 'failed' | 'superseded';

export interface Answer {
  id: string;
  shopId: string;
  conversationId: string;
  kind: AnswerKind;
  /** The buyer's messages this answer replied to (untrusted text). */
  question: string[];
  text: string;
  escalationId: string | null;
  outboxIds: string[];
  /** From the outbox items: any failed or blocked → failed, any dropped for a person's reply → superseded, all sent → sent, otherwise sending. */
  status: AnswerStatus;
  createdAt: string;
}

export type NewAnswer = Omit<Answer, 'id' | 'shopId' | 'status' | 'createdAt'>;

interface Row {
  id: string;
  shop_id: string;
  conversation_id: string;
  kind: AnswerKind;
  question_json: string;
  text: string;
  escalation_id: string | null;
  outbox_ids_json: string;
  created_at: string;
  statuses: string | null;
}

const SELECT = `SELECT a.*, c.shop_id,
  (SELECT group_concat(o.status) FROM outbox o WHERE o.id IN (SELECT value FROM json_each(a.outbox_ids_json))) AS statuses
  FROM answers a JOIN conversations c ON c.id = a.conversation_id JOIN shops s ON s.id = c.shop_id AND s.deleted_at IS NULL`;

function statusOf(statuses: string | null): AnswerStatus {
  const all = statuses ? statuses.split(',') : [];
  if (all.some((s) => s === 'failed' || s === 'blocked')) return 'failed';
  if (all.includes('superseded')) return 'superseded';
  return all.length > 0 && all.every((s) => s === 'sent') ? 'sent' : 'sending';
}

const toAnswer = (r: Row): Answer => ({
  id: r.id,
  shopId: r.shop_id,
  conversationId: r.conversation_id,
  kind: r.kind,
  question: JSON.parse(r.question_json) as string[],
  text: r.text,
  escalationId: r.escalation_id,
  outboxIds: JSON.parse(r.outbox_ids_json) as string[],
  status: statusOf(r.statuses),
  createdAt: r.created_at,
});

/** The answer history (spec §6.8 Lịch sử trả lời). Holding messages and the operator's own inbox replies are not answers. */
export class AnswersStore {
  private readonly now: () => Date;

  constructor(
    private readonly db: Database,
    now?: () => Date,
  ) {
    this.now = now ?? (() => new Date());
  }

  record(a: NewAnswer): string {
    const id = randomUUID();
    this.db
      .prepare('INSERT INTO answers (id, conversation_id, kind, question_json, text, escalation_id, outbox_ids_json, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)')
      .run(id, a.conversationId, a.kind, JSON.stringify(a.question), a.text, a.escalationId, JSON.stringify(a.outboxIds), this.now().toISOString());
    return id;
  }

  get(id: string): Answer | null {
    const row = this.db.prepare(`${SELECT} WHERE a.id = ?`).get(id) as Row | undefined;
    return row ? toAnswer(row) : null;
  }

  /** Newest first, live shops only. */
  list(f: { shopId?: string; kind?: AnswerKind; sinceIso?: string; limit: number }): Answer[] {
    const where: string[] = [];
    const args: unknown[] = [];
    const add = (clause: string, value: unknown) => {
      where.push(clause);
      args.push(value);
    };
    if (f.shopId) add('c.shop_id = ?', f.shopId);
    if (f.kind) add('a.kind = ?', f.kind);
    if (f.sinceIso) add('a.created_at >= ?', f.sinceIso);
    const sql = `${SELECT} ${where.length ? `WHERE ${where.join(' AND ')}` : ''} ORDER BY a.created_at DESC, a.rowid DESC LIMIT ?`;
    return (this.db.prepare(sql).all(...args, f.limit) as Row[]).map(toAnswer);
  }
}
