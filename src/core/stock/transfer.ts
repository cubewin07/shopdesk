import type { AuditLog } from '../audit';
import type { EventBus } from '../events';
import { skuKey } from '../finance/cost-book';
import { CostPricesStore } from '../finance/cost-prices-store';
import { ALWAYS } from '../finance/types';
import type { Database } from '../store/db';
import type { Parties } from '../trade/parties';
import type { GoodsStore } from './goods-store';
import type { LinksStore } from './links-store';
import type { Stock } from './stock';
import { TransferFileSchema, type TransferFile, type TransferSummary } from './transfer-file';

const DIFFERS_SHOWN = 200;

/** Undoes a preview. */
class Undo extends Error {}

export interface TransferDeps {
  db: Database;
  goods: GoodsStore;
  links: LinksStore;
  stock: Stock;
  parties: Parties;
  audit: AuditLog;
  bus: EventBus;
}

/** Takes over from an earlier system. A preview is the same transfer, undone: what it says is what will happen. */
export class Transfer {
  constructor(private readonly d: TransferDeps) {}

  preview(raw: unknown): TransferSummary {
    const file = TransferFileSchema.parse(raw);
    let summary: TransferSummary | null = null;
    try {
      this.d.db.transaction(() => {
        summary = this.write(file);
        throw new Undo();
      })();
    } catch (e) {
      if (!(e instanceof Undo)) throw e;
    }
    return summary!;
  }

  run(raw: unknown): TransferSummary {
    const file = TransferFileSchema.parse(raw);
    const summary = this.d.db.transaction(() => {
      const s = this.write(file);
      const { differs, ...figures } = s;
      this.d.audit.record({ actor: 'operator', action: 'stock.opened', details: { ...figures, differs: differs.length } });
      return s;
    })();
    this.d.bus.emit({ type: 'stock.changed' });
    return summary;
  }

  private write(file: TransferFile): TransferSummary {
    const { goods, links, stock, parties, db } = this.d;
    const again = stock.openedAt() !== null;
    const ids = new Map<string, string>();
    for (const g of file.goods) ids.set(skuKey(g.sku), goods.save({ sku: g.sku, barcode: g.barcode ?? null, name: g.name, unit: g.unit, active: g.active, ...(g.minStock != null && { minStock: g.minStock }) }));
    if (ids.size !== file.goods.length) throw new Error('two goods share an SKU');
    const idOf = (sku: string): string => {
      const id = ids.get(skuKey(sku));
      if (!id) throw new Error(`a combo is made of ${sku}, which isn't in the file`);
      return id;
    };
    const combos = file.goods.filter((g) => g.parts.length > 0);
    const plain = file.goods.filter((g) => g.parts.length === 0);
    for (const g of plain) goods.setParts(idOf(g.sku), []);
    // Goods that became a combo had stock of their own; a combo has none.
    const wasPlain = new Set(goods.all().filter((g) => g.parts.length === 0).map((g) => g.id));
    for (const g of combos) if (wasPlain.has(idOf(g.sku))) stock.count(idOf(g.sku), 0);
    for (const g of combos) goods.setParts(idOf(g.sku), g.parts.map((p) => ({ goodsId: idOf(p.sku), quantity: p.quantity })));

    for (const g of file.goods) for (const [name, price] of Object.entries(g.prices)) goods.setPrice(idOf(g.sku), goods.priceList(name), price || null);
    const prices = new CostPricesStore(db);
    const known = new Set(prices.all().map((p) => skuKey(p.sku)));
    // A price the owner has typed stands.
    const costs = file.goods.filter((g) => g.cost && !known.has(skuKey(g.sku)));
    prices.add(costs.map((g) => ({ sku: g.sku, name: g.name, cost: g.cost!, appliesFrom: ALWAYS })), 'file');

    const shops = new Set(db.prepare('SELECT id FROM shops WHERE deleted_at IS NULL').pluck().all() as string[]);
    const fit = file.links.filter((l) => shops.has(l.shopId) && ids.has(skuKey(l.sku)));
    for (const l of fit) links.set(l.shopId, l, idOf(l.sku), 'file');
    // Last: links and parts say which open orders are known.
    stock.open(plain.map((g) => ({ goodsId: idOf(g.sku), sellable: g.sellable })), file.takenAt);
    stock.settle();

    for (const { debt, ...p } of file.parties) {
      const known = parties.idOfCode(p.kind, p.code);
      // What the owner has written about them since stands; the debt is the file's.
      parties.setDebt(known ?? parties.save(p), debt, 'opening');
    }
    const owed = (kind: 'supplier' | 'customer') => file.parties.filter((p) => p.kind === kind);
    const debts = (kind: 'supplier' | 'customer') => owed(kind).reduce((n, p) => n + p.debt, 0);

    const levels = new Map(stock.levels().map((l) => [l.goodsId, l]));
    // The earlier system set the listings until now.
    links.checked(links.all().flatMap((l) => (l.goodsId ? [{ ...l, onSale: (levels.get(l.goodsId)?.sellable ?? 0) > 0 }] : [])));
    const shelf = plain.map((g) => ({ g, level: levels.get(idOf(g.sku))! }));
    const sum = (of: (x: (typeof shelf)[number]) => number) => shelf.reduce((n, x) => n + of(x), 0);
    return {
      from: file.from,
      takenAt: file.takenAt,
      goods: file.goods.length,
      combos: combos.length,
      stocked: shelf.filter((x) => x.level.sellable > 0).length,
      sellable: sum((x) => x.level.sellable),
      onHand: sum((x) => x.level.onHand),
      held: sum((x) => x.level.held),
      links: fit.length,
      linksLeftOut: file.links.length - fit.length,
      costs: costs.length,
      suppliers: owed('supplier').length,
      customers: owed('customer').length,
      payable: debts('supplier'),
      receivable: debts('customer'),
      differs: shelf
        .filter((x) => x.level.onHand !== x.g.onHand)
        .map((x) => ({ sku: x.g.sku, name: x.g.name, theirs: x.g.onHand, ours: x.level.onHand }))
        .slice(0, DIFFERS_SHOWN),
      again,
    };
  }
}
