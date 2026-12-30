import { z } from 'zod';
import { FEE_PARTS, type Charge, type SettlementInput } from '../../core/finance/types';
import { readKey } from '../../core/finance/settlement-reads';
import type { PageRequest } from './page-api';

/** Shopee's numbers for the parts of the answer: the shop's income, and what changed after it was paid. */
const COMPONENTS = [2, 5];
/** Amounts are đồng × 100,000. */
const UNIT = 100_000;

/** What one order brought in. Not on Shopee's list of signed calls (docs/platforms/shopee.md → What Shopee takes off an order). */
export function orderIncomeRequest(orderCode: string): PageRequest {
  return { method: 'POST', path: '/api/v4/accounting/pc/seller_income/income_detail/get_order_income_components', body: { order_sn: orderCode, components: COMPONENTS } };
}

const Line = z.object({ field_name: z.string().min(1), display_name: z.string().nullish(), amount: z.number().int() });
type Line = z.infer<typeof Line>;
const Group = Line.extend({ sub_breakdown: z.array(Line).nullish() });
const IncomeSchema = z.object({
  code: z.literal(0),
  data: z.object({
    order_info: z.object({ order_id: z.number().int().positive(), order_sn: z.string().min(1), released_time: z.number().nullish() }),
    // Also there while the order isn't paid.
    seller_income_breakdown: z.object({ breakdown: z.array(Group) }),
    adjustment_info: z
      .object({
        components: z
          .array(z.object({ date: z.number(), description: z.string().nullish(), adj_complete_date: z.union([z.string(), z.number()]).nullish(), adjustment_amount: z.number().int(), adjustment_breakdown: z.array(Line).nullish() }))
          .nullish(),
      })
      .nullish(),
  }),
});

type Part = Charge['part'];
/** Shopee's names, with what its page calls them in docs/platforms/shopee.md. */
const PART: Partial<Record<string, Part>> = {
  PRODUCT_PRICE: 'gross',
  REFUND_AMOUNT: 'refund',
  SHIPPING_FEE_PAID_BY_BUYER: 'shippingFee',
  ACTUAL_SHIPPING_FEE: 'shippingFee',
  SHIPPING_REBATE_FROM_SHOPEE: 'shippingFee',
  REVERSE_SHIPPING_FEE: 'returnCost',
  RETURN_TO_SELLER_SHIPPING_FEE: 'returnCost',
  RSF_SELLER_PROTECTION_FEE_CLAIM_AMOUNT: 'returnCost',
  COMMISSION_FEE: 'commission',
  SERVICE_FEE: 'commission',
  TRANSACTION_FEE: 'paymentFee',
  AMS_COMMISSION_FEE: 'affiliate',
  VAT_WHT_AMOUNT: 'tax',
  PIT_WHT_AMOUNT: 'tax',
  // Sales are counted before vouchers, so the shop's own comes off here.
  VOUCHER_DISCOUNT_FROM_SELLER: 'otherFee',
  SELLER_PROTECTION_FEE: 'otherFee',
  // Whole groups, for lines without a name here. Their own meaning is Shopee's.
  SHIPPING_SUBTOTAL: 'shippingFee',
  TAX_SUBTOTAL: 'tax',
};
const PAID = 'ESCROW_AMOUNT';
/** Names a change that has no lines, only a description. */
const CHANGE = 'ADJUSTMENT';

/** The answer isn't what ShopDesk knows, or doesn't add up. `fields`: where, never the amounts. */
export class IncomeFormatError extends Error {
  constructor(readonly fields: string[]) {
    super(`shopee order income: ${fields.join(', ')}`);
  }
}

export interface OrderIncome {
  /** The code buyers see. */
  orderCode: string;
  /** Shopee's own number for it. */
  sourceId: string;
  /** The payment, then each change after it. None: not paid yet. */
  lines: SettlementInput[];
  /** Shopee's names of the lines ShopDesk doesn't know. */
  unnamed: string[];
}

const sum = (lines: readonly Line[]): number => lines.reduce((n, l) => n + l.amount, 0);

/** Throws `IncomeFormatError` on a body that doesn't match or whose sums don't hold. */
export function toSettlements(json: unknown): OrderIncome {
  const parsed = IncomeSchema.safeParse(json);
  if (!parsed.success) throw new IncomeFormatError(parsed.error.issues.map((i) => i.path.join('.')));
  const { order_info: order, seller_income_breakdown: income, adjustment_info: changes } = parsed.data.data;
  const unnamed = new Set<string>();
  const base = { platformOrderId: order.order_sn, naturalKey: readKey(order.order_sn) };
  const lines: SettlementInput[] = [];

  if (order.released_time) {
    const paid = income.breakdown.find((g) => g.field_name === PAID);
    const others = income.breakdown.filter((g) => g !== paid);
    if (!paid || sum(others) !== paid.amount) throw new IncomeFormatError([PAID]);
    const wrong = others.filter((g) => g.sub_breakdown?.length && sum(g.sub_breakdown) !== g.amount);
    if (wrong.length > 0) throw new IncomeFormatError(wrong.map((g) => g.field_name));
    const named = others.flatMap((g) => (g.sub_breakdown?.length ? g.sub_breakdown : [g]).map((l) => ({ ...l, group: g.field_name })));
    lines.push({ ...base, settledAt: at(order.released_time), gross: 0, ...add(named, unnamed), net: paid.amount / UNIT });
  }

  const nth = new Map<number, number>();
  for (const c of changes?.components ?? []) {
    const n = nth.get(c.date) ?? 0;
    nth.set(c.date, n + 1);
    const done = Number(c.adj_complete_date);
    if (!(done > 0)) continue; // no money has moved yet
    const parts = c.adjustment_breakdown ?? [];
    if (parts.length > 0 && sum(parts) !== c.adjustment_amount) throw new IncomeFormatError(['adjustment_amount']);
    const all = parts.length > 0 ? add(parts, unnamed) : { ...add([], unnamed), otherFee: 0 - c.adjustment_amount / UNIT, charges: [{ part: 'otherFee' as const, name: CHANGE, label: c.description ?? '', amount: c.adjustment_amount / UNIT }] };
    lines.push({ ...base, naturalKey: readKey(order.order_sn, `${c.date}|${n}`), settledAt: at(done), ...all, net: c.adjustment_amount / UNIT });
  }
  return { orderCode: order.order_sn, sourceId: String(order.order_id), lines, unnamed: [...unnamed].toSorted() };
}

const at = (seconds: number): string => new Date(seconds * 1000).toISOString();

/** Shopee states every deduction, so a kind that isn't there is 0. `gross` only where the goods are among the lines. */
function add(lines: readonly (Line & { group?: string })[], unnamed: Set<string>): Pick<SettlementInput, Part> & { charges: Charge[] } {
  const out: Partial<Record<Part, number>> & { refund: number } = { refund: 0, ...Object.fromEntries(FEE_PARTS.map((p) => [p, 0])) };
  const charges: Charge[] = [];
  for (const l of lines) {
    if (l.amount === 0) continue;
    const known = PART[l.field_name];
    if (!known) unnamed.add(l.field_name);
    const part = known ?? PART[l.group ?? ''] ?? 'otherFee';
    out[part] = (out[part] ?? 0) + (part === 'gross' ? l.amount : 0 - l.amount) / UNIT;
    charges.push({ part, name: l.field_name, label: l.display_name ?? '', amount: l.amount / UNIT });
  }
  return { ...out, charges };
}
