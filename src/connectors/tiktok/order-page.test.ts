import { describe, expect, test } from 'vitest';
import table from '../../../test/fixtures/tiktok/order-table.json';
import type { ClosablePage } from '../types';
import { ORDER_TABLE_SCRIPT, OrderPageError, orderTabUrl, readOrderPage, type OrderTable } from './order-page';
import { toTikTokOrder } from './orders';

interface Dom {
  orders?: unknown[];
  paging?: Record<string, unknown> | null;
  loading?: boolean;
  text?: string;
  frames?: string[];
  search?: string;
  /** The page draws its table with something else than React. */
  foreign?: boolean;
}

/** Runs the in-page script against a table drawn like TikTok's: rows, and above them the data and the paging. */
function inPage(o: Dom): OrderTable {
  const top = { memoizedProps: { pagination: o.paging === undefined ? { current: 1, size: 20, total: o.orders?.length ?? 0, sizeOptions: [10, 20, 50] } : o.paging, loading: false }, return: null };
  const holder = { memoizedProps: { data: o.orders ?? [], loading: o.loading ?? false }, return: { memoizedProps: null, return: top } };
  const el = o.foreign ? {} : { '__reactFiber$abc': { memoizedProps: { children: [] }, return: holder } };
  const rows = (o.orders ?? []).map(() => el);
  const document = {
    querySelectorAll: (s: string) => (s === 'tr[data-log_order_status]' ? rows : s === 'iframe' ? (o.frames ?? []).map((src) => ({ src })) : []),
    querySelector: (s: string) => (s === 'table[data-table-component]' ? el : null),
    body: { innerText: o.text ?? '' },
  };
  return new Function('document', 'location', `return ${ORDER_TABLE_SCRIPT}`)(document, { search: o.search ?? '?selected_sort=6&tab=all' }) as OrderTable;
}

describe('the order table script', () => {
  test('hands over what an order line needs, and nothing about the buyer', () => {
    const t = inPage({ orders: table });
    expect(t).toMatchObject({ rows: 2, tab: 'all', paging: { current: 1, size: 20, total: 2 }, loading: false, verification: false });
    expect(JSON.stringify(t)).not.toContain('khach_vi_du');
    const orders = t.orders!.map((o) => toTikTokOrder(o, '2026-12-30T05:00:00.000Z'));
    expect(orders.map((o) => [o.platformOrderId, o.status, o.trackingNo, o.items.map((i) => [i.variant, i.sku, i.quantity, i.price])])).toEqual([
      ['580000000000000001', 'to_ship', undefined, [['Nắp kính 16cm, Mặc định', 'NK16', 2, 50000], ['28 CM', undefined, 1, 300000]]],
      ['580000000000000002', 'shipping', '860000000001', [['26cm', 'NOI26', 1, 589000]]],
    ]);
  });

  test('says when the page still loads, shows no orders, or keeps them somewhere else', () => {
    expect(inPage({ orders: table, loading: true }).loading).toBe(true);
    expect(inPage({ orders: [] })).toMatchObject({ rows: 0, orders: [], paging: { total: 0 } });
    expect(inPage({ orders: table, foreign: true })).toMatchObject({ rows: 2, orders: null, paging: null });
  });

  test("knows TikTok's check, also when it stands over the orders", () => {
    expect(inPage({ orders: table, text: 'Quản lý đơn hàng\nXác minh để tiếp tục:\nKéo mảnh ghép vào vị trí' }).verification).toBe(true);
    expect(inPage({ frames: ['https://x.tiktok.com/captcha/index.html'] }).verification).toBe(true);
    expect(inPage({ orders: table, text: 'Chảo xác minh để tiếp tục nấu' }).verification).toBe(false);
  });

  test('an order with parts missing is handed over as it is, for the check outside the page', () => {
    const t = inPage({ orders: [{ mainOrderId: '580000000000000003' }] });
    expect(t.orders).toHaveLength(1);
    expect(() => toTikTokOrder(t.orders![0], '2026-12-30T05:00:00.000Z')).toThrow();
  });
});

const seen = (over: Partial<OrderTable> = {}): OrderTable => ({ rows: 1, orders: [{ id: '1' } as never], paging: { current: 1, size: 20, total: 1 }, tab: 'all', loading: false, verification: false, ...over });

/** A page that answers each look with the next state, then keeps the last one. */
function page(states: (OrderTable | null)[], url?: string) {
  const loads: string[] = [];
  let looks = 0;
  const p: ClosablePage = {
    url: () => url ?? loads.at(-1) ?? '',
    loadURL: async (u) => void loads.push(u),
    onDomReady: () => () => {},
    executeJavaScript: async <T,>() => {
      const s = states[Math.min(looks++, states.length - 1)];
      if (!s) throw new Error('the page moved on');
      return s as T;
    },
    close: () => {},
  };
  return { p, loads, looks: () => looks };
}
const deps = { sleep: async () => {} };

describe('readOrderPage', () => {
  test('one load, and the orders once the table holds still', async () => {
    const h = page([null, seen({ rows: 0, orders: null, paging: null }), seen({ loading: true }), seen(), seen({ rows: 2, orders: [{ id: '1' }, { id: '2' }] as never })]);
    expect(await readOrderPage(h.p, 'all', deps)).toMatchObject({ rows: 2, orders: [{ id: '1' }, { id: '2' }] });
    expect(h.loads).toEqual([orderTabUrl('all')]);
    expect(orderTabUrl('shipped')).toBe('https://seller-vn.tiktok.com/order?tab=shipped&selected_sort=6');
  });

  test.each([
    ['https://seller-vn.tiktok.com/account/login?redirect_url=x', 'signed_out'],
    ['https://seller-vn.tiktok.com/account/register?shop_region=VN', 'signed_out'],
  ])('%s is a logged-out shop', async (url, reason) => {
    await expect(readOrderPage(page([seen()], url).p, 'all', deps)).rejects.toMatchObject({ reason });
  });

  test('stops at a check at once', async () => {
    const h = page([seen({ verification: true })]);
    await expect(readOrderPage(h.p, 'all', deps)).rejects.toEqual(new OrderPageError('verification'));
    expect(h.looks()).toBe(1);
  });

  test('another tab, no table, or orders kept elsewhere are a page it does not know', async () => {
    for (const s of [seen({ tab: 'to_ship' }), seen({ rows: 0, orders: null, paging: null }), seen({ orders: null }), null]) await expect(readOrderPage(page([s]).p, 'all', deps)).rejects.toMatchObject({ reason: 'layout' });
  });

  test('a tab without orders is only believed when the paging says so', async () => {
    expect(await readOrderPage(page([seen({ rows: 0, orders: [], paging: { current: 1, size: 20, total: 0 } })]).p, 'all', deps)).toMatchObject({ rows: 0, orders: [] });
    await expect(readOrderPage(page([seen({ rows: 0, orders: [], paging: { current: 1, size: 20, total: 7 } })]).p, 'all', deps)).rejects.toMatchObject({ reason: 'layout' });
  });
});
