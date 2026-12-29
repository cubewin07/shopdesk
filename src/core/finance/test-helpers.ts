import type { Order, OrderItem } from '../../connectors/types';
import type { OnlinePlatform } from '../domain';
import { OrdersStore } from '../orders/orders-store';
import { ShopSyncStore } from '../stats/shop-sync-store';
import type { FigureScope } from '../stats/sources';
import { vnDateStart, type VnDate } from '../stats/period';
import { DAY_MS, HOUR_MS } from '../stats/vn-time';
import { openDb } from '../store/db';
import { ShopsRepo } from '../store/shops-repo';
import { CostPricesStore } from './cost-prices-store';
import { CostsStore } from './costs-store';
import { Finance } from './finance';
import { SettlementsStore } from './settlements-store';
import type { SettlementInput } from './types';

/** An invented shop's books. "Now" is noon on 29 December 2026 in Vietnam. */
export function financeFixture() {
  const db = openDb(':memory:');
  const now = () => new Date(vnDateStart('2026-12-29') + 12 * HOUR_MS);
  const repo = new ShopsRepo(db);
  const orders = new OrdersStore(db);
  const sync = new ShopSyncStore(db);
  const settlements = new SettlementsStore(db, now);
  const costs = new CostsStore(db, now);
  const prices = new CostPricesStore(db, now);
  let n = 0;

  const shop = (platform: OnlinePlatform, displayName: string): string => {
    const id = repo.create({ platform, displayName }).id;
    sync.recordOrders(id, '2026-01-01T00:00:00.000Z', now().toISOString());
    return id;
  };
  /** Noon in Vietnam on that day. */
  const order = (shopId: string, day: VnDate, total: number, items: Partial<OrderItem>[] = [{}], over: Partial<Order> = {}): string => {
    const platformOrderId = over.platformOrderId ?? `o${++n}`;
    const at = new Date(vnDateStart(day) + 12 * HOUR_MS).toISOString();
    const lines = items.map((i): OrderItem => ({ name: 'Chảo vân đá', quantity: 1, price: items.length === 1 ? total : 0, ...i }));
    orders.upsert(shopId, { platformOrderId, buyerId: 'b1', status: 'completed', platformStatus: '', total, currency: 'VND', items: lines, createdAt: at, updatedAt: at, ...over });
    return platformOrderId;
  };
  const settle = (shopId: string, platformOrderId: string, line: Partial<SettlementInput> & { net: number }) =>
    settlements.add(shopId, [{ platformOrderId, settledAt: '2026-12-20T03:00:00.000Z', naturalKey: `k${++n}`, ...line }]);
  const scope = (shopIds: string[], from: VnDate, to: VnDate, everything = true): FigureScope => ({ from: vnDateStart(from), to: vnDateStart(to) + DAY_MS, shopIds, everything });
  return { db, now, repo, orders, sync, settlements, costs, prices, finance: new Finance(db, now), shop, order, settle, scope };
}
