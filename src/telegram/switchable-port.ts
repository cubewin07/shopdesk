import type { InlineKeyboard } from './cards';
import type { TelegramPort } from './port';

/**
 * Lets the bot and notifier be built once while the real Telegram connection comes and goes
 * (token added, changed or removed). With no live connection every call fails with `telegram_off`.
 */
export class SwitchablePort implements TelegramPort {
  private target: TelegramPort | null = null;

  use(target: TelegramPort | null): void {
    this.target = target;
  }

  get live(): boolean {
    return this.target !== null;
  }

  send(chatId: string, text: string, keyboard?: InlineKeyboard | null, opts?: { forceReply?: boolean; replyTo?: number }): Promise<number> {
    return this.current().send(chatId, text, keyboard, opts);
  }

  edit(chatId: string, messageId: number, text: string, keyboard?: InlineKeyboard | null): Promise<void> {
    return this.current().edit(chatId, messageId, text, keyboard);
  }

  answer(callbackId: string, text?: string): Promise<void> {
    return this.current().answer(callbackId, text);
  }

  private current(): TelegramPort {
    if (!this.target) throw new Error('telegram_off');
    return this.target;
  }
}
