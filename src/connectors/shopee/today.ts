import { z } from 'zod';
import type { ShopToday } from '../types';
import { shopeeOrderCounts } from './orders';
import type { PageRequest, PageResponse } from './page-api';

/** Seller Center's home page figures: today until now, in Vietnam time (docs/platforms/shopee.md → Q8). */
const METRICS: PageRequest = { method: 'GET', path: '/api/mydata/v2/homepage/key-metrics/', query: { order_type: 'confirmed' } };

// `sales` is left out on purpose: its unit is not confirmed yet (Q14).
const MetricsSchema = z.object({ code: z.literal(0), data: z.object({ orders: z.number().int().nonnegative(), uv: z.number().int().nonnegative() }) });

export class MetricsRefusedError extends Error {}

/** Orders and visitors today. Throws MetricsRefusedError when Shopee won't answer this request. */
export async function shopeeKeyMetrics(fetchPage: (req: PageRequest) => Promise<PageResponse>): Promise<Pick<ShopToday, 'orders' | 'visitors'>> {
  const r = await fetchPage(METRICS);
  if (r.error || r.redirect) throw new Error(`shopee key metrics: ${r.error ?? 'redirect'}`); // offline or logged out: may work later
  if (r.status !== 200) throw new MetricsRefusedError(`shopee key metrics: HTTP ${r.status}`);
  const parsed = MetricsSchema.safeParse(r.json);
  if (!parsed.success) throw new MetricsRefusedError('shopee key metrics: unexpected answer');
  return { orders: parsed.data.data.orders, visitors: parsed.data.data.uv };
}

export async function shopeeOpenOrders(fetchPage: (req: PageRequest) => Promise<PageResponse>, shopId: string): Promise<Pick<ShopToday, 'unpaid' | 'toShip' | 'shipping'>> {
  const { unpaid, toShip, shipping } = await shopeeOrderCounts(fetchPage, shopId);
  return { unpaid, toShip, shipping };
}
