import { beforeEach, describe, expect, test } from 'vitest';
import type { PlatformReturn } from '../../connectors/types';
import { openDb, type Database } from '../store/db';
import { ShopsRepo } from '../store/shops-repo';
import { ReturnsStore } from './returns-store';

let db: Database;
let shop: string;
let now: number;
let store: ReturnsStore;
const START = Date.parse('2026-12-30T03:00:00Z');
const later = (hours: number) => (now += hours * 3_600_000);

const aReturn = (over: Partial<PlatformReturn> = {}): PlatformReturn => ({
  key: 'return|1', kind: 'return', platformOrderId: 'A', code: 'R1', stage: 'coming', stageRaw: 'raw_return', hint: '', reason: 'Hàng lỗi', solution: 'Trả hàng & Hoàn tiền',
  refund: 150_000, compensation: null, delivered: true, goodsMoving: false, goodsBackAt: null, replyBy: null, items: [{ name: 'Nồi', variant: '20cm', quantity: 1, returned: 1 }], ...over,
});
const read = (list: PlatformReturn[], o: { full?: boolean; complete?: boolean } = {}) => store.record(shop, list, { full: false, complete: true, ...o });

beforeEach(() => {
  now = START;
  db = openDb(':memory:');
  shop = new ShopsRepo(db).create({ platform: 'shopee', displayName: 'S' }).id;
  store = new ReturnsStore(db, () => new Date(now));
});

describe('returns', () => {
  test('are kept as the platform told them, with when they were first seen', () => {
    expect(read([aReturn()])).toEqual(['A']);
    expect(store.of(shop)).toEqual([{ ...aReturn(), shopId: shop, firstSeenAt: '2026-12-30T03:00:00.000Z', changedAt: '2026-12-30T03:00:00.000Z', history: [{ stage: 'coming', stageRaw: 'raw_return', refund: 150_000, compensation: null, goodsBackAt: null, replyBy: null, seenAt: '2026-12-30T03:00:00.000Z' }] }]);
  });

  test('the same read twice changes nothing', () => {
    read([aReturn()]);
    later(1);
    expect(read([aReturn()])).toEqual([]);
    expect(store.of(shop)[0]).toMatchObject({ changedAt: '2026-12-30T03:00:00.000Z' });
    expect(store.of(shop)[0]!.history).toHaveLength(1);
  });

  test('two changes on one day are both kept, in order', () => {
    read([aReturn()]);
    later(1);
    expect(read([aReturn({ stage: 'check', goodsBackAt: '2026-12-30T04:00:00.000Z', replyBy: '2027-01-01T04:00:00.000Z' })])).toEqual(['A']);
    later(1);
    read([aReturn({ stage: 'refunded', goodsBackAt: '2026-12-30T04:00:00.000Z' })]);
    const [r] = store.of(shop);
    expect(r).toMatchObject({ stage: 'refunded', replyBy: null, firstSeenAt: '2026-12-30T03:00:00.000Z', changedAt: '2026-12-30T05:00:00.000Z' });
    expect(r!.history.map((h) => h.stage)).toEqual(['coming', 'check', 'refunded']);
  });

  test('another wording of the hint is no change, but is kept', () => {
    read([aReturn()]);
    expect(read([aReturn({ hint: 'mới' })])).toEqual([]);
    expect(store.of(shop)[0]!.hint).toBe('mới');
  });

  test('a return that a read leaves out stays', () => {
    read([aReturn()]);
    read([]);
    expect(store.of(shop)).toHaveLength(1);
  });

  test('two of one order: the order is named once', () => {
    expect(read([aReturn(), aReturn({ key: 'failed_delivery|A', kind: 'failed_delivery' })])).toEqual(['A']);
  });
});

describe('when a shop was read', () => {
  test('counts only when nothing was cut short; following began with the first such read', () => {
    read([aReturn()], { complete: false });
    expect(store.readsOf(shop)).toBeNull();
    later(1);
    read([], { full: true });
    later(1);
    read([]);
    later(1);
    read([], { full: true, complete: false });
    expect(store.readsOf(shop)).toEqual({ beganAt: '2026-12-30T04:00:00.000Z', readAt: '2026-12-30T05:00:00.000Z', fullAt: '2026-12-30T04:00:00.000Z' });
  });
});
