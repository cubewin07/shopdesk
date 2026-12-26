import { expect, test } from 'vitest';
import { stagePatch } from '../../core/domain';
import { openDb } from '../../core/store/db';
import { ShopsRepo } from '../../core/store/shops-repo';
import { composeRolloutDigest } from './compose-digest';

const SINCE = '2026-12-21T00:00:00Z';
const UNTIL = '2026-12-22T00:00:00Z';

function setup(shopManagerDryRun = true) {
  const db = openDb(':memory:');
  const repo = new ShopsRepo(db);
  const compose = composeRolloutDigest({ db, repo, shopManager: () => ({ enabled: true, dryRun: shopManagerDryRun }), claude: () => ({ runs: 0, usd: 0 }) });
  /** A connected real shop (ShopManager-served, as no native connector exists yet) in its own stage. */
  const shop = (name: string, smId: string) => repo.upsertShopManagerShop({ smShopId: smId, platform: 'shopee', name, sellerId: '1' }).shop;
  return { db, repo, compose, shop };
}

test('nothing to report without a connected real shop in Chạy thử or Duyệt hết', () => {
  const s = setup(false);
  expect(s.compose(SINCE, UNTIL)).toBeNull();
  s.repo.create({ platform: 'fake', displayName: 'Fake' }); // fake shops never count
  s.repo.create({ platform: 'tiktok', displayName: 'Web only' }); // web-only reads nothing
  expect(s.compose(SINCE, UNTIL)).toBeNull();
  const a = s.shop('A', 'sm-a');
  s.repo.update(a.id, stagePatch('auto'));
  expect(s.compose(SINCE, UNTIL)).toBeNull();
});

test('a shop in Chạy thử gets the shadow section; ShopManager shops count while ShopManager dry-runs', () => {
  const s = setup(true);
  s.shop('Kimcook', 'sm-1');
  const d = s.compose(SINCE, UNTIL)!;
  expect(d.action).toBe('rollout.digest');
  expect(d.text).toContain('Chạy thử');
  expect(d.text).not.toContain('Duyệt hết —');
});

test('shops in both stages get one message with both sections, naming the shops', () => {
  const s = setup(false);
  const a = s.shop('Kimcook', 'sm-1');
  const b = s.shop('Bếp Việt', 'sm-2');
  const c = s.shop('Nồi Ngon', 'sm-3');
  s.repo.update(a.id, stagePatch('shadow'));
  s.repo.update(b.id, stagePatch('approve_all'));
  s.repo.update(c.id, stagePatch('approve_all'));
  const d = s.compose(SINCE, UNTIL)!;
  expect(d.text).toContain('Chạy thử');
  expect(d.text).toContain('Duyệt hết');
  expect(d.text).toContain('Bếp Việt, Nồi Ngon');
  expect(d.details).toMatchObject({ shadow: { shops: [a.id] }, approveAll: { shops: [b.id, c.id] } });
});
