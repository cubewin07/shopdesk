import type { SaleItem, StoreGoods } from '../../../core/store-sales/types';

export const goodsName = (g: { name: string; variant?: string | null }): string => (g.variant ? `${g.name} (${g.variant})` : g.name);
/** Its name, and SKU only where it has one: what a sale or a count needs of a suggestion. */
export const asItem = (g: StoreGoods): Pick<SaleItem, 'name' | 'variant' | 'sku'> => ({ name: g.name, ...(g.variant && { variant: g.variant }), ...(g.sku && { sku: g.sku }) });
