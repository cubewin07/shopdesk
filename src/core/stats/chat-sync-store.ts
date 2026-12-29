import type { Conversation } from '../../connectors/types';
import type { Database } from '../store/db';

export interface ChatRead {
  shopId: string;
  /** Chats before this moment may be missing. */
  completeFrom: string;
  syncedAt: string;
}

/** Which shops' chats ShopDesk reads, and from when it holds them. A shop that is missing was never read. */
export class ChatSyncStore {
  constructor(private readonly db: Database) {}

  /**
   * Starts one read of a shop's newest chats; call the result with the list once they are all stored.
   * The list reaches back to its oldest chat. If that is before the newest message ShopDesk already had,
   * nothing is missing in between and the older start still holds.
   */
  start(shopId: string, at = new Date()): (chats: readonly Pick<Conversation, 'lastMessageAt'>[]) => void {
    const known = (this.db.prepare('SELECT MAX(sent_at) AS t FROM messages WHERE shop_id = ?').get(shopId) as { t: string | null }).t;
    return (chats) => {
      const before = this.db.prepare('SELECT complete_from FROM chat_sync WHERE shop_id = ?').get(shopId) as { complete_from: string } | undefined;
      const from = chats.reduce((min, c) => (c.lastMessageAt < min ? c.lastMessageAt : min), at.toISOString());
      // An empty list proves nothing about what is already stored.
      const joins = before && (chats.length === 0 || (known !== null && from <= known));
      const completeFrom = joins && before.complete_from < from ? before.complete_from : from;
      this.db
        .prepare('INSERT INTO chat_sync (shop_id, complete_from, synced_at) VALUES (?, ?, ?) ON CONFLICT (shop_id) DO UPDATE SET complete_from = excluded.complete_from, synced_at = excluded.synced_at')
        .run(shopId, completeFrom, at.toISOString());
    };
  }

  reads(): ChatRead[] {
    return (this.db.prepare('SELECT shop_id, complete_from, synced_at FROM chat_sync').all() as { shop_id: string; complete_from: string; synced_at: string }[]).map((r) => ({
      shopId: r.shop_id,
      completeFrom: r.complete_from,
      syncedAt: r.synced_at,
    }));
  }
}
