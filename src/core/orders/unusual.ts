import type { OrderItem, OrderStatus } from '../../connectors/types';
import { unusualText as t } from '../../shared/unusual.vi';
import { normalizeVi } from '../policy/normalize';
import { isSold, productKey } from './sold';

/** Orders worth a look (issue #23). Pure rules over one shop's orders: `unusual-orders.ts` remembers what was told. */
export const UNUSUAL_REASONS = ['late_to_ship', 'slow_delivery', 'large_order', 'low_price', 'repeat_buyer', 'cancel_rate', 'return_rate'] as const;
export type UnusualReason = (typeof UNUSUAL_REASONS)[number];

/** What Cài đặt offers for each rule. Null turns the rule off. */
export const UNUSUAL_CHOICES = {
  /** Days since the order was placed. */
  shipDays: [2, 3, 5, 7],
  deliveryDays: [7, 10, 14, 21],
  /** Times the shop's normal order. */
  largeTimes: [3, 5, 10, 20],
  /** Percent below the product's normal price. */
  priceBelow: [30, 50, 70],
  /** Orders of one buyer that were cancelled or returned. */
  buyerLost: [2, 3, 5],
  /** Times the share of cancelled or returned orders before. */
  rateTimes: [2, 3, 5],
} as const;
export type UnusualLimits = { [K in keyof typeof UNUSUAL_CHOICES]: number | null };

/**
 * Meant to stay quiet. Platforms ask a shop to hand an order over within about two days, and a parcel across
 * Vietnam takes up to a week. A sale of a third off is ordinary; half the normal price looks like a mistake.
 */
export const DEFAULT_LIMITS: UnusualLimits = { shipDays: 3, deliveryDays: 10, largeTimes: 5, priceBelow: 50, buyerLost: 3, rateTimes: 2 };

const DAY = 86_400_000;
/** What is normal for the shop comes from this long, without the newest days that are being judged. */
export const HISTORY_DAYS = 90;
const NEW_DAYS = 7;
/** Orders older than this aren't read again, so an old "to ship" says nothing. */
const READ_AGAIN_DAYS = 60;
/** Fewer than this prove no habit: then nothing is called normal. */
const MIN_ORDERS = 30;
const MIN_SALES = 10;
/** A total this shop sees more often than once in 100 orders is one of its own products, not an accident. */
const RARE = 0.01;
/** When half of a product's last 10 sales were this cheap, that is its price now. */
const LAST_SALES = 10;
const RATE = {
  /** Together within the 60 days read at first. Returns come late, so theirs looks at more days. */
  cancel_rate: { status: 'cancelled', newDays: 7, beforeDays: 30 },
  return_rate: { status: 'return_refund', newDays: 14, beforeDays: 45 },
  minNew: 10,
  minLost: 4,
  minRise: 0.1,
} as const;

export interface OrderFacts {
  id: string;
  buyerId: string;
  status: OrderStatus;
  total: number;
  items: OrderItem[];
  /** When it was placed, in ms. */
  at: number;
}

export interface Unusual {
  orderId: string;
  reason: UnusualReason;
  /** For a jump in cancelled or returned orders: the product's key, or empty for the whole shop. */
  subject: string;
  detail: string;
}

export interface ShopOrders {
  /** Placed in the last `HISTORY_DAYS`. */
  orders: OrderFacts[];
  /** When they were last read. Waiting is measured until then: what happened since isn't known. */
  asOf: number;
  /** Every order placed since then is there. */
  completeFrom: number;
  /** The order an earlier look chose for a jump, by `reason|subject`: the same jump stays on it. */
  anchors?: ReadonlyMap<string, readonly string[]>;
}

const NOT_SENT: ReadonlySet<OrderStatus> = new Set(['to_confirm', 'to_ship']);
const ENDED: ReadonlySet<OrderStatus> = new Set(['delivered', 'completed', 'other']);
const isLost = (o: OrderFacts) => o.status === 'cancelled' || o.status === 'return_refund';

function median(values: number[]): number {
  const s = values.toSorted((a, b) => a - b);
  const mid = s.length >> 1;
  return s.length % 2 ? s[mid]! : (s[mid - 1]! + s[mid]!) / 2;
}

function groupBy<T>(list: Iterable<T>, key: (x: T) => string | null): Map<string, T[]> {
  const out = new Map<string, T[]>();
  for (const x of list) {
    const k = key(x);
    if (k === null) continue;
    const g = out.get(k);
    if (g) g.push(x);
    else out.set(k, [x]);
  }
  return out;
}

const units = (o: OrderFacts) => o.items.reduce((n, i) => n + i.quantity, 0);

export function unusualOrders(shop: ShopOrders, limits: UnusualLimits): Unusual[] {
  const age = (o: OrderFacts) => (shop.asOf - o.at) / DAY;
  const orders = shop.orders.filter((o) => age(o) >= 0 && age(o) <= HISTORY_DAYS).toSorted((a, b) => a.at - b.at);
  return [...waiting(orders, age, limits), ...large(orders, age, limits), ...lowPrices(orders, age, limits), ...repeatBuyers(orders, age, limits), ...rates(orders, age, shop, limits)];
}

type Age = (o: OrderFacts) => number;

function waiting(orders: OrderFacts[], age: Age, { shipDays, deliveryDays }: UnusualLimits): Unusual[] {
  return orders.flatMap((o): Unusual[] => {
    const days = Math.floor(age(o));
    if (days > READ_AGAIN_DAYS) return [];
    if (shipDays !== null && NOT_SENT.has(o.status) && days >= shipDays) return [{ orderId: o.id, reason: 'late_to_ship', subject: '', detail: t.lateToShip(days, shipDays) }];
    if (deliveryDays !== null && o.status === 'shipping' && days >= deliveryDays) return [{ orderId: o.id, reason: 'slow_delivery', subject: '', detail: t.slowDelivery(days, deliveryDays) }];
    return [];
  });
}

/** Only until it is sent: after that nobody can check it any more. */
function large(orders: OrderFacts[], age: Age, { largeTimes }: UnusualLimits): Unusual[] {
  const history = orders.filter((o) => age(o) > NEW_DAYS && isSold(o));
  if (largeTimes === null || history.length < MIN_ORDERS) return [];
  const judge = (of: (o: OrderFacts) => number) => {
    const known = history.map(of).filter((n) => n > 0);
    if (known.length < MIN_ORDERS) return null;
    const normal = median(known);
    return { normal, orders: known.length, isLarge: (n: number) => n >= normal * largeTimes && known.filter((k) => k >= n).length < known.length * RARE };
  };
  const total = judge((o) => o.total);
  const quantity = judge(units);
  return orders.flatMap((o): Unusual[] => {
    if (age(o) > NEW_DAYS || !NOT_SENT.has(o.status)) return [];
    const why = [
      total?.isLarge(o.total) && t.largeTotal(o.total, total.normal, total.orders),
      quantity?.isLarge(units(o)) && t.largeQuantity(units(o), quantity.normal, quantity.orders),
    ].filter(Boolean);
    return why.length > 0 ? [{ orderId: o.id, reason: 'large_order', subject: '', detail: why.join('. ') }] : [];
  });
}

interface Sale {
  order: OrderFacts;
  item: OrderItem;
  price: number;
  /** No price per line, so it is the order's total: with vouchers, and never compared with a line's price. */
  fromTotal: boolean;
}

function salesOf(o: OrderFacts): Sale[] {
  return o.items.flatMap((item): Sale[] => {
    if (item.unnamed || item.quantity <= 0) return [];
    if (item.price > 0) return [{ order: o, item, price: item.price, fromTotal: false }];
    return o.items.length === 1 && o.total > 0 ? [{ order: o, item, price: o.total / item.quantity, fromTotal: true }] : [];
  });
}

function lowPrices(orders: OrderFacts[], age: Age, { priceBelow }: UnusualLimits): Unusual[] {
  if (priceBelow === null) return [];
  const found = new Map<string, { share: number; detail: string }>();
  const sales = orders.filter(isSold).flatMap(salesOf);
  // The SKU alone is not enough: some shops give several products the same one.
  for (const same of groupBy(sales, (s) => [s.fromTotal, productKey(s.item.name), normalizeVi(s.item.variant ?? ''), normalizeVi(s.item.sku ?? '')].join('|')).values()) {
    const history = same.filter((s) => age(s.order) > NEW_DAYS);
    if (history.length < MIN_SALES || history.length === same.length) continue;
    const normal = median(history.map((s) => s.price));
    const isLow = (s: Sale) => s.price <= normal * (1 - priceBelow / 100);
    same.forEach((s, i) => {
      if (age(s.order) > NEW_DAYS || !isLow(s)) return;
      if (same.slice(Math.max(0, i - LAST_SALES), i).filter(isLow).length >= LAST_SALES / 2) return;
      const share = s.price / normal;
      const before = found.get(s.order.id);
      if (before && before.share <= share) return; // the worst line speaks for the order
      const name = s.item.variant ? `${s.item.name} (${s.item.variant})` : s.item.name;
      found.set(s.order.id, { share, detail: t.lowPrice(name, s.price, normal, history.length, s.fromTotal) });
    });
  }
  return [...found].map(([orderId, f]) => ({ orderId, reason: 'low_price', subject: '', detail: f.detail }));
}

/** Told on the buyer's newest order, while it can still be cancelled or returned, or just was. */
function repeatBuyers(orders: OrderFacts[], age: Age, { buyerLost }: UnusualLimits): Unusual[] {
  if (buyerLost === null) return [];
  return [...groupBy(orders, (o) => o.buyerId || null).values()].flatMap((theirs): Unusual[] => {
    const lost = theirs.filter(isLost);
    const newest = theirs.at(-1)!;
    // A good customer who once in a while sends something back is not a warning.
    if (lost.length < buyerLost || lost.length * 2 < theirs.length) return [];
    if (ENDED.has(newest.status) || (isLost(newest) && age(newest) > NEW_DAYS)) return [];
    const cancelled = lost.filter((o) => o.status === 'cancelled').length;
    return [{ orderId: newest.id, reason: 'repeat_buyer', subject: '', detail: t.repeatBuyer(cancelled, lost.length - cancelled, theirs.length, HISTORY_DAYS) }];
  });
}

/** Products that jumped, or the whole shop when no single product explains it. One warning per jump, not one per cancelled order. */
function rates(orders: OrderFacts[], age: Age, shop: ShopOrders, { rateTimes }: UnusualLimits): Unusual[] {
  if (rateTimes === null) return [];
  return (['cancel_rate', 'return_rate'] as const).flatMap((reason): Unusual[] => {
    const { status, newDays, beforeDays } = RATE[reason];
    if (shop.completeFrom > shop.asOf - newDays * DAY) return [];
    // Unpaid orders are still to be decided.
    const counted = orders.filter((o) => o.status !== 'unpaid' && age(o) <= newDays + beforeDays && o.at >= shop.completeFrom);
    const jump = (list: OrderFacts[], subject: string, product: string | null): Unusual[] => {
      const fresh = list.filter((o) => age(o) <= newDays);
      const before = list.filter((o) => age(o) > newDays);
      const lost = fresh.filter((o) => o.status === status);
      if (fresh.length < RATE.minNew || lost.length < RATE.minLost || before.length < MIN_ORDERS) return [];
      const was = before.filter((o) => o.status === status).length / before.length;
      const is = lost.length / fresh.length;
      if (is < was * rateTimes || is - was < RATE.minRise) return [];
      const told = shop.anchors?.get(`${reason}|${subject}`) ?? [];
      const anchor = fresh.findLast((o) => told.includes(o.id)) ?? lost.at(-1)!;
      return [{ orderId: anchor.id, reason, subject, detail: t.rate(reason === 'cancel_rate' ? 'cancel' : 'return', product, { lost: lost.length, orders: fresh.length, days: newDays, before: was }) }];
    };
    const byProduct = new Map<string, { name: string; orders: Set<OrderFacts> }>();
    for (const o of counted) {
      for (const i of o.items) {
        if (i.unnamed) continue;
        const key = productKey(i.name);
        const p = byProduct.get(key) ?? { name: i.name, orders: new Set() };
        byProduct.set(key, p);
        p.orders.add(o);
      }
    }
    const products = [...byProduct].flatMap(([key, p]) => jump([...p.orders], key, p.name));
    // Two products can jump on the same order: it is told once.
    const once = [...new Map(products.map((u) => [u.orderId, u])).values()];
    return once.length > 0 ? once : jump(counted, '', null);
  });
}

