import type { Order, OrderStatus, Product } from '../types';

/** Small seeded generator (mulberry32), so a shop's demo history is the same on every launch. */
function seeded(seed: string): () => number {
  let a = [...seed].reduce((h, c) => Math.imul(h ^ c.charCodeAt(0), 16777619), 2166136261) >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const VN_OFFSET = 7 * 3_600_000;
const DAY = 86_400_000;
/** Orders per hour of a day in Vietnam: quiet at night, busiest at lunch and in the evening. */
const HOURS = [1, 0, 0, 0, 0, 1, 2, 4, 6, 8, 9, 10, 11, 7, 6, 7, 7, 6, 7, 10, 13, 12, 8, 4];
const HOURS_TOTAL = HOURS.reduce((s, h) => s + h, 0);

function statusFor(ageDays: number, r: number): OrderStatus {
  if (r < 0.05) return 'cancelled';
  if (ageDays < 1) return r < 0.12 ? 'unpaid' : r < 0.13 ? 'cancel_requested' : r < 0.2 ? 'to_confirm' : 'to_ship';
  if (ageDays < 4) return 'shipping';
  // Forgotten by the shop, or stuck on the way: for Đơn bất thường.
  if (ageDays < 7 && r < 0.12) return 'to_ship';
  if (ageDays > 11 && ageDays < 16 && r < 0.08) return 'shipping';
  return r < 0.08 ? 'return_refund' : 'completed';
}

/** 65 days of invented orders, for demos and screenshots of Tổng quan (SHOPDESK_DEMO_ORDERS=1). */
export function demoOrders(shopId: string, products: readonly Product[], now = Date.now()): Order[] {
  const random = seeded(shopId);
  const perDay = 5 + Math.floor(random() * 14);
  const today = Math.floor((now + VN_OFFSET) / DAY) * DAY - VN_OFFSET;
  const out: Order[] = [];
  for (let d = 64; d >= 0; d--) {
    const count = Math.round(perDay * (0.6 + random() * 0.8) * (1.15 - d / 200));
    for (let i = 0; i < count; i++) {
      let pick = random() * HOURS_TOTAL;
      const hour = HOURS.findIndex((h) => (pick -= h) < 0);
      const at = today - d * DAY + (hour + random()) * 3_600_000;
      const [r1, r2, r3, r4] = [random(), random(), random(), random()];
      if (at > now) continue;
      // Squared, so the first products sell most.
      // Yesterday's first order was sold with a digit too few: a product with many sales, and an order that goes through.
      const mistake = d === 1 && i === 0;
      const product = products[mistake ? 0 : Math.floor(r1 * r1 * products.length)]!;
      const variant = product.variants[mistake ? 0 : Math.floor(r2 * product.variants.length)]!;
      const quantity = r3 > 0.85 ? 2 : 1;
      const price = mistake ? Math.round(variant.price / 10) : variant.price;
      const status = statusFor((now - at) / DAY, mistake ? 1 : r4);
      const iso = new Date(at).toISOString();
      out.push({
        platformOrderId: `D${shopId.slice(0, 4)}${String(64 - d).padStart(2, '0')}${String(i).padStart(2, '0')}`.toUpperCase(),
        buyerId: '',
        status,
        platformStatus: status,
        total: price * quantity,
        currency: 'VND',
        items: [{ name: product.name, variant: variant.name, quantity, price }],
        createdAt: iso,
        updatedAt: iso,
      });
    }
  }
  return out;
}
