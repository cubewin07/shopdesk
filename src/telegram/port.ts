import type { InlineKeyboard } from './cards';

/** What OwnerBot needs from Telegram. The grammY adapter implements it; tests record calls. */
export interface TelegramPort {
  /** Sends an HTML message and returns its message id. `replyTo` quotes an earlier message. */
  send(chatId: string, text: string, keyboard?: InlineKeyboard | null, opts?: { forceReply?: boolean; replyTo?: number }): Promise<number>;
  edit(chatId: string, messageId: number, text: string, keyboard?: InlineKeyboard | null): Promise<void>;
  answer(callbackId: string, text?: string): Promise<void>;
}

export type ChatType = 'private' | 'group' | 'supergroup' | 'channel';

/** A Telegram update, reduced to what the bot handles. Chat IDs are strings (they exceed 2^31). */
export type Incoming =
  | { kind: 'message'; chatId: string; chatType: ChatType; name: string; text: string }
  | { kind: 'callback'; id: string; chatId: string; chatType: ChatType; messageId: number; data: string };
