import type { StoreGoods } from '../store-sales/types';
import type { StockPage } from './stock-page';

/** What can be sold over the counter from the shared stock, at the first price list's price. Nothing until the stock is open. */
export function goodsToSell(page: StockPage, listId = page.priceLists[0]?.id): StoreGoods[] {
  if (!page.openedAt) return [];
  return page.rows
    .filter((r) => r.active)
    .map((r) => ({ name: r.name, variant: '', sku: r.sku, ...(r.barcode && { barcode: r.barcode }), price: (listId && r.prices[listId]) || null, stock: r.sellable }));
}
