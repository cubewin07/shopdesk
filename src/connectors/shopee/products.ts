import { z } from 'zod';
import { UnreachableError } from '../registry';
import type { Product, ProductVariant } from '../types';
import type { PageRequest, PageResponse } from './page-api';

const PATH = '/api/v3/opt/mpsku/list/v2/get_product_list';

/** Seller Center prices are VND strings like "1045000.00". */
const Price = z.string().refine((s) => s === '' || /^\d+(\.\d+)?$/.test(s), 'not a price');
const Stock = z.object({ total_available_stock: z.number() }).passthrough();

const ModelSchema = z
  .object({
    id: z.union([z.number(), z.string()]),
    name: z.string(),
    stock_detail: Stock,
    price_detail: z.object({ origin_price: Price, promotion_price: Price.optional() }).passthrough(),
  })
  .passthrough();

const ProductSchema = z
  .object({
    id: z.union([z.number(), z.string()]),
    name: z.string(),
    tag: z.object({ unlist: z.boolean().optional() }).passthrough().optional(),
    price_detail: z.object({ price_min: Price, selling_price_min: Price.optional() }).passthrough(),
    stock_detail: Stock,
    model_list: z.array(ModelSchema),
  })
  .passthrough();

const ListSchema = z.object({
  code: z.literal(0),
  data: z.object({ page_info: z.object({ total: z.number() }).passthrough(), products: z.array(ProductSchema) }).passthrough(),
});

/** 0 means Shopee gave no price. */
const amount = (s: string | undefined): number => (s ? Number(s) : 0);
/** Owner decision 2026-12-21: the current selling price, i.e. the promotion price while one runs. */
const selling = (promo: string | undefined, regular: string): number => (amount(promo) > 0 ? amount(promo) : amount(regular));

function variantsOf(p: z.infer<typeof ProductSchema>): ProductVariant[] {
  if (p.model_list.length === 0) return [{ name: 'Mặc định', price: selling(p.price_detail.selling_price_min, p.price_detail.price_min), stock: p.stock_detail.total_available_stock }];
  return p.model_list.map((m) => ({ name: m.name || 'Mặc định', sku: String(m.id), price: selling(m.price_detail.promotion_price, m.price_detail.origin_price), stock: m.stock_detail.total_available_stock }));
}

/**
 * Throws on a body that doesn't match: an error must never look like an empty catalogue. A product with
 * an unpriced variant is left out whole: Claude quotes from this list, and must neither say 0 đồng nor
 * that a size doesn't exist.
 */
export function toProducts(json: unknown): Product[] {
  const list = ListSchema.parse(json);
  return list.data.products
    .filter((p) => !p.tag?.unlist)
    .map((p) => ({ platformProductId: String(p.id), name: p.name, variants: variantsOf(p) }))
    .filter((p) => p.variants.every((v) => v.price > 0));
}

function totalOf(json: unknown): number {
  return ListSchema.parse(json).data.page_info.total;
}

export async function listShopeeProducts(fetchPage: (req: PageRequest) => Promise<PageResponse>, opts: { limit: number; pageSize?: number }): Promise<Product[]> {
  const pageSize = opts.pageSize ?? 48;
  const out: Product[] = [];
  for (let page = 1, seen = 0; out.length < opts.limit; page++) {
    const r = await fetchPage({ method: 'GET', path: PATH, query: { page_number: page, page_size: pageSize, list_type: 'all' } });
    if (r.error) throw new UnreachableError('shopee products');
    if (r.status !== 200) throw new Error(`shopee products: HTTP ${r.status}${r.redirect ? ' (redirect)' : ''}`);
    const batch = toProducts(r.json);
    const pageCount = ListSchema.parse(r.json).data.products.length;
    out.push(...batch);
    seen += pageCount;
    if (pageCount === 0 || seen >= totalOf(r.json)) break;
  }
  return out.slice(0, opts.limit);
}
