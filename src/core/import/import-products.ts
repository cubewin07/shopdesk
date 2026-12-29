import { normalizeVi } from '../policy/normalize';
import { CostPricesStore } from '../finance/cost-prices-store';
import type { CostPriceInput } from '../finance/types';
import { ProductsStore } from '../orders/products-store';
import { vnDate } from '../stats/period';
import { SAMPLES, type ImportJob, type Outcome } from './outcome';
import { readProducts } from './read-products';

/** Prices and stock of the shop's products, and what they cost the shop. A product the file doesn't have is left as it is. */
export function importProducts({ db, table, options, shop, fileAt, now }: ImportJob): Outcome {
  const { products, costs, skips } = readProducts(table, shop!.id);
  // As old as the file: Claude goes by when prices and stock were read.
  const store = new ProductsStore(db, () => new Date(fileAt));
  const n = { added: 0, known: 0, updated: 0 };
  for (const p of products) {
    const there = store.get(shop!.id, p.platformProductId);
    n[there ? 'known' : 'added'] += 1;
    if (there && there.updatedAt > fileAt) continue;
    if (there && (there.name !== p.name || JSON.stringify(there.variants) !== JSON.stringify(p.variants))) n.updated += 1;
    store.upsert(shop!.id, p);
  }

  // The latest price of the same product on that day; one typed in after the file was made is newer than the file.
  const held = db.prepare(
    `SELECT cost, applies_from AS appliesFrom, source, created_at AS createdAt FROM cost_prices
     WHERE COALESCE(shop_id, '') = ? AND COALESCE(sku, '') = ? AND name_norm = ? AND variant_norm = ? AND applies_from <= ? ORDER BY applies_from DESC LIMIT 1`,
  );
  // Without a day from the file or the owner it is today, which says nothing about which price is newer.
  const rows = costs.map((c): CostPriceInput & { dayGiven: boolean } => {
    const day = c.appliesFrom ?? options.appliesFrom;
    return { ...c, appliesFrom: day ?? vnDate(now), dayGiven: day !== undefined };
  });
  const c = { added: 0, known: 0, updated: 0 };
  const write = rows.filter((r) => {
    const there = held.get(r.shopId ?? '', r.sku ?? '', normalizeVi(r.name), normalizeVi(r.variant ?? ''), r.appliesFrom) as { cost: number; appliesFrom: string; source: string; createdAt: string } | undefined;
    const same = there?.cost === r.cost;
    const typedLater = there?.source === 'manual' && there.createdAt > fileAt && (there.appliesFrom === r.appliesFrom || !r.dayGiven);
    if (!there) c.added += 1;
    else c.known += 1;
    if (same || typedLater) return false;
    if (there) c.updated += 1;
    return true;
  });
  new CostPricesStore(db).add(write, 'file');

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
