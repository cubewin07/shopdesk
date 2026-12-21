import { expect, test } from 'vitest';
import { openDb } from '../../core/store/db';
import { ShopsRepo } from '../../core/store/shops-repo';
import { composeRolloutDigest } from './compose-digest';

function setup(withShop: boolean) {
  const db = openDb(':memory:');
  const repo = new ShopsRepo(db);
  if (withShop) repo.upsertShopManagerShop({ smShopId: 'sm-1', platform: 'shopee', name: 'Kimcook', sellerId: '1' });
  return { db, repo, claude: () => ({ runs: 0, usd: 0 }) };
}

test('dry run on: the shadow-week digest', () => {
  const s = setup(true);
  const d = composeRolloutDigest({ ...s, config: { enabled: true, dryRun: true } })('2026-12-21T00:00:00Z', '2026-12-22T00:00:00Z');
  expect(d?.action).toBe('shopmanager.shadow_digest');
  expect(d?.text).toContain('Chạy thử');
});

test('dry run off: the approve-all digest', () => {
  const s = setup(true);
  const d = composeRolloutDigest({ ...s, config: { enabled: true, dryRun: false } })('2026-12-21T00:00:00Z', '2026-12-22T00:00:00Z');
  expect(d?.action).toBe('shopmanager.approval_digest');
  expect(d?.text).toContain('Duyệt hết');
});

test('no ShopManager shops, or the engine off: nothing', () => {
  expect(composeRolloutDigest({ ...setup(false), config: { enabled: true, dryRun: true } })('a', 'b')).toBeNull();
  expect(composeRolloutDigest({ ...setup(true), config: { enabled: false, dryRun: true } })('a', 'b')).toBeNull();
});
