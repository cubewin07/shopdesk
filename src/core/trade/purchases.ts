import type { CostPricesStore } from '../finance/cost-prices-store';
import { skuKey } from '../finance/cost-book';
import { split } from '../orders/sold';
import { vnDate } from '../stats/period';
import type { GoodsStore } from '../stock/goods-store';
import type { Stock } from '../stock/stock';
import type { Goods } from '../stock/types';
import type { Database } from '../store/db';
import type { Parties } from './parties';
import { PurchaseInputSchema, type Paying, type Purchase, type PurchaseInput, type PurchaseLine, type PurchaseStatus } from './types';

interface Row {
  id: string;
  supplierId: string;
  status: PurchaseStatus;
  discount: number;
  extraCost: number;
  note: string;
  createdAt: string;
  receivedAt: string | null;
}
type LineRow = PurchaseLine & { purchaseId: string; costAfter: number | null; costBefore: number | null };

const goodsTotal = (lines: readonly { quantity: number; price: number }[]): number => lines.reduce((n, l) => n + l.quantity * l.price, 0);

const byValue = (amount: number, lines: Purchase['lines']): number[] => {
  const values = lines.map((l) => l.quantity * l.price);
  return split(amount, values.some((v) => v > 0) ? values : lines.map((l) => l.quantity));
};

/** What each line really cost, all its pieces together: the discount and the extra costs go by value. */
export function landed(p: Pick<Purchase, 'lines' | 'discount' | 'extraCost'>): number[] {
  const extra = byValue(p.extraCost, p.lines);
  const off = byValue(p.discount, p.lines);
  return p.lines.map((l, i) => l.quantity * l.price + extra[i]! - off[i]!);
}

export interface PurchasesDeps {
  db: Database;
  goods: GoodsStore;
  stock: Stock;
  parties: Parties;
  prices: CostPricesStore;
  now?: () => Date;
}

/** Goods bought in (stock-and-trade design §4). Receiving adds stock and debt and moves the cost price; nothing else does. */
export class Purchases {
  private readonly now: () => Date;

  constructor(private readonly d: PurchasesDeps) {
    this.now = d.now ?? (() => new Date());
  }

  /** A draft: nothing has come in yet. With `id`, changes that draft. */
  save(raw: PurchaseInput, id?: string): string {
    const p = PurchaseInputSchema.parse(raw);
    if (p.discount > goodsTotal(p.lines)) throw new Error('the discount is more than the goods');
    if (new Set(p.lines.map((l) => l.goodsId)).size !== p.lines.length) throw new Error('the same goods twice');
    if (this.d.parties.get(p.supplierId).kind !== 'supplier') throw new Error('unknown party');
    const goods = this.goods();
    if (p.lines.some((l) => goods.get(l.goodsId)?.parts.length !== 0)) throw new Error('not goods that can be bought');
    return this.d.db.transaction(() => {
      if (id) this.only(id, 'draft');
      const made = id ?? `NH${String((this.d.db.prepare('SELECT COUNT(*) FROM purchases').pluck().get() as number) + 1).padStart(4, '0')}`;
      this.d.db
        .prepare(
          `INSERT INTO purchases (id, supplier_id, status, discount, extra_cost, note, created_at) VALUES (?, ?, 'draft', ?, ?, ?, ?)
           ON CONFLICT (id) DO UPDATE SET supplier_id = excluded.supplier_id, discount = excluded.discount, extra_cost = excluded.extra_cost, note = excluded.note`,
        )
        .run(made, p.supplierId, p.discount, p.extraCost, p.note, this.now().toISOString());
      this.d.db.prepare('DELETE FROM purchase_lines WHERE purchase_id = ?').run(made);
      const add = this.d.db.prepare('INSERT INTO purchase_lines (purchase_id, goods_id, position, quantity, price) VALUES (?, ?, ?, ?, ?)');
      p.lines.forEach((l, i) => add.run(made, l.goodsId, i, l.quantity, l.price));
      return made;
    })();
  }

  /** The goods are here: stock, what the supplier is owed, and the cost price as a moving average. */
  receive(id: string, paying?: Paying): void {
    this.d.db.transaction(() => {
      const p = this.only(id, 'draft');
      const at = this.now();
      const day = vnDate(at.getTime());
      const goods = this.goods();
      const levels = new Map(this.d.stock.levels().map((l) => [l.goodsId, l.onHand]));
      const costs = landed(p);
      p.lines.forEach((l, i) => {
        const g = goods.get(l.goodsId)!;
        const known = this.costOf(g, day);
        const had = Math.max(0, levels.get(g.id) ?? 0);
        // Goods on the shelf without a known cost say nothing about it: the new ones do.
        const cost = Math.max(0, Math.round(known === null ? costs[i]! / l.quantity : (had * known + costs[i]!) / (had + l.quantity)));
        const before = this.d.prices.same({ sku: g.sku, name: g.name, cost, appliesFrom: day })?.cost ?? null;
        this.d.prices.add([{ sku: g.sku, name: g.name, cost, appliesFrom: day }], 'manual');
        this.d.db.prepare('UPDATE purchase_lines SET cost_after = ?, cost_before = ? WHERE purchase_id = ? AND goods_id = ?').run(cost, before, id, g.id);
        this.d.stock.change(g.id, l.quantity, 'purchase', { ref: id });
      });
      this.d.db.prepare("UPDATE purchases SET status = 'received', received_at = ? WHERE id = ?").run(at.toISOString(), id);
      this.d.parties.owe(p.supplierId, p.total, 'purchase', id);
      if (paying && paying.amount > 0) this.d.parties.pay(p.supplierId, paying, '', id);
    })();
  }

  /** Goods sent back to the supplier, at what they were bought for. */
  giveBack(id: string, back: readonly { goodsId: string; quantity: number }[]): void {
    this.d.db.transaction(() => {
      const p = this.only(id, 'received');
      const off = byValue(p.discount, p.lines);
      let worth = 0;
      for (const b of back) {
        const i = p.lines.findIndex((l) => l.goodsId === b.goodsId);
        const line = p.lines[i];
        if (!line || !Number.isInteger(b.quantity) || b.quantity <= 0 || line.returned + b.quantity > line.quantity) throw new Error('more than was bought');
        const value = line.quantity * line.price - off[i]!;
        // By what is back in all, so that the last piece brings the sum to exactly what was owed.
        const upTo = (n: number) => Math.round((value * n) / line.quantity);
        worth += upTo(line.returned + b.quantity) - upTo(line.returned);
        this.d.db.prepare('UPDATE purchase_lines SET returned = returned + ? WHERE purchase_id = ? AND goods_id = ?').run(b.quantity, id, b.goodsId);
        this.d.stock.change(b.goodsId, -b.quantity, 'purchase', { ref: id });
      }
      this.d.parties.owe(p.supplierId, -worth, 'return', id);
    })();
  }

  /** A mistake: stock and debt go back, and so does the cost price unless it has changed since. Payments stay with the supplier. */
  cancel(id: string): void {
    this.d.db.transaction(() => {
      const p = this.get(id);
      if (p.status === 'cancelled') throw new Error('cancelled');
      this.d.db.prepare("UPDATE purchases SET status = 'cancelled' WHERE id = ?").run(id);
      if (p.status === 'draft') return;
      const goods = this.goods();
      const day = vnDate(Date.parse(p.receivedAt!));
      for (const l of this.lines(id)) {
        this.d.stock.change(l.goodsId, l.returned - l.quantity, 'purchase', { ref: id });
        const g = goods.get(l.goodsId)!;
        const row = this.d.prices.same({ sku: g.sku, name: g.name, cost: 0, appliesFrom: day });
        if (!row || row.cost !== l.costAfter) continue;
        if (l.costBefore === null) this.d.prices.remove(row.id);
        else this.d.prices.correct(row.id, l.costBefore);
      }
      this.d.parties.settle(p.supplierId, 'purchase', id, 0);
      this.d.parties.settle(p.supplierId, 'return', id, 0);
    })();
  }

  /** Newest first. */
  all(): Purchase[] {
    const lines = new Map<string, PurchaseLine[]>();
    for (const { purchaseId, goodsId, quantity, price, returned } of this.d.db.prepare(`${LINES} ORDER BY position`).all() as LineRow[])
      lines.set(purchaseId, [...(lines.get(purchaseId) ?? []), { goodsId, quantity, price, returned }]);
    return (this.d.db.prepare(`${PURCHASES} ORDER BY created_at DESC, id DESC`).all() as Row[]).map((r) => {
      const own = lines.get(r.id) ?? [];
      return { ...r, lines: own, total: goodsTotal(own) - r.discount };
    });
  }

  get(id: string): Purchase {
    const r = this.d.db.prepare(`${PURCHASES} WHERE id = ?`).get(id) as Row | undefined;
    if (!r) throw new Error('unknown purchase');
    const lines = this.lines(id).map(({ goodsId, quantity, price, returned }) => ({ goodsId, quantity, price, returned }));
    return { ...r, lines, total: goodsTotal(lines) - r.discount };
  }

  private only(id: string, status: PurchaseStatus): Purchase {
    const p = this.get(id);
    if (p.status !== status) throw new Error(`not ${status}`);
    return p;
  }
  private lines(id: string): LineRow[] {
    return this.d.db.prepare(`${LINES} WHERE purchase_id = ? ORDER BY position`).all(id) as LineRow[];
  }
  private goods(): Map<string, Goods> {
    return new Map(this.d.goods.all().map((g) => [g.id, g]));
  }
  /** Its cost price that day, from its SKU. */
  private costOf(g: Goods, day: string): number | null {
    return this.d.prices.all().find((c) => !c.shopId && skuKey(c.sku) === skuKey(g.sku) && c.appliesFrom <= day)?.cost ?? null;
  }
}

const PURCHASES = 'SELECT id, supplier_id AS supplierId, status, discount, extra_cost AS extraCost, note, created_at AS createdAt, received_at AS receivedAt FROM purchases';
const LINES = 'SELECT purchase_id AS purchaseId, goods_id AS goodsId, quantity, price, returned, cost_after AS costAfter, cost_before AS costBefore FROM purchase_lines';
