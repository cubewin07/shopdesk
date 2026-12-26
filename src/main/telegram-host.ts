import type { AuditLog } from '../core/audit';
import type { EventBus } from '../core/events';
import { secretKeys, type SecretStore } from '../core/secrets';
import type { TelegramStatus } from '../shared/ipc';
import type { GrammyBot, GrammyBotOptions } from '../telegram/grammy-port';
import type { PairingCodes } from '../telegram/pairing';
import type { Incoming } from '../telegram/port';
import type { SwitchablePort } from '../telegram/switchable-port';
import type { TelegramStore } from '../telegram/telegram-store';

export const TELEGRAM_TOKEN = /^\d{5,15}:[A-Za-z0-9_-]{30,64}$/;
const KNOWN_ERRORS = new Set(['invalid_token', 'telegram_unreachable']);
const RETRY_MS = 60_000;

export interface TelegramHostOptions {
  secrets: SecretStore;
  store: TelegramStore;
  pairing: PairingCodes;
  port: SwitchablePort;
  audit: AuditLog;
  bus: EventBus;
  makeBot: (opts: GrammyBotOptions) => Promise<GrammyBot>;
  onUpdate: (u: Incoming) => Promise<void>;
  /** Test-only override of the Bot API root (SHOPDESK_TELEGRAM_API_ROOT). */
  apiRoot?: string;
  log: (msg: string) => void;
}

/** Owns the Telegram bot's lifecycle and its token (SecretStore only; never logged, audited or returned). */
export class TelegramHost {
  private bot: GrammyBot | null = null;
  private state: TelegramStatus['state'] = 'off';
  private error: string | null = null;
  private retry: ReturnType<typeof setTimeout> | null = null;

  constructor(private readonly o: TelegramHostOptions) {}

  async start(): Promise<void> {
    await this.stop();
    const token = this.o.secrets.get(secretKeys.telegramToken);
    if (!token) return this.set('off', null);
    this.set('starting', null);
    try {
      let bot: GrammyBot | null = null;
      const onStopped = () => {
        if (bot && this.bot === bot) this.pollingStopped();
      };
      bot = await this.o.makeBot({ token, apiRoot: this.o.apiRoot, onUpdate: this.o.onUpdate, log: this.o.log, onStopped });
      this.bot = bot;
      this.o.port.use(this.bot.port);
      this.set('running', null);
      this.o.log(`telegram bot @${this.bot.username} running`);
    } catch (err) {
      const msg = err instanceof Error ? err.message : '';
      const code = KNOWN_ERRORS.has(msg) ? msg : 'telegram_error';
      this.set('error', code);
      this.o.log(`telegram failed to start: ${code}`);
      if (code === 'telegram_unreachable') this.retry = setTimeout(() => void this.start(), RETRY_MS);
    }
  }

  /**
   * Incoming updates stopped (e.g. 409 while an old instance still polls): say so, then try again.
   * Sending needs no polling, so the port stays live: drafts and alerts keep reaching the owner.
   */
  private pollingStopped(): void {
    this.set('error', 'telegram_polling_stopped');
    this.o.log('telegram polling stopped; retrying in a minute');
    this.retry = setTimeout(() => void this.start(), RETRY_MS);
  }

  async setToken(token: string): Promise<void> {
    if (!TELEGRAM_TOKEN.test(token)) throw new Error('invalid_token_format');
    this.o.secrets.set(secretKeys.telegramToken, token);
    this.o.audit.record({ actor: 'operator', action: 'telegram.token_set' });
    await this.start();
  }

  async clearToken(): Promise<void> {
    await this.stop();
    this.o.secrets.delete(secretKeys.telegramToken);
    this.o.audit.record({ actor: 'operator', action: 'telegram.token_cleared' });
    this.set('off', null);
  }

  status(): TelegramStatus {
    return {
      configured: this.o.secrets.get(secretKeys.telegramToken) !== null,
      state: this.state,
      botUsername: this.state === 'running' ? (this.bot?.username ?? null) : null,
      error: this.error,
      chats: this.o.store.chats(),
    };
  }

  isRunning(): boolean {
    return this.state === 'running';
  }

  /** Messages can go out, even while another program is taking the incoming ones. */
  canSend(): boolean {
    return this.o.port.live;
  }

  pairingCode(): { code: string; expiresAt: string } {
    return this.o.pairing.issue();
  }

  removeChat(chatId: string): void {
    if (this.o.store.removeChat(chatId)) {
      this.o.audit.record({ actor: 'operator', action: 'telegram.unpaired', details: { chatId } });
      this.o.bus.emit({ type: 'telegram.changed' });
    }
  }

  async sendTest(): Promise<{ sent: number; error: string | null }> {
    if (!this.isRunning()) return { sent: 0, error: 'not_running' };
    let sent = 0;
    for (const chat of this.o.store.chats()) {
      try {
        await this.o.port.send(chat.chatId, '✅ ShopDesk đã kết nối với Telegram. Các mục cần duyệt và cảnh báo sẽ gửi về đây.');
        sent++;
      } catch {
        return { sent, error: 'send_failed' };
      }
    }
    return { sent, error: null };
  }

  async stop(): Promise<void> {
    if (this.retry) clearTimeout(this.retry);
    this.retry = null;
    this.o.port.use(null);
    const bot = this.bot;
    this.bot = null;
    if (bot) await bot.stop();
  }

  private set(state: TelegramStatus['state'], error: string | null): void {
    this.state = state;
    this.error = error;
    this.o.bus.emit({ type: 'telegram.changed' });
  }
}
