import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { EventBus } from '../events';
import { Settings } from '../settings';
import { DEFAULT_SERVICE_SETTINGS, saveServiceSettings, type ServiceSettings } from '../stats/service-settings';
import { openDb, type Database } from '../store/db';
import { ALERT_COALESCE_MS, OwnerAlerts } from './owner-alerts';
import type { AlertMessage, DayFigures, Found, Problem, Source } from './types';

const vn = (time: string, day = '2027-01-05') => Date.parse(`${day}T${time}:00+07:00`);
const draft = (id: string, buyer = `Khách ${id}`): Found => ({ key: `draft:${id}`, problem: { kind: 'draft', shopId: 's1', conversationId: id, buyer } });
const back = (orderId: string, by: number): Found => ({ key: `return:${orderId}:${by}`, problem: { kind: 'return', shopId: 's1', orderId, replyBy: new Date(by).toISOString() } });
const order = (orderId: string, reason: Extract<Problem, { kind: 'order' }>['reason'], old = false): Found => ({ key: `order:${orderId}:${reason}`, problem: { kind: 'order', shopId: 's1', orderId, reason, detail: 'chi tiết' }, old });
const soldOut = (name: string): Found => ({ key: `sold_out:${name}`, problem: { kind: 'stock', state: 'sold_out', name, listings: 2 } });
const shop = (shopId = 's1'): Found => ({ key: `shop:${shopId}:login`, problem: { kind: 'shop', shopId, state: 'logged_out' } });
const one: Record<string, Found> = {
  draft: draft('c1'),
  waiting: { key: 'waiting:c1', problem: { kind: 'waiting', shopId: 's1', conversationId: 'c1', buyer: 'Lan' } },
  failed: { key: 'failed:1', problem: { kind: 'failed', shopId: 's1', conversationId: 'c1', buyer: 'Lan', cause: 'logged_out' } },
  return: back('R1', vn('09:30', '2027-01-06')),
  order: order('D1', 'low_price'),
  stock: soldOut('Nồi'),
  shop: shop(),
  claude: { key: 'claude:duty', problem: { kind: 'claude', state: 'off_duty' } },
};

let db: Database;
let bus: EventBus;
let now: number;
let found: Found[] | null;
let day: DayFigures;
let said: AlertMessage[];
let errors: unknown[];
let running: OwnerAlerts[];
let source: Partial<Source>;

beforeEach(() => {
  vi.useFakeTimers();
  db = openDb(':memory:');
  bus = new EventBus();
  found = [];
  day = { toShip: 0, toConfirm: 0, cancelRequested: 0, sales: { revenue: 0, orders: 0, cancelled: 0, partial: false } };
  said = [];
  errors = [];
  running = [];
  source = {};
});
afterEach(() => {
  running.forEach((a) => a.stop());
  vi.useRealTimers();
  db.close();
});

const set = (s: Partial<ServiceSettings>) => saveServiceSettings(new Settings(db, bus), { ...DEFAULT_SERVICE_SETTINGS, ...s });
/** A start of the app at `t`; an earlier one is stopped first. */
function startAt(t: number, more: Source[] = []): OwnerAlerts {
  running.forEach((a) => a.stop());
  now = t;
  const alerts = new OwnerAlerts({
    db,
    bus,
    settings: new Settings(db, bus),
    sources: [{ name: 'test', on: ['escalation.changed'], every: 60_000, read: () => found, ...source }, ...more],
    day: () => day,
    shopName: (id) => (id === 's1' ? 'Shop Thử' : 'Shop Hai'),
    onError: (e) => errors.push(e),
    now: () => now,
  });
  alerts.onAlert((m) => said.push(m));
  alerts.start();
  running.push(alerts);
  return alerts;
}
/** Minute by minute, as the app runs. */
function runTo(t: number): void {
  while (now < t) {
    now += 60_000;
    running.at(-1)!.tick();
  }
}
const kinds = () => said.map((m) => m.kind);

describe('right away', () => {
  it.each(Object.entries(one))('tells %s once, and not again', (kind, f) => {
    // The return is due at 09:30 the next day: look from 08:10 on.
    startAt(kind === 'return' ? vn('08:10', '2027-01-06') : vn('10:00'));
    found = [f];
    runTo(now + 20 * 60_000);
    expect(kinds()).toEqual([kind]);
  });

  it('groups what arrives together, and opens the list', () => {
    startAt(vn('10:00'));
    found = ['1', '2', '3', '4', '5'].map((n) => draft(n));
    runTo(vn('10:01'));
    expect(said).toEqual([{ kind: 'draft', title: '5 tin cần duyệt', body: 'Khách 1, Khách 2, Khách 3 và 2 khách khác', open: { to: 'approvals' } }]);
  });

  it('covers a burst of events with one look', () => {
    startAt(vn('10:00'));
    found = [draft('1')];
    bus.emit({ type: 'escalation.changed', id: 1, status: 'pending' } as never);
    found = [draft('1'), draft('2')];
    bus.emit({ type: 'escalation.changed', id: 2, status: 'pending' } as never);
    expect(said).toEqual([]);
    vi.advanceTimersByTime(ALERT_COALESCE_MS);
    expect(said.map((m) => m.title)).toEqual(['2 tin cần duyệt']);
  });

  it('does not repeat after a restart', () => {
    found = [draft('1')];
    startAt(vn('10:00'));
    startAt(vn('10:05'));
    runTo(vn('10:30'));
    expect(kinds()).toEqual(['draft']);
  });

  it('tells what came while the app was closed', () => {
    startAt(vn('10:00'));
    found = [draft('1')];
    startAt(vn('11:00'));
    expect(kinds()).toEqual(['draft']);
  });

  it('opens the one chat, and never says what the buyer wrote', () => {
    found = [draft('c9', 'Lan')];
    startAt(vn('10:00'));
    expect(said[0]).toEqual({ kind: 'draft', title: 'Shop Thử: tin cần duyệt', body: 'Claude đã soạn câu trả lời cho Lan.', open: { to: 'conversation', conversationId: 'c9' } });
  });

  it('waits until a return has 3 hours left', () => {
    found = [back('R1', vn('18:00'))];
    startAt(vn('10:00'));
    runTo(vn('14:59'));
    expect(said).toEqual([]);
    runTo(vn('15:00'));
    expect(said).toMatchObject([{ title: 'Còn 3 giờ để trả lời đơn trả hàng', open: { to: 'return', shopId: 's1', orderId: 'R1' } }]);
  });

  it('only lists what waits for a summary', () => {
    found = [order('D1', 'late_to_ship'), order('D2', 'slow_delivery'), order('D3', 'repeat_buyer'), order('D4', 'cancel_rate'), order('D5', 'return_rate'), { key: 'rated:1', problem: { kind: 'rated', name: 'Chảo', low: 3, total: 5 } }, { key: 'low:1', problem: { kind: 'stock', state: 'low', name: 'Chảo', listings: 1 } }];
    const alerts = startAt(vn('10:00'));
    runTo(vn('12:00'));
    expect(said).toEqual([]);
    expect(alerts.open()).toHaveLength(7);
  });

  it('lists old things without telling them', () => {
    found = [order('D1', 'low_price', true)];
    const alerts = startAt(vn('10:00'));
    runTo(vn('10:10'));
    expect(said).toEqual([]);
    expect(alerts.open()).toHaveLength(1);
  });

  it('takes a first look as old, and the next find as news', () => {
    source = { firstIsOld: true };
    found = [soldOut('Nồi')];
    startAt(vn('10:00'));
    found = [soldOut('Nồi'), soldOut('Chảo')];
    runTo(vn('10:01'));
    expect(said).toMatchObject([{ title: 'Vừa hết hàng', body: 'Chảo. Còn 2 sản phẩm trên sàn cần chỉnh về 0.' }]);
  });

  it('holds back what its source is unsure of', () => {
    found = [{ ...one.waiting!, unsure: true }];
    startAt(vn('10:00'));
    runTo(vn('10:05'));
    expect(said).toEqual([]);
    found = [one.waiting!];
    runTo(vn('10:06'));
    expect(kinds()).toEqual(['waiting']);
  });
});

describe('solved problems', () => {
  it('leave the list by themselves', () => {
    found = [draft('1'), shop()];
    const alerts = startAt(vn('10:00'));
    found = [shop()];
    runTo(vn('10:01'));
    expect(alerts.open().map((p) => p.kind)).toEqual(['shop']);
  });

  it('stay when the source cannot tell, or fails', () => {
    found = [draft('1')];
    const alerts = startAt(vn('10:00'));
    found = null;
    runTo(vn('10:02'));
    expect(alerts.open()).toHaveLength(1);
    source.read = () => {
      throw new Error('disk');
    };
    const again = startAt(vn('10:05'));
    expect(again.open()).toHaveLength(1);
    expect(errors).toHaveLength(1);
  });

  it('a draft that comes back is not told again', () => {
    found = [draft('1')];
    startAt(vn('10:00'));
    found = [];
    runTo(vn('10:01'));
    found = [draft('1')];
    runTo(vn('11:00'));
    expect(kinds()).toEqual(['draft']);
  });

  it('a shop that breaks again is told again, 15 minutes after the last time at the earliest', () => {
    found = [shop()];
    startAt(vn('10:00'));
    found = [];
    runTo(vn('10:02'));
    found = [shop()];
    runTo(vn('10:14'));
    expect(said).toHaveLength(1);
    runTo(vn('10:15'));
    expect(said).toHaveLength(2);
    runTo(vn('12:00'));
    expect(said).toHaveLength(2);
  });

  it('a return whose deadline passed is nobody’s work any more', () => {
    found = [back('R1', vn('10:30'))];
    const alerts = startAt(vn('10:00'));
    now = vn('10:31');
    expect(alerts.open()).toEqual([]);
  });

  it('says so to the app, and only when something changed', () => {
    const changes = vi.fn();
    bus.on('alerts.changed', changes);
    startAt(vn('10:00'));
    runTo(vn('10:05'));
    expect(changes).not.toHaveBeenCalled();
    found = [draft('1')];
    runTo(vn('10:10'));
    expect(changes).toHaveBeenCalledTimes(1);
  });
});

describe('what often solves itself', () => {
  const MIN = 60_000;
  const unread = (shopId = 's1'): Found => ({ key: `shop:${shopId}:unread`, problem: { kind: 'shop', shopId, state: 'orders' }, after: 15 * MIN });

  it('is listed at once, and told when it lasts', () => {
    const alerts = startAt(vn('10:00'));
    found = [unread()];
    runTo(vn('10:15'));
    expect(alerts.open()).toHaveLength(1);
    expect(said).toEqual([]);
    runTo(vn('10:17'));
    expect(said.map((m) => m.title)).toEqual(['Shop Thử: chưa đọc được đơn hàng']);
  });

  it('is never told when it passes in time, however often', () => {
    startAt(vn('10:00'));
    for (let i = 0; i < 4; i++) {
      found = [unread()];
      runTo(now + 10 * MIN);
      found = [];
      runTo(now + 2 * MIN);
    }
    expect(said).toEqual([]);
  });

  it('does not count the time the Mac slept', () => {
    startAt(vn('10:00'));
    found = [unread()];
    runTo(vn('10:05'));
    now = vn('13:00');
    running.at(-1)!.tick();
    runTo(vn('13:14'));
    expect(said).toEqual([]);
    runTo(vn('13:16'));
    expect(said).toHaveLength(1);
  });

  it('is left out of the morning summary until it lasts', () => {
    startAt(vn('07:30'));
    runTo(vn('07:55'));
    found = [unread()];
    runTo(vn('08:00'));
    expect(said.map((m) => m.body)).toEqual(['Không còn việc gì đang chờ.']);
  });
});

it('shops with different causes get a notification each, those with the same one share it', () => {
  startAt(vn('10:00'));
  found = [shop('s1'), shop('s2'), { key: 'shops:shopmanager_closed', problem: { kind: 'shops', state: 'shopmanager_closed', shopIds: ['s3'] } }];
  runTo(vn('10:01'));
  expect(said.map((m) => m.title)).toEqual(['2 shop cần đăng nhập lại', 'Shop Manager chưa chạy']);
});

describe('quiet hours', () => {
  it.each(Object.entries(one))('hold back %s until the morning summary', (kind, f) => {
    startAt(vn('22:30'));
    found = [f];
    // The return turns urgent at 06:30.
    runTo(vn('07:59', '2027-01-06'));
    expect(said).toEqual([]);
    runTo(vn('08:30', '2027-01-06'));
    expect(kinds()).toEqual(['morning']);
    expect(said[0]!.body).not.toBe('Không còn việc gì đang chờ.');
    expect(said[0]!.title).toBe('Việc hôm nay');
    expect(kind).toBeTruthy();
  });

  it('drop what was solved in the night', () => {
    startAt(vn('23:00'));
    found = [draft('1')];
    runTo(vn('23:10'));
    found = [];
    runTo(vn('08:00', '2027-01-06'));
    expect(said).toMatchObject([{ kind: 'morning', body: 'Không còn việc gì đang chờ.' }]);
  });

  it('remember what they held over a restart', () => {
    found = [draft('1')];
    startAt(vn('23:00'));
    startAt(vn('06:50', '2027-01-06'));
    runTo(vn('09:00', '2027-01-06'));
    expect(kinds()).toEqual(['morning']);
  });

  it('end with the held alerts, grouped, when no morning summary follows', () => {
    set({ morning: null });
    startAt(vn('23:00'));
    found = [draft('1')];
    runTo(vn('23:10'));
    found = [draft('1'), draft('2'), shop()];
    runTo(vn('07:00', '2027-01-06'));
    expect(said.map((m) => m.title)).toEqual(['2 tin cần duyệt', 'Shop Thử: cần đăng nhập lại']);
  });

  it('can be off', () => {
    set({ quiet: null });
    found = [draft('1')];
    startAt(vn('23:00'));
    expect(kinds()).toEqual(['draft']);
  });

  it('tell new things before the summary once they are over', () => {
    startAt(vn('06:30'));
    found = [draft('1')];
    runTo(vn('07:10'));
    expect(said).toEqual([]);
    found = [draft('1'), draft('2')];
    runTo(vn('07:11'));
    expect(said.map((m) => m.title)).toEqual(['Shop Thử: tin cần duyệt']);
  });
});

describe('a kind that is off', () => {
  it('is listed and summed up, never told, also not when it is switched on later', () => {
    set({ alerts: { ...DEFAULT_SERVICE_SETTINGS.alerts, draft: false } });
    found = [draft('1')];
    const alerts = startAt(vn('06:00'));
    runTo(vn('08:00'));
    expect(alerts.open()).toHaveLength(1);
    expect(said).toMatchObject([{ kind: 'morning', body: '1 tin cần duyệt.' }]);
    set({});
    runTo(vn('08:10'));
    expect(said).toHaveLength(1);
  });
});

describe('the morning summary', () => {
  it('sums up the day’s work and everything open, old problems too', () => {
    startAt(vn('07:30'));
    day = { ...day, toShip: 12, toConfirm: 3, cancelRequested: 1 };
    found = [draft('1'), back('R1', vn('20:00')), back('R2', vn('20:00', '2027-01-07')), soldOut('Nồi'), order('D1', 'late_to_ship'), { key: 'rated:1', problem: { kind: 'rated', name: 'Chảo', low: 3, total: 5 } }];
    runTo(vn('08:00'));
    expect(said.at(-1)).toMatchObject({ kind: 'morning', open: { to: 'today' } });
    const { body } = said.at(-1)!;
    for (const part of ['1 đơn trả hàng phải trả lời trong 24 giờ', '1 tin cần duyệt', '1 yêu cầu hủy', '3 đơn chờ xác nhận', '12 đơn chờ lấy hàng', '1 mã hết hàng còn treo bán', '1 sản phẩm bị chấm sao thấp']) expect(body).toContain(part);
  });

  it('comes once a day, also over a restart', () => {
    startAt(vn('07:30'));
    runTo(vn('08:00'));
    startAt(vn('08:05'));
    runTo(vn('09:00'));
    expect(kinds()).toEqual(['morning']);
    runTo(vn('08:00', '2027-01-06'));
    expect(kinds()).toEqual(['morning', 'evening', 'morning']);
  });

  it('that was slept through comes 3 minutes after the wake', () => {
    startAt(vn('23:00'));
    now = vn('09:59', '2027-01-06');
    runTo(vn('10:02', '2027-01-06'));
    expect(said).toEqual([]);
    runTo(vn('10:03', '2027-01-06'));
    expect(kinds()).toEqual(['morning']);
  });

  it('is not owed on the day ShopDesk first has it', () => {
    startAt(vn('10:00'));
    runTo(vn('12:00'));
    expect(said).toEqual([]);
  });
});

describe('the evening summary', () => {
  it('says the day’s results', () => {
    startAt(vn('21:00'));
    day = { ...day, sales: { revenue: 3_400_000, orders: 12, cancelled: 2, partial: true } };
    runTo(vn('21:30'));
    expect(said).toEqual([{ kind: 'evening', title: 'Hôm nay: 12 đơn, 3.400.000 ₫', body: 'Không có đơn trả hàng nào hết hạn trong đêm. 2 đơn hủy. Một số shop chưa đọc đủ đơn.', open: { to: 'today' } }]);
  });

  it('names the return that runs out before the owner could act', () => {
    startAt(vn('21:00'));
    found = [back('R1', vn('04:15', '2027-01-06')), back('R2', vn('15:00', '2027-01-06'))];
    runTo(vn('21:30'));
    expect(said).toMatchObject([{ kind: 'evening', title: 'Hôm nay chưa có đơn', body: 'Đơn trả hàng #R1 (Shop Thử) hết hạn trả lời lúc 04:15.', open: { to: 'returns' } }]);
  });

  it('does not call unread orders a day without any', () => {
    startAt(vn('21:00'));
    day = { ...day, sales: null };
    runTo(vn('21:30'));
    expect(said[0]!.title).toBe('Hôm nay: chưa đọc được đơn hàng');
  });

  it('can be off, and keeps its own time', () => {
    set({ evening: null });
    startAt(vn('20:00'));
    runTo(vn('21:55'));
    expect(said).toEqual([]);
    set({ evening: '21:58' });
    runTo(vn('21:58'));
    expect(kinds()).toEqual(['evening']);
  });
});

it('asks every source again when a shop is removed', () => {
  found = [shop()];
  const alerts = startAt(vn('10:00'));
  found = [];
  bus.emit({ type: 'shop.removed', shopId: 's1' } as never);
  vi.advanceTimersByTime(ALERT_COALESCE_MS);
  expect(alerts.open()).toEqual([]);
});

it('one broken outlet does not silence the others', () => {
  const alerts = startAt(vn('10:00'));
  const heard: string[] = [];
  alerts.onAlert(() => {
    throw new Error('no notifications');
  });
  alerts.onAlert((m) => heard.push(m.kind));
  found = [draft('1')];
  runTo(vn('10:01'));
  expect(heard).toEqual(['draft']);
  expect(errors).toHaveLength(1);
});
