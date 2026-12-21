import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { describe, expect, test, vi } from 'vitest';
import { AuditLog } from '../../core/audit';
import { MemorySecretStore, secretKeys } from '../../core/secrets';
import { openDb } from '../../core/store/db';
import { ShopsRepo } from '../../core/store/shops-repo';
import type { AllowedTool, ShopManagerClient } from '../../connectors/shopmanager/client';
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

function setup(opts: { token?: boolean } = {}) {
  const db = openDb(':memory:');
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
  const w = wireShopManager({
    userDataDir: mkdtempSync(path.join(tmpdir(), 'sm-ud-')),
    homeDir: mkdtempSync(path.join(tmpdir(), 'sm-home-')),
    secrets,
    repo,
    audit,
    adopt: async (shop) => void adopted.push(shop.displayName),
    alert: (t) => void alerts.push(t),
    log: () => {},
    makeClient: () => client as unknown as Pick<ShopManagerClient, 'call' | 'health'>,
    setTimer: (fn) => {
      queueMicrotask(fn);
      return () => {};
    },
  });
  return { w, repo, audit, adopted, alerts, client };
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
    expect(await h.w.status()).toEqual({ enabled: true, hasToken: true, dryRun: true, connected: true, shops: 2 });
    h.client.health.mockResolvedValueOnce(false);
    expect((await h.w.status()).connected).toBe(false);
  });

  test('status without a token says so and never calls ShopManager', async () => {
    const h = setup({ token: false });
    await h.w.start();
    expect(await h.w.status()).toEqual({ enabled: true, hasToken: false, dryRun: true, connected: false, shops: 0 });
    expect(h.client.health).not.toHaveBeenCalled();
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
