import { Bot, GrammyError, HttpError } from 'grammy';
import type { InlineKeyboard } from './cards';
import type { ChatType, Incoming, TelegramPort } from './port';

export interface GrammyBot {
  port: TelegramPort;
  username: string;
  stop(): Promise<void>;
}

const TOKEN_SHAPED = /\d{5,15}:[A-Za-z0-9_-]{30,}/g;
const redact = (err: unknown) => String(err instanceof Error ? err.message : err).replace(TOKEN_SHAPED, '[token]');

const markup = (keyboard: InlineKeyboard | null | undefined) => ({ inline_keyboard: (keyboard ?? []).map((row) => row.map((b) => ({ text: b.text, callback_data: b.data }))) });

/**
 * The owner bot over Telegram long polling (spec §6.7: no public URL or server). The only file that
 * imports grammY. `apiRoot` points tests at a fake Bot API. Errors never carry the token.
 */
/** Why long polling ended on its own: another instance took over the bot, or anything else. */
export type PollingStopReason = 'conflict' | 'error';

export interface GrammyBotOptions {
  token: string;
  apiRoot?: string;
  onUpdate: (u: Incoming) => Promise<void>;
  log: (msg: string) => void;
  /** Long polling ended with an error (never called after a deliberate `stop()`). Incoming updates no longer arrive. */
  onStopped?: (reason: PollingStopReason) => void;
}

export async function startGrammyBot(opts: GrammyBotOptions): Promise<GrammyBot> {
  const bot = new Bot(opts.token, opts.apiRoot ? { client: { apiRoot: opts.apiRoot } } : {});
  // One getMe without grammY's endless network retries, so an unreachable API fails fast.
  try {
    bot.botInfo = await bot.api.getMe();
  } catch (err) {
    opts.log(`telegram getMe failed: ${redact(err)}${err instanceof HttpError ? ` (${redact(err.error)})` : ''}`);
    throw new Error(err instanceof GrammyError && (err.error_code === 401 || err.error_code === 404) ? 'invalid_token' : 'telegram_unreachable');
  }

  bot.on('message:text', async (ctx) => {
    const from = ctx.from;
    const name = [from?.first_name, from?.last_name].filter(Boolean).join(' ') || ('title' in ctx.chat ? (ctx.chat.title ?? '') : '');
    await opts.onUpdate({ kind: 'message', chatId: String(ctx.chat.id), chatType: ctx.chat.type as ChatType, name, text: ctx.message.text });
  });
  bot.on('callback_query:data', async (ctx) => {
    const message = ctx.callbackQuery.message;
    if (!message) return void (await ctx.answerCallbackQuery());
    await opts.onUpdate({ kind: 'callback', id: ctx.callbackQuery.id, chatId: String(message.chat.id), chatType: message.chat.type as ChatType, messageId: message.message_id, data: ctx.callbackQuery.data });
  });
  bot.catch((err) => opts.log(`telegram update failed: ${redact(err.error)}`));

  let stopping = false;
  void bot.start({ allowed_updates: ['message', 'callback_query'] }).catch((err: unknown) => {
    if (stopping) return;
    opts.log(`telegram polling stopped: ${redact(err)}`);
    opts.onStopped?.(err instanceof GrammyError && err.error_code === 409 ? 'conflict' : 'error');
  });

  const html = { parse_mode: 'HTML' as const, link_preview_options: { is_disabled: true } };
  const port: TelegramPort = {
    async send(chatId, text, keyboard, o) {
      const msg = await bot.api.sendMessage(chatId, text, {
        ...html,
        ...(keyboard ? { reply_markup: markup(keyboard) } : o?.forceReply ? { reply_markup: { force_reply: true as const } } : {}),
        ...(o?.replyTo ? { reply_parameters: { message_id: o.replyTo, allow_sending_without_reply: true } } : {}),
      });
      return msg.message_id;
    },
    async edit(chatId, messageId, text, keyboard) {
      try {
        await bot.api.editMessageText(chatId, messageId, text, { ...html, reply_markup: markup(keyboard) });
      } catch (err) {
        if (err instanceof GrammyError && err.description.includes('message is not modified')) return;
        throw err;
      }
    },
    async answer(callbackId, text) {
      await bot.api.answerCallbackQuery(callbackId, text ? { text } : {});
    },
  };

  return {
    port,
    username: bot.botInfo.username ?? '',
    stop: async () => {
      stopping = true;
      if (bot.isRunning()) await bot.stop().catch(() => {});
    },
  };
}
