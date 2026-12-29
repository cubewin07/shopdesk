import { describe, expect, test } from 'vitest';
import detail from '../../../test/fixtures/shopee/order-detail.json';
import type { OrderTab } from './order-page';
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

function harness(rows: Record<string, Row | 'odd'>, tabs: Partial<Record<OrderTab, string[]>>, more: Partial<Record<OrderTab, boolean>> = {}) {
  let now = START;
  const asked: string[] = [];
  const opened: OrderTab[] = [];
  const logs: [string, unknown][] = [];
  const answer = (id: string): PageResponse => {
    const row = rows[id]!;
    const data = row === 'odd' ? { order_sn: id } : { ...detail.data, order_sn: `SN${id}`, list_type: row.listType, create_time: Date.parse(row.on) / 1000 };
    return { status: 200, redirected: false, finalUrl: '', json: { code: 0, data } };
  };
  const reader = new ShopeeOrderReader({
    ids: async (tab) => (opened.push(tab), { ids: tabs[tab] ?? [], more: more[tab] ?? false }),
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

  test('one unreadable order does not hide the others; it is logged without its data and tried again', async () => {
    const h = harness({ 1: { listType: 3, on: '2026-12-29' }, 2: 'odd', 3: { listType: 3, on: '2026-12-27' } }, { all: ['1', '2', '3'] });
    const r = await h.reader.read(SINCE);
    expect(sns(r)).toEqual(['SN1', 'SN3']);
    expect(r.completeFrom).toBe('2026-12-29T06:00:00.000Z'); // something is missing: claim nothing
    expect(JSON.stringify(h.logs)).toContain('total_price');
    expect(JSON.stringify(h.logs)).not.toContain('SN');
    h.asked.length = 0;
    await h.reader.read(SINCE);
    expect(h.asked).toEqual(['2']);
  });

  test('when no order can be read, the format changed: an error, not an empty list', async () => {
    await expect(harness({ 1: 'odd', 2: 'odd' }, { all: ['1', '2'] }).reader.read(SINCE)).rejects.toThrow(/order detail/);
  });

  test('a shop without orders is just empty', async () => {
    expect(await harness({}, {}).reader.read(SINCE)).toEqual({ orders: [], completeFrom: null });
  });
});
