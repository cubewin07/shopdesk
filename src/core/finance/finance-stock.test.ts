import { beforeEach, describe, expect, test } from 'vitest';
import type { OrderItem } from '../../connectors/types';
import { GoodsStore } from '../stock/goods-store';
import { LinksStore } from '../stock/links-store';
import { costItems } from './cost-items';
import { financeFixture } from './test-helpers';
import { ALWAYS } from './types';

/** What the shop calls it, unlike anything in the warehouse. */
const LISTING = 'Chảo sâu lòng dùng cho bếp từ';
let f: ReturnType<typeof financeFixture>;
let a: string;
let goods: GoodsStore;
let links: LinksStore;
let pan: string;
let lid: string;
let set: string;

const day = '2026-12-10';
/** As the stock file and purchases keep it: under the goods' own code. */
const goodsCost = (sku: string, name: string, cost: number, appliesFrom = ALWAYS) => f.prices.add([{ sku, name, cost, appliesFrom }], 'file');
const costOf = (over: Partial<OrderItem> = {}, on = day, shop = a) => f.finance.costBook().costOf(shop, { name: LISTING, variant: '26cm', quantity: 1, ...over } as OrderItem, on);

beforeEach(() => {
  f = financeFixture();
  a = f.shop('shopee', 'A');
  goods = new GoodsStore(f.db, f.now);
  links = new LinksStore(f.db, f.now);
  pan = goods.save({ sku: 'CH26', name: 'Chảo 3 lớp 26' });
  lid = goods.save({ sku: 'VK26', name: 'Vung kính 26' });
  set = goods.save({ sku: 'CH26+VK26', name: 'Combo chảo và vung 26' });
  goods.setParts(set, [{ goodsId: pan, quantity: 1 }, { goodsId: lid, quantity: 2 }]);
  goodsCost('CH26', 'Chảo 3 lớp 26', 150_000);
  goodsCost('VK26', 'Vung kính 26', 20_000);
});

describe('a listing linked to the stock costs what its goods cost', () => {
  const link = (goodsId: string | null) => links.set(a, { name: LISTING, variant: '26cm' }, goodsId, 'file');

  test('and nothing before it is linked, or in a shop where it isn’t', () => {
    expect(costOf()).toEqual({ cost: null, why: 'none' });
    link(pan);
    expect(costOf()).toEqual({ cost: 150_000, goods: 'Chảo 3 lớp 26' });
    expect(costOf({}, day, f.shop('shopee', 'B'))).toEqual({ cost: null, why: 'none' });
    expect(costOf({ variant: '28cm' })).toEqual({ cost: null, why: 'none' });
  });

  test('on the day of the order: a purchase changes only what is sold from then on', () => {
    link(pan);
    goodsCost('CH26', 'Chảo 3 lớp 26', 160_000, '2026-12-15');
    expect(costOf({}, '2026-12-14')).toMatchObject({ cost: 150_000 });
    expect(costOf({}, '2026-12-15')).toMatchObject({ cost: 160_000 });
  });

  test('a combo costs its parts, each as often as it is in it', () => {
    link(set);
    expect(costOf()).toEqual({ cost: 190_000, goods: 'Combo chảo và vung 26' });
  });

  test('a combo with a part of unknown cost is unknown, never cheaper', () => {
    const steamer = goods.save({ sku: 'X26', name: 'Xửng 26' });
    goods.setParts(set, [{ goodsId: pan, quantity: 1 }, { goodsId: steamer, quantity: 1 }]);
    link(set);
    expect(costOf()).toEqual({ cost: null, why: 'none' });
  });

  test('a price given for the combo itself is used, until a part gets a newer one', () => {
    link(set);
    goodsCost('CH26+VK26', 'Combo chảo và vung 26', 170_000, '2026-12-01');
    expect(costOf()).toMatchObject({ cost: 170_000 });
    goodsCost('CH26', 'Chảo 3 lớp 26', 160_000, '2026-12-05');
    expect(costOf()).toMatchObject({ cost: 200_000 });
  });

  test('the link stands over the listing’s own code, which may be another goods’', () => {
    link(pan);
    expect(costOf({ sku: 'VK26' })).toMatchObject({ cost: 150_000 });
    f.prices.remove(f.prices.all().find((p) => p.sku === 'CH26')!.id);
    expect(costOf({ sku: 'VK26' })).toEqual({ cost: null, why: 'none' });
  });

  test('a price typed for the listing is used, until its goods get a newer one', () => {
    link(pan);
    f.prices.add([{ name: LISTING, variant: '26cm', cost: 140_000, appliesFrom: ALWAYS }], 'manual');
    expect(costOf()).toEqual({ cost: 140_000 });
    goodsCost('CH26', 'Chảo 3 lớp 26', 160_000, '2026-12-05');
    expect(costOf()).toMatchObject({ cost: 160_000 });
  });

  test('goods without a cost: what is known of the listing still counts', () => {
    link(goods.save({ sku: 'MOI', name: 'Chảo mới' }));
    expect(costOf({ sku: 'SHOP-1' })).toEqual({ cost: null, why: 'none' });
    f.prices.add([{ sku: 'SHOP-1', name: 'Chảo trong file của sàn', cost: 130_000, appliesFrom: ALWAYS }], 'file');
    expect(costOf({ sku: 'SHOP-1' })).toEqual({ cost: 130_000 });
  });

  test('not kept in stock: as if there were no link', () => {
    link(null);
    expect(costOf({ sku: 'CH26' })).toEqual({ cost: 150_000 });
    expect(costOf({ sku: 'CH26+VK26' })).toEqual({ cost: null, why: 'none' });
  });
});

test('without a link, a combo’s own code is enough', () => {
  expect(costOf({ sku: 'ch26+vk26' })).toEqual({ cost: 190_000, goods: 'Combo chảo và vung 26' });
  goodsCost('CH26+VK26', 'Combo chảo và vung 26', 170_000, '2026-12-01');
  expect(costOf({ sku: 'CH26+VK26' })).toMatchObject({ cost: 170_000 });
  goodsCost('CH26', 'Chảo 3 lớp 26', 160_000, '2026-12-05');
  expect(costOf({ sku: 'CH26+VK26' })).toMatchObject({ cost: 200_000 });
});

test('goods that are called what the listing is called, but aren’t what it is linked to, don’t price it', () => {
  goods.save({ sku: 'OLD', name: LISTING });
  goodsCost('OLD', LISTING, 90_000);
  links.set(a, { name: LISTING }, pan, 'owner');
  expect(costOf({ variant: undefined })).toMatchObject({ cost: 150_000 });
});

test('nor while the goods it is linked to have no price: then its cost is unknown', () => {
  goods.save({ sku: 'OLD', name: LISTING });
  goodsCost('OLD', LISTING, 90_000);
  links.set(a, { name: LISTING }, goods.save({ sku: 'MOI', name: 'Chảo mới' }), 'owner');
  expect(costOf({ variant: undefined })).toEqual({ cost: null, why: 'none' });
  expect(costOf({ variant: undefined, sku: 'OLD' })).toEqual({ cost: null, why: 'none' });
});

test('profit is worked out as soon as the listing is linked', () => {
  f.settle(a, f.order(a, day, 400_000, [{ name: LISTING, variant: '26cm', quantity: 2, price: 200_000 }]), { commission: 40_000, net: 360_000 });
  const figures = () => f.finance.figures(f.scope([a], '2026-12-01', '2026-12-31'));
  expect(figures()).toMatchObject({ gross: null, ordersWithoutCost: 1 });
  links.set(a, { name: LISTING, variant: '26cm' }, pan, 'owner');
  expect(figures()).toMatchObject({ goods: 300_000, gross: 100_000, net: 60_000, ordersWithoutCost: 0 });
});

test('Giá vốn says which goods the price comes from', () => {
  f.order(a, day, 200_000, [{ name: LISTING, variant: '26cm' }]);
  const item = () => costItems(f.db, f.finance, 90, f.now().getTime()).items[0]!;
  expect(item()).toMatchObject({ costs: [], fromStock: null, heldOrders: 1 });
  links.set(a, { name: LISTING, variant: '26cm' }, pan, 'file');
  expect(item()).toMatchObject({ costs: [150_000], fromStock: 'Chảo 3 lớp 26', heldOrders: 0 });
  f.prices.add([{ name: LISTING, variant: '26cm', cost: 140_000, appliesFrom: ALWAYS }], 'manual');
  expect(item()).toMatchObject({ costs: [140_000], fromStock: null });
});
