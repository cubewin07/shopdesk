import { z } from 'zod';

/** What an earlier system knew, in one file: how ShopDesk's stock starts (stock-and-trade design §2, "From when"). Amounts are whole đồng. */
const Amount = z.number().int().min(0).max(100_000_000_000);
const Text = z.string().trim().max(500);

export const TransferFileSchema = z.object({
  format: z.literal('shopdesk-transfer'),
  version: z.literal(1),
  from: z.string().trim().min(1).max(50),
  takenAt: z.iso.datetime(),
  goods: z
    .array(
      z.object({
        sku: Text.min(1),
        barcode: Text.nullish(),
        name: Text.min(1),
        unit: Text.default(''),
        active: z.boolean().default(true),
        minStock: z.number().int().min(0).nullish(),
        cost: Amount.nullish(),
        prices: z.record(z.string().min(1), Amount).default({}),
        parts: z.array(z.object({ sku: Text.min(1), quantity: z.number().int().min(1) })).default([]),
        /** What could still be sold. Not for combos: theirs follows from their parts. */
        sellable: z.number().int(),
        onHand: z.number().int(),
      }),
    )
    .min(1)
    .max(20_000),
  parties: z
    .array(z.object({ kind: z.enum(['supplier', 'customer']), code: Text.min(1), name: Text.min(1), phone: Text.default(''), address: Text.default(''), debt: z.number().int().default(0) }))
    .max(20_000)
    .default([]),
  links: z.array(z.object({ shopId: z.string().min(1), name: Text.min(1), variant: Text.default(''), sku: Text.min(1) })).max(100_000).default([]),
});
export type TransferFile = z.infer<typeof TransferFileSchema>;

export interface TransferSummary {
  from: string;
  takenAt: string;
  goods: number;
  combos: number;
  /** Goods with stock, and their pieces: what can be sold, and what lies on the shelf. */
  stocked: number;
  sellable: number;
  onHand: number;
  /** What ShopDesk's own open orders hold back. */
  held: number;
  links: number;
  /** Links to shops or goods that aren't there. */
  linksLeftOut: number;
  costs: number;
  suppliers: number;
  customers: number;
  /** What the shop owes, and what it is owed. */
  payable: number;
  receivable: number;
  /** Goods whose shelf count differs from the file's, because the two systems know different open orders. */
  differs: { sku: string; name: string; theirs: number; ours: number }[];
  /** Stock had been opened before: these numbers replace it. */
  again: boolean;
}
