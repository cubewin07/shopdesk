import { beforeEach, expect, test, vi } from 'vitest';
import { AuditLog } from '../core/audit';
import { CashBook } from '../core/cash/cash-book';
import { EventBus } from '../core/events';
import { CostPricesStore } from '../core/finance/cost-prices-store';
import { OrdersStore } from '../core/orders/orders-store';
import { ProductsStore } from '../core/orders/products-store';
import { Settings } from '../core/settings';
import { Counts } from '../core/stock/counts';
import { GoodsStore } from '../core/stock/goods-store';
import { LinksStore } from '../core/stock/links-store';
import { Returns } from '../core/stock/returns';
import { Stock } from '../core/stock/stock';
import { StoreSales } from '../core/store-sales/store-sales';
import { openDb } from '../core/store/db';
import { ShopsRepo } from '../core/store/shops-repo';
import { Parties } from '../core/trade/parties';
import { Purchases } from '../core/trade/purchases';
import type { Party, Purchase } from '../core/trade/types';
import { registerTradeIpc } from './trade-ipc';

let call: (channel: string, ...args: unknown[]) => Promise<unknown>;
let audit: AuditLog;
let store: StoreSales;
let goodsId: string;
const openPdf = vi.fn(async (_name: string, _page: string) => {});

beforeEach(() => {
  const db = openDb(':memory:');
  const bus = new EventBus();
  audit = new AuditLog(db);
  const goods = new GoodsStore(db);
  const stock = new Stock({ db, settings: new Settings(db, bus), goods, links: new LinksStore(db) });
  const cash = new CashBook(db);
  const parties = new Parties(db, cash);
  goodsId = goods.save({ sku: 'CHAO', name: 'Chảo' });
  stock.open([]);
  const handlers = new Map<string, (e: unknown, ...a: unknown[]) => unknown>();
  registerTradeIpc({ handle: (c, fn) => void handlers.set(c, fn), on: () => {} } as Parameters<typeof registerTradeIpc>[0], {
    db, bus, audit, cash, parties, openPdf,
    purchases: new Purchases({ db, goods, stock, parties, prices: new CostPricesStore(db) }),
    counts: new Counts(db, stock),
    returns: new Returns(db, stock),
    store: store = new StoreSales({ db, bus, audit, cash, parties, repo: new ShopsRepo(db), orders: new OrdersStore(db), products: new ProductsStore(db) }),
  });
  call = async (c, ...a) => handlers.get(c)!({}, ...a);
});

test('a purchase from supplier to payment, with codes and no names in Nhật ký', async () => {
  const supplier = (await call('trade:saveParty', { kind: 'supplier', name: 'Xưởng Bí Mật' })) as string;
  const id = await call('trade:savePurchase', { supplierId: supplier, lines: [{ goodsId, quantity: 5, price: 10_000 }] });
  await call('trade:receive', id, { account: 'cash', amount: 20_000 });
  await call('trade:pay', supplier, { account: 'bank', amount: 10_000 }, '');
  expect(((await call('trade:parties', 'supplier')) as Party[])[0]!.debt).toBe(20_000);
  await call('trade:giveBack', id, [{ goodsId, quantity: 1 }]);
  await call('trade:cancelPurchase', id);
  expect(((await call('trade:purchases')) as Purchase[])[0]!.status).toBe('cancelled');
  const log = audit.recent(20);
  expect(log.map((a) => a.action)).toEqual(['purchase.cancelled', 'purchase.given_back', 'party.paid', 'purchase.received', 'party.added']);
  expect(JSON.stringify(log)).not.toContain('Bí Mật');
});

test('a delivery slip says who gets what and what is left to pay, with names escaped', async () => {
  const customer = (await call('trade:saveParty', { kind: 'customer', name: 'Đại lý <b>Hà</b>', phone: '0900' })) as string;
  const sale = store.record({ items: [{ name: 'Chảo', sku: 'CHAO', quantity: 2, price: 100_000 }], discount: 0, payment: 'cash', customerId: customer, vat: 16_000, paid: 50_000, soldAt: '2026-12-22T08:00:00.000Z' });
  await call('trade:slip', sale.id);
  const [name, page] = openPdf.mock.calls[0]!;
  expect(name).toBe('phieu-giao-CH0001.pdf');
  expect(page).toContain('Đại lý &lt;b&gt;Hà&lt;/b&gt;');
  expect(page).toContain('216.000');
  expect(page).toContain('166.000');
  await expect(call('trade:slip', 'CH0009')).rejects.toThrow('unknown sale');
});

test('counts, returns and cash answer; what makes no sense is refused', async () => {
  const count = await call('trade:startCount');
  await call('trade:putCount', count, goodsId, 3);
  expect(await call('trade:finishCount', count, '')).toBe(1);
  expect(await call('trade:returns')).toEqual({ waiting: [], received: [], figures: { away: 0, saidBack: 0, received: 0, lost: 0 } });
  expect(await call('trade:findReturn', 'x')).toBeNull();
  await call('cash:count', 'cash', 500_000, '');
  await call('cash:add', { account: 'cash', amount: -30_000, note: 'băng keo' });
  expect(await call('cash:page', '2020-01-01T00:00:00.000Z', '2099-01-01T00:00:00.000Z')).toMatchObject({ balances: { cash: 470_000 }, out: 30_000 });
  for (const bad of [['trade:parties', 'x'], ['trade:putCount', count, goodsId, -1], ['cash:add', { account: 'cash', amount: 0, note: 'x' }], ['cash:move', 'cash', 0, ''], ['trade:pay', 'x', { account: 'cash', amount: 1 }, '']] as [string, ...unknown[]][])
    await expect(call(...bad)).rejects.toThrow();
});
