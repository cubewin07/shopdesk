import { z } from 'zod';

export const ACCOUNTS = ['cash', 'bank'] as const;
export type Account = (typeof ACCOUNTS)[number];
/** `payout`: a platform paid the shop; read from the imported payout files. */
export type CashKind = 'opening' | 'sale' | 'customer' | 'supplier' | 'other' | 'move' | 'count' | 'payout';

export const CashInputSchema = z.object({
  account: z.enum(ACCOUNTS),
  /** Positive: money in. */
  amount: z.number().int().refine((n) => n !== 0 && Math.abs(n) <= 100_000_000_000, 'not an amount'),
  note: z.string().trim().min(1).max(500),
  at: z.iso.datetime().optional(),
});
export type CashInput = z.infer<typeof CashInputSchema>;

export interface CashEntry {
  /** Null for a payout. */
  id: number | null;
  account: Account;
  amount: number;
  kind: CashKind;
  party: string | null;
  ref: string | null;
  shopId: string | null;
  note: string;
  at: string;
  /** Another line took it back, or it takes one back. */
  undone: boolean;
  /** Typed in by the owner, so it can be taken back here. */
  removable: boolean;
}
export interface CashPage {
  /** Null: nothing is written for that account yet. */
  balances: Record<Account, number | null>;
  /** In the period asked for. */
  in: number;
  out: number;
  entries: CashEntry[];
}
