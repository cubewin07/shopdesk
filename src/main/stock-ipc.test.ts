import { mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { beforeEach, expect, test } from 'vitest';
import { AuditLog } from '../core/audit';
import { EventBus } from '../core/events';
import { Settings } from '../core/settings';
import { GoodsStore } from '../core/stock/goods-store';
import { LinksStore } from '../core/stock/links-store';
import { Stock } from '../core/stock/stock';
import type { StockPage } from '../core/stock/stock-page';
import { CashBook } from '../core/cash/cash-book';
import { Parties } from '../core/trade/parties';
import { Transfer } from '../core/stock/transfer';
import { openDb } from '../core/store/db';
import { ShopsRepo } from '../core/store/shops-repo';
import { registerStockIpc } from './stock-ipc';

let call: (method: string, ...args: unknown[]) => Promise<unknown>;
let chosen: string | null;
let shopId: string;
let audit: AuditLog;
const form = { sku: 'CHAO', name: 'Chảo', unit: 'Cái', parts: [], prices: {} };
const file = (body: unknown) => {
  const p = path.join(mkdtempSync(path.join(tmpdir(), 'stock-')), 'chuyen.json');
  writeFileSync(p, typeof body === 'string' ? body : JSON.stringify(body));
  return p;
};
const transferFile = { format: 'shopdesk-transfer', version: 1, from: 'Sapo', takenAt: '2020-01-01T00:00:00.000Z', goods: [{ sku: 'CHAO', name: 'Chảo', sellable: 4, onHand: 4 }] };

beforeEach(() => {
  const db = openDb(':memory:');
  const bus = new EventBus();
  audit = new AuditLog(db);
  shopId = new ShopsRepo(db).create({ platform: 'shopee', displayName: 'Bếp Thử' }).id;
  const goods = new GoodsStore(db);
  const links = new LinksStore(db);
  const stock = new Stock({ db, settings: new Settings(db, bus), goods, links });
  const handlers = new Map<string, (e: unknown, ...a: unknown[]) => unknown>();
  registerStockIpc({ handle: (c, fn) => void handlers.set(c, fn), on: () => {} } as Parameters<typeof registerStockIpc>[0], { db, goods, links, stock, audit, bus, transfer: new Transfer({ db, goods, links, stock, audit, bus, parties: new Parties(db, new CashBook(db)) }), choosePath: async () => chosen });
  call = async (m, ...a) => handlers.get(`stock:${m}`)!({}, ...a);
});
const page = () => call('page') as Promise<StockPage>;

test('a chosen file is previewed, then run once', async () => {
  chosen = file(transferFile);
  expect(await call('chooseTransfer')).toMatchObject({ file: 'chuyen.json', summary: { goods: 1, sellable: 4 } });
  expect((await page()).openedAt).toBeNull();
  await call('runTransfer');
  expect((await page()).rows).toMatchObject([{ sku: 'CHAO', sellable: 4 }]);
  await expect(call('runTransfer')).rejects.toThrow();
});

test('a file that is something else says so', async () => {
  chosen = file('{"a":1}');
  expect(await call('chooseTransfer')).toEqual({ file: 'chuyen.json', problem: 'unreadable' });
  chosen = file('không phải json');
  expect(await call('chooseTransfer')).toMatchObject({ problem: 'unreadable' });
  chosen = null;
  expect(await call('chooseTransfer')).toBeNull();
});

test('goods are added, renamed and counted, and Nhật ký says so', async () => {
  const id = (await call('save', form)) as string;
  await call('save', { ...form, id, sku: 'CHAO-24' });
  expect(await call('count', id, 5, 'đếm lại')).toBe(5);
  expect((await page()).rows).toMatchObject([{ id, sku: 'CHAO-24', onHand: 5 }]);
  expect(await call('history', id)).toMatchObject([{ kind: 'count', quantity: 5, note: 'đếm lại' }]);
  await call('save', { ...form, sku: 'NOI' });
  await expect(call('save', { ...form, id, sku: 'noi' })).rejects.toThrow('sku taken');
  await expect(call('save', { ...form, sku: 'NOI' })).rejects.toThrow('sku taken');
  await expect(call('count', id, -1, '')).rejects.toThrow();
  expect(audit.recent(10).map((a) => a.action)).toEqual(['goods.added', 'stock.counted', 'goods.changed', 'goods.added']);
});

test('a listing is linked and let go', async () => {
  const id = (await call('save', form)) as string;
  const listing = { shopId, name: 'Chảo xịn', variant: '' };
  await call('link', listing, id);
  expect(await call('links', id)).toEqual([listing]);
  await call('unlink', listing);
  expect(await call('links', id)).toEqual([]);
});

test('links found together are made and let go together, and leave the owner\'s own alone', async () => {
  const [a, b] = [(await call('save', form)) as string, (await call('save', { ...form, sku: 'KHAC', barcode: null })) as string];
  const own = { shopId, name: 'Chảo xịn', variant: '' };
  const other = { shopId, name: 'Chảo xịn', variant: '24cm' };
  await call('link', own, a);
  await call('linkMany', [{ ...own, goodsId: b }, { ...other, goodsId: b }]);
  expect([await call('links', a), await call('links', b)]).toEqual([[own], [other]]);
  await call('unlinkMany', [other]);
  expect(await call('links', b)).toEqual([]);
  expect(audit.recent(2).map((x) => x.action)).toEqual(['stock.unlinked_many', 'stock.linked_many']);
  await expect(call('linkMany', [{ ...other, goodsId: 'không có' }])).rejects.toThrow();
  expect(await call('links', b)).toEqual([]);
});
