import { DutyRoster } from '../core/duty';
import { replyFixture } from '../core/replies/test-helpers';
import type { InlineKeyboard } from './cards';
import { OwnerBot } from './owner-bot';
import { PairingCodes } from './pairing';
import type { Incoming, TelegramPort } from './port';
import { TelegramStore } from './telegram-store';

export class RecordingPort implements TelegramPort {
  sent: { chatId: string; text: string; keyboard: InlineKeyboard | null; forceReply: boolean; replyTo: number | null; messageId: number }[] = [];
  edits: { chatId: string; messageId: number; text: string; keyboard: InlineKeyboard | null }[] = [];
  answers: { id: string; text: string | undefined }[] = [];
  /** When true, send and edit reject like an unreachable Telegram. */
  failing = false;
  private nextId = 100;

  async send(chatId: string, text: string, keyboard?: InlineKeyboard | null, opts?: { forceReply?: boolean; replyTo?: number }): Promise<number> {
    if (this.failing) throw new Error('network down');
    const messageId = ++this.nextId;
    this.sent.push({ chatId, text, keyboard: keyboard ?? null, forceReply: opts?.forceReply ?? false, replyTo: opts?.replyTo ?? null, messageId });
    return messageId;
  }

  async edit(chatId: string, messageId: number, text: string, keyboard?: InlineKeyboard | null): Promise<void> {
    if (this.failing) throw new Error('network down');
    this.edits.push({ chatId, messageId, text, keyboard: keyboard ?? null });
  }

  async answer(id: string, text?: string): Promise<void> {
    this.answers.push({ id, text });
  }

  textsTo(chatId: string): string[] {
    return this.sent.filter((m) => m.chatId === chatId).map((m) => m.text);
  }
}

/** replyFixture() plus a Telegram owner bot talking to a RecordingPort. */
export function telegramFixture() {
  const clock = { now: new Date() };
  const now = () => clock.now;
  const f = replyFixture({ now });
  const port = new RecordingPort();
  const store = new TelegramStore(f.db, now);
  const pairing = new PairingCodes(now);
  const duty = { onDuty: false, lastActivityAt: null as string | null };
  const roster = new DutyRoster(f.settings, f.bus);
  const bot = new OwnerBot({
    port,
    store,
    pairing,
    replies: f.replies,
    escalations: f.escalations,
    inbox: f.inbox,
    orders: f.orders,
    shops: f.repo,
    handbooks: f.handbooks,
    settings: f.settings,
    audit: f.audit,
    bus: f.bus,
    duty: () => duty,
    roster,
    now,
  });
  let cb = 0;
  const pm = (text: string, chatId = '42', chatType: Incoming['chatType'] = 'private', name = 'Bố') => bot.handle({ kind: 'message', chatId, chatType, name, text });
  const tap = (data: string, chatId = '42', messageId = 1, chatType: Incoming['chatType'] = 'private') => bot.handle({ kind: 'callback', id: `cb${++cb}`, chatId, chatType, messageId, data });
  const pair = async (chatId = '42') => pm(`/start ${pairing.issue().code}`, chatId);
  const advance = (minutes: number) => {
    clock.now = new Date(clock.now.getTime() + minutes * 60_000);
  };
  return { ...f, clock, advance, port, store, pairing, duty, roster, bot, pm, tap, pair };
}
