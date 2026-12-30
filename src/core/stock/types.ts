import { z } from 'zod';

/** What lies in the warehouse, one per SKU. A combo has parts and no stock of its own. */
export const GoodsInputSchema = z.object({
  sku: z.string().trim().min(1).max(200),
  barcode: z.string().trim().max(200).nullish(),
  name: z.string().trim().min(1).max(500),
  unit: z.string().trim().max(50).default(''),
  minStock: z.number().int().min(0).max(1_000_000).nullish(),
  active: z.boolean().default(true),
});
export type GoodsInput = z.input<typeof GoodsInputSchema>;

export interface Part {
  goodsId: string;
  quantity: number;
}
export interface Goods {
  id: string;
  sku: string;
  barcode: string | null;
  name: string;
  unit: string;
  minStock: number | null;
  active: boolean;
  /** Empty: not a combo. */
  parts: Part[];
}

export interface PriceList {
  id: string;
  name: string;
}

export type MoveKind = 'opening' | 'order' | 'return' | 'purchase' | 'count' | 'adjust';
export interface Move {
  id: number;
  quantity: number;
  kind: MoveKind;
  shopId: string | null;
  ref: string | null;
  note: string;
  at: string;
  /** On hand after this line. */
  after: number;
}

export interface Level {
  goodsId: string;
  onHand: number;
  /** Needed by orders that haven't left yet. */
  held: number;
  /** What can still be sold. Below 0: more is ordered than there is. */
  sellable: number;
}

/** A shop's product that moves no stock, because nothing says which goods it is. */
export interface UnknownListing {
  shopId: string;
  name: string;
  variant: string;
  sku: string | null;
  /** The highest price a piece was sold for. Null: the source gives none. */
  price: number | null;
  quantity: number;
  orders: number;
  lastOrderAt: string;
}

export const ORDER_OUTCOMES = ['left', 'stayed'] as const;
export type OrderOutcome = (typeof ORDER_OUTCOMES)[number];
/** An order that the platform no longer lists: nothing says whether its goods left. */
export interface OrderToCheck {
  shopId: string;
  platformOrderId: string;
  createdAt: string;
  items: { goodsId: string; quantity: number }[];
}
