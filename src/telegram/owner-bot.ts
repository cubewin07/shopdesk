import type { AuditLog } from '../core/audit';
import type { DutyHolder } from '../core/duty';
import { shopStage, type Shop } from '../core/domain';
import type { EscalationsStore } from '../core/escalations/escalations-store';
import type { EventBus } from '../core/events';
import type { HandbookScope, HandbookStore } from '../core/handbooks/handbook-store';
import type { InboxStore } from '../core/inbox/inbox-store';
import type { OrdersStore } from '../core/orders/orders-store';
import type { ActResult, OperatorAction, ReplyService } from '../core/replies/reply-service';
import type { Settings } from '../core/settings';
import { platformBadge, reasonLabels, shopStageName, shopStatus } from '../shared/labels.vi';
import { escapeHtml, renderCard, type CardData } from './cards';
import type { PairingCodes } from './pairing';
import type { Incoming, TelegramPort } from './port';
import { tg } from './strings.vi';
import type { TelegramStore } from './telegram-store';

export interface OwnerBotDeps {
  port: TelegramPort;
  store: TelegramStore;
  pairing: PairingCodes;
  replies: ReplyService;
  escalations: EscalationsStore;
  inbox: InboxStore;
  orders: OrdersStore;
  shops: { list(): Shop[]; get(id: string): Shop | null };
  handbooks: HandbookStore;
  settings: Settings;
  audit: AuditLog;
  bus: EventBus;
  /** Whether Claude's duty session is waiting for events right now, and when it last did. */
  duty: () => { onDuty: boolean; lastActivityAt: string | null };
  roster: { holder(shopId: string): DutyHolder };
  now?: () => Date;
}

type MessageIn = Extract<Incoming, { kind: 'message' }>;
type CallbackIn = Extract<Incoming, { kind: 'callback' }>;

const COMMAND = /^\/([a-z_]+)(?:@\w+)?(?:\s+([\s\S]*))?$/i;
const CALLBACK = /^a:(send|edit|instr|ign|mem):([A-Za-z0-9-]{1,40})$/;
const AWAIT_MS = 15 * 60_000;
const ACTION: Record<'send' | 'edit' | 'instr' | 'ign', OperatorAction> = { send: 'send', edit: 'edit', instr: 'instruct', ign: 'ignore' };

const hhmm = (iso: string) => new Date(iso).toLocaleTimeString('vi-VN', { hour: '2-digit', minute: '2-digit' });

/** The owner's Telegram bot (spec §6.7): pairing, allow-list, commands and escalation cards. */
export class OwnerBot {
  private readonly remembered = new Set<string>();
  /** Per chat: the escalation the owner is typing an edit or instruction for. */
  private readonly awaiting = new Map<string, { escalationId: string; action: 'edit' | 'instruct'; at: number }>();

  constructor(private readonly d: OwnerBotDeps) {}

  async handle(u: Incoming): Promise<void> {
    // Buyer data never goes to groups or channels, even ones a paired owner is in.
    if (u.chatType !== 'private') return;
    if (u.kind === 'callback') {
      if (!this.d.store.isAllowed(u.chatId)) return this.d.port.answer(u.id, tg.noPermission);
      return this.onCallback(u);
    }
    const m = COMMAND.exec(u.text.trim());
    const cmd = m?.[1]?.toLowerCase() ?? null;
    const arg = m?.[2]?.trim() ?? '';
    if (!this.d.store.isAllowed(u.chatId)) {
      if (cmd === 'start') await this.pair(u, arg);
      return;
    }
    if (cmd === null) return this.onText(u);
    return this.onCommand(u, cmd);
  }

  cardData(escalationId: string): CardData | null {
    const escalation = this.d.escalations.get(escalationId);
    const shop = escalation ? this.d.shops.get(escalation.shopId) : null;
    if (!escalation || !shop) return null;
    return {
      escalation,
      shopName: shop.displayName,
      platform: shop.platform,
      source: shop.source,
      buyerName: this.d.inbox.get(escalation.conversationId)?.buyerName ?? '',
      buyerTexts: this.d.escalations.buyerTexts(escalation.id),
      orders: this.d.orders.forConversation(escalation.conversationId).map((o) => ({
        platformOrderId: o.platformOrderId,
        status: o.status,
        total: o.total,
        items: o.items.map((i) => `${i.name} ×${i.quantity}`).join(', '),
      })),
      remembered: this.remembered.has(escalation.id),
    };
  }

  /** Sends the card to every paired chat and remembers each message. */
  async sendCard(escalationId: string): Promise<void> {
    for (const chat of this.d.store.chats()) await this.sendCardTo(chat.chatId, escalationId);
  }

  /** Edits the cards already sent to chats that are still paired; sends them if there are none. */
  async refreshCards(escalationId: string): Promise<void> {
    const cards = this.d.store.cardsFor(escalationId).filter((c) => this.d.store.isAllowed(c.chatId));
    if (cards.length === 0) return this.sendCard(escalationId);
    const data = this.cardData(escalationId);
    if (!data) return;
    const { text, keyboard } = renderCard(data);
    for (const c of cards) await this.d.port.edit(c.chatId, c.messageId, text, keyboard);
  }

  private async sendCardTo(chatId: string, escalationId: string): Promise<void> {
    const data = this.cardData(escalationId);
    if (!data) return;
    const { text, keyboard } = renderCard(data);
    this.d.store.saveCard(escalationId, chatId, await this.d.port.send(chatId, text, keyboard));
  }

  private reply(chatId: string, text: string): Promise<number> {
    return this.d.port.send(chatId, text);
  }

  private now(): number {
    return (this.d.now?.() ?? new Date()).getTime();
  }

  /** Card buttons: Gửi and Bỏ qua act at once; Sửa and Bảo Claude wait for the owner's text. */
  private async onCallback(u: CallbackIn): Promise<void> {
    this.awaiting.delete(u.chatId);
    const m = CALLBACK.exec(u.data);
    if (!m) return this.d.port.answer(u.id, tg.actions.stale);
    const [, kind, id] = m as unknown as [string, 'send' | 'edit' | 'instr' | 'ign' | 'mem', string];
    if (kind === 'mem') return this.remember(u, id);
    const esc = this.d.escalations.get(id);
    if (!esc || esc.status !== 'pending') return this.settled(u.chatId, u.id, id, { status: 'invalid', error: 'not_pending' }, ACTION[kind]);
    if (kind === 'edit' || kind === 'instr') {
      const action = ACTION[kind] as 'edit' | 'instruct';
      this.awaiting.set(u.chatId, { escalationId: id, action, at: this.now() });
      await this.d.port.answer(u.id);
      const buyer = escapeHtml(this.d.inbox.get(esc.conversationId)?.buyerName ?? '');
      await this.d.port.send(u.chatId, action === 'edit' ? tg.actions.promptEdit(buyer) : tg.actions.promptInstruct(buyer), null, { forceReply: true });
      return;
    }
    const action = ACTION[kind];
    return this.settled(u.chatId, u.id, id, this.d.replies.act(id, action, undefined, { by: 'owner' }), action);
  }

  /** Plain text from a paired chat: the owner's edit or instruction, if one is awaited. */
  private async onText(u: MessageIn): Promise<void> {
    const waiting = this.awaiting.get(u.chatId);
    if (!waiting || this.now() - waiting.at > AWAIT_MS) {
      this.awaiting.delete(u.chatId);
      await this.reply(u.chatId, tg.plainText);
      return;
    }
    const res = this.d.replies.act(waiting.escalationId, waiting.action, u.text, { by: 'owner' });
    if (res.status !== 'blocked') this.awaiting.delete(u.chatId);
    await this.settled(u.chatId, null, waiting.escalationId, res, waiting.action);
  }

  /** Tells the owner how an action went and brings the card up to date. */
  private async settled(chatId: string, callbackId: string | null, escalationId: string, res: ActResult, action: OperatorAction): Promise<void> {
    const say = async (text: string) => (callbackId ? this.d.port.answer(callbackId, text) : void (await this.reply(chatId, text)));
    switch (res.status) {
      case 'done':
        await say(tg.actions.done[action]);
        break;
      case 'blocked':
        if (callbackId) await this.d.port.answer(callbackId);
        await this.reply(chatId, tg.actions.blocked(escapeHtml(reasonLabels(res.reasons.join(',')))));
        return;
      case 'stale':
        await say(tg.actions.buyerWroteAgain);
        break;
      case 'invalid':
        await say(tg.actions.errors[res.error] ?? tg.actions.stale);
        break;
    }
    await this.refreshCards(escalationId);
  }

  /** 📌 Ghi nhớ: the owner's answer becomes a handbook proposal for the shop (spec §6.5). Never applied automatically. */
  private async remember(u: CallbackIn, id: string): Promise<void> {
    const esc = this.d.escalations.get(id);
    if (!esc || (esc.status !== 'sent_edited' && esc.status !== 'instructed') || !esc.ownerText) return this.d.port.answer(u.id, tg.actions.nothingToRemember);
    if (this.remembered.has(id)) return this.d.port.answer(u.id, tg.actions.alreadyRemembered);
    this.remembered.add(id);
    this.d.handbooks.propose(`shop:${esc.shopId}` as HandbookScope, esc.ownerText, tg.actions.rememberReason);
    await this.d.port.answer(u.id, tg.actions.remembered);
    await this.refreshCards(id);
  }

  private async pair(u: MessageIn, code: string): Promise<void> {
    if (!code) {
      await this.reply(u.chatId, tg.pairing.howTo);
      return;
    }
    if (this.d.pairing.consume(code) !== 'ok') {
      await this.reply(u.chatId, tg.pairing.invalid);
      return;
    }
    this.d.store.addChat(u.chatId, u.name);
    this.d.audit.record({ actor: 'owner', action: 'telegram.paired', details: { chatId: u.chatId, name: u.name } });
    this.d.bus.emit({ type: 'telegram.changed' });
    await this.reply(u.chatId, `${tg.pairing.paired}\n\n${tg.help}`);
  }

  private async onCommand(u: MessageIn, cmd: string): Promise<void> {
    switch (cmd) {
      case 'status':
        return void (await this.reply(u.chatId, this.statusText()));
      case 'pause':
      case 'resume': {
        const paused = cmd === 'pause';
        this.d.settings.setPaused(paused);
        this.d.audit.record({ actor: 'owner', action: paused ? 'claude.paused' : 'claude.resumed', details: { via: 'telegram' } });
        return void (await this.reply(u.chatId, paused ? tg.paused : tg.resumed));
      }
      case 'pending': {
        const pending = this.d.escalations.pending();
        if (pending.length === 0) return void (await this.reply(u.chatId, tg.noPending));
        for (const e of pending) await this.sendCardTo(u.chatId, e.id);
        return;
      }
      case 'cancel':
        this.awaiting.delete(u.chatId);
        return void (await this.reply(u.chatId, tg.actions.cancelled));
      default:
        return void (await this.reply(u.chatId, tg.help));
    }
  }

  private statusText(): string {
    const shops = this.d.shops.list();
    const duty = this.d.duty();
    const lines = [
      tg.status.title,
      this.d.settings.isPaused() ? tg.status.paused : tg.status.running,
      duty.onDuty ? tg.status.onDuty : tg.status.offDuty(duty.lastActivityAt ? hhmm(duty.lastActivityAt) : null),
      tg.status.counts(this.d.escalations.pending().length, this.d.inbox.list({ view: 'needs_reply' }).length),
      '',
      ...(shops.length ? shops.map((s) => `${platformBadge[s.platform]} ${escapeHtml(s.displayName)} · ${shopStageName[shopStage(s)]} · ${shopStatus[s.status]}${this.d.roster.holder(s.id) === 'autopilot' ? ` · ${tg.status.autopilotShop}` : ''}`) : [tg.status.noShops]),
    ];
    return lines.join('\n');
  }
}
