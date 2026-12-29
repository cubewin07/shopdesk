import { beforeEach, expect, test } from 'vitest';
import { openDb, type Database } from '../store/db';
import { ShopsRepo } from '../store/shops-repo';
import { ShopSyncStore } from './shop-sync-store';

let db: Database;
let sync: ShopSyncStore;
let shop: string;
const at = (day: number, time = '00:00') => `2026-12-${String(day).padStart(2, '0')}T${time}:00.000Z`;
const held = () => db.prepare('SELECT complete_from, synced_at, via FROM order_sync WHERE shop_id = ?').raw().get(shop);
const aside = () => db.prepare('SELECT from_at, to_at FROM order_spans WHERE shop_id = ?').raw().all(shop);

beforeEach(() => {
  db = openDb(':memory:');
  shop = new ShopsRepo(db).create({ platform: 'tiktok', displayName: 'A' }).id;
  sync = new ShopSyncStore(db);
});

test('a shop only files are read for holds what its files hold', () => {
  sync.recordFile(shop, at(10), at(20));
  expect(held()).toEqual([at(10), at(20), 'file']);
  sync.recordFile(shop, at(20), at(25));
  sync.recordFile(shop, at(5), at(12));
  expect(held()).toEqual([at(5), at(25), 'file']);
});

test('a file extends a connector backwards, and the shop is still kept up to date by it', () => {
  sync.recordOrders(shop, at(20), at(28));
  sync.recordFile(shop, at(1), at(20));
  expect(held()).toEqual([at(1), at(28), 'sync']);
  sync.recordFile(shop, at(1), at(28, '00:20'));
  expect(held()).toEqual([at(1), at(28), 'sync']);
});

test('across a gap an older file claims nothing, until another file fills the gap', () => {
  sync.recordOrders(shop, at(20), at(28));
  sync.recordFile(shop, at(1), at(10));
  expect(held()).toEqual([at(20), at(28), 'sync']);
  sync.recordFile(shop, at(10), at(20));
  expect(held()).toEqual([at(1), at(28), 'sync']);
  expect(aside()).toEqual([]);
});

test('several stretches waiting join one after another', () => {
  sync.recordOrders(shop, at(25), at(28));
  sync.recordFile(shop, at(1), at(5));
  sync.recordFile(shop, at(8), at(12));
  sync.recordFile(shop, at(5), at(8));
  expect(held()).toEqual([at(25), at(28), 'sync']);
  sync.recordFile(shop, at(12), at(25));
  expect(held()).toEqual([at(1), at(28), 'sync']);
});

test('a file from after a connector stopped counts from its own first day; filling the gap brings the rest back', () => {
  sync.recordOrders(shop, at(1), at(10));
  sync.recordFile(shop, at(15), at(20));
  expect(held()).toEqual([at(15), at(20), 'file']);
  sync.recordFile(shop, at(10), at(15));
  expect(held()).toEqual([at(1), at(20), 'file']);
});

test('a connector that starts where a file ends joins it, and keeps the shop up to date from then on', () => {
  sync.recordFile(shop, at(1), at(20));
  sync.recordOrders(shop, at(18), at(28));
  expect(held()).toEqual([at(1), at(28), 'sync']);
});
