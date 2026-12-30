import { expect, test } from 'vitest';
import { openDb } from '../store/db';
import { ShopsRepo } from '../store/shops-repo';
import { Deadlines } from './deadlines';
import type { TrackDetail } from './tracking';

const HOUR = 3_600_000;
const start = Date.parse('2026-12-10T05:00:00.000Z');
const iso = (h: number) => new Date(start + h * HOUR).toISOString();

const db = openDb(':memory:');
const shop = new ShopsRepo(db).create({ platform: 'shopee', displayName: 'Bếp Thử' }).id;
const order = (id: string, by: string, open = true) =>
  ({ shopId: shop, platformOrderId: id, problems: open ? [{ kind: 'reply_due', amount: 1, by }] : [], returns: [{ key: `return|${id}`, replyBy: by }] }) as unknown as TrackDetail;

test('a day before and three hours before, once each, also when asked by a new start', () => {
  let now = start;
  const ask = (orders: TrackDetail[]) => {
    const d = new Deadlines(db, () => new Date(now));
    const due = d.due(orders);
    d.told(due);
    return due.map((x) => `${x.platformOrderId} ${x.hours}`);
  };
  const orders = [order('A', iso(30)), order('B', iso(20)), order('SETTLED', iso(20), false), order('PASSED', iso(-1))];
  expect(ask(orders)).toEqual(['B 24']);
  expect(ask(orders)).toEqual([]);
  now += 7 * HOUR;
  expect(ask(orders)).toEqual(['A 24']);
  now += 11 * HOUR;
  expect(ask(orders)).toEqual(['B 3']);
  // Closed all the while: one warning, not two.
  expect(ask([...orders, order('C', iso(19))])).toEqual(['C 3']);
  expect(ask([...orders, order('C', iso(19))])).toEqual([]);
  // The platform gives more time: a deadline of its own.
  now += HOUR / 2;
  expect(ask([order('C', iso(40))])).toEqual(['C 24']);
});
