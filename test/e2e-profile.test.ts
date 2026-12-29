import { mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { expect, test } from 'vitest';
import type { ShopManagerClient } from '../src/connectors/shopmanager/client';
import { AuditLog } from '../src/core/audit';
import { EventBus } from '../src/core/events';
import { MemorySecretStore } from '../src/core/secrets';
import { Settings } from '../src/core/settings';
import { openDb } from '../src/core/store/db';
import { ShopsRepo } from '../src/core/store/shops-repo';
import { loadShopManagerConfig } from '../src/main/shopmanager/local-config';
import { wireShopManager } from '../src/main/shopmanager/wiring';
import { prepareProfile, shopManagerTraces } from './e2e/profile';

const SELLERS = { success: true, data: { sellers: { items: [{ id: 'sm-1', name: 'Shop của bố', platform: 'shopee', sellerId: '1', connected: true }] } } };

/** Starts ShopDesk's ShopManager engine on a profile, on a Mac whose ~/.claude.json has a token. The client is a stand-in. */
async function startEngine(userDataDir: string) {
  const homeDir = mkdtempSync(path.join(tmpdir(), 'sm-home-'));
  writeFileSync(path.join(homeDir, '.claude.json'), JSON.stringify({ mcpServers: { shopmanager: { headers: { Authorization: 'Bearer tok' } } } }));
  const db = openDb(path.join(userDataDir, 'shopdesk.sqlite'));
  let clients = 0;
  await wireShopManager({
    userDataDir,
    homeDir,
    secrets: new MemorySecretStore(),
    settings: new Settings(db, new EventBus()),
    repo: new ShopsRepo(db),
    audit: new AuditLog(db),
    adopt: async () => {},
    alert: () => {},
    log: () => {},
    makeClient: () => {
      clients++;
      return { call: async (_t: unknown, _a: unknown, schema: { parse: (x: unknown) => unknown }) => schema.parse(SELLERS), health: async () => true } as unknown as Pick<ShopManagerClient, 'call' | 'health'>;
    },
  }).start();
  db.close();
  return clients;
}

test('on a test profile the engine makes no ShopManager client and leaves no trace', async () => {
  const profile = prepareProfile();
  expect(await startEngine(profile)).toBe(0);
  expect(shopManagerTraces(profile)).toEqual([]);
});

test('a profile that reached ShopManager is reported, by its token import and its shop', async () => {
  const unprotected = mkdtempSync(path.join(tmpdir(), 'shopdesk-e2e-'));
  expect(await startEngine(unprotected)).toBe(1);
  expect(shopManagerTraces(unprotected)).toEqual(['audit: shopmanager.token_imported', 'shop: Shop của bố']);
});

test('a given folder is created, protected and returned; preparing it again is fine', () => {
  const dir = path.join(mkdtempSync(path.join(tmpdir(), 'shopdesk-e2e-')), 'data');
  for (let i = 0; i < 2; i++) {
    expect(prepareProfile(dir)).toBe(dir);
    expect(loadShopManagerConfig(dir)).toMatchObject({ config: { enabled: false }, error: null });
  }
});
