import { beforeEach, expect, test } from 'vitest';
import { AuditLog } from '../core/audit';
import type { CostItems } from '../core/finance/cost-items';
import type { CostsReport } from '../core/finance/costs-report';
import { financeFixture } from '../core/finance/test-helpers';
import { CHANNELS } from '../shared/ipc';
import { registerFinanceIpc } from './finance-ipc';

let f: ReturnType<typeof financeFixture>;
let audit: AuditLog;
let shop: string;
let invoke: <T = void>(channel: string, ...args: unknown[]) => T;
const log = () => audit.recent(20).map((e) => [e.action, e.details]);
const ads = { kind: 'ads', amount: 200_000, spread: 'day', onDay: '2026-12-10', note: 'Tìm kiếm' };

beforeEach(() => {
  f = financeFixture();
  shop = f.shop('shopee', 'A');
  audit = new AuditLog(f.db, (id) => f.repo.get(id)?.platform ?? null);
  const handlers = new Map<string, (e: unknown, ...args: unknown[]) => unknown>();
  registerFinanceIpc({ handle: (c, fn) => void handlers.set(c, fn), on: () => {} }, { db: f.db, finance: f.finance, audit, now: f.now });
  invoke = <T,>(channel: string, ...args: unknown[]) => handlers.get(channel)!({}, ...args) as T;
});

const costs = () => invoke<CostsReport>(CHANNELS.financeCosts, { period: { kind: 'month' } }).items;
const items = () => invoke<CostItems>(CHANNELS.financeCostItems, 90).items;

test('a cost is added, changed and removed, each in Nhật ký with what was there before', () => {
  invoke(CHANNELS.financeAddCost, { ...ads, shopId: shop });
  const [row] = costs();
  invoke(CHANNELS.financeChangeCost, row!.id, { ...ads, platform: 'shopee', amount: 250_000 });
  invoke(CHANNELS.financeRemoveCost, row!.id);
  expect(costs()).toEqual([]);
  expect(log()).toEqual([
    ['cost.removed', { cost: { was: { ...ads, platform: 'shopee', amount: 250_000 } } }],
    ['cost.changed', { cost: { was: { ...ads, shopId: shop }, is: { ...ads, platform: 'shopee', amount: 250_000 } } }],
    ['cost.added', { cost: { is: { ...ads, shopId: shop } }, platform: 'shopee' }],
  ]);
});

test('one cost price for several variants; later prices and corrections keep the old value', () => {
  const both = [{ name: 'Chảo vân đá', variant: '24cm' }, { name: 'Chảo vân đá', variant: '28cm' }];
  f.order(shop, '2026-12-10', 200_000, [both[0]!]);
  invoke(CHANNELS.financeSetCostPrice, { items: both, cost: 80_000, appliesFrom: '2000-01-01' });
  expect(items()[0]!.costs).toEqual([80_000]);
  invoke(CHANNELS.financeSetCostPrice, { items: [both[0]], cost: 85_000, appliesFrom: '2026-12-20' });
  const newest = items()[0]!.prices[0]!;
  invoke(CHANNELS.financeCorrectCostPrice, newest.id, 86_000);
  invoke(CHANNELS.financeRemoveCostPrice, newest.id);
  expect(items()[0]!.costs).toEqual([80_000]);
  const item = 'Chảo vân đá (24cm)';
  expect(log()).toEqual([
    ['cost_price.removed', { costPrice: { item, was: 86_000, from: '2026-12-20' } }],
    ['cost_price.corrected', { costPrice: { item, was: 85_000, is: 86_000, from: '2026-12-20' } }],
    ['cost_price.changed', { costPrice: { item, was: 80_000, is: 85_000, from: '2026-12-20' } }],
    ['cost_price.added', { costPrice: { item: 'Chảo vân đá (28cm)', was: null, is: 80_000, from: '2000-01-01' } }],
    ['cost_price.added', { costPrice: { item, was: null, is: 80_000, from: '2000-01-01' } }],
  ]);
});

test('nonsense is refused and changes nothing', () => {
  for (const bad of [{ amount: -1 }, { amount: 1.5 }, { onDay: '2026-02-30' }, { kind: 'gift' }, { shopId: shop, platform: 'shopee' }]) expect(() => invoke(CHANNELS.financeAddCost, { ...ads, ...bad })).toThrow();
  expect(() => invoke(CHANNELS.financeSetCostPrice, { items: [], cost: 1, appliesFrom: '2026-12-10' })).toThrow();
  expect(() => invoke(CHANNELS.financeRemoveCost, 'nope')).toThrow('unknown cost');
  expect(() => invoke(CHANNELS.financeCorrectCostPrice, 'nope', 1)).toThrow('unknown cost price');
  // A shop that doesn't exist: the cost isn't stored, and Nhật ký doesn't say it was.
  expect(() => invoke(CHANNELS.financeAddCost, { ...ads, shopId: 'nope' })).toThrow();
  expect(log()).toEqual([]);
});
