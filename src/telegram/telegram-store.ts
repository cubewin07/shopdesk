import type { Database } from '../core/store/db';

export interface PairedChat {
  chatId: string;
  name: string;
  pairedAt: string;
}

/** Allow-listed Telegram chats (spec §6.7) and the escalation cards sent to them. */
export class TelegramStore {
  private readonly now: () => Date;

  constructor(
    private readonly db: Database,
    now?: () => Date,
  ) {
    this.now = now ?? (() => new Date());
  }

  chats(): PairedChat[] {
    return this.db.prepare('SELECT chat_id AS chatId, name, paired_at AS pairedAt FROM telegram_chats ORDER BY paired_at, chat_id').all() as PairedChat[];
  }

  isAllowed(chatId: string): boolean {
    return this.db.prepare('SELECT 1 FROM telegram_chats WHERE chat_id = ?').get(chatId) !== undefined;
  }

  addChat(chatId: string, name: string): void {
    this.db
      .prepare('INSERT INTO telegram_chats (chat_id, name, paired_at) VALUES (?, ?, ?) ON CONFLICT(chat_id) DO UPDATE SET name = excluded.name')
      .run(chatId, name, this.now().toISOString());
  }

  removeChat(chatId: string): boolean {
    return this.db.prepare('DELETE FROM telegram_chats WHERE chat_id = ?').run(chatId).changes > 0;
  }

  cardsFor(escalationId: string): { chatId: string; messageId: number }[] {
    return this.db.prepare('SELECT chat_id AS chatId, message_id AS messageId FROM telegram_cards WHERE escalation_id = ? ORDER BY chat_id').all(escalationId) as {
      chatId: string;
      messageId: number;
    }[];
  }

  saveCard(escalationId: string, chatId: string, messageId: number): void {
    this.db
      .prepare('INSERT INTO telegram_cards (escalation_id, chat_id, message_id) VALUES (?, ?, ?) ON CONFLICT(escalation_id, chat_id) DO UPDATE SET message_id = excluded.message_id')
      .run(escalationId, chatId, messageId);
  }
}
