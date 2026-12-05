import { z } from 'zod';
import { CHANNELS } from '../shared/ipc';
import type { IpcMainLike } from './ipc';
import { TELEGRAM_TOKEN, type TelegramHost } from './telegram-host';

const Token = z.string().trim().regex(TELEGRAM_TOKEN);
const ChatId = z.string().regex(/^-?\d{1,20}$/);

/** Settings → Telegram: token in, status and pairing out. The token is never sent back. */
export function registerTelegramIpc(ipc: IpcMainLike, host: TelegramHost): void {
  ipc.handle(CHANNELS.telegramStatus, () => host.status());
  ipc.handle(CHANNELS.telegramSetToken, (_e, token) => host.setToken(Token.parse(token)));
  ipc.handle(CHANNELS.telegramClearToken, () => host.clearToken());
  ipc.handle(CHANNELS.telegramPairingCode, () => host.pairingCode());
  ipc.handle(CHANNELS.telegramRemoveChat, (_e, chatId) => host.removeChat(ChatId.parse(chatId)));
  ipc.handle(CHANNELS.telegramSendTest, () => host.sendTest());
}
