import { z } from 'zod';
import type { Conversation, Message, Sender } from '../types';
import { KINDS, textOf } from './map';

const Id = z.union([z.number(), z.string().min(1)]).transform(String);

/** One entry of `POST /webchat/api/v1.2/mini/conversations` (docs/platforms/shopee.md → Q4). */
const ListedConversationSchema = z
  .object({
    id: z.string().min(1),
    to_id: Id,
    to_name: z.string(),
    shop_id: Id,
    unread_count: z.number(),
    latest_message_from_id: Id,
    last_message_time_nano: z.string().regex(/^\d{16,}$/),
  })
  .passthrough();

/** One message of `GET /webchat/api/v1.2/mini/conversations/<id>/messages`. */
const HistoryMessageSchema = z
  .object({
    id: z.string().min(1),
    conversation_id: z.string().min(1),
    shop_id: Id,
    to_shop_id: Id,
    type: z.string(),
    content: z.unknown(),
    created_timestamp: z.number(),
    faq_info: z.object({ is_faq_reply: z.boolean().optional() }).passthrough().nullish(),
    msg_tag: z.object({ is_chatbot_session: z.boolean().optional() }).passthrough().nullish(),
  })
  .passthrough();
type HistoryMessage = z.infer<typeof HistoryMessageSchema>;

const issues = (e: z.ZodError) => e.issues.map((i) => i.path.join('.') || 'body').join(', ');

/** Nanoseconds since the epoch, as a decimal string, to an ISO time (millisecond precision). */
const fromNano = (nano: string) => new Date(Number(nano.slice(0, -6))).toISOString();

export function mapConversationList(json: unknown, shopId: string): { ok: true; conversations: Conversation[] } | { ok: false; error: string } {
  const parsed = z.array(ListedConversationSchema).safeParse(json);
  if (!parsed.success) return { ok: false, error: `shopee conversation list: ${issues(parsed.error)}` };
  const conversations = parsed.data
    .filter((c) => c.shop_id === shopId)
    .map((c) => ({
      platformConversationId: c.id,
      buyerId: c.to_id,
      buyerName: c.to_name,
      lastMessageAt: fromNano(c.last_message_time_nano),
      lastMessageFrom: (c.latest_message_from_id === c.to_id ? 'buyer' : 'seller_human') as Sender,
      unreadCount: c.unread_count,
    }));
  return { ok: true, conversations };
}

/**
 * Shopee's chat code counts a message as the shop's own when `to_shop_id !== shop_id` (the
 * conversation's shop); history has no `send_by_yourself`. Shop-side FAQ and chatbot replies are
 * Shopee's bot.
 */
function senderOf(m: HistoryMessage): Sender {
  if (m.to_shop_id === m.shop_id) return 'buyer';
  return m.faq_info?.is_faq_reply || m.msg_tag?.is_chatbot_session ? 'platform_bot' : 'seller_human';
}

export function mapHistory(json: unknown, conversationId: string, shopId: string): { ok: true; messages: Message[] } | { ok: false; error: string } {
  const parsed = z.array(HistoryMessageSchema).safeParse(json);
  if (!parsed.success) return { ok: false, error: `shopee history: ${issues(parsed.error)}` };
  const stray = parsed.data.find((m) => m.conversation_id !== conversationId || m.shop_id !== shopId);
  if (stray) return { ok: false, error: 'shopee history: message from another conversation or shop' };
  const messages = parsed.data
    .map((m): Message => {
      const kind = KINDS[m.type] ?? 'other';
      return {
        platformMessageId: m.id,
        platformConversationId: m.conversation_id,
        sender: senderOf(m),
        kind,
        text: textOf(kind, m.content),
        payload: kind === 'text' ? undefined : m.content,
        sentAt: new Date(m.created_timestamp * 1000).toISOString(),
      };
    })
    .sort((a, b) => a.sentAt.localeCompare(b.sentAt) || a.platformMessageId.localeCompare(b.platformMessageId));
  return { ok: true, messages };
}
