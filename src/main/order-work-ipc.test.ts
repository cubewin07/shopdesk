import { beforeEach, expect, test, vi } from 'vitest';
import { AuditLog } from '../core/audit';
import type { Shop } from '../core/domain';
import { EventBus } from '../core/events';
import { SettlementsStore } from '../core/finance/settlements-store';
import { OrdersStore } from '../core/orders/orders-store';
import { PrepStore } from '../core/orders/prep-store';
import { Settings } from '../core/settings';
import { GoodsStore } from '../core/stock/goods-store';
import { LinksStore } from '../core/stock/links-store';
import { Returns } from '../core/stock/returns';
import { Stock } from '../core/stock/stock';
import { openDb } from '../core/store/db';
import { ShopsRepo } from '../core/store/shops-repo';
import { Receipts } from '../core/tracking/receipts';
import { registerOrderWorkIpc } from './order-work-ipc';

let call: (method: string, ...args: unknown[]) => Promise<unknown>;
let audit: AuditLog;
let shop: Shop;
const openPdf = vi.fn(async (_name: string, _page: string) => {});
const changed = vi.fn();
const ref = (platformOrderId: string) => ({ shopId: shop.id, platformOrderId });

beforeEach(() => {
  vi.clearAllMocks();
  const db = openDb(':memory:');
  const bus = new EventBus();
  bus.on('orders.prepared_changed', changed);
  audit = new AuditLog(db);
  shop = new ShopsRepo(db).create({ platform: 'shopee', displayName: 'Bếp <Thử>' });
  const orders = new OrdersStore(db);
  const at = '2027-01-02T03:00:00.000Z';
  const add = (id: string, status: 'to_ship' | 'cancelled') => orders.upsert(shop.id, { platformOrderId: id, buyerId: 'b', buyerName: 'Khách Hà', status, platformStatus: '', total: 1, currency: 'VND', items: [{ name: 'Chảo <26>', quantity: 2, price: 1 }], createdAt: at, updatedAt: at });
  add('A1', 'to_ship');
  add('A2', 'cancelled');
  const stock = new Stock({ db, settings: new Settings(db, bus), goods: new GoodsStore(db), links: new LinksStore(db) });
  const handlers = new Map<string, (e: unknown, ...a: unknown[]) => unknown>();
  registerOrderWorkIpc({ handle: (c, fn) => void handlers.set(c, fn), on: () => {} } as Parameters<typeof registerOrderWorkIpc>[0], {
    db, bus, audit, orders, stock, openPdf,
    prep: new PrepStore(db),
    settlements: new SettlementsStore(db),
    receipts: new Receipts(db, new Returns(db, stock)),
    rules: () => ({ tolerance: 0, overdueDays: 14 }),
    canRead: () => true,
    shops: () => [shop],
    now: () => new Date(at),
  });
  call = async (m, ...a) => handlers.get(`orderWork:${m}`)!({}, ...a);
});

test('the printed list escapes names, says what was left out and names no buyer', async () => {
  expect(await call('picks', [ref('A1'), ref('A2')])).toMatchObject({ lines: [{ name: 'Chảo <26>', quantity: 2 }], left: [ref('A2')] });
  await call('print', [ref('A1'), ref('A2')]);
  const [name, page] = openPdf.mock.calls[0]!;
  expect(name).toBe('danh-sach-lay-hang-2027-01-02.pdf');
  expect(page).toContain('Chảo &lt;26&gt;');
  expect(page).toContain('Bếp &lt;Thử&gt;: #A1 (2)');
  expect(page).toContain('không còn: #A2');
  expect(page).not.toContain('Khách Hà');
  await expect(call('print', [ref('A2')])).rejects.toThrow('nothing to pick');
});

test('marking is written to Nhật ký and announced once, only when something changed', async () => {
  expect(await call('prepared', [ref('A1')], true)).toBe(1);
  expect(await call('prepared', [ref('A1')], true)).toBe(0);
  expect(await call('prepared', [ref('A1')], false)).toBe(1);
  expect(changed).toHaveBeenCalledTimes(2);
  expect(audit.recent(5).map((e) => e.action).toSorted()).toEqual(['orders.prepared', 'orders.unprepared']);
});

test('arguments are checked', async () => {
  for (const bad of [[], 'A1', [{ shopId: shop.id }], Array.from({ length: 501 }, () => ref('A1'))]) await expect(call('picks', bad)).rejects.toThrow();
  await expect(call('prepared', [ref('A1')], 'yes')).rejects.toThrow();
  expect(await call('story', shop.id, 'none')).toBeNull();
  expect(await call('story', shop.id, 'A1')).toMatchObject({ steps: [{ kind: 'placed' }, { kind: 'sent', done: false }, {}, {}] });
});
