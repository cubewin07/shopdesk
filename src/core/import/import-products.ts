import type { Product } from '../../connectors/types';
import { normalizeVi } from '../policy/normalize';
import { CostPricesStore } from '../finance/cost-prices-store';
import type { CostPriceInput } from '../finance/types';
import { ProductsStore } from '../orders/products-store';
import { vnDate } from '../stats/period';
import { SAMPLES, type ImportJob, type Outcome } from './outcome';
import { readProducts } from './read-products';

/** Prices and stock of the shop's products, and what they cost the shop. A product the file doesn't have is left as it is. */
export function importProducts({ db, table, options, shop, fileAt, now }: ImportJob): Outcome {
  const { products: listed, costs, skips } = readProducts(table, shop!.id);
  // As old as the file: Claude goes by when prices and stock were read.
  const store = new ProductsStore(db, () => new Date(fileAt));
  // Products of a file are as old as that file; any other time is a read of the shop itself, which drops what it no longer sells.
  const lastRead = db.prepare("SELECT MAX(updated_at) FROM products WHERE shop_id = ? AND updated_at NOT IN (SELECT file_at FROM imports WHERE kind = 'products' AND shop_id = ? AND file_at IS NOT NULL)").pluck().get(shop!.id, shop!.id) as string | null;
  const n = { added: 0, known: 0, updated: 0 };
  const products: Product[] = [];
  for (const { rows, ...p } of listed) {
    const there = store.get(shop!.id, p.platformProductId);
    if (!there && lastRead !== null && lastRead > fileAt) {
      // Claude quotes prices from this list.
      for (const r of rows) skips.add(r, 'not_sold_now', p.name);
      continue;
    }
    products.push(p);
    n[there ? 'known' : 'added'] += 1;
    if (there && there.updatedAt > fileAt) continue;
    if (there && (there.name !== p.name || JSON.stringify(there.variants) !== JSON.stringify(p.variants))) n.updated += 1;
    store.upsert(shop!.id, p);
  }

  skips.lines.sort((a, b) => a.line - b.line);

  // The latest price of the same product on that day; one typed in, or told by another file, after this file was made is newer than it.
  const held = db.prepare(
    `SELECT cost, applies_from AS appliesFrom, created_at AS createdAt FROM cost_prices
     WHERE COALESCE(shop_id, '') = ? AND COALESCE(sku, '') = ? AND name_norm = ? AND variant_norm = ? AND applies_from <= ? ORDER BY applies_from DESC LIMIT 1`,
  );
  // Without a day from the file or the owner it is today, which says nothing about which price is newer.
  const rows = costs.map((c): CostPriceInput & { dayGiven: boolean } => {
    const day = c.appliesFrom ?? options.appliesFrom;
    return { ...c, appliesFrom: day ?? vnDate(now), dayGiven: day !== undefined };
  });
  const c = { added: 0, known: 0, updated: 0 };
  const write = rows.filter((r) => {
    const there = held.get(r.shopId ?? '', r.sku ?? '', normalizeVi(r.name), normalizeVi(r.variant ?? ''), r.appliesFrom) as { cost: number; appliesFrom: string; createdAt: string } | undefined;
    const same = there?.cost === r.cost;
    const saidLater = there !== undefined && there.createdAt > fileAt && (there.appliesFrom === r.appliesFrom || !r.dayGiven);
    if (!there) c.added += 1;
    else c.known += 1;
    if (same || saidLater) return false;
    if (there) c.updated += 1;
    return true;
  });
  // As old as the file, so that a file made before it never undoes it.
  new CostPricesStore(db, () => new Date(fileAt)).add(write, 'file');

  return {
    ...(products.length > 0 ? n : c),
    skips,
    notes: [],
    costPrices: products.length > 0 ? write.length : 0,
    samples: (products.length > 0
      ? products.map((p) => ({ at: null, title: p.name, detail: p.variants.map((v) => `${v.name || p.name} ×${v.stock}`).join(', '), amount: p.variants[0]!.price }))
      : rows.map((r) => ({ at: r.appliesFrom, title: r.name, detail: [r.variant, r.sku].filter(Boolean).join(' · '), amount: r.cost }))
    ).slice(0, SAMPLES),
  };
}
