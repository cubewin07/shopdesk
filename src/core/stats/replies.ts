import type { MessageKind, Sender } from '../../connectors/types';
import type { Database } from '../store/db';
import type { ChatSyncStore } from './chat-sync-store';
import { authorsOf, type ReplyAuthor, type SentRow, type ShopMessage } from './reply-authors';
import type { FigureScope, ReplyFigures } from './sources';
import { isClosing } from './topics';
import { HOUR_MS, vnDayStart } from './vn-time';

/** From a buyer's first unanswered message to the first real reply (overview-money design §6). */
export interface Wait {
  shopId: string;
  conversationId: string;
  /** Epoch ms, like the other times here. */
  from: number;
  /** The buyer's newest message in this wait. */
  lastAsked: number;
  /** Null: nobody has answered. */
  until: number | null;
  by: 'claude' | 'people' | null;
}

export interface ReplyCount {
  /** Messages from buyers. */
  received: number;
  figures: ReplyFigures;
}
export interface ReplyReport {
  /** Null when no shop in scope has readable chats. */
  total: ReplyCount | null;
  /** In the order asked for; null for a shop whose chats aren't read. */
  shops: { shopId: string; count: ReplyCount | null }[];
  /** One per column of the period; null for time still to come. */
  columns: { at: string; count: ReplyCount | null }[];
  /** Hours 0 to 23 in Vietnam, by when the buyer asked. */
  hours: ReplyCount[];
}

interface Asked {
  shopId: string;
  at: number;
}
interface History {
  waits: Wait[];
  asked: Asked[];
}

interface MessageRow {
  shop_id: string;
  conversation_id: string;
  state: string;
  platform_message_id: string;
  sender: Sender;
  kind: MessageKind;
  /** Of a buyer's message only when it is short enough to be a closing word. */
  text: string | null;
  sent_at: string;
}

const BUYER_CHATS = "SELECT c.id FROM conversations c JOIN shops s ON s.id = c.shop_id AND s.deleted_at IS NULL WHERE c.counterpart = 'buyer'";
/** Chats where a buyer may still be waiting. After a "please wait" message the inbox no longer says so. */
const MAY_WAIT = `${BUYER_CHATS} AND c.state <> 'handled' AND c.last_message_at >= ?
  AND (c.needs_reply = 1 OR c.state = 'waiting_owner' OR EXISTS (SELECT 1 FROM escalations e WHERE e.conversation_id = c.id AND e.holding_sent = 1))`;

/** Longer than any closing word, emoji included. */
const MAX_CLOSING = 60;
const asksNothing = (r: MessageRow) => r.kind === 'sticker' || (r.kind === 'text' && r.text !== null && isClosing(r.text));
const isShop = (s: Sender) => s === 'seller_human' || s === 'seller_ai';

function median(sorted: readonly number[]): number | null {
  if (sorted.length === 0) return null;
  const mid = sorted.length >> 1;
  return sorted.length % 2 ? sorted[mid]! : Math.round((sorted[mid - 1]! + sorted[mid]!) / 2);
}

function figuresOf(waits: readonly Wait[]): ReplyFigures {
  const took = (by?: Wait['by']) => waits.flatMap((w) => (w.until !== null && (!by || w.by === by) ? [w.until - w.from] : [])).sort((a, b) => a - b);
  const all = took();
  const [claude, people] = [took('claude'), took('people')];
  return {
    asked: waits.length,
    answered: all.length,
    medianMs: median(all),
    averageMs: all.length ? Math.round(all.reduce((s, n) => s + n, 0) / all.length) : null,
    claude: { answered: claude.length, medianMs: median(claude) },
    people: { answered: people.length, medianMs: median(people) },
  };
}

/** A chat's messages and "no reply needed" marks, oldest first, turned into waits. */
function waitsOf(rows: readonly MessageRow[], sent: readonly SentRow[], handled: readonly number[]): Wait[] {
  const messages = rows.map((r): ShopMessage => ({ platformMessageId: r.platform_message_id, sender: r.sender, text: r.text, at: Date.parse(r.sent_at) }));
  const fromShop = messages.filter((m) => isShop(m.sender));
  const authors = new Map<ShopMessage, ReplyAuthor>(authorsOf(fromShop, sent).map((a, i) => [fromShop[i]!, a]));
  const { shop_id: shopId, conversation_id: conversationId, state } = rows[0]!;
  const out: Wait[] = [];
  let open: Wait | null = null;
  /** Nobody waits, and the last to say something that counts was the shop. */
  let shopSpoke = false;
  for (const [i, m] of messages.entries()) {
    // Someone decided that what the buyer had said so far needs no reply.
    if (open && handled.some((h) => h >= open!.lastAsked && h < m.at)) open = null;
    if (m.sender === 'buyer') {
      if (open) open.lastAsked = m.at;
      else if (shopSpoke && asksNothing(rows[i]!)) continue;
      else open = { shopId, conversationId, from: m.at, lastAsked: m.at, until: null, by: null };
      shopSpoke = false;
      continue;
    }
    shopSpoke = true;
    const author = authors.get(m);
    if (!open || !author || author === 'holding') continue;
    out.push({ ...open, until: m.at, by: author });
    open = null;
  }
  if (open && state !== 'handled') out.push(open);
  return out;
}

/** How fast buyers get an answer, from the stored messages. Read-only. */
export class ReplyStats {
  private cached: { changes: number; history: History } | null = null;

  constructor(
    private readonly db: Database,
    private readonly chats: ChatSyncStore,
  ) {}

  /** For `ServiceSource`. */
  replies(scope: FigureScope): ReplyFigures | null {
    return this.count(scope)?.figures ?? null;
  }

  /** `edges`: the start of each column, then the end of the last one (`PeriodWindow.edges`). */
  report(scope: FigureScope, edges: readonly number[]): ReplyReport {
    const total = this.count(scope);
    const read = new Set(this.chats.reads().map((r) => r.shopId));
    const within = <T extends Asked | Wait>(list: readonly T[], at: (x: T) => number) => list.filter((x) => scope.shopIds.includes(x.shopId) && read.has(x.shopId) && at(x) >= scope.from && at(x) < scope.to);
    const waits = within(this.history().waits, (w) => w.from);
    const asked = within(this.history().asked, (m) => m.at);
    const pick = (test: (at: number) => boolean): ReplyCount => ({ received: asked.filter((m) => test(m.at)).length, figures: figuresOf(waits.filter((w) => test(w.from))) });
    const hourOf = (t: number) => Math.floor((t - vnDayStart(t)) / HOUR_MS);
    return {
      total,
      shops: scope.shopIds.map((shopId) => ({ shopId, count: this.count({ ...scope, shopIds: [shopId] }) })),
      columns: edges.slice(0, -1).map((from, i) => ({ at: new Date(from).toISOString(), count: total && from < scope.to ? pick((t) => t >= from && t < edges[i + 1]!) : null })),
      hours: Array.from({ length: 24 }, (_, h) => pick((t) => hourOf(t) === h)),
    };
  }

  /** Buyers nobody has answered yet, longest wait first. Chats silent since before `since` are left out. */
  open(since: number): Wait[] {
    return this.read(MAY_WAIT, [new Date(since).toISOString()])
      .waits.filter((w) => w.until === null)
      .sort((a, b) => a.from - b.from);
  }

  private count(scope: FigureScope): ReplyCount | null {
    const reads = new Map(this.chats.reads().map((r) => [r.shopId, r]));
    const shopIds = new Set(scope.shopIds.filter((id) => reads.has(id)));
    if (shopIds.size === 0) return null;
    const { waits, asked } = this.history();
    const since = [...shopIds].map((id) => reads.get(id)!.completeFrom).reduce((a, b) => (a > b ? a : b));
    return {
      received: asked.filter((m) => shopIds.has(m.shopId) && m.at >= scope.from && m.at < scope.to).length,
      figures: {
        ...figuresOf(waits.filter((w) => shopIds.has(w.shopId) && w.from >= scope.from && w.from < scope.to)),
        completeFrom: Date.parse(since) > scope.from ? since : null,
        unread: scope.shopIds.filter((id) => !reads.has(id)),
      },
    };
  }

  /** Every wait of every shop. Tổng quan asks many times in a row, so it is worked out once per change of the data. */
  private history(): History {
    const { changes } = this.db.prepare('SELECT total_changes() AS changes').get() as { changes: number };
    if (this.cached?.changes !== changes) this.cached = { changes, history: this.read(BUYER_CHATS, []) };
    return this.cached.history;
  }

  private read(chats: string, args: readonly unknown[]): History {
    const sent = this.sentRows(chats, args);
    const handled = new Map<string, number[]>();
    for (const h of this.db
      .prepare(`SELECT conversation_id AS id, ts FROM audit_log WHERE action IN ('conversation.handled', 'escalation.ignored') AND conversation_id IN (${chats})`)
      .iterate(...args) as Iterable<{ id: string; ts: string }>)
      handled.set(h.id, [...(handled.get(h.id) ?? []), Date.parse(h.ts)]);
    const history: History = { waits: [], asked: [] };
    let chat: MessageRow[] = [];
    const finish = () => {
      if (chat.length === 0) return;
      const id = chat[0]!.conversation_id;
      history.waits.push(...waitsOf(chat, sent.get(id) ?? [], handled.get(id) ?? []));
      chat = [];
    };
    const messages = this.db
      .prepare(
        `SELECT m.shop_id, m.conversation_id, k.state, m.platform_message_id, m.sender, m.kind, CASE WHEN m.sender <> 'buyer' OR length(m.text) <= ${MAX_CLOSING} THEN m.text END AS text, m.sent_at
         FROM messages m JOIN conversations k ON k.id = m.conversation_id
         WHERE m.conversation_id IN (${chats}) AND m.sender IN ('buyer', 'seller_human', 'seller_ai')
         ORDER BY m.conversation_id, m.sent_at, m.rowid`,
      )
      .iterate(...args) as Iterable<MessageRow>;
    for (const m of messages) {
      if (chat.length > 0 && chat[0]!.conversation_id !== m.conversation_id) finish();
      chat.push(m);
      if (m.sender === 'buyer') history.asked.push({ shopId: m.shop_id, at: Date.parse(m.sent_at) });
    }
    finish();
    return history;
  }

  /**
   * What ShopDesk sent, or may have sent, in these chats. The "please wait" message goes out as `ai_auto`
   * like Claude's answers; it is the one that isn't in the answer history, sent while its escalation was open.
   */
  private sentRows(chats: string, args: readonly unknown[]): Map<string, SentRow[]> {
    const rows = this.db
      .prepare(
        `SELECT o.conversation_id AS chat, o.platform_message_id AS id, o.text, o.origin, o.created_at, o.sent_at,
           o.origin = 'ai_auto'
             AND EXISTS (SELECT 1 FROM escalations e WHERE e.conversation_id = o.conversation_id AND e.holding_sent = 1 AND e.created_at <= o.created_at AND (e.resolved_at IS NULL OR e.resolved_at >= o.created_at))
             AND NOT EXISTS (SELECT 1 FROM answers a, json_each(a.outbox_ids_json) j WHERE a.conversation_id = o.conversation_id AND j.value = o.id) AS holding
         FROM outbox o
         WHERE o.conversation_id IN (${chats}) AND (o.status IN ('sending', 'sent') OR (o.status = 'failed' AND o.error IN ('unconfirmed', 'interrupted')))
         ORDER BY o.created_at, o.rowid`,
      )
      .iterate(...args) as Iterable<{ chat: string; id: string | null; text: string; origin: string; created_at: string; sent_at: string | null; holding: number }>;
    const out = new Map<string, SentRow[]>();
    for (const r of rows) {
      const list = out.get(r.chat) ?? [];
      out.set(r.chat, list);
      list.push({
        platformMessageId: r.id,
        text: r.text,
        author: r.holding ? 'holding' : r.origin === 'ai_auto' || r.origin === 'ai_after_instruction' ? 'claude' : 'people',
        createdAt: Date.parse(r.created_at),
        sentAt: r.sent_at === null ? null : Date.parse(r.sent_at),
      });
    }
    return out;
  }
}
