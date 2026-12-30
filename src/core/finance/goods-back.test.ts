import { beforeEach, describe, expect, test } from 'vitest';
import type { PlatformReturn } from '../../connectors/types';
import { EventBus } from '../events';
import { Settings } from '../settings';
import { GoodsStore } from '../stock/goods-store';
import { LinksStore } from '../stock/links-store';
import { Returns } from '../stock/returns';
import { Stock } from '../stock/stock';
import { Receipts } from '../tracking/receipts';
import { ReturnsStore } from '../tracking/returns-store';
import { costItems } from './cost-items';
import { financeFixture } from './test-helpers';

const PAN = 'Chảo vân đá';
const POT = 'Nồi inox';
let f: ReturnType<typeof financeFixture>;
let a: string;
let stock: Stock;
let returns: Returns;
let receipts: Receipts;
const figures = () => f.finance.figures(f.scope([a], '2026-12-01', '2026-12-31'));
const listed = (id: string, items: PlatformReturn['items'], over: Partial<PlatformReturn> = {}) =>
  new ReturnsStore(f.db).record(a, [{ key: `return|${id}`, kind: 'return', platformOrderId: id, code: '', stage: 'refunded', stageRaw: '', hint: '', reason: '', solution: '', refund: 1, compensation: null, delivered: true, goodsMoving: false, goodsBackAt: null, replyBy: null, items, ...over }], { full: false, complete: true });
const piece = (name: string, quantity: number, returned = quantity) => ({ name, variant: '', quantity, returned });
/** Two pans and a pot, 500.000 ₫, which cost 95.000 ₫ each and 150.000 ₫: 340.000 ₫. */
const order = (refund: number) => {
  const id = f.order(a, '2026-12-10', 500_000, [{ quantity: 2, price: 100_000 }, { name: POT, price: 300_000 }]);
  f.settle(a, id, { gross: 500_000, ...(refund > 0 && { refund }), otherFee: 2_700, net: 500_000 - refund - 2_700 });
  return id;
};

beforeEach(() => {
  f = financeFixture();
  a = f.shop('shopee', 'A');
  f.prices.add([{ name: PAN, cost: 95_000, appliesFrom: '2026-01-01' }, { name: POT, cost: 150_000, appliesFrom: '2026-01-01' }], 'manual');
  stock = new Stock({ db: f.db, settings: new Settings(f.db, new EventBus()), goods: new GoodsStore(f.db, f.now), links: new LinksStore(f.db, f.now), now: f.now });
  returns = new Returns(f.db, stock, f.now);
  receipts = new Receipts(f.db, returns, f.now);
});

describe('goods of an order that still counts as sold', () => {
  test('cost nothing once they are back at the shop, fit to sell', () => {
    const id = order(500_000);
    listed(id, [piece(PAN, 2), piece(POT, 1)]);
    // Whatever the platform says, they are gone until somebody has them in hand.
    expect(figures()).toMatchObject({ goods: 340_000, net: -342_700 });
    receipts.mark(a, id, 'good');
    expect(figures()).toMatchObject({ goods: 0, refunds: 500_000, net: -2_700 });
  });

  test.each(['damaged', 'missing'] as const)('are lost when %s', (outcome) => {
    const id = order(500_000);
    listed(id, [piece(PAN, 2), piece(POT, 1)]);
    receipts.mark(a, id, outcome);
    expect(figures().goods).toBe(340_000);
  });

  test('only the pieces that came back stop costing', () => {
    const id = order(100_000);
    listed(id, [piece(PAN, 2, 1), piece(POT, 1, 0)]);
    receipts.mark(a, id, 'good');
    expect(figures()).toMatchObject({ goods: 245_000, refunds: 100_000 });
  });

  test('a return the buyer withdrew brings nothing back, one that was never delivered brings everything', () => {
    const id = order(500_000);
    listed(id, [piece(PAN, 2, 1), piece(POT, 1, 0)], { stage: 'withdrawn' });
    listed(id, [], { key: `failed_delivery|${id}`, kind: 'failed_delivery' });
    receipts.mark(a, id, 'good');
    expect(figures().goods).toBe(0);
  });

  test('still cost while no refund was read: its sale would count as all profit', () => {
    const id = order(0);
    listed(id, [piece(PAN, 2), piece(POT, 1)]);
    receipts.mark(a, id, 'good');
    expect(figures().goods).toBe(340_000);
  });

  test('of unknown cost no longer matter when all of them are back', () => {
    const id = f.order(a, '2026-12-10', 200_000, [{ name: 'Không giá', variant: '24cm' }]);
    f.settle(a, id, { gross: 200_000, refund: 200_000, otherFee: 2_700, net: -2_700 });
    // The size has left the listing, so the return doesn't name it; every piece of the order came back.
    listed(id, [piece('Không giá', 1)]);
    expect(figures().ordersWithoutCost).toBe(1);
    receipts.mark(a, id, 'good');
    expect(figures()).toMatchObject({ goods: 0, ordersWithoutCost: 0, net: -2_700 });
    // Giá vốn then doesn't ask for its price on account of this order.
    expect(costItems(f.db, f.finance, 90, f.now().getTime()).items.find((i) => i.name === 'Không giá')?.heldOrders).toBe(0);
  });

  test('the profit of single products stays as it was: refunds are not in it either', () => {
    const id = order(500_000);
    const products = () => f.finance.products(f.scope([a], '2026-12-01', '2026-12-31'), 10).top.map((p) => [p.name, p.profit]);
    const before = products();
    receipts.mark(a, id, 'good');
    expect(products()).toEqual(before);
  });
});

describe('received piece by piece in Kho', () => {
  let pan: string;
  let pot: string;
  const goods = () => new GoodsStore(f.db, f.now);
  beforeEach(() => {
    pan = goods().save({ sku: 'CHAO', name: PAN });
    pot = goods().save({ sku: 'NOI', name: POT });
  });
  const sold = (items: { name: string; sku: string; quantity: number; price: number }[]) => {
    const id = f.order(a, '2026-12-10', 500_000, items);
    f.settle(a, id, { gross: 500_000, refund: 500_000, otherFee: 2_700, net: -2_700 });
    return id;
  };

  test('damaged and missing pieces are a cost, the others are not', () => {
    const id = sold([{ name: PAN, sku: 'CHAO', quantity: 2, price: 100_000 }, { name: POT, sku: 'NOI', quantity: 1, price: 300_000 }]);
    returns.receive(a, id, [{ goodsId: pan, sellable: 1, damaged: 1, missing: 0 }, { goodsId: pot, sellable: 0, damaged: 0, missing: 1 }]);
    expect(figures().goods).toBe(95_000 + 150_000);
  });

  test('a combo is back when all its parts are', () => {
    const set = goods().save({ sku: 'BO', name: 'Bộ chảo nồi' });
    goods().setParts(set, [{ goodsId: pan, quantity: 1 }, { goodsId: pot, quantity: 1 }]);
    const id = sold([{ name: 'Bộ chảo nồi', sku: 'BO', quantity: 2, price: 250_000 }]);
    expect(figures().goods).toBe(490_000);
    returns.receive(a, id, [{ goodsId: pan, sellable: 2, damaged: 0, missing: 0 }, { goodsId: pot, sellable: 1, damaged: 1, missing: 0 }]);
    expect(figures().goods).toBe(245_000);
  });
});
