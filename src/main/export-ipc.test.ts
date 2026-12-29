import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, test } from 'vitest';
import type { Order } from '../connectors/types';
import { AuditLog } from '../core/audit';
import { EventBus } from '../core/events';
import { BankStore } from '../core/finance/bank-store';
import { CostsStore } from '../core/finance/costs-store';
import { Finance } from '../core/finance/finance';
import { SettlementsStore } from '../core/finance/settlements-store';
import { OrdersStore } from '../core/orders/orders-store';
import { Reconcile } from '../core/reconcile/reconcile';
import { DEFAULT_RULES } from '../core/reconcile/rules';
import { ReviewsStore } from '../core/reviews/reviews-store';
import { readSheets } from '../core/sheet/read';
import type { Cell } from '../core/sheet/types';
import { Overview } from '../core/stats/overview';
import { ShopSyncStore } from '../core/stats/shop-sync-store';
import { UNKNOWN_SOURCES } from '../core/stats/sources';
import { openDb } from '../core/store/db';
import { ShopsRepo } from '../core/store/shops-repo';
import type { ExportRequest, ExportResult } from '../shared/exports';
import { CHANNELS } from '../shared/ipc';
import { registerExportIpc } from './export-ipc';
import { ShopManager, type ShopManagerDeps } from './shops/shop-manager';

const NOW = new Date('2026-12-29T08:00:00.000Z');
const handlers = new Map<string, (event: unknown, ...args: unknown[]) => unknown>();
const save = async (request: ExportRequest) => (await handlers.get(CHANNELS.exportsSave)!({}, request)) as ExportResult | null;

let dir: string;
let suggested: string[];
let closes: boolean;
let pages: string[];
let shown: string[];
let audit: AuditLog;
let shopee: string;
let tiktok: string;
let store: string;
const file = (name = suggested.at(-1)!) => readFileSync(path.join(dir, name));
const sheets = () => Object.fromEntries(readSheets(file()).map((s) => [s.name, s.rows.map((r) => r.cells)]));
/** The rows under a sheet's header, by their columns. */
const table = (name: string): Record<string, Cell>[] => {
  const [head, ...rows] = sheets()[name]!;
  return rows.map((cells) => Object.fromEntries(head!.map((h, i) => [String(h), cells[i] ?? null])));
};
const logged = () => audit.recent(10).filter((e) => e.action === 'export.saved');

beforeEach(() => {
  dir = mkdtempSync(path.join(tmpdir(), 'shopdesk-export-'));
  [suggested, closes, pages, shown] = [[], false, [], []];
  const db = openDb(':memory:');
  const repo = new ShopsRepo(db);
  shopee = repo.create({ platform: 'shopee', displayName: 'Gia Dụng Hà' }).id;
  tiktok = repo.create({ platform: 'tiktok', displayName: 'Bếp Hà' }).id;
  store = repo.openStore('Tại cửa hàng').id;
  const orders = new OrdersStore(db);
  const order = (id: string, over: Partial<Order> = {}, shop = shopee) =>
    orders.upsert(shop, { platformOrderId: id, buyerId: 'b1', buyerName: '=cmd|calc', status: 'completed', platformStatus: '', total: 500_000, currency: 'VND', items: [{ name: 'Chảo vân đá', variant: '28cm', quantity: 2, price: 250_000 }], createdAt: '2026-12-05T03:00:00.000Z', updatedAt: '2026-12-05T03:00:00.000Z', ...over });
  order('26120500000000000001');
  order('A2', { total: 0, status: 'to_ship', createdAt: '2026-12-06T03:00:00.000Z' });
  order('T1', { buyerName: 'chị Lan' }, tiktok);
  order('CH0001', { buyerId: '', buyerName: '', total: 300_000 }, store);
  order('CH0002', { buyerId: '', buyerName: '', total: 0, createdAt: '2026-12-07T03:00:00.000Z' }, store);
  const sync = new ShopSyncStore(db);
  sync.recordOrders(shopee, '2026-10-01T00:00:00.000Z', '2026-12-29T02:00:00.000Z');
  sync.recordOrders(store, '2026-10-01T00:00:00.000Z', '2026-12-29T02:00:00.000Z');
  const finance = new Finance(db);
  new CostsStore(db).add({ kind: 'ads', amount: 310_000, onDay: '2026-12-01', spread: 'month', note: 'Quảng cáo Tết' });
  const reviews = new ReviewsStore(db);
  audit = new AuditLog(db);
  const manager = new ShopManager({ repo, audit, bus: new EventBus() } as ShopManagerDeps);
  registerExportIpc(
    { handle: (c, fn) => void handlers.set(c, fn), on: () => {} },
    {
      db,
      finance,
      overview: new Overview(db, () => NOW, { ...UNKNOWN_SOURCES, finance }),
      orders,
      reviews,
      reconcile: new Reconcile({ db, settlements: new SettlementsStore(db), bank: new BankStore(db), rules: () => DEFAULT_RULES, now: () => NOW }),
      sync,
      audit,
      shops: () => manager.list(),
      choosePath: async (name) => {
        suggested.push(name);
        return closes ? null : path.join(dir, name);
      },
      printPdf: async (page) => {
        pages.push(page);
        return Buffer.from('%PDF-1.7');
      },
      showItemInFolder: (p) => shown.push(p),
      now: () => NOW,
    },
  );
});
afterEach(() => rmSync(dir, { recursive: true, force: true }));

describe('lists', () => {
  test('Đơn hàng: every order the filters let through, in their order, as text, numbers and dates', async () => {
    expect(await save({ what: 'orders', filter: { platform: 'shopee', sort: { by: 'date', dir: 'asc' }, limit: 1 } })).toEqual({ file: 'don-hang-2026-12-29.xlsx', rows: 2 });
    const rows = table('Đơn hàng');
    expect(rows.map((r) => r['Mã đơn'])).toEqual(['26120500000000000001', 'A2']);
    expect(rows[0]).toMatchObject({ Shop: 'Gia Dụng Hà', Sàn: 'Shopee', Khách: '=cmd|calc', 'Sản phẩm': 'Chảo vân đá (28cm) ×2', 'Số lượng': 2, 'Tổng tiền': 500_000 });
    // No total from the source is not an order for 0 ₫.
    expect(rows[1]!['Tổng tiền']).toBeNull();
    expect(table('Từng món')).toHaveLength(2);
    const cover = sheets()['Về file này']!;
    expect(cover).toContainEqual(['Sàn và shop', 'Shopee']);
    expect(cover).toContainEqual(['Số dòng', '2']);
    expect(cover).toContainEqual(['Sắp xếp', 'Đơn cũ trước']);
    expect(cover.map((r) => r[1])).toContain('Ô “Tổng tiền” trống khi nơi lấy đơn không cho biết số tiền.');
    expect(cover.map((r) => r[1])).toContain('Gia Dụng Hà: đơn ngừng cập nhật từ 29/12/2026, nên có thể thiếu.');
  });

  test('the counter store is in the lists by name, and what it gave away for 0 ₫ stays 0', async () => {
    await save({ what: 'orders', filter: { shopId: store, sort: { by: 'date', dir: 'asc' } } });
    expect(table('Đơn hàng').map((r) => [r['Shop'], r['Sàn'], r['Tổng tiền']])).toEqual([
      ['Tại cửa hàng', 'Tại cửa hàng', 300_000],
      ['Tại cửa hàng', 'Tại cửa hàng', 0],
    ]);
    expect(sheets()['Về file này']).toContainEqual(['Sàn và shop', 'Tại cửa hàng']);
  });

  test('Chi phí: what each cost adds to the period, and which month it is for', async () => {
    expect(await save({ what: 'costs', query: { period: { kind: 'custom', from: '2026-12-01', to: '2026-12-10' } } })).toEqual({ file: 'chi-phi-2026-12-01-den-2026-12-10.xlsx', rows: 1 });
    expect(table('Chi phí')).toEqual([expect.objectContaining({ Ngày: null, 'Cả tháng': '12/2026', Loại: 'Quảng cáo', 'Số tiền': 310_000, 'Tính vào khoảng này': 100_000, 'Ghi chú': 'Quảng cáo Tết' })]);
  });

  test('Đối soát and Đánh giá say what they lack', async () => {
    expect(await save({ what: 'reconcile', query: { period: { kind: 'month' } } })).toMatchObject({ rows: 3 });
    const said = sheets()['Về file này']!.map((r) => r[1]);
    expect(said).toContain('Chưa nhập file tiền sàn trả của Gia Dụng Hà, Bếp Hà.');
    expect(said).toContain('Chưa nhập sao kê ngân hàng, nên chưa biết tiền đã về hay chưa.');
    expect(Object.keys(sheets())).toEqual(['Về file này', 'Đơn hàng', 'Phí khác thường', 'Sàn trả', 'Khoản ngoài đơn', 'Tiền vào chưa ghép']);
    expect(await save({ what: 'reviews', filter: { shopIds: [tiktok], ratings: [1, 2] } })).toEqual({ file: 'danh-gia-2026-12-29.xlsx', rows: 0 });
    expect(sheets()['Về file này']).toContainEqual(['Số sao', '2, 1']);
  });
});

describe('the report', () => {
  test('in Excel and as a printed page, for the same period and scope', async () => {
    const query = { period: { kind: 'month' as const }, platform: 'shopee' as const };
    expect(await save({ what: 'report', format: 'xlsx', query })).toEqual({ file: 'bao-cao-2026-12-01-den-2026-12-29.xlsx', rows: null });
    // Its orders were last read hours ago, so there is nothing fair to compare with: empty, and said.
    expect(table('Số liệu chính')[0]).toMatchObject({ Mục: 'Doanh thu', 'Kỳ này': 500_000, 'Kỳ trước': null });
    expect(sheets()['Về file này']!.flat().join(' ')).toContain('Đơn của Gia Dụng Hà mới đọc đến 29/12, nên doanh thu ở đây chưa đủ.');
    expect(await save({ what: 'report', format: 'pdf', query })).toEqual({ file: 'bao-cao-2026-12-01-den-2026-12-29.pdf', rows: null });
    expect(pages).toHaveLength(1);
    expect(pages[0]).toContain('500.000 ₫');
    expect(file().toString()).toBe('%PDF-1.7');
  });

  test('for days the owner chose, every file and Nhật ký say only the days', async () => {
    const period = { kind: 'custom' as const, from: '2026-12-01', to: '2026-12-10' };
    const days = '01/12/2026 đến 10/12/2026';
    for (const q of [{ what: 'report', format: 'xlsx', query: { period } }, { what: 'costs', query: { period } }, { what: 'reconcile', query: { period } }] as const) {
      await save(q);
      expect(sheets()['Về file này']).toContainEqual(['Khoảng thời gian', days]);
    }
    await save({ what: 'report', format: 'pdf', query: { period } });
    expect(pages[0]).toContain(`<strong>${days}</strong>`);
    expect(logged().map((e) => (e.details as { export: { covers: string } }).export.covers)).toEqual(Array(4).fill(`${days}, Tất cả sàn và shop`));
    await save({ what: 'costs', query: { period: { kind: 'last_month' } } });
    expect(sheets()['Về file này']).toContainEqual(['Khoảng thời gian', 'Tháng trước, 01/11/2026 đến 30/11/2026']);
  });

  test('has the counter store beside the shops', async () => {
    await save({ what: 'report', format: 'xlsx', query: { period: { kind: 'month' } } });
    expect(table('Từng shop').find((r) => r['Shop'] === 'Tại cửa hàng')).toMatchObject({ Sàn: 'Tại cửa hàng', 'Doanh thu': 300_000 });
  });
});

describe('saving', () => {
  test('is written in Nhật ký without what was searched for, and can be shown in its folder', async () => {
    await handlers.get(CHANNELS.exportsReveal)!({});
    expect(shown).toEqual([]);
    await save({ what: 'orders', filter: { search: 'chị Lan', from: '2026-12-04T17:00:00.000Z' } });
    expect(sheets()['Về file này']).toContainEqual(['Tìm', 'chị Lan']);
    expect(logged()).toHaveLength(1);
    expect(logged()[0]!.details).toMatchObject({ export: { what: 'orders', format: 'xlsx', rows: 1, file: 'don-hang-2026-12-29.xlsx' } });
    expect(JSON.stringify(logged())).not.toContain('Lan');
    await handlers.get(CHANNELS.exportsReveal)!({});
    expect(shown).toEqual([path.join(dir, 'don-hang-2026-12-29.xlsx')]);
  });

  test('a closed dialog writes nothing', async () => {
    closes = true;
    expect(await save({ what: 'report', format: 'pdf', query: { period: { kind: 'today' } } })).toBeNull();
    expect([pages, logged()]).toEqual([[], []]);
  });

  test('the page can name neither a place nor rows', async () => {
    for (const bad of [{ what: 'orders', filter: {}, path: '/etc/hosts' }, { what: 'report', format: 'html', query: { period: { kind: 'today' } } }, { what: 'secrets' }, { what: 'costs', query: { period: { kind: 'ever' } } }, null])
      await expect(save(bad as never)).rejects.toThrow();
    expect(suggested).toEqual([]);
  });
});
