import { beforeEach, expect, test } from 'vitest';
import { AuditLog } from '../core/audit';
import { EventBus } from '../core/events';
import { OrdersStore } from '../core/orders/orders-store';
import { ProductsStore } from '../core/orders/products-store';
import { openDb } from '../core/store/db';
import { CashBook } from '../core/cash/cash-book';
import { Parties } from '../core/trade/parties';
import { ShopsRepo } from '../core/store/shops-repo';
import { StoreSales } from '../core/store-sales/store-sales';
import type { Sale, StoreGoods } from '../core/store-sales/types';
import { CHANNELS } from '../shared/ipc';
import { registerStoreSalesIpc } from './store-sales-ipc';

let invoke: <T = void>(channel: string, ...args: unknown[]) => T;
const sale = { items: [{ name: 'Chảo vân đá', quantity: 1, price: 150_000 }], discount: 0, payment: 'cash', soldAt: '2026-12-22T08:00:00.000Z' };

beforeEach(() => {
  const db = openDb(':memory:');
  const handlers = new Map<string, (e: unknown, ...args: unknown[]) => unknown>();
  const cash = new CashBook(db);
  const store = new StoreSales({ db, repo: new ShopsRepo(db), orders: new OrdersStore(db), products: new ProductsStore(db), audit: new AuditLog(db), bus: new EventBus(), cash, parties: new Parties(db, cash), now: () => new Date('2026-12-22T08:00:00.000Z') });
  registerStoreSalesIpc({ handle: (c, fn) => void handlers.set(c, fn), on: () => {} }, store);
  invoke = <T,>(channel: string, ...args: unknown[]) => handlers.get(channel)!({}, ...args) as T;
});

test('a sale and its stock go through the app’s window', () => {
  invoke(CHANNELS.storeCount, { name: 'Chảo vân đá', stock: 5 });
  const { id } = invoke<Sale>(CHANNELS.storeRecord, sale);
  invoke(CHANNELS.storeChange, id, { ...sale, payment: 'card' });
  expect(invoke<Sale>(CHANNELS.storeSale, id)).toMatchObject({ payment: 'card', total: 150_000 });
  expect(invoke<StoreGoods[]>(CHANNELS.storeStock)).toMatchObject([{ name: 'Chảo vân đá', stock: 4 }]);
  invoke(CHANNELS.storeCancel, id);
  expect(invoke<StoreGoods[]>(CHANNELS.storeGoods, 'chao')).toMatchObject([{ stock: 5 }]);
});

test('anything else is refused', () => {
  for (const bad of [{ ...sale, payment: 'bitcoin' }, { ...sale, discount: -1 }, { ...sale, items: [{ ...sale.items[0], price: 1.5 }] }, null]) expect(() => invoke(CHANNELS.storeRecord, bad)).toThrow();
  for (const id of ['1', "CH0001' OR 1", 7]) expect(() => invoke(CHANNELS.storeCancel, id)).toThrow();
  expect(() => invoke(CHANNELS.storeCount, { name: 'x', stock: -1 })).toThrow();
});
