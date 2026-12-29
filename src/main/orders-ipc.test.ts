import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';
import { AuditLog } from '../core/audit';
import { EventBus } from '../core/events';
import { OrdersStore } from '../core/orders/orders-store';
import { DEFAULT_LIMITS } from '../core/orders/unusual';
import { UnusualOrders } from '../core/orders/unusual-orders';
import { Settings } from '../core/settings';
import { openDb } from '../core/store/db';
import { ShopsRepo } from '../core/store/shops-repo';
import { CHANNELS } from '../shared/ipc';
import { registerOrdersIpc, UNUSUAL_COALESCE_MS, watchUnusualOrders } from './orders-ipc';

const handlers = new Map<string, (event: unknown, ...args: unknown[]) => unknown>();
const invoke = async (channel: string, ...args: unknown[]) => handlers.get(channel)!({}, ...args);

beforeEach(() => {
  const db = openDb(':memory:');
  const bus = new EventBus();
  const orders = new OrdersStore(db);
  const shop = new ShopsRepo(db).create({ platform: 'fake', displayName: 'Bếp' }).id;
  const at = '2026-12-20T05:00:00.000Z';
  orders.upsert(shop, { platformOrderId: 'P1', buyerId: '', status: 'to_ship', platformStatus: '', total: 1, currency: 'VND', items: [{ name: 'Chảo', quantity: 1, price: 1 }], createdAt: at, updatedAt: at });
  registerOrdersIpc({ handle: (c, fn) => void handlers.set(c, fn), on: () => {} }, { orders, unusual: new UnusualOrders({ db, bus, settings: new Settings(db, bus), audit: new AuditLog(db) }) });
});

describe('orders ipc', () => {
  test('a page with a filter, and nothing it does not know', async () => {
    expect(await invoke(CHANNELS.ordersPage, { search: 'chao', statuses: ['to_ship'], sort: { by: 'total', dir: 'asc' } })).toMatchObject({ orders: [{ platformOrderId: 'P1' }], counts: { to_ship: 1 } });
    for (const bad of [{ statuses: ['lost'] }, { statuses: [] }, { sort: { by: 'buyer', dir: 'asc' } }, { limit: 501 }, { search: 'x'.repeat(201) }, { platform: 'sapo' }, { from: 'yesterday' }]) await expect(invoke(CHANNELS.ordersPage, bad)).rejects.toThrow();
  });

  test('limits and dismissing are checked', async () => {
    expect(await invoke(CHANNELS.ordersUnusualLimits)).toEqual(DEFAULT_LIMITS);
    await invoke(CHANNELS.ordersSetUnusualLimits, { ...DEFAULT_LIMITS, shipDays: 5 });
    expect(await invoke(CHANNELS.ordersUnusualLimits)).toMatchObject({ shipDays: 5 });
    await expect(invoke(CHANNELS.ordersSetUnusualLimits, { shipDays: 4 })).rejects.toThrow();
    expect(await invoke(CHANNELS.ordersDismissUnusual, 's', 'P1', 'low_price', true)).toBe(false);
    await expect(invoke(CHANNELS.ordersDismissUnusual, 's', 'P1', 'ugly', true)).rejects.toThrow();
  });
});

describe('the watch', () => {
  beforeEach(() => void vi.useFakeTimers());
  afterEach(() => void vi.useRealTimers());

  test('looks at the start, once for several syncs together, every hour, and goes on after a failure', () => {
    const bus = new EventBus();
    const scan = vi.fn();
    const onError = vi.fn();
    const stop = watchUnusualOrders(bus, { scan }, { onError });
    vi.advanceTimersByTime(UNUSUAL_COALESCE_MS);
    expect(scan).toHaveBeenCalledTimes(1);
    for (const shopId of ['a', 'b', 'c']) bus.emit({ type: 'orders.synced', shopId });
    scan.mockImplementationOnce(() => {
      throw new Error('broken');
    });
    vi.advanceTimersByTime(UNUSUAL_COALESCE_MS);
    expect(scan).toHaveBeenCalledTimes(2);
    expect(onError).toHaveBeenCalledOnce();
    vi.advanceTimersByTime(60 * 60_000);
    expect(scan).toHaveBeenCalledTimes(3);
    stop();
    bus.emit({ type: 'orders.synced', shopId: 'a' });
    vi.advanceTimersByTime(2 * 60 * 60_000);
    expect(scan).toHaveBeenCalledTimes(3);
  });
});
