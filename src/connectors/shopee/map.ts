import type { Conversation, Message, MessageKind, Sender } from '../types';
import { PushChatMessageSchema, PushFrameSchema, PushNotificationSchema, type PushChatMessage } from './schema';

export type DecodedPush =
  | { kind: 'message'; message: Message; conversation: Conversation }
  | { kind: 'notification'; type: string; conversationId: string | null }
  | { kind: 'ignored' }
  | { kind: 'mismatch'; error: string };

export const KINDS: Record<string, MessageKind> = { text: 'text', product: 'product_card', sticker: 'sticker', image: 'image', video: 'video', order: 'order_card' };

/** Only shop-side messages can be Shopee's bot: a buyer writing during a bot session is still the buyer. */
function senderOf(m: PushChatMessage): Sender {
  if (!m.send_by_yourself) return 'buyer';
  return m.chat_bot_info?.triggerd_by_server || m.is_chatbot_session || m.faq_info?.is_faq_reply ? 'platform_bot' : 'seller_human';
}

export function textOf(kind: MessageKind, content: unknown): string | null {
  const c = (content ?? {}) as { text?: unknown; product_name?: unknown };
  if (kind === 'text') return typeof c.text === 'string' ? c.text : null;
  if (kind === 'product_card') return typeof c.product_name === 'string' ? c.product_name : null;
  return null;
}

/** Decodes one frame the chat worker forwards. Never guesses: a frame without the fields we rely on is a mismatch. */
export function decodePush(raw: unknown): DecodedPush {
  const frame = PushFrameSchema.safeParse(raw);
  if (!frame.success) return { kind: 'ignored' };
  let content: unknown;
  try {
    content = JSON.parse(frame.data.message_content);
  } catch {
    return { kind: 'mismatch', error: 'shopee push: message_content is not JSON' };
  }
  if (frame.data.message_type === 'notification') {
    const n = PushNotificationSchema.safeParse(content);
    return n.success ? { kind: 'notification', type: n.data.type, conversationId: n.data.conversation_id ?? null } : { kind: 'mismatch', error: 'shopee push: bad notification' };
  }
  if (frame.data.message_type !== 'message') return { kind: 'ignored' };
  const parsed = PushChatMessageSchema.safeParse(content);
  if (!parsed.success) return { kind: 'mismatch', error: `shopee push: ${parsed.error.issues.map((i) => i.path.join('.') || 'message').join(', ')}` };
  const m = parsed.data;
  const kind = KINDS[m.type] ?? 'other';
  const sender = senderOf(m);
  const sentAt = new Date(m.created_timestamp * 1000).toISOString();
  const fromShop = m.send_by_yourself;
  const message: Message = {
    platformMessageId: m.id,
    platformConversationId: m.conversation_id,
    sender,
    kind,
    text: textOf(kind, m.content),
    payload: kind === 'text' ? undefined : m.content,
    sentAt,
  };
  const conversation: Conversation = {
    platformConversationId: m.conversation_id,
    buyerId: fromShop ? m.to_id : m.from_id,
    buyerName: fromShop ? m.to_user_name : m.from_user_name,
    lastMessageAt: sentAt,
    lastMessageFrom: sender,
    unreadCount: sender === 'buyer' ? 1 : 0,
  };
  return { kind: 'message', message, conversation };
}
