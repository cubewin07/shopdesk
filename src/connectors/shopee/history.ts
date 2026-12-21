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
    user_role: z.number().optional(),
    opposite_user_role: z.number().optional(),
  })
  .passthrough();

/**
 * Who is on the other side (docs/platforms/shopee.md → Q13, 2026-12-22 census of Kimcook's list): every
 * buyer chat was user_role 2 / opposite_user_role 1 (we sell, they buy); every promotion from another
 * shop and every growth-service spam chat was 0 / 0. Any other pair is left unset, so the store keeps
 * treating the chat as a buyer's and nothing a buyer wrote is hidden.
 */
function counterpartOf(c: { user_role?: number; opposite_user_role?: number }): Conversation['counterpart'] {
  if (c.user_role === 2 && c.opposite_user_role === 1) return 'buyer';
  if (c.user_role === 0 && c.opposite_user_role === 0) return 'non_buyer';
  return undefined;
}

/** One message of `GET /webchat/api/v1.2/mini/conversations/<id>/messages`. */
const HistoryMessageSchema = z
  .object({
    id: z.string().min(1),
    conversation_id: z.string().min(1),
    from_shop_id: Id,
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
      ...(counterpartOf(c) ? { counterpart: counterpartOf(c) } : {}),
    }));
  return { ok: true, conversations };
}

/**
 * Shopee's chat code counts a message as the shop's own when `to_shop_id` differs from the
 * conversation's shop, which is ours (history has no `send_by_yourself`). Shop-side FAQ and chatbot
 * replies are Shopee's bot. In a chat with another shop, that shop is the counterpart.
 */
function senderOf(m: HistoryMessage, shopId: string): Sender {
  if (m.to_shop_id === shopId) return 'buyer';
  return m.faq_info?.is_faq_reply || m.msg_tag?.is_chatbot_session ? 'platform_bot' : 'seller_human';
}

/** Which of our assumptions a page breaks, as counts only: no IDs, names or text. */
function shapeOf(list: HistoryMessage[], conversationId: string, shopId: string) {
  const count = (f: (m: HistoryMessage) => boolean) => list.filter(f).length;
  return {
    messages: list.length,
    conversation_matches: count((m) => m.conversation_id === conversationId),
    to_shop_is_ours: count((m) => m.to_shop_id === shopId),
    from_shop_is_ours: count((m) => m.from_shop_id === shopId),
    to_shop_zero: count((m) => m.to_shop_id === '0'),
    from_shop_zero: count((m) => m.from_shop_id === '0'),
  };
}

export type HistoryResult = { ok: true; messages: Message[] } | { ok: false; error: string; shape?: ReturnType<typeof shapeOf> };

export function mapHistory(json: unknown, conversationId: string, shopId: string): HistoryResult {
  const parsed = z.array(HistoryMessageSchema).safeParse(json);
  if (!parsed.success) return { ok: false, error: `shopee history: ${issues(parsed.error)}` };
  const ours = (m: HistoryMessage) => m.conversation_id === conversationId && (m.to_shop_id === shopId || m.from_shop_id === shopId);
  if (!parsed.data.every(ours)) return { ok: false, error: 'shopee history: message from another conversation or shop', shape: shapeOf(parsed.data, conversationId, shopId) };
  const messages = parsed.data
    .map((m): Message => {
      const kind = KINDS[m.type] ?? 'other';
      return {
        platformMessageId: m.id,
        platformConversationId: m.conversation_id,
        sender: senderOf(m, shopId),
        kind,
        text: textOf(kind, m.content),
        payload: kind === 'text' ? undefined : m.content,
        sentAt: new Date(m.created_timestamp * 1000).toISOString(),
      };
    })
    .sort((a, b) => a.sentAt.localeCompare(b.sentAt) || a.platformMessageId.localeCompare(b.platformMessageId));
  return { ok: true, messages };
}
