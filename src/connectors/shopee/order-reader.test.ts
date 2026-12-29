import { describe, expect, test } from 'vitest';
import detail from '../../../test/fixtures/shopee/order-detail.json';
import type { Order } from '../types';
import type { OrderSort, OrderTab } from './order-page';
import { ShopeeOrderReader } from './order-reader';
import type { PageRequest, PageResponse } from './page-api';

const MIN = 60_000;
const START = Date.parse('2026-12-29T06:00:00.000Z');
const SINCE = new Date('2026-12-15T00:00:00.000Z');

interface Row {
  listType: number;
  /** Order date. */
  on: string;
}

/** `odd`: a body in another format. A number: that HTTP status. `code`: Shopee's own error inside a 200. */
type Answer = Row | 'odd' | 'code' | 'login' | number;

function harness(rows: Record<string, Answer>, tabs: Partial<Record<OrderTab | `${OrderTab}:oldest`, string[]>>, more: Partial<Record<OrderTab, boolean>> = {}) {
  let now = START;
  const asked: string[] = [];
  const opened: OrderTab[] = [];
  const logs: [string, unknown][] = [];
  const answer = (id: string): PageResponse => {
    const row = rows[id]!;
    if (row === 'login') return { status: 0, redirected: true, redirect: true, finalUrl: '', json: null };
    if (typeof row === 'number') return { status: row, redirected: false, finalUrl: '', json: null };
    if (row === 'code') return { status: 200, redirected: false, finalUrl: '', json: { code: 1000, message: 'error' } };
    const data = row === 'odd' ? { order_sn: id } : { ...detail.data, order_sn: `SN${id}`, list_type: row.listType, create_time: Date.parse(row.on) / 1000 };
    return { status: 200, redirected: false, finalUrl: '', json: { code: 0, data } };
  };
  const reader = new ShopeeOrderReader({
    ids: async (tab, sort: OrderSort = 'newest') => (opened.push(tab), { ids: tabs[sort === 'oldest' ? `${tab}:oldest` as const : tab] ?? [], more: more[tab] ?? false }),
    fetch: async (r: PageRequest) => (asked.push(String(r.query!.order_id)), answer(String(r.query!.order_id))),
    sleep: async () => {},
    now: () => now,
    log: (m, d) => logs.push([m, d]),
  });
  return { reader, rows, tabs, asked, opened, logs, advance: (ms: number) => void (now += ms) };
}
const sns = (r: { orders: { platformOrderId: string }[] }) => r.orders.map((o) => o.platformOrderId);

describe('ShopeeOrderReader', () => {
  test('the first read opens every tab with unfinished orders and returns each order once, newest first', async () => {
    const h = harness(
      { 1: { listType: 9, on: '2026-12-29' }, 2: { listType: 7, on: '2026-12-28' }, 3: { listType: 8, on: '2026-12-20' }, 4: { listType: 3, on: '2026-12-19' } },
      { all: ['1', '2', '4'], unpaid: ['1'], toship: ['2'], shipping: ['3'] },
    );
    const r = await h.reader.read(SINCE);
    expect(h.opened).toEqual(['all', 'unpaid', 'toship', 'shipping']);
    expect(h.asked.toSorted()).toEqual(['1', '2', '3', '4']);
    expect(sns(r)).toEqual(['SN1', 'SN2', 'SN3', 'SN4']);
    expect(r.completeFrom).toBeNull();
  });

  test('later reads open one tab; finished orders are not asked for again, unpaid and to-ship ones are', async () => {
    const h = harness({ 1: { listType: 7, on: '2026-12-29' }, 2: { listType: 3, on: '2026-12-28' }, 3: { listType: 4, on: '2026-12-27' } }, { all: ['1', '2', '3'] });
    await h.reader.read(SINCE);
    h.opened.length = h.asked.length = 0;
    h.rows[1] = { listType: 8, on: '2026-12-29' };
    h.advance(10 * MIN);
    const r = await h.reader.read(SINCE);
    expect(h.opened).toEqual(['all']);
    expect(h.asked).toEqual(['1']);
    expect(r.orders[0]).toMatchObject({ platformOrderId: 'SN1', status: 'shipping', updatedAt: '2026-12-29T06:10:00.000Z' });
    expect(sns(r)).toEqual(['SN1', 'SN2', 'SN3']);
  });

  test('an order on its way is asked for hourly, even after it left the first page', async () => {
    const h = harness({ 1: { listType: 8, on: '2026-12-20' }, 2: { listType: 3, on: '2026-12-28' } }, { all: ['1'] });
    await h.reader.read(SINCE);
    h.asked.length = 0;
    h.tabs.all = ['2'];
    h.advance(10 * MIN);
    await h.reader.read(SINCE);
    expect(h.asked).toEqual(['2']);
    h.advance(50 * MIN);
    h.rows[1] = { listType: 3, on: '2026-12-20' };
    const r = await h.reader.read(SINCE);
    expect(h.asked).toEqual(['2', '1']);
    expect(r.orders.find((o) => o.platformOrderId === 'SN1')?.status).toBe('completed');
  });

  test('a full first page says from when the list is complete, without counting older orders of the other tabs', async () => {
    const h = harness({ 1: { listType: 7, on: '2026-12-29' }, 2: { listType: 3, on: '2026-12-26' }, 3: { listType: 8, on: '2026-12-16' } }, { all: ['1', '2'], shipping: ['3'] }, { all: true });
    expect((await h.reader.read(SINCE)).completeFrom).toBe('2026-12-26T00:00:00.000Z');
    // The page already reaches back far enough.
    expect((await h.reader.read(new Date('2026-12-27T00:00:00.000Z'))).completeFrom).toBeNull();
  });

  test('older orders than asked for are left out', async () => {
    const h = harness({ 1: { listType: 3, on: '2026-12-29' }, 2: { listType: 3, on: '2026-11-01' } }, { all: ['1', '2'] });
    expect(sns(await h.reader.read(SINCE))).toEqual(['SN1']);
  });

  test('one unreadable order does not hide the others; its fields are named without its data, and it is tried again', async () => {
    const h = harness({ 1: { listType: 3, on: '2026-12-29' }, 2: 'odd', 3: { listType: 3, on: '2026-12-27' } }, { all: ['1', '2', '3'] });
    const r = await h.reader.read(SINCE);
    expect(sns(r)).toEqual(['SN1', 'SN3']);
    expect(r.completeFrom).toBe('2026-12-29T00:00:00.000Z'); // complete down to the order above the missing one
    expect(r.unreadable).toContain('data.total_price');
    expect(JSON.stringify(r.unreadable)).not.toContain('SN');
    h.asked.length = 0;
    await h.reader.read(SINCE);
    expect(h.asked).toEqual(['2']);
  });

  test('when no order can be read, the format changed: an error, not an empty list', async () => {
    await expect(harness({ 1: 'odd', 2: 'odd' }, { all: ['1', '2'] }).reader.read(SINCE)).rejects.toThrow(/order detail/);
  });

  test('a shop without orders is just empty', async () => {
    expect(await harness({}, {}).reader.read(SINCE)).toEqual({ orders: [], completeFrom: null, unreadable: [], open: [] });
  });

  test('an order Shopee refuses on its own is skipped, by status or by an error code in the answer', async () => {
    for (const bad of [500, 'code'] as const) {
      const h = harness({ 1: { listType: 3, on: '2026-12-29' }, 2: bad, 3: { listType: 3, on: '2026-12-27' } }, { all: ['1', '2', '3'] });
      const r = await h.reader.read(SINCE);
      expect(sns(r)).toEqual(['SN1', 'SN3']);
      expect(r.completeFrom).toBe('2026-12-29T00:00:00.000Z');
      expect(r.unreadable).toEqual([]); // refused, not another format
    }
  });

  test('three failures in a row, or a refusal, stop the asking; what was read is kept', async () => {
    const rows: Record<string, Answer> = { 1: { listType: 3, on: '2026-12-29' }, 2: 500, 3: 500, 4: 500, 5: { listType: 3, on: '2026-12-25' } };
    const h = harness(rows, { all: ['1', '2', '3', '4', '5'] });
    const r = await h.reader.read(SINCE);
    expect(h.asked).toEqual(['1', '2', '3', '4']);
    expect(sns(r)).toEqual(['SN1']);
    expect(r.completeFrom).toBe('2026-12-29T00:00:00.000Z');
    // Now nothing answers at all: an error, so the list is shown as out of date.
    await expect(h.reader.read(SINCE)).resolves.toMatchObject({ completeFrom: '2026-12-29T00:00:00.000Z' }); // 5 is read this time
    rows[6] = 429;
    h.tabs.all = ['6', '1'];
    h.asked.length = 0;
    await expect(h.reader.read(SINCE)).rejects.toThrow(/order detail/);
    expect(h.asked).toEqual(['6']);
  });

  test('signed out while reading says so', async () => {
    await expect(harness({ 1: 'login' }, { all: ['1'] }).reader.read(SINCE)).rejects.toMatchObject({ reason: 'signed_out' });
  });

  test('orders that keep failing never stand in the way of the others', async () => {
    const h = harness({ 1: 500, 2: 500, 3: 500, 4: { listType: 3, on: '2026-12-26' }, 5: { listType: 3, on: '2026-12-25' } }, { all: ['1', '2', '3', '4', '5'] });
    await expect(h.reader.read(SINCE)).rejects.toThrow();
    expect(sns(await h.reader.read(SINCE))).toEqual(['SN4', 'SN5']);
  });

  test('a page that is not in order of date proves nothing about what is missing', async () => {
    const h = harness({ 1: { listType: 3, on: '2026-12-20' }, 2: { listType: 3, on: '2026-12-21' } }, { all: ['1', '2'] }, { all: true });
    expect((await h.reader.read(SINCE)).completeFrom).toBe('2026-12-29T06:00:00.000Z');
  });

  test('a completed order is looked at once a day for a month: the buyer may still return it', async () => {
    const h = harness({ 1: { listType: 3, on: '2026-12-28' } }, { all: ['1'] });
    await h.reader.read(SINCE);
    h.rows[1] = { listType: 12, on: '2026-12-28' };
    h.advance(23 * 60 * MIN);
    expect((await h.reader.read(SINCE)).orders[0]!.status).toBe('completed');
    h.advance(60 * MIN);
    expect((await h.reader.read(SINCE)).orders[0]!.status).toBe('return_refund');
    const old = harness({ 1: { listType: 3, on: '2026-11-20' } }, { all: ['1'] });
    await old.reader.read(SINCE);
    old.advance(48 * 60 * MIN);
    await old.reader.read(SINCE);
    expect(old.asked).toEqual(['1']);
  });

  describe('unfinished orders', () => {
    const many = { shipping: true };

    test('a tab with more than one page is read from both ends', async () => {
      const h = harness({ 1: { listType: 8, on: '2026-12-28' }, 2: { listType: 8, on: '2026-12-20' }, 3: { listType: 8, on: '2026-12-18' } }, { all: ['1'], shipping: ['1', '2'], 'shipping:oldest': ['3', '2'] }, many);
      const r = await h.reader.read(SINCE);
      expect(sns(r)).toEqual(['SN1', 'SN2', 'SN3']);
      expect(r.open?.toSorted()).toEqual(['SN1', 'SN2', 'SN3']); // the ends meet: nothing in between
    });

    test('ends that do not meet, or an order that could not be read, make no claim about all of them', async () => {
      const rows: Record<string, Answer> = { 1: { listType: 8, on: '2026-12-28' }, 3: { listType: 8, on: '2026-12-18' } };
      expect((await harness(rows, { shipping: ['1'], 'shipping:oldest': ['3'] }, many).reader.read(SINCE)).open).toBeNull();
      expect((await harness({ ...rows, 4: 500 }, { shipping: ['1', '4'] }).reader.read(SINCE)).open).toBeNull();
    });

    test('later reads open one tab, so they say nothing about all unfinished orders', async () => {
      const h = harness({ 1: { listType: 8, on: '2026-12-28' } }, { all: ['1'], shipping: ['1'] });
      expect((await h.reader.read(SINCE)).open).toEqual(['SN1']);
      expect((await h.reader.read(SINCE)).open).toBeNull();
      h.advance(6 * 60 * MIN); // a tab that was too long then may fit now
      expect((await h.reader.read(SINCE)).open).toEqual(['SN1']);
    });

    test('those stored before a restart are asked for again, though no tab lists them any more', async () => {
      const stored = (id: string, status: Order['status'], updatedAt: string): Order => ({ platformOrderId: `SN${id}`, sourceId: id, buyerId: '', status, platformStatus: '', total: 1, currency: 'VND', items: [], createdAt: '2026-12-20T00:00:00.000Z', updatedAt });
      const h = harness({ 1: { listType: 3, on: '2026-12-20' } }, {});
      const r = await h.reader.read(SINCE, [stored('1', 'shipping', '2026-12-28T00:00:00.000Z'), stored('2', 'completed', '2026-12-29T05:00:00.000Z')]);
      expect(h.asked).toEqual(['1']); // 2 was looked at an hour ago
      expect(r.orders.find((o) => o.platformOrderId === 'SN1')).toMatchObject({ status: 'completed', sourceId: '1' });
    });
  });
});
