import { randomUUID } from 'node:crypto';
import type { Conversation, Counterpart, Message, MessageKind, Sender } from '../../connectors/types';
import type { Platform } from '../domain';
import type { Database } from '../store/db';

/** Of 127 stored greetings, 125 came within 3 s of the buyer's message (2026-12-30). */
const AUTOMATIC_MS = 3000;

export type InboxView = 'all' | 'unread' | 'needs_reply' | 'waiting_owner';
export type ConversationState = 'open' | 'waiting_owner' | 'handled';
export interface InboxFilter {
  view: InboxView;
  shopId?: string;
  limit?: number;
}

export interface InboxItem {
  id: string;
  shopId: string;
  platformConversationId: string;
  buyerId: string | null;
  buyerName: string;
  lastMessageAt: string | null;
  lastMessageFrom: Sender | null;
  lastText: string | null;
  /** Kind of the newest message, so a photo or card can be previewed when it has no text. */
  lastKind?: MessageKind | null;
  unreadCount: number;
  needsReply: boolean;
  state: ConversationState;
  counterpart: Counterpart;
}

export interface StoredMessage {
  id: string;
  platformMessageId: string;
  sender: Sender;
  kind: MessageKind;
  text: string | null;
  sentAt: string;
  origin: 'observed' | 'sent_by_app';
  /** Its photo's shape, when ShopDesk can load it; set for the app's own screens only. */
  photo?: { width: number; height: number };
}

/** What a platform sent along with a message, as it was received: validate before use. */
export interface MessageMedia {
  shopId: string;
  platform: Platform;
  kind: MessageKind;
  payload: unknown;
}

export interface ConversationStats {
  lastBuyerMessageAt: string | null;
  sellerMessagesSinceBuyer: number;
  latestBuyerMessageId: string | null;
  latestMessageId: string | null;
}

const SELLER: Sender[] = ['seller_human', 'seller_ai'];

interface ItemRow {
  id: string;
  shop_id: string;
  platform_conversation_id: string;
  buyer_id: string | null;
  buyer_name: string | null;
  last_message_at: string | null;
  last_message_from: Sender | null;
  last_text: string | null;
  last_kind: MessageKind | null;
  unread_count: number;
  needs_reply: number;
  state: InboxItem['state'];
  counterpart: Counterpart;
}

const ITEM_SELECT = `
  SELECT c.*,
    (SELECT m.text FROM messages m WHERE m.conversation_id = c.id ORDER BY m.sent_at DESC, m.rowid DESC LIMIT 1) AS last_text,
    (SELECT m.kind FROM messages m WHERE m.conversation_id = c.id ORDER BY m.sent_at DESC, m.rowid DESC LIMIT 1) AS last_kind
  FROM conversations c JOIN shops s ON s.id = c.shop_id AND s.deleted_at IS NULL`;

const toItem = (r: ItemRow): InboxItem => ({
  id: r.id,
  shopId: r.shop_id,
  platformConversationId: r.platform_conversation_id,
  buyerId: r.buyer_id,
  buyerName: r.buyer_name ?? r.buyer_id ?? r.platform_conversation_id,
  lastMessageAt: r.last_message_at,
  lastMessageFrom: r.last_message_from,
  lastText: r.last_text,
  lastKind: r.last_kind,
  unreadCount: r.unread_count,
  needsReply: r.needs_reply === 1,
  state: r.state,
  counterpart: r.counterpart,
});

/** Unified inbox storage (spec §6.3). Pure: no Electron, no connector calls. */
export class InboxStore {
  constructor(private readonly db: Database) {}

  ingestConversation(shopId: string, c: Conversation): string {
    const id = this.ensureConversation(shopId, c.platformConversationId);
    this.db.prepare('UPDATE conversations SET buyer_id = ?, buyer_name = ? WHERE id = ?').run(c.buyerId, c.buyerName, id);
    if (c.counterpart === 'non_buyer') {
      // Never answered by Claude, never waiting for a reply (decision 2026-12-21).
      this.db.prepare("UPDATE conversations SET counterpart = 'non_buyer', state = 'handled', unread_count = 0 WHERE id = ?").run(id);
      this.recompute(id);
    }
    return id;
  }

  /**
   * The shop's greeting and other messages its platform sends by itself: Shopee and TikTok label them as a
   * person's. No person answers within AUTOMATIC_MS, so one that does is automatic when another buyer of
   * the shop got the same words that fast, or when it is a card of a kind we don't know. What ShopDesk
   * itself sends there is not.
   */
  private isAutomatic(shopId: string, conversationId: string, m: Message): boolean {
    if (m.sender !== 'seller_human' || (m.text ? false : m.kind !== 'other')) return false;
    const fast = (msg: string) => `EXISTS (SELECT 1 FROM messages b WHERE b.conversation_id = ${msg}.conversation_id AND b.sender = 'buyer'
      AND (julianday(${msg}.sent_at) - julianday(b.sent_at)) * 86400000 BETWEEN -1 AND ${AUTOMATIC_MS})`;
    const now = this.db.prepare(`SELECT ${fast('m')} AS fast FROM (SELECT ? AS conversation_id, ? AS sent_at) m`).get(conversationId, m.sentAt) as { fast: number };
    if (!now.fast) return false;
    if (!m.text) return true;
    if (this.db.prepare("SELECT 1 FROM outbox WHERE conversation_id = ? AND trim(text) = trim(?) AND status IN ('sending','sent')").get(conversationId, m.text)) return false;
    return (
      this.db
        .prepare(`SELECT 1 FROM messages m WHERE m.shop_id = ? AND m.conversation_id <> ? AND m.sender IN ('seller_human','platform_bot') AND m.origin = 'observed' AND m.text = ? AND ${fast('m')} LIMIT 1`)
        .get(shopId, conversationId, m.text) !== undefined
    );
  }

  ingestMessage(shopId: string, m: Message, opts: { origin?: StoredMessage['origin'] } = {}): { conversationId: string; inserted: boolean } {
    return this.db.transaction(() => {
      const conversationId = this.ensureConversation(shopId, m.platformConversationId);
      const sender = this.isAutomatic(shopId, conversationId, m) ? 'platform_bot' : m.sender;
      const res = this.db
        .prepare(
          `INSERT OR IGNORE INTO messages (id, shop_id, conversation_id, platform_message_id, sender, kind, text, payload_json, sent_at, origin)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        )
        .run(randomUUID(), shopId, conversationId, m.platformMessageId, sender, m.kind, m.text, m.payload === undefined ? null : JSON.stringify(m.payload), m.sentAt, opts.origin ?? 'observed');
      const inserted = res.changes > 0;
      if (inserted) {
        if (m.sender === 'buyer') {
          // A buyer writing again after "no reply needed" needs an answer again (Review Focus 2).
          this.db
            .prepare(
              "UPDATE conversations SET unread_count = CASE WHEN counterpart = 'buyer' THEN unread_count + 1 ELSE 0 END, state = CASE WHEN state = 'handled' AND counterpart = 'buyer' THEN 'open' ELSE state END WHERE id = ?",
            )
            .run(conversationId);
        }
        this.recompute(conversationId);
      }
      return { conversationId, inserted };
    })();
  }

  /** Relabel a message the app sent (it arrives first as an observed echo). */
  setSender(shopId: string, platformMessageId: string, sender: Sender): void {
    const row = this.db.prepare('SELECT conversation_id FROM messages WHERE shop_id = ? AND platform_message_id = ?').get(shopId, platformMessageId) as
      | { conversation_id: string }
      | undefined;
    if (!row) return;
    this.db.prepare("UPDATE messages SET sender = ?, origin = 'sent_by_app' WHERE shop_id = ? AND platform_message_id = ?").run(sender, shopId, platformMessageId);
    this.recompute(row.conversation_id);
  }

  setState(conversationId: string, state: ConversationState, note?: string): void {
    if (note === undefined) this.db.prepare('UPDATE conversations SET state = ? WHERE id = ?').run(state, conversationId);
    else this.db.prepare('UPDATE conversations SET state = ?, note = ? WHERE id = ?').run(state, note, conversationId);
    this.recompute(conversationId);
  }

  /** Buyer messages after the shop's last (human or AI) reply; all buyer messages if it never replied. */
  buyerMessagesSinceShopReply(conversationId: string): StoredMessage[] {
    const msgs = this.messages(conversationId, 1000);
    let lastSeller = -1;
    msgs.forEach((m, i) => {
      if (SELLER.includes(m.sender)) lastSeller = i;
    });
    return msgs.slice(lastSeller + 1).filter((m) => m.sender === 'buyer');
  }

  /**
   * Chats kept under ids the shop's connector doesn't use (imported earlier from another source) get no
   * new messages and can't be answered here, so nobody waits in them. One with a draft is left to the owner.
   */
  retireUnreachable(shopId: string, reachable: (platformConversationId: string) => boolean): number {
    const rows = this.db.prepare("SELECT id, platform_conversation_id AS pid FROM conversations WHERE shop_id = ? AND state = 'open'").all(shopId) as { id: string; pid: string }[];
    const gone = rows.filter((r) => !reachable(r.pid));
    for (const r of gone) {
      this.setState(r.id, 'handled');
      this.markRead(r.id);
    }
    return gone.length;
  }

  /** True when something in it was unread. */
  markRead(conversationId: string): boolean {
    return this.db.prepare('UPDATE conversations SET unread_count = 0 WHERE id = ? AND unread_count > 0').run(conversationId).changes > 0;
  }

  /** The owner wants to come back to it. True when it was read until now. */
  markUnread(conversationId: string): boolean {
    return this.db.prepare('UPDATE conversations SET unread_count = 1 WHERE id = ? AND unread_count = 0').run(conversationId).changes > 0;
  }

  get(conversationId: string): InboxItem | null {
    const row = this.db.prepare(`${ITEM_SELECT} WHERE c.id = ?`).get(conversationId) as ItemRow | undefined;
    return row ? toItem(row) : null;
  }

  list(filter: InboxFilter): InboxItem[] {
    const where: string[] = [];
    const args: unknown[] = [];
    if (filter.view === 'unread') where.push('c.unread_count > 0');
    if (filter.view === 'needs_reply') where.push('c.needs_reply = 1');
    if (filter.view === 'waiting_owner') where.push("c.state = 'waiting_owner'");
    if (filter.shopId) {
      where.push('c.shop_id = ?');
      args.push(filter.shopId);
    }
    const sql = `${ITEM_SELECT} ${where.length ? `WHERE ${where.join(' AND ')}` : ''} ORDER BY c.last_message_at DESC, c.rowid DESC LIMIT ?`;
    return (this.db.prepare(sql).all(...args, filter.limit ?? 200) as ItemRow[]).map(toItem);
  }

  counts(shopId?: string): Record<InboxView, number> {
    const where = shopId ? 'WHERE c.shop_id = ?' : '';
    const args = shopId ? [shopId] : [];
    const row = this.db
      .prepare(
        `SELECT
           COUNT(*) AS all_count,
           COALESCE(SUM(CASE WHEN c.unread_count > 0 THEN 1 ELSE 0 END), 0) AS unread_count,
           COALESCE(SUM(CASE WHEN c.needs_reply = 1 THEN 1 ELSE 0 END), 0) AS needs_reply_count,
           COALESCE(SUM(CASE WHEN c.state = 'waiting_owner' THEN 1 ELSE 0 END), 0) AS waiting_owner_count
         FROM conversations c
         JOIN shops s ON s.id = c.shop_id AND s.deleted_at IS NULL
         ${where}`,
      )
      .get(...args) as { all_count: number; unread_count: number; needs_reply_count: number; waiting_owner_count: number };
    return {
      all: row.all_count,
      unread: row.unread_count,
      needs_reply: row.needs_reply_count,
      waiting_owner: row.waiting_owner_count,
    };
  }

  /** The same counts for each shop that has conversations, by shop id. */
  countsByShop(): Record<string, Record<InboxView, number>> {
    const ids = this.db.prepare('SELECT DISTINCT c.shop_id AS id FROM conversations c JOIN shops s ON s.id = c.shop_id AND s.deleted_at IS NULL').all() as { id: string }[];
    return Object.fromEntries(ids.map(({ id }) => [id, this.counts(id)]));
  }

  messages(conversationId: string, limit = 200): StoredMessage[] {
    const rows = this.db
      .prepare(
        `SELECT * FROM (SELECT id, platform_message_id, sender, kind, text, sent_at, origin, rowid AS r FROM messages
         WHERE conversation_id = ? ORDER BY sent_at DESC, rowid DESC LIMIT ?) ORDER BY sent_at, r`,
      )
      .all(conversationId, limit) as {
      id: string;
      platform_message_id: string;
      sender: Sender;
      kind: MessageKind;
      text: string | null;
      sent_at: string;
      origin: StoredMessage['origin'];
    }[];
    return rows.map((r) => ({ id: r.id, platformMessageId: r.platform_message_id, sender: r.sender, kind: r.kind, text: r.text, sentAt: r.sent_at, origin: r.origin }));
  }

  messageMedia(messageId: string): MessageMedia | null {
    const row = this.db
      .prepare('SELECT m.shop_id, s.platform, m.kind, m.payload_json FROM messages m JOIN shops s ON s.id = m.shop_id AND s.deleted_at IS NULL WHERE m.id = ?')
      .get(messageId) as { shop_id: string; platform: Platform; kind: MessageKind; payload_json: string | null } | undefined;
    return row ? { shopId: row.shop_id, platform: row.platform, kind: row.kind, payload: row.payload_json === null ? null : JSON.parse(row.payload_json) } : null;
  }

  stats(conversationId: string): ConversationStats {
    const msgs = this.messages(conversationId, 1000);
    let lastBuyerIdx = -1;
    msgs.forEach((m, i) => {
      if (m.sender === 'buyer') lastBuyerIdx = i;
    });
    const lastBuyer = lastBuyerIdx >= 0 ? msgs[lastBuyerIdx]! : null;
    return {
      lastBuyerMessageAt: lastBuyer?.sentAt ?? null,
      sellerMessagesSinceBuyer: msgs.slice(lastBuyerIdx + 1).filter((m) => SELLER.includes(m.sender)).length,
      latestBuyerMessageId: lastBuyer?.platformMessageId ?? null,
      latestMessageId: msgs.at(-1)?.platformMessageId ?? null,
    };
  }

  shopOf(conversationId: string): { shopId: string; platformConversationId: string } | null {
    const row = this.db.prepare('SELECT shop_id, platform_conversation_id FROM conversations WHERE id = ?').get(conversationId) as
      | { shop_id: string; platform_conversation_id: string }
      | undefined;
    return row ? { shopId: row.shop_id, platformConversationId: row.platform_conversation_id } : null;
  }

  private ensureConversation(shopId: string, platformConversationId: string): string {
    this.db
      .prepare('INSERT OR IGNORE INTO conversations (id, shop_id, platform_conversation_id) VALUES (?, ?, ?)')
      .run(randomUUID(), shopId, platformConversationId);
    return (this.db.prepare('SELECT id FROM conversations WHERE shop_id = ? AND platform_conversation_id = ?').get(shopId, platformConversationId) as { id: string }).id;
  }

  private recompute(conversationId: string): void {
    const last = this.db
      .prepare('SELECT sender, sent_at FROM messages WHERE conversation_id = ? ORDER BY sent_at DESC, rowid DESC LIMIT 1')
      .get(conversationId) as { sender: Sender; sent_at: string } | undefined;
    const lastReal = this.db
      .prepare("SELECT sender FROM messages WHERE conversation_id = ? AND sender NOT IN ('platform_bot','system') ORDER BY sent_at DESC, rowid DESC LIMIT 1")
      .get(conversationId) as { sender: Sender } | undefined;
    this.db
      .prepare(
        `UPDATE conversations SET last_message_at = ?, last_message_from = ?,
           unread_count = CASE WHEN ? IN ('seller_human', 'seller_ai') THEN 0 ELSE unread_count END,
           needs_reply = CASE WHEN state = 'open' AND counterpart = 'buyer' AND ? = 'buyer' THEN 1 ELSE 0 END
         WHERE id = ?`,
      )
      .run(last?.sent_at ?? null, last?.sender ?? null, lastReal?.sender ?? null, lastReal?.sender ?? null, conversationId);
  }
}
