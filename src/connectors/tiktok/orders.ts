import { z } from 'zod';
import type { Order, OrderStatus } from '../types';

/**
 * TikTok Shop's order states, the same numbers for an order and for each of its lines
 * (docs/platforms/tiktok.md → Orders, read by ShopDesk). Any other number is `other`.
 */
const STATUS: Record<number, OrderStatus> = {
  100: 'unpaid',
  105: 'to_confirm',
  111: 'to_ship',
  112: 'to_ship',
  114: 'shipping',
  121: 'shipping',
  122: 'delivered',
  130: 'completed',
  140: 'cancelled',
};
const CANCELLED = 140;

const Amount = z.string().regex(/^\d+$/).transform(Number);

/** One order as the page script hands it over. VND only: other currencies have other amounts. */
const PageOrderSchema = z.object({
  id: z.string().regex(/^\d{10,}$/),
  /** Seconds. */
  createdAt: z.string().regex(/^\d{10}$/).transform(Number),
  total: Amount,
  currency: z.literal('VND'),
  status: z.number().int(),
  tracking: z.array(z.string()),
  lines: z.array(z.object({ name: z.string().min(1), variant: z.string().nullish(), sku: z.string().nullish(), quantity: z.number().int().positive(), price: Amount, status: z.number().int() })).min(1),
});

/** `sourceId` marks an order that ShopDesk read itself. Throws a ZodError for an order in another format. */
export function toTikTokOrder(raw: unknown, readAt: string): Order {
  const o = PageOrderSchema.parse(raw);
  // Lines the buyer or the shop cancelled don't leave the stock, while the rest of the order goes on.
  const lines = o.status === CANCELLED ? o.lines : o.lines.filter((l) => l.status !== CANCELLED);
  const trackingNo = o.tracking.find((t) => t !== '');
  return {
    platformOrderId: o.id,
    sourceId: o.id,
    buyerId: '',
    status: STATUS[o.status] ?? 'other',
    platformStatus: String(o.status),
    total: o.total,
    currency: o.currency,
    items: lines.map((l) => {
      const variant = l.variant?.trim();
      const sku = l.sku?.trim();
      return { name: l.name.trim(), ...(variant && { variant }), ...(sku && { sku }), quantity: l.quantity, price: l.price };
    }),
    ...(trackingNo && { trackingNo }),
    createdAt: new Date(o.createdAt * 1000).toISOString(),
    updatedAt: readAt,
  };
}
