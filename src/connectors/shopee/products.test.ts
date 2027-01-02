import { describe, expect, test } from 'vitest';
import fixture from '../../../test/fixtures/shopee/product-list.json';
import type { PageRequest, PageResponse } from './page-api';
import { UnreachableError } from '../registry';
import { listShopeeProducts, toProducts } from './products';

const res = (json: unknown): PageResponse => ({ status: 200, redirected: false, finalUrl: '', json });

describe('Shopee products', () => {
  test('each model is a variant at its current selling price, with available stock', () => {
    const [pan, pot] = toProducts(fixture);
    expect(pan).toEqual({
      platformProductId: '5000001',
      name: 'Chảo chống dính vân đá đáy từ',
      variants: [
        { name: '24cm', sku: '6000001', price: 189000, stock: 12 },
        { name: '28cm', sku: '6000002', price: 259000, stock: 0 },
      ],
    });
    expect(pot!.variants).toEqual([{ name: 'Mặc định', sku: '6000003', price: 289000, stock: 6 }]);
  });

  test('unlisted products are left out', () => {
    expect(toProducts(fixture).map((p) => p.platformProductId)).toEqual(['5000001', '5000002']);
  });

  test('a product without models gets one variant from its own price and stock', () => {
    const one = structuredClone(fixture);
    one.data.products = [{ ...one.data.products[2]!, tag: { ...one.data.products[2]!.tag, unlist: false } }];
    expect(toProducts(one)[0]!.variants).toEqual([{ name: 'Mặc định', price: 149000, stock: 3 }]);
  });

  test('a price that is not a number is a mismatch', () => {
    const bad = structuredClone(fixture);
    bad.data.products[0]!.model_list[0]!.price_detail.origin_price = 'abc';
    bad.data.products[0]!.model_list[0]!.price_detail.promotion_price = '';
    expect(() => toProducts(bad)).toThrow();
  });

  test('a product with a variant that has no price is left out, never listed at 0 đồng', () => {
    const odd = structuredClone(fixture);
    odd.data.products[0]!.model_list[0]!.price_detail.origin_price = '';
    odd.data.products[0]!.model_list[0]!.price_detail.promotion_price = '';
    expect(toProducts(odd).map((p) => p.platformProductId)).toEqual(['5000002']);
  });

  test('a body without products is a mismatch', () => {
    expect(() => toProducts({ code: 0, data: {} })).toThrow();
  });

  test('pages until the total, up to the limit', async () => {
    const calls: PageRequest[] = [];
    const page = (n: number, total: number) => {
      const f = structuredClone(fixture);
      f.data.page_info = { total, page_number: n, page_size: 2 };
      f.data.products = f.data.products.slice(0, 2).map((p) => ({ ...p, id: p.id + n * 10 }));
      return f;
    };
    const fetchPage = async (req: PageRequest) => {
      calls.push(req);
      return res(page(Number(req.query?.page_number), 3));
    };
    const all = await listShopeeProducts(fetchPage, { limit: 100, pageSize: 2 });
    expect(calls.map((c) => c.query)).toEqual([
      { page_number: 1, page_size: 2, list_type: 'all' },
      { page_number: 2, page_size: 2, list_type: 'all' },
    ]);
    expect(calls[0]!.path).toBe('/api/v3/opt/mpsku/list/v2/get_product_list');
    expect(all).toHaveLength(4);
    expect(await listShopeeProducts(fetchPage, { limit: 1, pageSize: 2 })).toHaveLength(1);
  });

  test('a failed page is an error, not an empty catalogue', async () => {
    await expect(listShopeeProducts(async () => ({ status: 0, redirected: true, redirect: true, finalUrl: '', json: null }), { limit: 10 })).rejects.toThrow();
  });

  test('a request that could not be made is not an answer from Shopee', async () => {
    await expect(listShopeeProducts(async () => ({ status: 0, redirected: false, error: 'network', finalUrl: '', json: null }), { limit: 10 })).rejects.toBeInstanceOf(UnreachableError);
  });
});
