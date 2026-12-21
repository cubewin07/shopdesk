import type { SapoEvent } from './parse';

/** A new buyer message seen in Sapo: only ids, never content (Sapo is detection only). */
export interface Detection {
  platform: 'shopee' | 'tiktok';
  /** The platform's shop id (Shopee: ShopManager sellerId). */
  channelPageId: string;
  /** The platform's conversation id (ShopManager conversationId). */
  channelConversationId: string;
  messageId: string;
  at: string;
}

/** One detection per buyer message on Shopee or TikTok; Zalo and every other channel are dropped. */
export function toDetections(e: Extract<SapoEvent, { type: 'inbox' }>): Detection[] {
  const platform = e.platform === 'shopee' || e.platform === 'tiktok' ? e.platform : null;
  if (!platform || !e.channelConversationId) return [];
  const channelConversationId = e.channelConversationId;
  return e.messages
    .filter((m) => m.sender === 'buyer')
    .map((m) => ({ platform, channelPageId: e.channelPageId, channelConversationId, messageId: m.platformMessageId, at: m.sentAt }));
}
