import type { Platform } from '../domain';
import type { VnDate } from '../stats/period';

/** Money rows as they come in, typed or from a file. Amounts are whole đồng (overview-money design §5). */
export type MoneySource = 'manual' | 'file';

export const COST_KINDS = ['ads', 'rent', 'wages', 'packaging', 'shipping', 'other'] as const;
export type CostKind = (typeof COST_KINDS)[number];

export interface CostInput {
  kind: CostKind;
  /** 0 says "none", which is not the same as not knowing. */
  amount: number;
  /** `month`: for the whole month `onDay` is in. */
  spread: 'day' | 'month';
  onDay: VnDate;
  /** Whom it belongs to: a shop, a platform, or nobody (a shared cost). */
  shopId?: string;
  platform?: Platform;
  note?: string;
}

/** The first day of a cost price that holds for every order so far. */
export const ALWAYS: VnDate = '2000-01-01';

export interface CostPriceInput {
  /** With a SKU the price holds for every shop that sells it. */
  sku?: string;
  /** Only this shop; every shop when left out. */
  shopId?: string;
  name: string;
  variant?: string;
  cost: number;
  appliesFrom: VnDate;
}

/** What a platform takes off an order. Positive; missing: the source doesn't say. */
export const FEE_PARTS = ['commission', 'paymentFee', 'shippingFee', 'affiliate', 'returnCost', 'tax', 'otherFee'] as const;
export type FeePart = (typeof FEE_PARTS)[number];

/** Shopee's name for the shop's own voucher. It stands among the other fees, but it is a discount the shop gave. */
export const OWN_VOUCHER = 'VOUCHER_DISCOUNT_FROM_SELLER';

/** One line as the platform itself writes it, signed as there: negative was taken from the shop. */
export interface Charge {
  part: FeePart | 'gross' | 'refund';
  /** The platform's own name for it, and what its page calls it (empty: it doesn't). */
  name: string;
  label: string;
  amount: number;
}

export interface SettlementInput extends Partial<Record<FeePart, number>> {
  /** Missing for an adjustment that belongs to no order. */
  platformOrderId?: string;
  payoutRef?: string;
  settledAt: string;
  gross?: number;
  refund?: number;
  /** What the platform paid for this line; negative when it took money back. */
  net: number;
  /** The same line read again has the same key. */
  naturalKey: string;
  /** What it is made of, where the platform names it. Adds up to `net`. */
  charges?: Charge[];
}

export interface PayoutInput {
  ref: string;
  paidAt: string;
  amount: number;
}

export interface BankEntryInput {
  bookedAt: string;
  /** Money in is positive, money out negative. */
  amount: number;
  description: string;
  reference?: string;
  naturalKey: string;
}

/** What adding rows did. `known`: already there, so nothing was counted twice. */
export interface Added {
  added: number;
  known: number;
}

/** What the platform took off one order, over all its settlements. */
export interface OrderFees {
  parts: Partial<Record<FeePart, number>>;
  /** Everything taken off. */
  total: number;
  /** What the platform has paid for it so far. */
  net: number;
  /** What the buyer's goods brought in, as the files say. Null: they don't. */
  gross: number | null;
  /** Given back to the buyer. */
  refund: number;
}

/** What Nhật ký keeps of a change to a cost: `was` is missing for a new one, `is` for a deleted one. */
export interface CostChange {
  was?: CostInput;
  is?: CostInput;
}
/** The same for a cost price. `was`: null when its cost was unknown. */
export interface CostPriceChange {
  item: string;
  was?: number | null;
  is?: number;
  from: VnDate;
}
