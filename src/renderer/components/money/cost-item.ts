import type { CostItem } from '../../../core/finance/cost-items';
import { ALWAYS } from '../../../core/finance/types';
import { vi } from '../../i18n/vi';
import { formatVnd } from '../overview/format';

export const longDay = (d: string): string => d.split('-').reverse().join('/');
/** Today in Vietnam, for a date field. */
export const vnToday = (): string => new Date(Date.now() + 7 * 3_600_000).toISOString().slice(0, 10);
export const itemName = (i: Pick<CostItem, 'name' | 'variant'>): string => (i.variant ? `${i.name} (${i.variant})` : i.name);
/** Shops can have prices of their own, so there may be more than one. */
export const pricesText = (i: CostItem): string => i.costs.toSorted((a, b) => a - b).map(formatVnd).join(' / ');
export const sinceText = (day: string): string => (day === ALWAYS ? vi.money.costPrices.always : vi.money.costPrices.since(longDay(day)));
/** What a price typed for this item is kept under, and which prices it takes over from. */
export const priceTarget = (i: CostItem) => ({ name: i.name, ...(i.variant && { variant: i.variant }), ...(i.sku && { sku: i.sku }), ...(i.prices.length > 0 && { instead: i.prices.map((p) => p.id) }) });
