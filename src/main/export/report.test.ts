import { describe, expect, test } from 'vitest';
import type { Shop } from '../../core/domain';
import { readSheets } from '../../core/sheet/read';
import { writeXlsx, type OutCell, type OutSheet } from '../../core/sheet/write-xlsx';
import type { OverviewFigures, OverviewReport, OverviewTotals } from '../../core/stats/overview';
import { emptyReport, finance } from '../../renderer/components/overview/test-helpers';
import { reportHtml } from './report-html';
import { reportSheets } from './report-sheets';

const shop = (id: string, platform: Shop['platform'], displayName: string) => ({ id, platform, displayName }) as Shop;
const SHOPS = [shop('sp', 'shopee', 'Gia Dụng Hà'), shop('tt', 'tiktok', 'Bếp <Hà>')];
const ALL = { name: 'Tất cả sàn và shop', everything: true };
const totals = (revenue: number, orders: number, over: Partial<OverviewTotals> = {}): OverviewTotals => ({ revenue, orders, averageOrder: revenue / orders, units: orders * 2, cancelled: 2, returned: 1, ...over });
const row = (over: Partial<OverviewFigures> = {}): OverviewFigures => ({ totals: null, previous: null, completeFrom: null, readUntil: null, finance: null, replies: null, ratings: null, ...over }) as OverviewFigures;
const board = { previousRevenue: null, toShip: 0, needsReply: 0, lost: 0, visitors: null, completeFrom: null, readUntil: null, staleSince: null, activity: [] };

function report(over: Partial<OverviewReport> = {}): OverviewReport {
  return emptyReport(
    { period: { kind: 'month' } },
    {
      from: '2026-11-30T17:00:00.000Z',
      to: '2026-12-29T08:00:00.000Z',
      previousFrom: '2026-10-31T17:00:00.000Z',
      previousTo: '2026-11-29T08:00:00.000Z',
      generatedAt: '2026-12-29T08:00:00.000Z',
      totals: totals(100_000_000, 200),
      previous: totals(80_000_000, 160),
      finance: finance({ feesEstimated: 2_000_000, ordersEstimated: 12, ads: null, gaps: ['ads'] }),
      shops: [
        { ...board, shopId: 'sp', source: 'orders', revenue: 100_000_000, orders: 200 },
        { ...board, shopId: 'tt', source: 'none', revenue: null, orders: null },
      ] as unknown as OverviewReport['shops'],
      compare: {
        platforms: [
          { platform: 'tiktok', shopIds: ['tt'], unread: ['tt'], ...row() },
          { platform: 'shopee', shopIds: ['sp'], unread: [], ...row({ totals: totals(100_000_000, 200), finance: finance({ ads: null }), replies: { asked: 40, answered: 38, medianMs: 390_000, averageMs: 600_000 } as never }) },
        ],
        shops: [],
      },
      series: {
        unit: 'day',
        buckets: ['day'],
        points: [
          { at: '2026-12-27T17:00:00.000Z', until: '2026-12-28T17:00:00.000Z', revenue: 5_000_000, orders: 9, previousRevenue: 4_000_000, totals: null, before: null },
          { at: '2026-12-28T17:00:00.000Z', until: '2026-12-29T17:00:00.000Z', revenue: null, orders: null, previousRevenue: null, totals: null, before: null },
          { at: '2026-12-29T17:00:00.000Z', until: '2026-12-30T17:00:00.000Z', revenue: null, orders: null, previousRevenue: 1, totals: null, before: null },
        ],
      },
      topProducts: { units: [{ name: '=HYPERLINK("http://x")', units: 9, revenue: null, returned: 1, shopIds: ['sp'] }], revenue: [], returned: [], revenueUnknown: 1, profit: [], profitUnknown: 1, falling: null },
      stock: { low: [{ shopId: 'sp', product: 'Nồi', variant: '24cm', stock: 0 }], lowTotal: 3, variants: 9, outOfStock: 1 },
      ...over,
    },
  );
}

const sheet = (list: OutSheet[], name: string) => list.find((s) => s.name === name)!;
const line = (s: OutSheet, first: string): OutCell[] => s.rows.find((r) => r[0] === first)!;
const cell = (s: OutSheet, r: number, header: string): OutCell => s.rows[r]![s.columns.findIndex((c) => c.header === header)] ?? null;

describe('the workbook of Tổng quan', () => {
  test('a sheet for each part, and first what the file is', () => {
    const list = reportSheets(report(), SHOPS, ALL);
    expect(list.map((s) => s.name)).toEqual(['Về file này', 'Số liệu chính', 'Theo ngày', 'Từng sàn', 'Sản phẩm', 'Sắp hết hàng', 'Chăm sóc khách']);
    const cover = list[0]!;
    expect(line(cover, 'Khoảng thời gian')[1]).toBe('Tháng này, 01/12/2026 đến 29/12/2026');
    expect(line(cover, 'Sàn và shop')[1]).toBe('Tất cả sàn và shop');
    const notes = cover.rows.filter((r) => r[0] === 'Cần biết').map((r) => r[1]);
    // The page's own words about what is missing, estimated and not entered.
    expect(notes).toContain('Chưa đọc được doanh thu của Bếp <Hà>.');
    expect(notes).toContain('Phí của 12 đơn sàn chưa trả tiền là ước tính theo tỷ lệ 90 ngày qua.');
    expect(notes).toContain('Chưa trừ chi phí quảng cáo, vì chưa nhập.');
    expect(notes.at(-1)).toBe('Ô trống nghĩa là chưa biết, không phải bằng 0.');
    expect(new Set(notes).size).toBe(notes.length);
  });

  test('what is unknown is an empty cell with its reason, never 0', () => {
    const figures = sheet(reportSheets(report(), SHOPS, ALL), 'Số liệu chính');
    expect(line(figures, 'Doanh thu')).toEqual(['Doanh thu', 100_000_000, 80_000_000, null]);
    expect(line(figures, 'Quảng cáo')).toEqual(['Quảng cáo', null, null, 'Chưa nhập']);
    expect(line(figures, 'Phí sàn')).toEqual(['Phí sàn', 11_000_000, null, 'Có ước tính cho 12 đơn sàn chưa trả tiền']);
    const none = sheet(reportSheets(report({ shops: [], finance: null, previous: null }), SHOPS, ALL), 'Số liệu chính');
    expect(line(none, 'Doanh thu')).toEqual(['Doanh thu', null, null, 'Chưa biết']);
    expect(line(none, 'Lãi ròng')[1]).toBeNull();
    expect(line(none, 'Lãi ròng')[3]).toBe('Chưa tính được lãi, vì ShopDesk chưa đọc được đơn hàng nào.');
  });

  test('money given back is empty until a payout file says it, and 0 where it is known to be none', () => {
    const returns = (over: Partial<OverviewReport>) => line(sheet(reportSheets(report(over), SHOPS, ALL), 'Số liệu chính'), 'Hoàn, trả hàng');
    expect(returns({ finance: finance(), previousFinance: finance({ received: 1 }) })).toEqual(['Hoàn, trả hàng', null, 0, 'Chưa biết']);
    expect(returns({ finance: finance({ received: 70_000_000 }) })).toEqual(['Hoàn, trả hàng', 0, null, null]);
    expect(returns({ finance: finance({ received: 70_000_000, refunds: 200_000, returnedFees: 50_000 }) })[1]).toBe(250_000);
    // Platforms take nothing from what is sold over the counter.
    const store = { platform: 'store' as const, shopIds: ['ch'], unread: [], ...row({ totals: totals(1_000_000, 2), finance: finance() }) };
    const shopee = { ...store, platform: 'shopee' as const, shopIds: ['sp'], totals: totals(2_000_000, 2) };
    const platforms = sheet(reportSheets(report({ compare: { platforms: [shopee, store], shops: [] } }), SHOPS, ALL), 'Từng sàn');
    expect([0, 1].map((r) => cell(platforms, r, 'Hoàn, trả hàng'))).toEqual([null, 0]);
    const alone = report({ finance: finance(), shops: [{ ...report().shops[0]!, shopId: 'ch' }] });
    expect(line(sheet(reportSheets(alone, [...SHOPS, shop('ch', 'store', 'Tại cửa hàng')], ALL), 'Số liệu chính'), 'Hoàn, trả hàng')).toEqual(['Hoàn, trả hàng', 0, null, null]);
  });

  test('columns still to come are left out, and a day nobody read is not a day without sales', () => {
    const days = sheet(reportSheets(report(), SHOPS, ALL), 'Theo ngày');
    expect(days.rows).toEqual([
      [new Date('2026-12-27T17:00:00.000Z'), 5_000_000, 9, 4_000_000, null],
      [new Date('2026-12-28T17:00:00.000Z'), null, null, null, 'Chưa biết'],
    ]);
  });

  test('platforms side by side in the order of the page, in plain numbers', () => {
    const platforms = sheet(reportSheets(report(), SHOPS, ALL), 'Từng sàn');
    expect(platforms.rows.map((r) => r[0])).toEqual(['Shopee', 'TikTok Shop']);
    expect(cell(platforms, 0, 'Khách thường chờ (phút)')).toBe(6.5);
    expect(cell(platforms, 0, 'Ghi chú')).toBe('Quảng cáo: chưa nhập');
    expect(cell(platforms, 1, 'Doanh thu')).toBeNull();
    expect(cell(platforms, 1, 'Ghi chú')).toContain('Chưa đọc được');
  });

  test('profit by product: what is missing, and how many of the pieces sold it counts', () => {
    const topProducts = { ...report().topProducts, profit: [{ key: 'chao', name: 'CHẢO', units: 60, profit: 1_200_000, unitsLeftOut: 40 }], profitUnknown: 2 };
    const r = report({ topProducts, finance: finance({ gaps: ['fees'] }) });
    const list = reportSheets(r, SHOPS, ALL);
    const products = sheet(list, 'Sản phẩm');
    const at = products.rows.findIndex((x) => x[0] === 'Lãi');
    expect([cell(products, at, 'Bán ra'), cell(products, at, 'Số cái đã tính lãi'), cell(products, at, 'Lãi')]).toEqual([100, 60, 1_200_000]);
    const said = 'Chưa tính được lãi của 2 sản phẩm, và có sản phẩm mới tính được lãi trên một phần số đã bán, vì chưa rõ sàn trừ bao nhiêu phí.';
    expect(list[0]!.rows.map((x) => x[1])).toContain(said);
    const page = reportHtml(r, SHOPS, ALL);
    expect(page.includes(said)).toBe(true);
    expect(page.includes('60/100 cái')).toBe(true);
  });

  test("a product's name stays text in the file", () => {
    const [products] = readSheets(writeXlsx([sheet(reportSheets(report(), SHOPS, ALL), 'Sản phẩm')]));
    expect(products!.rows[1]!.cells.slice(0, 4)).toEqual(['Bán chạy', 1, '=HYPERLINK("http://x")', 9]);
  });
});

describe('the printed page', () => {
  test('says what the page says, notes included, and nothing in it can run or load', () => {
    const page = reportHtml(report(), SHOPS, ALL);
    // Only the body: with the fonts inside, a failed test would print a whole book.
    const body = page.slice(page.indexOf('<body'));
    for (const said of ['100.000.000 ₫', 'Tăng 25%', '01/12/2026 đến 29/12/2026', 'Tất cả sàn và shop', 'Chưa trừ chi phí quảng cáo, vì chưa nhập.', 'Bán chạy', 'Hết</strong>', 'Doanh thu từng ngày']) expect(body).toContain(said);
    expect(body).toContain('≈ 11.000.000 ₫');
    expect(body).toContain('Bếp &lt;Hà&gt;');
    expect(body).not.toContain('Bếp <Hà>');
    expect(page.length).toBeLessThan(1_000_000);
    expect(/<script|<img|<link|url\((?!data:)/.test(page)).toBe(false);
    expect(page.includes("default-src 'none'")).toBe(true);
    expect(body).not.toMatch(/undefined|null|NaN|\[object/);
  });

  test('the chart names the earlier period only when it draws one', () => {
    const { series } = report();
    const alone = { ...series, points: series.points.map((p) => ({ ...p, previousRevenue: null })) };
    expect(reportHtml(report(), SHOPS, ALL).includes('Kỳ trước: ')).toBe(true);
    const page = reportHtml(report({ previous: null, series: alone }), SHOPS, ALL);
    expect(page.includes('<svg')).toBe(true);
    expect(page.includes('Kỳ trước')).toBe(false);
  });

  test('without any orders it says so instead of drawing zeros', () => {
    const all = reportHtml(report({ shops: [], finance: null, previous: null, compare: { platforms: [], shops: [] } }), SHOPS, ALL);
    const page = all.slice(all.indexOf('<body'));
    expect(page).toContain('Chưa có số liệu');
    expect(page).not.toContain('<svg');
    expect(page).not.toContain('0 ₫');
  });
});
