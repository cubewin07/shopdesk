import { randomUUID } from 'node:crypto';
import type { Database } from '../store/db';
import { FEE_PARTS, type Added, type FeePart, type OrderFees, type PayoutInput, type SettlementInput } from './types';

const COLUMN: Record<FeePart, string> = {
  commission: 'commission',
  paymentFee: 'payment_fee',
  shippingFee: 'shipping_fee',
  affiliate: 'affiliate',
  returnCost: 'return_cost',
  tax: 'tax',
  otherFee: 'other_fee',
};

/** What the platforms deducted and paid (overview-money design §4, §5). */
export class SettlementsStore {
  constructor(
    private readonly db: Database,
    private readonly now: () => Date = () => new Date(),
  ) {}

  /** A line that is already there is left alone, so a file can be read twice. */
  add(shopId: string, lines: readonly SettlementInput[], importId?: string): Added {
    const insert = this.db.prepare(
      `INSERT INTO settlements (id, shop_id, platform_order_id, payout_ref, settled_at, gross, refund, ${FEE_PARTS.map((p) => COLUMN[p]).join(', ')}, net, import_id, natural_key, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ${FEE_PARTS.map(() => '?').join(', ')}, ?, ?, ?, ?) ON CONFLICT (shop_id, natural_key) DO NOTHING`,
    );
    const at = this.now().toISOString();
    let added = 0;
    this.db.transaction(() => {
      for (const l of lines) {
        const fees = FEE_PARTS.map((p) => l[p] ?? null);
        added += insert.run(randomUUID(), shopId, l.platformOrderId ?? null, l.payoutRef ?? null, l.settledAt, l.gross ?? null, l.refund ?? null, ...fees, l.net, importId ?? null, l.naturalKey, at).changes;
      }
    })();
    return { added, known: lines.length - added };
  }

  /** A payout that is already there takes the newer amount and date; its bank entry stays matched. */
  addPayouts(shopId: string, payouts: readonly PayoutInput[], importId?: string): Added {
    const known = this.db.prepare('SELECT 1 FROM payouts WHERE shop_id = ? AND ref = ?');
    const upsert = this.db.prepare(
      `INSERT INTO payouts (id, shop_id, ref, paid_at, amount, import_id, created_at) VALUES (?, ?, ?, ?, ?, ?, ?)
       ON CONFLICT (shop_id, ref) DO UPDATE SET paid_at = excluded.paid_at, amount = excluded.amount, import_id = excluded.import_id`,
    );
    const at = this.now().toISOString();
    let added = 0;
    this.db.transaction(() => {
      for (const p of payouts) {
        if (!known.get(shopId, p.ref)) added += 1;
        upsert.run(randomUUID(), shopId, p.ref, p.paidAt, p.amount, importId ?? null, at);
      }
    })();
    return { added, known: payouts.length - added };
  }

  /** By order id. An order that is missing hasn't been settled, so its fees are unknown. */
  feesByOrder(shopId: string): Map<string, OrderFees> {
    // SUM over only NULLs is NULL: a deduction no file mentions stays unknown.
    const sums = FEE_PARTS.map((p) => `SUM(${COLUMN[p]}) AS ${p}`).join(', ');
    const rows = this.db
      .prepare(`SELECT platform_order_id AS id, SUM(net) AS net, ${sums} FROM settlements WHERE shop_id = ? AND platform_order_id IS NOT NULL GROUP BY platform_order_id`)
      .all(shopId) as ({ id: string; net: number } & Record<FeePart, number | null>)[];
    return new Map(
      rows.map((r) => {
        const known = FEE_PARTS.filter((p) => r[p] !== null);
        return [r.id, { parts: Object.fromEntries(known.map((p) => [p, r[p]])), total: known.reduce((n, p) => n + r[p]!, 0), net: r.net }] as const;
      }),
    );
  }
}
