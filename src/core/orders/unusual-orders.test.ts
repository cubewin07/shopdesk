import { beforeEach, describe, expect, test } from 'vitest';
import type { Order } from '../../connectors/types';
import { AuditLog } from '../audit';
import { EventBus, type AppEvent } from '../events';
import { Settings } from '../settings';
import { DEFAULT_SERVICE_SETTINGS, saveServiceSettings } from '../stats/service-settings';
import { ShopSyncStore } from '../stats/shop-sync-store';
import { openDb, type Database } from '../store/db';
import { ShopsRepo } from '../store/shops-repo';
import { OrdersStore } from './orders-store';
import { DEFAULT_LIMITS } from './unusual';
import { UnusualOrders } from './unusual-orders';

const DAY = 86_400_000;
let now: number;
let db: Database;
let repo: ShopsRepo;
let orders: OrdersStore;
let audit: AuditLog;
let unusual: UnusualOrders;
let told: string[];
/** How many orders each telling was about. */
let tellings: number[];
let changes: number;
let a: string;

const iso = (t: number) => new Date(t).toISOString();
const put = (shopId: string, id: string, daysAgo: number, over: Partial<Order> = {}) =>
  orders.upsert(shopId, {
    platformOrderId: id,
    buyerId: '',
    status: 'to_ship',
    platformStatus: '',
    total: 219000,
    currency: 'VND',
    items: [{ name: 'Chảo vân đá', quantity: 1, price: 219000 }],
    createdAt: iso(now - daysAgo * DAY),
    updatedAt: iso(now),
    ...over,
  });
const read = (shopId: string) => new ShopSyncStore(db).recordOrders(shopId, iso(now - 60 * DAY), iso(now));
const listed = () => orders.page({ unusual: true }).orders.map((o) => [o.platformOrderId, ...o.flags.map((f) => f.reason)]);

beforeEach(() => {
  now = Date.parse('2026-12-29T05:00:00.000Z');
  db = openDb(':memory:');
  repo = new ShopsRepo(db);
  a = repo.create({ platform: 'fake', displayName: 'A' }).id;
  orders = new OrdersStore(db);
  audit = new AuditLog(db);
  const bus = new EventBus();
  told = [];
  tellings = [];
  changes = 0;
  bus.onAny((e: AppEvent) => {
    if (e.type === 'order.unusual') {
      tellings.push(e.orders.length);
      told.push(...e.orders.map((o) => `${o.platformOrderId} ${o.reason}`));
    }
    if (e.type === 'orders.unusual_changed') changes += 1;
  });
  unusual = new UnusualOrders({ db, settings: new Settings(db, bus), bus, audit, now: () => now });
});

describe('telling', () => {
  test('what was already unusual the first time is shown, but nobody is told', () => {
    put(a, 'old', 5);
    read(a);
    unusual.scan();
    expect(listed()).toEqual([['old', 'late_to_ship']]);
    expect(unusual.unusualCount()).toBe(1);
    expect(told).toEqual([]);
  });

  test('later ones are told once, however often ShopDesk looks', () => {
    read(a);
    unusual.scan();
    put(a, 'new', 2.9);
    unusual.scan();
    expect(told).toEqual([]);
    now += DAY;
    read(a);
    unusual.scan();
    unusual.scan();
    new UnusualOrders({ db, settings: new Settings(db, new EventBus()), bus: new EventBus(), audit, now: () => now }).scan();
    expect(told).toEqual(['new late_to_ship']);
  });

  test('a warning that ends and comes back is not told again', () => {
    read(a);
    unusual.scan();
    put(a, 'x', 4);
    unusual.scan();
    put(a, 'x', 4, { status: 'shipping' });
    unusual.scan();
    expect(unusual.unusualCount()).toBe(0);
    put(a, 'x', 4);
    unusual.scan();
    expect(unusual.unusualCount()).toBe(1);
    expect(told).toEqual(['x late_to_ship']);
  });

  test('a shop added later gets its own quiet first look, once its orders were read', () => {
    read(a);
    unusual.scan();
    const b = repo.create({ platform: 'fake', displayName: 'B' }).id;
    put(b, 'b1', 6);
    unusual.scan();
    expect(unusual.unusualCount()).toBe(0); // not read yet
    read(b);
    unusual.scan();
    expect(unusual.unusualCount()).toBe(1);
    expect(told).toEqual([]);
  });

  test('the first look waits for fresh orders, so catching up after an update is not news', () => {
    put(a, 'old', 5);
    read(a);
    now += 3 * DAY;
    unusual.scan();
    expect(unusual.unusualCount()).toBe(0);
    put(a, 'meanwhile', 4);
    read(a);
    unusual.scan();
    expect(unusual.unusualCount()).toBe(2);
    expect(told).toEqual([]);
  });

  test('a shop only files are read for is looked at however old its file is, the first time quietly', () => {
    const b = repo.create({ platform: 'lazada', displayName: 'Laz' }).id;
    const file = (from: number, to: number) => new ShopSyncStore(db).recordFile(b, iso(now - from * DAY), iso(now - to * DAY));
    put(b, 'old', 9);
    file(30, 1);
    unusual.scan();
    expect(listed()).toEqual([['old', 'late_to_ship']]);
    expect(told).toEqual([]);
    // Waiting is measured until the file was made: 2.5 days there, though 3.5 have passed.
    put(b, 'next', 3.5);
    unusual.scan();
    expect(unusual.unusualCount()).toBe(1);
    file(1, 0);
    unusual.scan();
    expect(told).toEqual(['next late_to_ship']);
  });

  test('a change to what is shown is announced, and nothing when nothing changed', () => {
    put(a, 'x', 5);
    read(a);
    unusual.scan();
    expect(changes).toBe(1);
    unusual.scan();
    expect(changes).toBe(1);
  });
});

describe('several at once', () => {
  const vn = (time: string, day = 29) => Date.parse(`2026-12-${day}T${time}:00.000+07:00`);
  beforeEach(() => {
    read(a);
    unusual.scan();
  });

  test('are told together, each with its reason and figures', () => {
    for (let i = 0; i < 12; i++) put(a, `l${i}`, 4);
    unusual.scan();
    expect(tellings).toEqual([12]);
    expect(told).toContain('l7 late_to_ship');
  });

  test('at night nothing is told; after it all of them once, also when ShopDesk was started again meanwhile', () => {
    now = vn('23:00');
    read(a);
    put(a, 'x', 4);
    unusual.scan();
    now = vn('03:00', 30);
    put(a, 'y', 4);
    put(a, 'sent', 4);
    put(a, 'seen', 4);
    read(a);
    unusual.scan();
    expect(unusual.unusualCount()).toBe(4);
    expect(told).toEqual([]);
    put(a, 'sent', 4, { status: 'completed' });
    unusual.dismiss(a, 'seen', 'late_to_ship');

    now = vn('07:10', 30);
    const bus = new EventBus();
    const later: AppEvent[] = [];
    bus.on('order.unusual', (e) => later.push(e));
    const again = new UnusualOrders({ db, settings: new Settings(db, bus), bus, audit, now: () => now });
    again.scan();
    again.scan();
    expect(later).toMatchObject([{ shopId: a, orders: [{ platformOrderId: 'x', reason: 'late_to_ship' }, { platformOrderId: 'y', reason: 'late_to_ship' }] }]);
  });

  test('without quiet hours they are told at night too', () => {
    saveServiceSettings(new Settings(db, new EventBus()), { ...DEFAULT_SERVICE_SETTINGS, quiet: null });
    now = vn('23:00');
    read(a);
    put(a, 'x', 4);
    unusual.scan();
    expect(told).toEqual(['x late_to_ship']);
  });
});

describe('dismissing', () => {
  beforeEach(() => {
    put(a, 'x', 5);
    read(a);
    unusual.scan();
  });

  test('puts one reason of one order aside for good, and can be undone', () => {
    expect(unusual.dismiss(a, 'x', 'late_to_ship')).toBe(true);
    now += DAY;
    read(a);
    unusual.scan();
    expect(listed()).toEqual([]);
    expect(unusual.unusualCount()).toBe(0);
    expect(unusual.dismiss(a, 'x', 'late_to_ship')).toBe(false);
    expect(unusual.dismiss(a, 'x', 'late_to_ship', false)).toBe(true);
    expect(unusual.unusualCount()).toBe(1);
    expect(audit.recent(5).map((e) => e.action)).toEqual(['order.unusual_restored', 'order.unusual_dismissed']);
  });

  test('another reason for the same order still shows', () => {
    unusual.dismiss(a, 'x', 'late_to_ship');
    put(a, 'x', 12, { status: 'shipping' });
    unusual.scan();
    expect(listed()).toEqual([['x', 'slow_delivery']]);
  });
});

describe('a jump in cancelled orders', () => {
  const sold = (daysAgo: number, cancelled: number) => {
    for (let i = 0; i < 10; i++) put(a, `d${iso(now - daysAgo * DAY)}-${i}`, daysAgo + i / 100, { status: i < cancelled ? 'cancelled' : 'completed' });
  };
  const nextDay = (cancelled: number) => {
    now += DAY;
    sold(0.1, cancelled);
    read(a);
    unusual.scan();
  };
  beforeEach(() => {
    for (let d = 50; d > 0; d--) sold(d, d % 2);
    read(a);
    unusual.scan();
  });

  test('stays one warning while it lasts, also when its order is older than the week looked at', () => {
    for (let d = 0; d < 6; d++) nextDay(3);
    expect(told).toHaveLength(1);
    const [first] = listed();
    for (let d = 0; d < 8; d++) nextDay(3);
    expect(listed()).toHaveLength(1);
    expect(listed()).not.toEqual([first]);
    expect(told).toHaveLength(1);
  });

  test('once dismissed it stays dismissed, until the rate was normal again and jumped anew', () => {
    for (let d = 0; d < 6; d++) nextDay(3);
    unusual.dismiss(a, String(listed()[0]![0]), 'cancel_rate');
    for (let d = 0; d < 20; d++) {
      nextDay(3);
      expect(unusual.unusualCount()).toBe(0);
    }
    for (let d = 0; d < 40; d++) nextDay(0);
    expect(told).toHaveLength(1);
    for (let d = 0; d < 6; d++) nextDay(4);
    expect(told).toHaveLength(2);
    expect(unusual.unusualCount()).toBe(1);
  });
});

describe('limits', () => {
  test('start with the defaults, also when what is stored makes no sense', () => {
    expect(unusual.limits()).toEqual(DEFAULT_LIMITS);
    new Settings(db, new EventBus()).set('orders.unusual', '{"shipDays":-1}');
    expect(unusual.limits()).toEqual(DEFAULT_LIMITS);
    expect(() => unusual.setLimits({ ...DEFAULT_LIMITS, shipDays: 4 })).toThrow();
  });

  test('a lower limit shows more orders at once without telling, and off shows none', () => {
    put(a, 'x', 2.5);
    read(a);
    unusual.scan();
    expect(unusual.unusualCount()).toBe(0);
    unusual.setLimits({ ...DEFAULT_LIMITS, shipDays: 2 });
    expect(unusual.unusualCount()).toBe(1);
    unusual.setLimits({ ...DEFAULT_LIMITS, shipDays: null });
    expect(unusual.unusualCount()).toBe(0);
    expect(told).toEqual([]);
    expect(audit.recent(1)[0]).toMatchObject({ action: 'settings.unusual_orders', details: { note: 'Đơn chưa gửi sau: 2 ngày → Không báo' } });
  });
});

test("a removed shop's orders are not counted", () => {
  put(a, 'x', 5);
  read(a);
  unusual.scan();
  repo.remove(a);
  expect(unusual.unusualCount()).toBe(0);
});
