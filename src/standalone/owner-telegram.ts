import { randomBytes } from 'node:crypto';
import { z } from 'zod';
import type { SendResult } from '../connectors/types';
import type { ChatPlatform } from './prompt';
import { explainSendError } from './send-error';

/** One escalation card on the owner's Telegram: which chat it is about and the suggested reply. */
export interface OwnerCard {
  id: string;
  platform: ChatPlatform;
  smShopId: string;
  shopName: string;
  localId: string;
  buyerName: string;
  draft: string;
  productIds: string[];
  status: 'open' | 'sent';
  /** Telegram messages showing this card, as "chatId:messageId". */
  messages: string[];
}

const CardSchema = z.object({
  id: z.string(),
  platform: z.enum(['shopee', 'tiktok']),
  smShopId: z.string(),
  shopName: z.string(),
  localId: z.string(),
  buyerName: z.string(),
  draft: z.string(),
  productIds: z.array(z.string()),
  status: z.enum(['open', 'sent']),
  messages: z.array(z.string()),
});

/** Recent cards, oldest dropped first; saved as JSON by the runner so buttons work after a restart. */
export class CardStore {
  private cards: OwnerCard[] = [];

  constructor(private readonly max = 300) {}

  static fromJSON(json: unknown, max?: number): CardStore {
    const store = new CardStore(max);
    const parsed = z.array(CardSchema).safeParse(json);
    if (parsed.success) store.cards = parsed.data.slice(-store.max);
    return store;
  }

  toJSON(): OwnerCard[] {
    return this.cards;
  }

  add(c: Omit<OwnerCard, 'id' | 'status' | 'messages'>): OwnerCard {
    const card: OwnerCard = { ...c, id: randomBytes(6).toString('base64url'), status: 'open', messages: [] };
    this.cards.push(card);
    if (this.cards.length > this.max) this.cards.splice(0, this.cards.length - this.max);
    return card;
  }

  linkMessage(cardId: string, chatId: string, messageId: number): void {
    this.get(cardId)?.messages.push(`${chatId}:${messageId}`);
  }

  get(id: string): OwnerCard | undefined {
    return this.cards.find((c) => c.id === id);
  }

  byMessage(chatId: string, messageId: number): OwnerCard | undefined {
    const key = `${chatId}:${messageId}`;
    return this.cards.find((c) => c.messages.includes(key));
  }
}

export interface OwnerDeps {
  /** Chat ids paired with the bot; everything else is ignored. */
  owners: string[];
  cards: CardStore;
  /** Through the ShopManager connector of the card's shop. fresh: refuse a stale reply. */
  send(card: OwnerCard, text: string, opts: { fresh: boolean }): Promise<SendResult>;
  /** The card's product cards after the reply; returns the ids that failed. */
  sendProductCards(card: OwnerCard): Promise<string[]>;
  guard(platform: ChatPlatform, text: string): { ok: boolean; reasons: string[] };
  answerCallback(callbackId: string, text: string): Promise<void>;
  reply(chatId: string, replyToMessageId: number, text: string): Promise<void>;
  clearButtons(chatId: string, messageId: number): Promise<void>;
  /** Called after a card changes, to save the store. */
  saved?(): void;
}

const UpdateSchema = z.object({
  callback_query: z
    .object({
      id: z.string(),
      data: z.string().optional(),
      message: z.object({ message_id: z.number(), chat: z.object({ id: z.number() }) }).optional(),
    })
    .optional(),
  message: z
    .object({
      message_id: z.number(),
      text: z.string().optional(),
      chat: z.object({ id: z.number() }),
      reply_to_message: z.object({ message_id: z.number() }).optional(),
    })
    .optional(),
});

const NOT_SENT: Record<string, string> = {
  stale_buyer_wrote: 'Khách vừa nhắn thêm nên gợi ý có thể không còn đúng. Anh trả lời (reply) tin này để gửi nội dung khác.',
  stale_shop_replied: 'Shop đã trả lời khách rồi nên không gửi gợi ý nữa.',
  dry_run: 'Đang chạy thử (không có --send) nên không gửi cho khách.',
  unknown_conversation: 'Không tìm thấy cuộc chat này trong AutoShopee.',
};
function why(error: string): string {
  if (NOT_SENT[error]) return NOT_SENT[error];
  const e = explainSendError(error);
  return `${e.why}. ${e.todo}`;
}

/** One Telegram update from the bot: a ✅ tap on a card, or a reply to a card. */
export async function handleOwnerUpdate(raw: unknown, d: OwnerDeps): Promise<void> {
  const u = UpdateSchema.safeParse(raw);
  if (!u.success) return;
  const { callback_query: cb, message: msg } = u.data;

  if (cb?.message && cb.data?.startsWith('send:')) {
    const chatId = String(cb.message.chat.id);
    if (!d.owners.includes(chatId)) return;
    const card = d.cards.get(cb.data.slice(5));
    if (!card) return d.answerCallback(cb.id, 'Thẻ này đã cũ, anh trả lời khách trong Shop Manager.');
    if (card.status === 'sent') return d.answerCallback(cb.id, 'Gợi ý này đã gửi rồi.');
    if (!card.draft.trim()) return d.answerCallback(cb.id, 'Không có gợi ý để gửi. Anh trả lời (reply) tin này để gửi.');
    const r = await d.send(card, card.draft, { fresh: true });
    if (!r.ok) {
      await d.answerCallback(cb.id, 'Chưa gửi.');
      return d.reply(chatId, cb.message.message_id, `⚠️ Chưa gửi cho khách ${card.buyerName}. ${why(r.error)}`);
    }
    card.status = 'sent';
    d.saved?.();
    const failed = await d.sendProductCards(card);
    await d.answerCallback(cb.id, '✅ Đã gửi cho khách.');
    await d.clearButtons(chatId, cb.message.message_id);
    return d.reply(chatId, cb.message.message_id, `✅ Đã gửi gợi ý cho khách ${card.buyerName}.${failed.length ? `\n⚠️ Chưa gửi được thẻ sản phẩm ${failed.join(', ')}: anh gửi tay trong Shop Manager.` : ''}`);
  }

  if (msg?.text) {
    const chatId = String(msg.chat.id);
    if (!d.owners.includes(chatId)) return;
    const card = msg.reply_to_message ? d.cards.byMessage(chatId, msg.reply_to_message.message_id) : undefined;
    if (!card) return d.reply(chatId, msg.message_id, 'Muốn gửi cho khách nào, anh bấm Trả lời (reply) vào thẻ 🔔 của khách đó rồi gõ nội dung.');
    const text = msg.text.trim();
    const g = d.guard(card.platform, text);
    if (!g.ok) return d.reply(chatId, msg.message_id, `⛔ Không gửi: tin có ${g.reasons.join(', ')} (sàn có thể phạt). Anh sửa lại rồi gửi.`);
    const r = await d.send(card, text, { fresh: false });
    if (!r.ok) return d.reply(chatId, msg.message_id, `⚠️ Chưa gửi cho khách ${card.buyerName}. ${why(r.error)}`);
    card.status = 'sent';
    d.saved?.();
    return d.reply(chatId, msg.message_id, `✅ Đã gửi cho khách ${card.buyerName}.`);
  }
}
