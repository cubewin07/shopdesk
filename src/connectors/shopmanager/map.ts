import type { z } from 'zod';
import { normalizeVi } from '../../core/policy/normalize';
import type { Conversation, Message, MessageKind, Order, OrderItem, OrderStatus, Product, Review, Sender } from '../types';
import type { SmMessage, SmOrderRow, SmProductRow, SmReviewRow, SmSearchRow, SmTiktokOrderSchema } from './schema';

const SENDERS: Record<string, Sender> = { customer: 'buyer', shop: 'seller_human', system: 'platform_bot' };
const KINDS: Record<string, MessageKind> = { text: 'text', image: 'image', file_image: 'image', video: 'video', sticker: 'sticker', product: 'product_card', order: 'order_card' };

/** ShopManager's local conversation id (`_id`) is ShopDesk's platformConversationId: every read and TikTok send uses it. */
export function toConversation(r: SmSearchRow): Conversation {
  return { platformConversationId: r.localId, buyerId: r.username, buyerName: r.username, lastMessageAt: r.timeLasted, lastMessageFrom: 'buyer', unreadCount: r.unread };
}

export function toMessage(conversationLocalId: string, m: SmMessage): Message {
  const kind = KINDS[m.type ?? 'text'] ?? 'other';
  return {
    platformMessageId: m._id,
    platformConversationId: conversationLocalId,
    sender: SENDERS[m.senderRole ?? m.sendBy ?? ''] ?? 'system',
    kind,
    text: kind === 'text' ? (m.text ?? '') : m.text || m.summary || null,
    sentAt: m.timeChat,
  };
}

const TO_CONFIRM_TEXT = normalizeVi('Chờ xác nhận');

/** Status values as ShopManager stores them, including its spelling WAITING_APRROVAL. */
export function orderStatusOf(platform: 'shopee' | 'tiktok', s: string, text?: string | null): OrderStatus {
  if (s === 'ORDER_STATUS_WAITING_APRROVAL') {
    // Shopee's Seller Center uses "Chờ xác nhận" for its tab of unpaid orders, and an unpaid order must not count as
    // sold. No Shopee row with this value has been seen yet: until then its label is not trusted.
    if (platform === 'shopee') return 'unpaid';
    // The value alone doesn't say what is waited for: a TikTok row with it was seen labelled "Chờ gửi hàng". Only the label can.
    return text && normalizeVi(text) === TO_CONFIRM_TEXT ? 'to_confirm' : 'to_ship';
  }
  if (s === 'ORDER_STATUS_PENDING' || s === 'ORDER_STATUS_APPROVAL') return 'to_ship';
  if (s === 'ORDER_STATUS_SHIPPING') return 'shipping';
  if (s === 'ORDER_STATUS_COMPLETED') return 'completed';
  if (s.startsWith('ORDER_STATUS_CANCELED')) return 'cancelled';
  if (s.startsWith('ORDER_STATUS_RETURN')) return 'return_refund';
  return 'other';
}

/**
 * "Name × 2" lines of itemSummary; prices per line are not in the compact row, so they stay 0. An order
 * with more products names only the first, as "Name × 2 (+3 món)" (seen live 2026-12-29).
 */
function itemsOf(summary: string | null | undefined, totalQty: number | null | undefined): OrderItem[] {
  return (summary ?? '')
    .split('\n')
    .map((l) => l.trim())
    .filter(Boolean)
    .flatMap((l): OrderItem[] => {
      const m = /^(.*?)\s*×\s*(\d+)(?:\s*\(\+(\d+) món\))?$/.exec(l);
      if (!m) return [{ name: l, quantity: 1, price: 0 }];
      const named = { name: m[1]!, quantity: Number(m[2]), price: 0 };
      return m[3] ? [named, { name: `+${m[3]} món khác`, quantity: Math.max(1, (totalQty ?? 0) - named.quantity), price: 0, unnamed: true }] : [named];
    });
}

export function tiktokItems(r: z.infer<typeof SmTiktokOrderSchema>): OrderItem[] {
  return r.data.listItem.map((l) => ({ name: l.productName, ...(l.modelName && { variant: l.modelName }), ...(l.sku && { sku: l.sku }), quantity: l.quantity, price: 0 }));
}

export function toOrder(platform: 'shopee' | 'tiktok', r: SmOrderRow): Order {
  return {
    platformOrderId: r.orderSn || r.orderId,
    buyerId: '',
    status: orderStatusOf(platform, r.status, r.statusText),
    platformStatus: r.status,
    total: r.totalAmount,
    currency: 'VND',
    items: itemsOf(r.itemSummary, r.totalQty),
    trackingNo: r.trackingNumber || undefined,
    createdAt: r.timeOrder,
    updatedAt: r.timeOrder,
  };
}

/** Seconds until the year 5138, milliseconds since 1973: the two never overlap. */
const MS_FROM = 1e11;

export function toReview(r: SmReviewRow): Review {
  return {
    platformOrderId: r.orderCode,
    platformProductId: r.product.id,
    productName: r.product.name ?? '',
    rating: r.rating,
    comment: r.comment?.trim() ?? '',
    replied: r.replied,
    createdAt: new Date(r.time < MS_FROM ? r.time * 1000 : r.time).toISOString(),
  };
}

export function toProduct(r: SmProductRow): Product {
  return { platformProductId: r.productId, name: r.name, variants: [{ name: r.name, sku: r.sku ?? undefined, price: r.priceMin, stock: r.stock }] };
}
