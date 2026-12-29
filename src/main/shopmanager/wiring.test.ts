import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { describe, expect, test, vi } from 'vitest';
import { AuditLog } from '../../core/audit';
import { MemorySecretStore, secretKeys } from '../../core/secrets';
import { EventBus } from '../../core/events';
import { Settings } from '../../core/settings';
import { writeFileSync } from 'node:fs';
import { openDb } from '../../core/store/db';
import { ShopsRepo } from '../../core/store/shops-repo';
import { SourceUnavailableError } from '../../connectors/registry';
import { ShopManagerError, type AllowedTool, type ShopManagerClient } from '../../connectors/shopmanager/client';
import { ShopManagerConnector } from '../../connectors/shopmanager/shopmanager-connector';
import { wireShopManager } from './wiring';

const SELLERS = {
  success: true,
  data: {
    sellers: {
      items: [
        { id: 'sm-shopee', name: 'shopee FS', platform: 'shopee', sellerId: '115905104', connected: true },
        { id: 'sm-tiktok', name: 'Fivestar Tiktok', platform: 'tiktok', sellerId: '[redacted]', connected: true },
        { id: 'sm-lazada', name: 'Fivestar', platform: 'lazada', sellerId: '1000', connected: true },
        { id: 'sm-off', name: 'Off', platform: 'shopee', sellerId: '2', connected: false },
      ],
    },
  },
};

function setup(opts: { token?: boolean; db?: ReturnType<typeof openDb>; dryRun?: boolean; config?: Record<string, unknown> } = {}) {
  const db = opts.db ?? openDb(':memory:');
  const settings = new Settings(db, new EventBus());
  const userDataDir = mkdtempSync(path.join(tmpdir(), 'sm-ud-'));
  if (opts.dryRun === false) writeFileSync(path.join(userDataDir, 'shopmanager.local.json'), JSON.stringify({ dryRun: false }));
  if (opts.config) writeFileSync(path.join(userDataDir, 'shopmanager.local.json'), JSON.stringify(opts.config));
  const repo = new ShopsRepo(db);
  const audit = new AuditLog(db);
  const secrets = new MemorySecretStore();
  if (opts.token !== false) secrets.set(secretKeys.shopManagerToken, 'tok');
  const adopted: string[] = [];
  const alerts: string[] = [];
  const client = {
    call: vi.fn(async (tool: AllowedTool, _a: unknown, schema: { parse: (x: unknown) => unknown }) => schema.parse(tool === 'sm_system_context' ? SELLERS : { items: [], total: 0 })),
    health: vi.fn(async () => true),
  };
  const homeDir = mkdtempSync(path.join(tmpdir(), 'sm-home-'));
  const made: { url: string; token: string; reloadToken?: () => string | null }[] = [];
  const w = wireShopManager({
    userDataDir,
    settings,
    homeDir,
    secrets,
    repo,
    audit,
    adopt: async (shop) => void adopted.push(shop.displayName),
    alert: (t) => void alerts.push(t),
    log: () => {},
    makeClient: (o) => {
      made.push(o);
      return client as unknown as Pick<ShopManagerClient, 'call' | 'health'>;
    },
    setTimer: (fn) => {
      queueMicrotask(fn);
      return () => {};
    },
  });
  return { w, repo, audit, adopted, alerts, client, db, settings, secrets, homeDir, made };
}

describe('wireShopManager', () => {
  test('start creates draft_only shops for connected shopee and tiktok sellers only, skipping lazada', async () => {
    const h = setup();
    await h.w.start();
    expect(h.adopted).toEqual(['shopee FS', 'Fivestar Tiktok']);
    expect(h.repo.byShopManagerId('sm-shopee')).toMatchObject({ mode: 'draft_only', platform: 'shopee', platformShopId: '115905104' });
    expect(h.repo.byShopManagerId('sm-tiktok')).toMatchObject({ platform: 'tiktok', platformShopId: null });
    await h.w.start();
    expect(h.adopted).toHaveLength(2);
  });

  test('connectorFor gives ShopManager shops a ShopManager connector and nothing to other shops', async () => {
    const h = setup();
    await h.w.start();
    expect(h.w.connectorFor(h.repo.byShopManagerId('sm-shopee')!)).toBeInstanceOf(ShopManagerConnector);
    expect(h.w.connectorFor(h.repo.create({ platform: 'fake', displayName: 'x' }))).toBeNull();
  });

  test('without a token nothing is created, connectorFor is null and the owner is told', async () => {
    const h = setup({ token: false });
    await h.w.start();
    expect(h.adopted).toEqual([]);
    expect(h.alerts).toHaveLength(1);
    expect(h.audit.recent(5).map((e) => e.action)).toContain('shopmanager.no_token');
  });

  test('status reports dry run, the shops served and whether ShopManager answers', async () => {
    const h = setup();
    await h.w.start();
    expect(await h.w.status()).toEqual({ enabled: true, readOnly: false, hasToken: true, dryRun: true, connected: true, shops: 2, autoShops: 0 });
    const [first] = h.repo.list();
    h.repo.update(first!.id, { mode: 'auto' });
    expect((await h.w.status()).autoShops).toBe(1);
    h.client.health.mockResolvedValueOnce(false);
    expect((await h.w.status()).connected).toBe(false);
  });

  test('status without a token says so and never calls ShopManager', async () => {
    const h = setup({ token: false });
    await h.w.start();
    expect(await h.w.status()).toEqual({ enabled: true, readOnly: false, hasToken: false, dryRun: true, connected: false, shops: 0, autoShops: 0 });
    expect(h.client.health).not.toHaveBeenCalled();
  });

  test('leaving the shadow week puts ShopManager shops in auto back to draft_only, once, and tells the owner', async () => {
    const shadow = setup();
    await shadow.w.start();
    const [smShopee] = shadow.repo.list().filter((s) => s.shopManagerId === 'sm-shopee');
    shadow.repo.update(smShopee!.id, { mode: 'auto' });
    const native = shadow.repo.create({ platform: 'fake', displayName: 'Fake' });
    shadow.repo.update(native.id, { mode: 'auto' });

    const live = setup({ db: shadow.db, dryRun: false });
    await live.w.start();
    expect(live.repo.get(smShopee!.id)!.mode).toBe('draft_only');
    expect(live.repo.get(native.id)!.mode).toBe('auto');
    expect(live.alerts.join('\n')).toContain('Đã tắt chạy thử');
    expect(live.audit.recent(20).some((r) => r.action === 'shopmanager.shadow_ended')).toBe(true);

    // a later live start leaves the owner's choice alone
    live.repo.update(smShopee!.id, { mode: 'auto' });
    const again = setup({ db: shadow.db, dryRun: false });
    await again.w.start();
    expect(again.repo.get(smShopee!.id)!.mode).toBe('auto');
    expect(again.alerts).toEqual([]);
  });

  test('a live start that never had a shadow week changes nothing', async () => {
    const h = setup({ dryRun: false });
    await h.w.start();
    const [s] = h.repo.list();
    h.repo.update(s!.id, { mode: 'auto' });
    await setup({ db: h.db, dryRun: false }).w.start();
    expect(h.repo.get(s!.id)!.mode).toBe('auto');
  });

  test('AutoShopee changed its key: the new one is read again, kept, and never written to the log', () => {
    const h = setup();
    writeFileSync(path.join(h.homeDir, '.claude.json'), JSON.stringify({ mcpServers: { shopmanager: { headers: { Authorization: 'Bearer new-key' } } } }));
    expect(h.made[0]!.reloadToken!()).toBe('new-key');
    expect(h.secrets.get(secretKeys.shopManagerToken)).toBe('new-key');
    expect(h.audit.recent(5).map((e) => e.action)).toContain('shopmanager.token_refreshed');
    expect(JSON.stringify(h.audit.recent(5))).not.toContain('new-key');
  });

  describe('read only: the engine is off, ShopManager only fills in what ShopDesk cannot read', () => {
    const readOnly = (config: Record<string, unknown> = {}) => {
      const h = setup({ config: { enabled: false, read: true, ...config } });
      const shopee = h.repo.upsertShopManagerShop({ smShopId: 'sm-shopee', platform: 'shopee', name: 'A', sellerId: '1' }).shop;
      const tiktok = h.repo.upsertShopManagerShop({ smShopId: 'sm-tiktok', platform: 'tiktok', name: 'B', sellerId: null }).shop;
      return { ...h, shopee, tiktok };
    };

    test('start adds no shops and changes none', async () => {
      const h = readOnly();
      h.repo.update(h.shopee.id, { mode: 'auto' });
      await h.w.start();
      expect(h.adopted).toEqual([]);
      expect(h.alerts).toEqual([]);
      expect(h.repo.get(h.shopee.id)!.mode).toBe('auto');
    });

    test('TikTok is read through ShopManager; Shopee keeps its own connector and only gets orders', async () => {
      const h = readOnly();
      expect(h.w.connectorFor(h.tiktok)).toBeInstanceOf(ShopManagerConnector);
      expect(h.w.connectorFor(h.shopee)).toBeNull();
      expect(h.w.readsFor(h.tiktok)).toBeNull();
      expect(await h.w.readsFor(h.shopee)!.listOrders({})).toEqual([]);
      expect(h.client.call.mock.calls.at(-1)![0]).toBe('sm_shopee_order_search');
    });

    test('it can never send, whatever the file says about dry run', async () => {
      const h = readOnly({ dryRun: false });
      expect(await h.w.connectorFor(h.tiktok)!.sendText('c1', 'Dạ')).toEqual({ ok: false, error: 'dry_run' });
      expect(h.client.call.mock.calls.some(([tool]) => tool.endsWith('_reply'))).toBe(false);
      expect(await h.w.status()).toMatchObject({ enabled: false, readOnly: true, dryRun: true, connected: true });
    });

    test('ShopManager being closed is "not available now", an unreadable answer stays an error', async () => {
      const h = readOnly();
      h.client.call.mockRejectedValueOnce(new ShopManagerError('unreachable', 'down'));
      await expect(h.w.readsFor(h.shopee)!.listOrders({})).rejects.toBeInstanceOf(SourceUnavailableError);
      h.client.call.mockRejectedValueOnce(new ShopManagerError('bad_response', 'shape'));
      await expect(h.w.readsFor(h.shopee)!.listOrders({})).rejects.toBeInstanceOf(ShopManagerError);
    });

    test('off means off: without "read" nothing is called', () => {
      const h = setup({ config: { enabled: false } });
      const { shop } = h.repo.upsertShopManagerShop({ smShopId: 'sm-tiktok', platform: 'tiktok', name: 'B', sellerId: null });
      expect(h.w.connectorFor(shop)).toBeNull();
      expect(h.w.readsFor(shop)).toBeNull();
      expect(h.made).toEqual([]);
    });
  });

  test('a detection nobody can find is audited and alerted', async () => {
    const h = setup();
    await h.w.start();
    for (const s of h.repo.list()) h.w.connectorFor(s);
    h.w.route({ platform: 'shopee', channelPageId: 'no-such-shop', channelConversationId: 'c', messageId: 'm', at: '2026-12-13T04:00:00.000Z' });
    await new Promise((r) => setTimeout(r, 0));
    expect(h.audit.recent(5).map((e) => e.action)).toContain('shopmanager.unmatched');
    expect(h.alerts.at(-1)).toMatch(/Shopee/);
  });
});
