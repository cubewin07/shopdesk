import type { Returns } from '../stock/returns';
import type { Stock } from '../stock/stock';
import type { Database } from '../store/db';

export const RECEIPT_OUTCOMES = ['good', 'damaged', 'missing'] as const;
/** `missing`: nobody at the shop has seen it, or not all of it. */
export type ReceiptOutcome = (typeof RECEIPT_OUTCOMES)[number];
export interface Receipt {
  outcome: ReceiptOutcome;
  note: string;
  at: string;
}

/**
 * Whether goods came back, in the words of somebody at the shop. The same act as in Kho → Hàng hoàn, whichever page it is
 * done on, and also for an order that stock knows nothing about.
 */
export class Receipts {
  constructor(
    private readonly db: Database,
    private readonly stock: Stock,
    private readonly returns: Returns,
    private readonly now: () => Date = () => new Date(),
  ) {}

  mark(shopId: string, platformOrderId: string, outcome: ReceiptOutcome, note = ''): void {
    this.db.transaction(() => {
      const known = this.returns.find(platformOrderId, shopId);
      if (known?.received || this.outcomeOf(shopId, platformOrderId) === 'good') throw new Error('already received');
      if (outcome !== 'missing' && known && this.countsIn(shopId, platformOrderId)) {
        this.returns.receive(shopId, platformOrderId, known.lines.map((l) => ({ goodsId: l.goodsId, sellable: outcome === 'good' ? l.quantity : 0, damaged: outcome === 'damaged' ? l.quantity : 0, missing: 0 })), note);
      }
      this.db
        .prepare(
          `INSERT INTO order_receipts (shop_id, platform_order_id, outcome, note, created_at) VALUES (?, ?, ?, ?, ?)
           ON CONFLICT (shop_id, platform_order_id) DO UPDATE SET outcome = excluded.outcome, note = excluded.note, created_at = excluded.created_at`,
        )
        .run(shopId, platformOrderId, outcome, note, this.now().toISOString());
    })();
  }

  /** By order. What was received in Kho says more than a mark. */
  of(shopId: string): Map<string, Receipt> {
    const marks = this.db.prepare('SELECT platform_order_id AS id, outcome, note, created_at AS at FROM order_receipts WHERE shop_id = ?').all(shopId) as ({ id: string } & Receipt)[];
    const kho = this.db
      .prepare(
        `SELECT platform_order_id AS id, CASE WHEN SUM(missing) > 0 THEN 'missing' WHEN SUM(damaged) > 0 THEN 'damaged' ELSE 'good' END AS outcome, MAX(note) AS note, MAX(created_at) AS at
         FROM stock_returns WHERE shop_id = ? GROUP BY platform_order_id`,
      )
      .all(shopId) as ({ id: string } & Receipt)[];
    return new Map([...marks, ...kho].map(({ id, ...r }) => [id, r]));
  }

  private outcomeOf(shopId: string, platformOrderId: string): ReceiptOutcome | null {
    return (this.db.prepare('SELECT outcome FROM order_receipts WHERE shop_id = ? AND platform_order_id = ?').pluck().get(shopId, platformOrderId) as ReceiptOutcome | undefined) ?? null;
  }

  /** Goods that left before the stock was counted were in no count, unless they were back by then. */
  private countsIn(shopId: string, platformOrderId: string): boolean {
    const opened = this.stock.openedAt();
    if (!opened) return false;
    const left = this.db.prepare("SELECT 1 FROM stock_moves WHERE kind = 'order' AND shop_id = ? AND ref = ? GROUP BY goods_id HAVING SUM(quantity) < 0").get(shopId, platformOrderId);
    const back = this.db.prepare('SELECT 1 FROM returns WHERE shop_id = ? AND platform_order_id = ? AND goods_back_at > ?').get(shopId, platformOrderId, opened);
    return left !== undefined || back !== undefined;
  }
}
