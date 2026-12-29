import { beforeEach, expect, test } from 'vitest';
import { costsReport } from './costs-report';
import { financeFixture } from './test-helpers';

let f: ReturnType<typeof financeFixture>;
let a: string;
let b: string;
const report = (platform?: 'shopee' | 'tiktok') => costsReport(f.db, f.finance, { period: { kind: 'month' }, platform }, f.now().getTime());
const ads = (amount: number, onDay: string, over: object = {}) => f.costs.add({ kind: 'ads', amount, spread: 'day', onDay, ...over });

beforeEach(() => {
  f = financeFixture();
  a = f.shop('shopee', 'A');
  b = f.shop('tiktok', 'B');
});

test('ads as a share of sales, and sales per 1 ₫ of ads, for each platform', () => {
  f.order(a, '2026-12-10', 1_700_000);
  f.order(b, '2026-12-10', 500_000);
  ads(100_000, '2026-12-05', { shopId: a });
  expect(report().platforms).toEqual([
    { platform: 'shopee', sales: 1_700_000, ads: 100_000, adsShare: 100_000 / 1_700_000, salesPerAd: 17 },
    { platform: 'tiktok', sales: 500_000, ads: null, adsShare: null, salesPerAd: null },
  ]);
  expect(report('tiktok').platforms.map((p) => p.platform)).toEqual(['tiktok']);
});

test('ads of 0, and ads without a sale, make no nonsense figures', () => {
  ads(0, '2026-12-05', { shopId: a });
  ads(50_000, '2026-12-05', { platform: 'tiktok' });
  f.order(a, '2026-12-10', 100_000);
  expect(report().platforms).toMatchObject([
    { ads: 0, adsShare: 0, salesPerAd: null },
    { ads: 50_000, adsShare: null, salesPerAd: 0 },
  ]);
});

test('totals per kind with the same days of the month before; a jump is pointed out', () => {
  ads(200_000, '2026-11-05');
  ads(320_000, '2026-12-05');
  // After the 29th: not in the stretch of November that December is compared with.
  ads(900_000, '2026-11-30');
  f.costs.add({ kind: 'packaging', amount: 50_000, spread: 'day', onDay: '2026-11-05' });
  f.costs.add({ kind: 'packaging', amount: 90_000, spread: 'day', onDay: '2026-12-05' });
  f.costs.add({ kind: 'rent', amount: 3_100_000, spread: 'month', onDay: '2026-12-01' });
  const kinds = new Map(report().kinds.map((k) => [k.kind, k]));
  expect(kinds.get('ads')).toEqual({ kind: 'ads', amount: 320_000, before: 200_000, jumped: true });
  // Up 80%, but by a small amount.
  expect(kinds.get('packaging')).toMatchObject({ jumped: false });
  // Nothing entered before is not a jump from 0.
  expect(kinds.get('rent')).toEqual({ kind: 'rent', amount: 2_900_000, before: null, jumped: false });
  expect(kinds.get('wages')).toEqual({ kind: 'wages', amount: null, before: null, jumped: false });
});

test('under a platform: its own costs, its shops’, and how much was left out', () => {
  ads(100_000, '2026-12-05', { shopId: a, note: 'Tìm kiếm' });
  ads(30_000, '2026-12-06', { platform: 'shopee' });
  ads(70_000, '2026-12-06', { shopId: b });
  f.costs.add({ kind: 'wages', amount: 500_000, spread: 'day', onDay: '2026-12-07' });
  const r = report('shopee');
  expect(r.items.map((i) => [i.amount, i.share, i.note])).toEqual([[30_000, 30_000, ''], [100_000, 100_000, 'Tìm kiếm']]);
  expect(r.sharedLeftOut).toBe(500_000);
  expect(report().items).toHaveLength(4);
});

test('what the platforms took, part by part, and what has jumped as a share of sales', () => {
  for (let i = 0; i < 20; i++) {
    f.settle(a, f.order(a, '2026-11-10', 100_000), { commission: 8_000, affiliate: 1_000, net: 91_000 });
    f.settle(a, f.order(a, '2026-12-10', 200_000), { commission: 16_000, affiliate: 9_000, net: 175_000 });
  }
  f.order(a, '2026-12-11', 100_000);
  const { fees } = report();
  expect(fees).toMatchObject({ orders: 20, sales: 4_000_000, ordersEstimated: 1, ordersUnknown: 0 });
  expect(fees.parts).toEqual([
    { part: 'commission', amount: 320_000, share: 0.08, shareBefore: 0.08, jumped: false },
    { part: 'affiliate', amount: 180_000, share: 0.045, shareBefore: 0.01, jumped: true },
  ]);
});

test('a test shop’s figures stay out while there are real shops', () => {
  const fake = f.shop('fake', 'Thử');
  f.order(fake, '2026-12-10', 100_000);
  ads(100_000, '2026-12-05', { shopId: fake });
  expect(report()).toMatchObject({ sales: 0, items: [] });
});

test('no orders read yet: sales are not known', () => {
  f.db.prepare('DELETE FROM order_sync').run();
  expect(report().sales).toBeNull();
  expect(report().platforms[0]).toMatchObject({ sales: null, adsShare: null });
});
