import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { beforeEach, describe, expect, test } from 'vitest';
import { partitionFor, shopProblem } from '../domain';
import { MIGRATION_COUNT, openDb, type Database } from './db';
import { DuplicateShopNameError, SHOP_COLORS, ShopsRepo } from './shops-repo';

let db: Database;
let repo: ShopsRepo;

beforeEach(() => {
  db = openDb(':memory:');
  repo = new ShopsRepo(db);
});

test('the store is met only by who asks for it', () => {
  const online = repo.create({ platform: 'shopee', displayName: 'Bếp Hà' });
  expect(repo.store()).toBeNull();
  const store = repo.openStore('Tại cửa hàng');
  expect(repo.openStore('Tên khác')).toEqual(store);
  expect(store).toMatchObject({ platform: 'store', displayName: 'Tại cửa hàng', mode: 'off', dryRun: false });
  expect(repo.list()).toEqual([online]);
  expect(repo.get(store.id)).toBeNull();
  expect([repo.platformOf(store.id), repo.platformOf(online.id), repo.platformOf('x')]).toEqual(['store', 'shopee', null]);
});

describe('ShopsRepo', () => {
  test('create returns a draft_only, active shop with its partition and a palette color', () => {
    const shop = repo.create({ platform: 'fake', displayName: 'Shop thử' });
    expect(shop.mode).toBe('draft_only');
    expect(shop.status).toBe('active');
    expect(shop.partition).toBe(partitionFor(shop.id));
    expect(SHOP_COLORS).toHaveLength(8);
    expect(SHOP_COLORS).toContain(shop.color);
    expect(shop.proxy).toBeNull();
    expect(repo.get(shop.id)).toEqual(shop);
  });

  test('real-platform shops start in dry run (Chạy thử); fake shops do not', () => {
    expect(repo.create({ platform: 'shopee', displayName: 'Kimcook' }).dryRun).toBe(true);
    expect(repo.create({ platform: 'tiktok', displayName: 'TT' }).dryRun).toBe(true);
    expect(repo.create({ platform: 'fake', displayName: 'F' }).dryRun).toBe(false);
  });

  test('ShopManager and Sapo shops keep their own engine dry run, not the per-shop one', () => {
    expect(repo.upsertShopManagerShop({ smShopId: 'sm', platform: 'shopee', name: 'SM', sellerId: '1' }).shop.dryRun).toBe(false);
    expect(repo.upsertSapoShop({ pageId: 'p1', platform: 'shopee', name: 'Sapo' }).shop.dryRun).toBe(false);
  });

  test('update sets and clears dry run', () => {
    const shop = repo.create({ platform: 'shopee', displayName: 'K' });
    expect(repo.update(shop.id, { dryRun: false }).dryRun).toBe(false);
    expect(repo.update(shop.id, { dryRun: true }).dryRun).toBe(true);
  });

  test('stores proxy without the password, only hasPassword', () => {
    const shop = repo.create({
      platform: 'shopee',
      displayName: 'A',
      proxy: { scheme: 'http', host: '1.2.3.4', port: 8080, username: 'u', password: 'secret' },
    });
    expect(shop.proxy).toEqual({ scheme: 'http', host: '1.2.3.4', port: 8080, username: 'u', hasPassword: true });
    const raw = db.prepare('SELECT * FROM shops').all();
    expect(JSON.stringify(raw)).not.toContain('secret');
  });

  test('list returns shops ordered by creation', () => {
    const a = repo.create({ platform: 'fake', displayName: 'A' });
    const b = repo.create({ platform: 'fake', displayName: 'B' });
    expect(repo.list().map((s) => s.id)).toEqual([a.id, b.id]);
  });

  test('duplicate name on the same platform throws DuplicateShopNameError', () => {
    repo.create({ platform: 'shopee', displayName: 'Shop 1' });
    expect(() => repo.create({ platform: 'shopee', displayName: 'Shop 1' })).toThrow(DuplicateShopNameError);
  });

  test('same name on a different platform is allowed', () => {
    repo.create({ platform: 'shopee', displayName: 'Shop 1' });
    expect(() => repo.create({ platform: 'tiktok', displayName: 'Shop 1' })).not.toThrow();
  });

  test('remove hides the shop but keeps its data, and frees the name', () => {
    const shop = repo.create({ platform: 'fake', displayName: 'A' });
    db.prepare("INSERT INTO conversations (id, shop_id, platform_conversation_id) VALUES ('c1', ?, 'p1')").run(shop.id);
    repo.remove(shop.id);
    expect(repo.get(shop.id)).toBeNull();
    expect(repo.list()).toEqual([]);
    expect(db.prepare('SELECT COUNT(*) AS n FROM conversations').get()).toEqual({ n: 1 });
    expect(() => repo.create({ platform: 'fake', displayName: 'A' })).not.toThrow();
  });

  test('purge deletes the shop and its conversations', () => {
    const shop = repo.create({ platform: 'fake', displayName: 'A' });
    db.prepare("INSERT INTO conversations (id, shop_id, platform_conversation_id) VALUES ('c1', ?, 'p1')").run(shop.id);
    repo.purge(shop.id);
    expect(db.prepare('SELECT COUNT(*) AS n FROM shops').get()).toEqual({ n: 0 });
    expect(db.prepare('SELECT COUNT(*) AS n FROM conversations').get()).toEqual({ n: 0 });
  });

  test('update changes mode and status', () => {
    const shop = repo.create({ platform: 'fake', displayName: 'A' });
    const updated = repo.update(shop.id, { mode: 'auto', status: 'needs_login' });
    expect(updated.mode).toBe('auto');
    expect(repo.get(shop.id)?.status).toBe('needs_login');
  });

  test('why a shop does not work is kept, and goes with the status it was about', () => {
    const shop = repo.create({ platform: 'fake', displayName: 'A' });
    repo.update(shop.id, { status: 'needs_login', problem: 'verification_required' });
    expect(shopProblem(new ShopsRepo(db).get(shop.id)!)).toBe('verification_required');
    repo.update(shop.id, { mode: 'auto' });
    expect(repo.get(shop.id)!.problem).toBe('verification_required');
    repo.update(shop.id, { status: 'degraded' });
    expect(repo.get(shop.id)!.problem).toBeNull();
  });

  test('a shop marked by an older version still has a sensible problem', () => {
    expect(shopProblem({ status: 'needs_login' })).toBe('logged_out');
    expect(shopProblem({ status: 'degraded' })).toBe('messages');
    expect(shopProblem({ status: 'active', problem: 'orders' })).toBeNull();
    expect(shopProblem({ status: 'paused' })).toBeNull();
  });
});

describe('last page', () => {
  test('is empty at first, then the one saved last', () => {
    const shop = repo.create({ platform: 'shopee', displayName: 'A' });
    expect(repo.lastPage(shop.id)).toBeNull();
    repo.setLastPage(shop.id, 'https://banhang.shopee.vn/a');
    repo.setLastPage(shop.id, 'https://banhang.shopee.vn/b');
    expect(repo.lastPage(shop.id)).toBe('https://banhang.shopee.vn/b');
  });

  test('of an unknown shop is empty', () => {
    expect(repo.lastPage('nope')).toBeNull();
  });
});

describe('openDb', () => {
  test('applies each migration once across reopenings', () => {
    const file = path.join(mkdtempSync(path.join(tmpdir(), 'sd-')), 'db.sqlite');
    openDb(file).close();
    const again = openDb(file);
    expect(again.prepare('SELECT COUNT(*) AS n FROM schema_migrations').get()).toEqual({ n: MIGRATION_COUNT });
    expect(MIGRATION_COUNT).toBeGreaterThanOrEqual(1);
  });

  test('creates every spec table', () => {
    const names = (db.prepare("SELECT name FROM sqlite_master WHERE type='table'").all() as { name: string }[]).map((r) => r.name);
    for (const t of ['shops', 'conversations', 'messages', 'orders', 'products', 'handbooks', 'escalations', 'outbox', 'audit_log', 'settings']) {
      expect(names).toContain(t);
    }
  });
});

describe('Sapo shops', () => {
  test('upsertSapoShop keys on pageId', () => {
    const repo = new ShopsRepo(openDb(':memory:'));
    const a = repo.upsertSapoShop({ pageId: 'p1', platform: 'shopee', name: 'FIVESTAR OFFICIAL' });
    const b = repo.upsertSapoShop({ pageId: 'p2', platform: 'tiktok', name: 'FIVESTAR OFFICIAL' });
    const c = repo.upsertSapoShop({ pageId: 'p3', platform: 'shopee', name: 'FIVESTAR OFFICIAL' });
    const again = repo.upsertSapoShop({ pageId: 'p1', platform: 'shopee', name: 'FIVESTAR OFFICIAL' });
    expect([a.created, b.created, c.created, again.created]).toEqual([true, true, true, false]);
    expect(again.shop.id).toBe(a.shop.id);
    expect(new Set([a.shop.id, b.shop.id, c.shop.id]).size).toBe(3);
    expect(c.shop.displayName).not.toBe(a.shop.displayName);
    expect(repo.bySapoPage('p2')?.id).toBe(b.shop.id);
  });

  test('new Sapo shop is draft_only and marked as Sapo', () => {
    const repo = new ShopsRepo(openDb(':memory:'));
    const { shop } = repo.upsertSapoShop({ pageId: 'p1', platform: 'tiktok', name: 'Bếp Xinh' });
    expect(shop).toMatchObject({ mode: 'draft_only', source: 'sapo', sapoPageId: 'p1', platform: 'tiktok' });
    expect(repo.create({ platform: 'fake', displayName: 'x' })).toMatchObject({ source: 'native', sapoPageId: null });
  });

  test('upsertShopManagerShop keys on smShopId', () => {
    const repo = new ShopsRepo(openDb(':memory:'));
    const a = repo.upsertShopManagerShop({ smShopId: 'sm-1', platform: 'shopee', name: 'shopee FS', sellerId: '115905104' });
    const again = repo.upsertShopManagerShop({ smShopId: 'sm-1', platform: 'shopee', name: 'renamed', sellerId: '115905104' });
    const b = repo.upsertShopManagerShop({ smShopId: 'sm-2', platform: 'tiktok', name: 'shopee FS', sellerId: null });
    expect([a.created, again.created, b.created]).toEqual([true, false, true]);
    expect(a.shop).toMatchObject({ mode: 'draft_only', source: 'native', shopManagerId: 'sm-1', platformShopId: '115905104', platform: 'shopee', displayName: 'shopee FS' });
    expect(again.shop.id).toBe(a.shop.id);
    expect(repo.byShopManagerId('sm-2')?.id).toBe(b.shop.id);
    expect(repo.create({ platform: 'fake', displayName: 'x' }).shopManagerId).toBeNull();
  });
});
