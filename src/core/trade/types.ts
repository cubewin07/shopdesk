import { z } from 'zod';
import type { Account } from '../cash/types';

export const PARTY_KINDS = ['supplier', 'customer'] as const;
export type PartyKind = (typeof PARTY_KINDS)[number];

const Amount = z.number().int().min(0).max(100_000_000_000);
const Text = z.string().trim().max(500);

export const PartyInputSchema = z.object({
  kind: z.enum(PARTY_KINDS),
  /** Made up when there is none. */
  code: Text.max(50).optional(),
  name: Text.min(1),
  phone: Text.max(50).default(''),
  address: Text.default(''),
  note: Text.default(''),
  priceListId: z.string().max(200).nullish(),
  active: z.boolean().default(true),
});
export type PartyInput = z.input<typeof PartyInputSchema>;

export interface Party {
  id: string;
  kind: PartyKind;
  code: string;
  name: string;
  phone: string;
  address: string;
  note: string;
  priceListId: string | null;
  active: boolean;
  /** Owed to a supplier, or by a customer. Below 0: paid more than was due. */
  debt: number;
  lastAt: string | null;
}

export type EntryKind = 'opening' | 'purchase' | 'return' | 'sale' | 'payment' | 'adjust';
export interface PartyEntry {
  id: number;
  amount: number;
  kind: EntryKind;
  ref: string | null;
  note: string;
  at: string;
  /** The debt after this line. */
  after: number;
}

export const PurchaseInputSchema = z.object({
  supplierId: z.string().min(1).max(200),
  lines: z
    .array(z.object({ goodsId: z.string().min(1).max(200), quantity: z.number().int().min(1).max(1_000_000), price: Amount }))
    .min(1)
    .max(500),
  discount: Amount.default(0),
  extraCost: Amount.default(0),
  note: Text.default(''),
});
export type PurchaseInput = z.input<typeof PurchaseInputSchema>;

export const PURCHASE_STATUSES = ['draft', 'received', 'cancelled'] as const;
export type PurchaseStatus = (typeof PURCHASE_STATUSES)[number];
export interface PurchaseLine {
  goodsId: string;
  quantity: number;
  price: number;
  returned: number;
}
export interface Purchase {
  id: string;
  supplierId: string;
  status: PurchaseStatus;
  lines: PurchaseLine[];
  discount: number;
  extraCost: number;
  note: string;
  createdAt: string;
  receivedAt: string | null;
  /** What the supplier is owed for it, before anything was sent back. */
  total: number;
}

export interface Paying {
  account: Account;
  amount: number;
}
