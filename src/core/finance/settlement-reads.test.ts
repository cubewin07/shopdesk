import { beforeEach, describe, expect, test } from 'vitest';
import type { OrderStatus } from '../../connectors/types';
import { OrdersStore } from '../orders/orders-store';
import { openDb, type Database } from '../store/db';
import { ShopsRepo } from '../store/shops-repo';
import { readKey, SettlementReads } from './settlement-reads';
import { SettlementsStore } from './settlements-store';
import type { SettlementInput } from './types';

const DAY = 86_400_000;
const START = Date.parse('2026-12-30T05:00:00.000Z');
let now: number;
let db: Database;
let shop: string;
let reads: SettlementReads;
let settlements: SettlementsStore;

const order = (id: string, status: OrderStatus = 'completed', daysAgo = 10) => {
  const at = new Date(START - daysAgo * DAY).toISOString();
  new OrdersStore(db).upsert(shop, { platformOrderId: id, buyerId: '', status, platformStatus: '', total: 400_000, currency: 'VND', items: [], createdAt: at, updatedAt: at });
};
const line = (id: string, over: Partial<SettlementInput> = {}): SettlementInput => ({ platformOrderId: id, settledAt: new Date(now).toISOString(), naturalKey: readKey(id), gross: 400_000, commission: 60_000, net: 340_000, ...over });
const paid = (id: string) => ({ platformOrderId: id, lines: [line(id)] });
const waiting = (id: string) => ({ platformOrderId: id, lines: [] });
const file = (id: string) => {
  const at = new Date(now).toISOString();
  db.prepare("INSERT INTO imports (id, kind, file_name, rows_added, rows_known, rows_skipped, file_at, created_at) VALUES (?, 'payouts', 'f.xlsx', 1, 0, 0, ?, ?)").run(id, at, at);
};
const later = (days: number) => (now += days * DAY);

beforeEach(() => {
  now = START;
  db = openDb(':memory:');
  shop = new ShopsRepo(db).create({ platform: 'shopee', displayName: 'S' }).id;
  settlements = new SettlementsStore(db);
  reads = new SettlementReads(db, () => new Date(now));
});

describe('which orders to ask about', () => {
  test('finished ones, the newest first and cancelled ones last', () => {
    order('old', 'completed', 20);
    order('new', 'completed', 5);
    order('back', 'return_refund', 8);
    order('closed', 'other', 9);
    order('cancelled', 'cancelled', 1);
    for (const s of ['unpaid', 'to_confirm', 'to_ship', 'shipping', 'delivered', 'cancel_requested'] as const) order(s, s, 1);
    order('ancient', 'completed', 120);
    expect(reads.due(shop, 10)).toEqual(['new', 'back', 'closed', 'old', 'cancelled']);
    expect(reads.due(shop, 2)).toEqual(['new', 'back']);
  });

  test('only of this shop', () => {
    order('mine');
    const other = new ShopsRepo(db).create({ platform: 'shopee', displayName: 'T' }).id;
    expect(reads.due(other, 10)).toEqual([]);
  });

  test("one that isn't paid is asked about again after half a day, a cancelled one after a week", () => {
    order('a');
    order('x', 'cancelled');
    reads.record(shop, [waiting('a'), waiting('x')]);
    expect(reads.due(shop, 10)).toEqual([]);
    later(0.5);
    expect(reads.due(shop, 10)).toEqual(['a']);
    later(6.5);
    expect(reads.due(shop, 10)).toEqual(['a', 'x']);
  });

  test('a paid one weekly for 30 days, as it can still come back', () => {
    order('a');
    reads.record(shop, [paid('a')]);
    later(6);
    expect(reads.due(shop, 10)).toEqual([]);
    later(1);
    expect(reads.due(shop, 10)).toEqual(['a']);
    later(24);
    expect(reads.due(shop, 10)).toEqual([]);
  });

  test('an unreadable one never stands before the others', () => {
    order('odd', 'completed', 1);
    order('a', 'completed', 9);
    reads.record(shop, [{ platformOrderId: 'odd', lines: null }]);
    later(1);
    expect(reads.due(shop, 1)).toEqual(['a']);
    expect(reads.due(shop, 10)).toEqual(['a', 'odd']);
  });

  test('never one a payout file has told about', () => {
    order('a');
file('f');
    settlements.add(shop, [line('a', { naturalKey: 'file' })], 'f');
    expect(reads.due(shop, 10)).toEqual([]);
    // Nor once that file is forgotten: its fees are still there.
    db.prepare('DELETE FROM imports').run();
    expect(reads.due(shop, 10)).toEqual([]);
  });
});

describe('what was heard', () => {
  test('the fees of an order, and later what changed, each once', () => {
    order('a');
    expect(reads.record(shop, [paid('a')])).toBe(1);
    later(7);
    const back = line('a', { naturalKey: readKey('a', '1'), gross: undefined, refund: 400_000, commission: -60_000, net: -340_000 });
    expect(reads.record(shop, [{ platformOrderId: 'a', lines: [line('a'), back] }])).toBe(1);
    expect(settlements.feesByOrder(shop).get('a')).toMatchObject({ net: 0, total: 0, refund: 400_000, gross: 400_000 });
  });

  describe('what it says about the order itself', () => {
    const stored = () => db.prepare("SELECT total, json_extract(raw_json, '$.sales') AS sales, json_extract(raw_json, '$.sourceId') AS sourceId FROM orders").get();

    test("fills in what the goods sold for and the platform's own number, so the order can be read again", () => {
      order('a');
      reads.record(shop, [{ ...paid('a'), sourceId: '900', lines: [line('a', { gross: 450_000 })] }]);
      expect(stored()).toEqual({ total: 400_000, sales: 450_000, sourceId: '900' });
      expect(new OrdersStore(db).withSource(shop, '2026-01-01').map((o) => o.sourceId)).toEqual(['900']);
    });

    test('never replaces what the order already says', () => {
      const at = new Date(START).toISOString();
      new OrdersStore(db).upsert(shop, { platformOrderId: 'a', sourceId: '1', sales: 420_000, buyerId: '', status: 'completed', platformStatus: '', total: 400_000, currency: 'VND', items: [], createdAt: at, updatedAt: at });
      reads.record(shop, [{ ...paid('a'), sourceId: '900', lines: [line('a', { gross: 450_000 })] }]);
      expect(stored()).toEqual({ total: 400_000, sales: 420_000, sourceId: '1' });
    });

    test('an order that waits has its number too, but no sales yet', () => {
      order('a');
      reads.record(shop, [{ ...waiting('a'), sourceId: '900' }]);
      expect(stored()).toEqual({ total: 400_000, sales: null, sourceId: '900' });
    });
  });

  test('nothing for one that waits or could not be read', () => {
    order('a');
    order('b');
    expect(reads.record(shop, [waiting('a'), { platformOrderId: 'b', lines: null }])).toBe(0);
    expect(settlements.feesByOrder(shop).size).toBe(0);
  });
});
