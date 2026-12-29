import type { Product, ProductVariant } from '../../connectors/types';
import type { CostPriceInput } from '../finance/types';
import type { SheetRow } from '../sheet/types';
import type { VnDate } from '../stats/period';
import { isTotalRow, Skips, Unreadable, type Table } from './table';
import { BAD, numberOf } from './values';

export interface ProductsRead {
  /** With a price and stock for every variant; none when the file doesn't have both. */
  products: (Product & { rows: SheetRow[] })[];
  costs: (Omit<CostPriceInput, 'appliesFrom'> & { appliesFrom: VnDate | null })[];
  skips: Skips;
}

/** One row per variant. A product with one variant that can't be read is left out as a whole: Claude would quote the rest as all there is. */
export function readProducts(t: Table, shopId: string): ProductsRead {
  const skips = new Skips();
  const listing = t.has('productId') && t.has('name') && t.has('price') && t.has('stock');
  const groups = new Map<string, SheetRow[]>();
  t.rows.forEach((r) => {
    if (isTotalRow(r)) return skips.add(r, 'total_row');
    const id = t.code(r, 'productId');
    if (listing && typeof id !== 'string') return skips.add(r, id === BAD ? 'rounded_id' : 'no_id', t.cell(r, 'productId'));
    const key = typeof id === 'string' ? id : `row ${r.line}`;
    groups.set(key, [...(groups.get(key) ?? []), r]);
  });

  const products: ProductsRead['products'] = [];
  const costs: ProductsRead['costs'] = [];
  for (const [id, rows] of groups) {
    const before = skips.lines.length;
    const read = rows.map((r) => skips.read(r, () => readRow(t, r, listing)));
    if (skips.lines.length > before) {
      const bad = new Set(skips.lines.slice(before).map((l) => l.line));
      for (const r of rows) if (!bad.has(r.line)) skips.add(r, 'other_line_bad', id);
      continue;
    }
    const variants = read as Row[];
    // Some exports name the product only on its first row.
    const name = variants.find((v) => v.name)?.name ?? '';
    if (listing) products.push({ rows, platformProductId: id, name, variants: variants.map(({ variant, sku, price, stock }): ProductVariant => ({ name: variant, ...(sku && { sku }), price: price!, stock: stock! })) });
    for (const v of variants)
      if (v.cost !== null)
        // A SKU is the shop's own code, so its cost holds wherever that SKU is sold. A name only means something in its shop.
        costs.push({ ...(v.sku ? { sku: v.sku } : { shopId }), name: v.name || name || v.sku!, ...(v.variant && { variant: v.variant }), cost: v.cost, appliesFrom: v.appliesFrom });
  }
  skips.lines.sort((a, b) => a.line - b.line);
  return { products, costs, skips };
}

interface Row {
  name: string;
  variant: string;
  sku: string | null;
  price: number | null;
  stock: number | null;
  cost: number | null;
  appliesFrom: VnDate | null;
}

function readRow(t: Table, r: SheetRow, listing: boolean): Row {
  const positive = (field: string): number | null => {
    const v = t.amount(r, field);
    if (v !== null && v < 0) throw new Unreadable('negative', t.cell(r, field));
    return v;
  };
  const [name, sku] = [t.text(r, 'name'), t.id(r, 'sku')];
  if (!name && !sku) throw new Unreadable('no_name');
  t.onlyVnd(r);
  const [price, cost] = [positive('price'), positive('cost')];
  const n = numberOf(t.cell(r, 'stock'));
  if (listing) {
    if (n === BAD || (n !== null && !Number.isInteger(n))) throw new Unreadable('bad_quantity', t.cell(r, 'stock'));
    // Unknown is never 0: Claude would tell a buyer that it is free, or sold out.
    if (price === null || n === null) throw new Unreadable('no_price_or_stock', sku ?? name);
  }
  const from = t.when(r, 'appliesFrom');
  if (from === BAD) throw new Unreadable('bad_date', t.cell(r, 'appliesFrom'));
  return { name, variant: t.text(r, 'variant'), sku, price, stock: typeof n === 'number' ? Math.max(0, n) : null, cost, appliesFrom: from?.day ?? null };
}
