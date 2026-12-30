import { z } from 'zod';

/** Sales over the counter (#37), as they are typed in and shown. Amounts are whole đồng. */
export const PAYMENTS = ['cash', 'transfer', 'card', 'other'] as const;
export type Payment = (typeof PAYMENTS)[number];

export const goodsTotal = (items: readonly { quantity: number; price: number }[]): number => items.reduce((n, i) => n + i.quantity * i.price, 0);

export const saleTotal = (s: { items: readonly { quantity: number; price: number }[]; discount: number; vat?: number }): number => goodsTotal(s.items) - s.discount + (s.vat ?? 0);

const Amount = z.number().int().min(0).max(100_000_000_000);
const Name = z.string().trim().min(1).max(500);
const Goods = { name: Name, variant: z.string().trim().max(500).optional(), sku: z.string().trim().max(200).optional() };

export const SaleInputSchema = z
  .object({
    items: z.array(z.object({ ...Goods, quantity: z.number().int().min(1).max(100_000), price: Amount })).min(1).max(200),
    discount: Amount,
    payment: z.enum(PAYMENTS),
    /** A wholesale customer: what isn't paid now is their debt. */
    customerId: z.string().min(1).max(200).optional(),
    vat: Amount.optional(),
    /** Paid when the sale is made. Left out: all of it. */
    paid: Amount.optional(),
    /** The goods are still here, kept for the customer. */
    undelivered: z.boolean().optional(),
    customer: z.string().trim().max(200).optional(),
    note: z.string().trim().max(500).optional(),
    soldAt: z.iso.datetime(),
  })
  .refine((s) => s.discount <= goodsTotal(s.items), 'the discount is more than the sale')
  .refine((s) => s.paid === undefined || s.paid <= saleTotal(s), 'more is paid than was due')
  .refine((s) => s.paid === undefined || s.paid === saleTotal(s) || s.customerId !== undefined, 'nobody to owe the rest');
export type SaleInput = z.infer<typeof SaleInputSchema>;
export type SaleItem = SaleInput['items'][number];

export interface Sale extends SaleInput {
  /** What Đơn hàng shows it under: "CH0001". */
  id: string;
  total: number;
  cancelled: boolean;
}

/** One line of Bán sỉ. */
export interface TradeSale {
  id: string;
  customerId: string;
  customer: string;
  soldAt: string;
  total: number;
  paid: number;
  pieces: number;
  status: 'delivered' | 'undelivered' | 'cancelled';
}

/** `stock` null: this isn't counted in the store (any more). */
export const StockInputSchema = z.object({ ...Goods, stock: z.number().int().min(0).max(1_000_000).nullable() });
export type StockInput = z.infer<typeof StockInputSchema>;

/** Something to sell, to pick from while typing. */
export interface StoreGoods {
  name: string;
  /** Empty when it has none. */
  variant: string;
  sku: string | null;
  /** Only goods of the shared stock have one. */
  barcode?: string;
  /** What it was last sold for in the store, else its price online. */
  price: number | null;
  /** In the store. Below 0: more was sold than was counted. Null: not counted. */
  stock: number | null;
}

/** For Nhật ký: a sale before and after a change. The customer's name stays out of it. */
export type SaleNote = Pick<SaleInput, 'items' | 'discount' | 'payment' | 'soldAt' | 'vat' | 'paid'> & { note?: string };
export interface SaleChange {
  id: string;
  was?: SaleNote;
  is?: SaleNote;
}
export interface StockChange {
  item: string;
  was: number | null;
  is: number | null;
}
