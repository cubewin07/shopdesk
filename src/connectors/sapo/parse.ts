import type { OnlinePlatform } from '../../core/domain';
import type { Conversation, Message, MessageKind, Sender } from '../types';
import { SapoInboxSchema, SapoSentSchema } from './schema';

export type SapoEvent =
  | {
      type: 'inbox';
      pageId: string;
      pageName: string;
      platform: OnlinePlatform | null;
      channelType: string;
      /** The platform's own shop id (Sapo calls it facebook_page_id on every channel). */
      channelPageId: string;
      /** The platform's own conversation id, when Sapo sends it. */
      channelConversationId: string | null;
      conversation: Conversation;
      messages: Message[];
    }
  | { type: 'sent'; pageId: string | null; conversationId: string; tempId: string | null; platformMessageId: string | null; text: string | null; ok: boolean; error: string | null };

export class SapoPayloadError extends Error {
  constructor(message: string, readonly payloadType?: string) {
    super(message);
    this.name = 'SapoPayloadError';
  }
}

const CHANNEL_PLATFORM: Record<string, OnlinePlatform> = { shopee: 'shopee', tiktok_shop: 'tiktok', tiktokshop: 'tiktok', tiktok: 'tiktok', lazada: 'lazada' };
const KINDS: Record<string, MessageKind> = { text: 'text', image: 'image', video: 'video', sticker: 'sticker' };
const HANDLED = new Set(['new_update_inbox_msg', 'post_inbox_msg']);

/** Sapo timestamps: milliseconds; values that only make sense as seconds are scaled. */
const isoFrom = (t: number | undefined): string => new Date(t === undefined ? Date.now() : t < 1e11 ? t * 1000 : t).toISOString();

/**
 * Parses one Engine.IO/Socket.IO text frame received by the Sapo chat app. Returns [] for every
 * frame ShopDesk doesn't use; throws SapoPayloadError when a frame we use doesn't match the schema.
 */
export function parseSapoFrame(raw: string): SapoEvent[] {
  if (!raw.startsWith('42')) return [];
  let event: unknown;
  let body: unknown;
  try {
    [event, body] = JSON.parse(raw.slice(2)) as [unknown, unknown];
  } catch {
    return [];
  }
  if (event !== 'social_notification' || typeof body !== 'string' || body === 'Welcome') return [];
  let payload: unknown;
  try {
    payload = JSON.parse(body);
  } catch {
    throw new SapoPayloadError('social_notification body is not JSON');
  }
  const type = (payload as { type?: unknown } | null)?.type;
  if (typeof type !== 'string' || !HANDLED.has(type)) return [];

  if (type === 'post_inbox_msg') {
    const p = SapoSentSchema.safeParse(payload);
    if (!p.success) throw new SapoPayloadError(`post_inbox_msg: ${p.error.message}`, type);
    const s = p.data;
    const error = s.facebook_exception_message ?? null;
    const ok = !error && (s.status ?? 'success') !== 'error' && s.status !== 'failed';
    return [{ type: 'sent', pageId: s.page_id ?? null, conversationId: s.conversation_id, tempId: s.id_fake ?? null, platformMessageId: s.message_id ?? null, text: s.message ?? null, ok, error: ok ? null : (error ?? s.status ?? 'failed') }];
  }

  const p = SapoInboxSchema.safeParse(payload);
  if (!p.success) throw new SapoPayloadError(`new_update_inbox_msg: ${p.error.message}`, type);
  const { conversation: c, messages } = p.data;
  const senderOf = (senderId: string): Sender => (senderId === c.facebook_page_id ? 'seller_human' : 'buyer');
  const parsed: Message[] = messages.map((m) => {
    const kind = KINDS[m.type ?? 'text'] ?? 'other';
    return {
      platformMessageId: m.id,
      platformConversationId: c.id,
      sender: senderOf(m.facebook_sender_id),
      kind,
      text: kind === 'text' ? (m.content ?? '') : m.content || null,
      sentAt: isoFrom(m.channel_created_on ?? m.facebook_created_on),
    };
  });
  const last = parsed.at(-1);
  return [
    {
      type: 'inbox',
      pageId: c.page_id,
      pageName: c.account_name ?? '',
      platform: CHANNEL_PLATFORM[c.channel_type.toLowerCase()] ?? null,
      channelType: c.channel_type,
      channelPageId: c.facebook_page_id,
      channelConversationId: c.channel_conversation_id ?? null,
      conversation: {
        platformConversationId: c.id,
        buyerId: c.facebook_user_id,
        buyerName: c.facebook_user_name ?? '',
        lastMessageAt: last?.sentAt ?? isoFrom(undefined),
        lastMessageFrom: last?.sender ?? 'buyer',
        unreadCount: c.unread_count ?? 0,
      },
      messages: parsed,
    },
  ];
}
