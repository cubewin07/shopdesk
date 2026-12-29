import { FEE_PARTS, type FeePart } from '../finance/types';

/** Fewer settled orders than this don't show what is usual. */
export const MIN_ORDERS = 20;
/** A fee on at most this share of the shop's other orders is not a normal one. */
const RARE = 0.05;
/** This many times the usual amount is far above it. */
const FAR_ABOVE = 2;

export interface ChargedOrder {
  sales: number;
  fees: Partial<Record<FeePart, number>>;
}

export interface UnusualFee {
  /** `cancelled`: charged on an order that was cancelled. `new`: this shop's orders normally don't have it. `high`: far above the usual. */
  kind: 'cancelled' | 'new' | 'high';
  part: FeePart;
  charged: number;
  /** What this order would normally be charged for it. */
  usual: number;
  /** Of the shop's settled orders, how many have this fee. */
  carrying: number;
  orders: number;
}

export interface UsualFee {
  carrying: number;
  orders: number;
  /** What it usually comes to on an order with these sales. */
  on: (sales: number) => number;
}
export type UsualFees = Partial<Record<FeePart, UsualFee>>;

function median(values: readonly number[]): number {
  const v = values.toSorted((a, b) => a - b);
  const mid = v.length >> 1;
  return v.length % 2 ? v[mid]! : (v[mid - 1]! + v[mid]!) / 2;
}
/** How much values differ from their middle one, as a share of it. */
function spread(values: readonly number[]): number {
  const m = median(values);
  return median(values.map((v) => Math.abs(v - m))) / m;
}

/** What a shop's orders are normally charged. Null when too few are settled to know. */
export function usualFees(settled: readonly ChargedOrder[]): UsualFees | null {
  const orders = settled.filter((o) => o.sales > 0);
  if (orders.length < MIN_ORDERS) return null;
  const out: UsualFees = {};
  for (const part of FEE_PARTS) {
    const charged = orders.filter((o) => (o.fees[part] ?? 0) > 0);
    if (!charged.length) {
      out[part] = { carrying: 0, orders: orders.length, on: () => 0 };
      continue;
    }
    const amounts = charged.map((o) => o.fees[part]!);
    const shares = charged.map((o) => o.fees[part]! / o.sales);
    // A commission is a share of sales, a handling fee the same amount each time: go by the one that varies less.
    const flat = spread(amounts) < spread(shares);
    const usual = median(flat ? amounts : shares);
    out[part] = { carrying: charged.length, orders: orders.length, on: (sales) => Math.round(flat ? usual : usual * sales) };
  }
  return out;
}

/** The fees of a settled order that look unexpected. `usual` is worked out with this order in it. */
export function unusualFees(o: ChargedOrder & { cancelled: boolean; refunded: boolean }, usual: UsualFees | null, tolerance: number): UnusualFee[] {
  const out: UnusualFee[] = [];
  for (const part of FEE_PARTS) {
    const charged = o.fees[part] ?? 0;
    if (charged <= tolerance) continue;
    if (o.cancelled) {
      out.push({ kind: 'cancelled', part, charged, usual: 0, carrying: 0, orders: 0 });
      continue;
    }
    // A refund changes sales and fees, and brings a return cost: nothing to compare it with.
    const u = usual?.[part];
    if (!u || o.refunded || o.sales <= 0) continue;
    const { carrying, orders } = u;
    if ((carrying - 1) / (orders - 1) <= RARE) out.push({ kind: 'new', part, charged, usual: 0, carrying, orders });
    else if (carrying >= MIN_ORDERS && charged >= FAR_ABOVE * u.on(o.sales) && charged - u.on(o.sales) > tolerance) out.push({ kind: 'high', part, charged, usual: u.on(o.sales), carrying, orders });
  }
  return out;
}
