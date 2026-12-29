import { expect, test } from 'vitest';
import type { CostInput } from '../../../core/finance/types';
import { activityKind, shortDetails } from './activity-kind';

const ads: CostInput = { kind: 'ads', amount: 200_000, spread: 'day', onDay: '2026-12-10', platform: 'shopee' };

test('a new and a deleted cost say what they are', () => {
  expect(shortDetails({ cost: { is: ads } })).toBe('200.000 ₫ · Quảng cáo · ngày 10/12/2026 · Shopee');
  expect(shortDetails({ cost: { was: { kind: 'rent', amount: 7_000_000, spread: 'month', onDay: '2026-12-01', note: 'Kho Gò Vấp' } } })).toBe('7.000.000 ₫ · Mặt bằng · tháng 12/2026 · Chi phí chung · Kho Gò Vấp');
});

test('a changed cost gives the old and the new value of whatever changed', () => {
  expect(shortDetails({ cost: { was: ads, is: { ...ads, amount: 250_000, note: 'Tìm kiếm' } } })).toBe('200.000 ₫ → 250.000 ₫ · Quảng cáo · ngày 10/12/2026 · Shopee · không có → Tìm kiếm');
  const { platform: _p, ...shared } = ads;
  expect(shortDetails({ cost: { was: ads, is: shared } })).toContain('Shopee → Chi phí chung');
  expect(shortDetails({ cost: { was: ads, is: { ...shared, shopId: 's1' } } })).toContain('Shopee → một shop');
  expect(shortDetails({ cost: { was: { ...shared, shopId: 's1' }, is: { ...shared, shopId: 's2' } } })).toContain('đổi sang shop khác');
});

test('a cost price says old, new and from when, before a name that may be long', () => {
  const costPrice = { item: 'Chảo vân đá (28cm)', was: 95_000, is: 99_000, from: '2026-12-15' };
  expect(shortDetails({ costPrice })).toBe('95.000 ₫ → 99.000 ₫ · từ 15/12/2026 · Chảo vân đá (28cm)');
  expect(shortDetails({ costPrice: { ...costPrice, was: null, from: '2000-01-01' } })).toBe('chưa có → 99.000 ₫ · cho mọi đơn từ trước tới nay · Chảo vân đá (28cm)');
  const { is: _is, ...gone } = costPrice;
  expect(shortDetails({ costPrice: gone })).toBe('95.000 ₫ · từ 15/12/2026 · Chảo vân đá (28cm)');
  expect(shortDetails({ costPrice: { ...costPrice, item: 'x'.repeat(500) } }).length).toBeLessThanOrEqual(160);
});

test('money changes have a filter of their own', () => {
  expect(activityKind('cost.added')).toBe('money');
  expect(activityKind('cost_price.corrected')).toBe('money');
});
