import type { OrderItem } from '../../connectors/types';
import type { Matcher } from '../stock/matcher';
import { returnedPieces } from '../stock/returns';
import { shareOut } from '../stock/some-of';
import type { Part } from '../stock/types';
import type { Database } from '../store/db';

interface InKho {
  goodsId: string;
  sellable: number;
  lost: number;
}

/** What somebody at a shop has in hand again, fit to sell. Never because a platform says so. */
export class GoodsBack {
  private readonly marked: Set<string>;
  private readonly kho = new Map<string, InKho[]>();

  constructor(
    private readonly db: Database,
    private readonly shopId: string,
    private readonly matcher: Matcher,
  ) {
    this.marked = new Set(db.prepare("SELECT platform_order_id FROM order_receipts WHERE shop_id = ? AND outcome = 'good'").pluck().all(shopId) as string[]);
    const rows = db.prepare('SELECT platform_order_id AS id, goods_id AS goodsId, sellable, damaged + missing AS lost FROM stock_returns WHERE shop_id = ?').all(shopId) as ({ id: string } & InKho)[];
    for (const { id, ...r } of rows) this.kho.set(id, [...(this.kho.get(id) ?? []), r]);
  }

  /** Of each line of the order, how many pieces. */
  piecesOf(orderId: string, items: readonly OrderItem[]): number[] {
    const kho = this.kho.get(orderId);
    if (!kho && !this.marked.has(orderId)) return items.map(() => 0);
    const due = this.dueOf(orderId, items);
    // What was received in Kho says more than a mark.
    return kho?.some((r) => r.lost > 0) ? this.fitToSell(items, due, kho) : due;
  }

  /** What should come back: everything, unless the buyer sends back only some of it. */
  private dueOf(orderId: string, items: readonly OrderItem[]): number[] {
    const all = items.map((i) => i.quantity);
    const some = returnedPieces(this.db, this.shopId, orderId);
    const count = (n: readonly number[]) => n.reduce((x, y) => x + y, 0);
    // A size that has left the listing isn't named, so as many pieces as the order has are the order.
    return some === null || count(some.map((s) => s.quantity)) === count(all) ? all : shareOut(items, some);
  }

  private fitToSell(items: readonly OrderItem[], due: readonly number[], kho: readonly InKho[]): number[] {
    const left = new Map<string, number>();
    for (const r of kho) left.set(r.goodsId, (left.get(r.goodsId) ?? 0) + r.sellable);
    return items.map((i, n) => {
      const match = this.matcher.match(this.shopId, i);
      if (typeof match === 'string') return 0;
      const one: Part[] = this.matcher.taken(match.goods, 1);
      // A combo with a part missing is no combo.
      const pieces = Math.min(due[n]!, ...one.map((p) => Math.floor((left.get(p.goodsId) ?? 0) / p.quantity)));
      for (const p of one) left.set(p.goodsId, (left.get(p.goodsId) ?? 0) - p.quantity * pieces);
      return pieces;
    });
  }
}
