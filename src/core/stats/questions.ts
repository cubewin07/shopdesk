import type { Database } from '../store/db';
import type { ChatSyncStore } from './chat-sync-store';
import type { FigureScope } from './sources';
import type { QuestionTopic } from './topic-names';
import { questionsIn } from './topics';

export interface QuestionCounts {
  /** Chats in which a buyer wrote something. */
  chats: number;
  /** Most asked first; topics nobody asked about are left out. A chat can be in several. */
  topics: { topic: QuestionTopic; chats: number }[];
}

export interface AskedChat {
  conversationId: string;
  shopId: string;
  buyerName: string;
  /** The buyer's newest message about it: untrusted text. */
  text: string;
  at: string;
}

const iso = (t: number) => new Date(t).toISOString();

/** What buyers ask about most, by the word lists in config/topics. Read-only. */
export class Questions {
  constructor(
    private readonly db: Database,
    private readonly chats: ChatSyncStore,
  ) {}

  /** Null when no shop in scope has readable chats. */
  counts(scope: FigureScope): QuestionCounts | null {
    const read = new Set(this.chats.reads().map((r) => r.shopId));
    if (!scope.shopIds.some((id) => read.has(id))) return null;
    const all = new Set<string>();
    const by = new Map<QuestionTopic, Set<string>>();
    for (const m of this.messages(scope)) {
      all.add(m.conversationId);
      for (const topic of questionsIn(m.text)) by.set(topic, (by.get(topic) ?? new Set()).add(m.conversationId));
    }
    return { chats: all.size, topics: [...by].map(([topic, chats]) => ({ topic, chats: chats.size })).sort((a, b) => b.chats - a.chats) };
  }

  /** The chats behind one count, newest first. */
  about(topic: QuestionTopic, scope: FigureScope, limit: number): AskedChat[] {
    const out = new Map<string, AskedChat>();
    for (const m of this.messages(scope)) if (out.size < limit && !out.has(m.conversationId) && questionsIn(m.text).includes(topic)) out.set(m.conversationId, m);
    return [...out.values()];
  }

  private messages(scope: FigureScope): AskedChat[] {
    return this.db
      .prepare(
        `SELECT m.conversation_id AS conversationId, c.shop_id AS shopId, COALESCE(c.buyer_name, c.buyer_id, c.platform_conversation_id) AS buyerName, m.text, m.sent_at AS at
         FROM messages m JOIN conversations c ON c.id = m.conversation_id AND c.counterpart = 'buyer' JOIN shops s ON s.id = c.shop_id AND s.deleted_at IS NULL
         WHERE m.sender = 'buyer' AND m.text IS NOT NULL AND m.sent_at >= ? AND m.sent_at < ? AND c.shop_id IN (${scope.shopIds.map(() => '?').join(', ')})
         ORDER BY m.sent_at DESC, m.rowid DESC`,
      )
      .all(iso(scope.from), iso(scope.to), ...scope.shopIds) as AskedChat[];
  }
}
