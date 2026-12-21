import { describe, expect, test } from 'vitest';
import { canSend, hasDataConnector, NewShopInputSchema, partitionFor, PLATFORMS, SHOP_STAGES, shopStage, stagePatch, type Shop } from './domain';

describe('partitionFor', () => {
  test('builds a persistent per-shop partition name', () => {
    expect(partitionFor('abc')).toBe('persist:shop-abc');
  });
});

describe('NewShopInputSchema', () => {
  const ok = { platform: 'fake', displayName: 'Shop thử' } as const;

  test('accepts a minimal fake shop', () => {
    expect(NewShopInputSchema.parse(ok)).toEqual(ok);
  });

  test('trims the display name', () => {
    expect(NewShopInputSchema.parse({ ...ok, displayName: '  Shop thử  ' }).displayName).toBe('Shop thử');
  });

  test.each([
    ['empty name', { ...ok, displayName: '' }],
    ['whitespace name', { ...ok, displayName: '   ' }],
    ['name over 40 chars', { ...ok, displayName: 'x'.repeat(41) }],
    ['unknown platform', { ...ok, platform: 'amazon' }],
    ['port 0', { ...ok, proxy: { scheme: 'http', host: '1.2.3.4', port: 0 } }],
    ['port 70000', { ...ok, proxy: { scheme: 'http', host: '1.2.3.4', port: 70000 } }],
  ])('rejects %s', (_label, input) => {
    expect(NewShopInputSchema.safeParse(input).success).toBe(false);
  });

  test('accepts a proxy with credentials', () => {
    const input = { ...ok, proxy: { scheme: 'socks5', host: 'p.example', port: 1080, username: 'u', password: 'pw' } };
    expect(NewShopInputSchema.safeParse(input).success).toBe(true);
  });
});

describe('hasDataConnector', () => {
  const shop = (over: Partial<Pick<Shop, 'platform' | 'source' | 'sapoPageId' | 'shopManagerId'>>) => ({
    platform: 'shopee' as const,
    source: 'native' as const,
    sapoPageId: null,
    shopManagerId: null,
    ...over,
  });

  test('a shop logged in only in its own view is web only, except Shopee, which ShopDesk reads itself (phase 9)', () => {
    expect(PLATFORMS.filter((platform) => hasDataConnector(shop({ platform })))).toEqual(['shopee', 'fake']);
  });

  test('every connected shop can send, including Shopee read and answered by ShopDesk itself (phase 10)', () => {
    expect(canSend(shop({ platform: 'shopee' }))).toBe(true);
    expect(canSend(shop({ platform: 'fake' }))).toBe(true);
    expect(canSend(shop({ platform: 'shopee', shopManagerId: 'sm1' }))).toBe(true);
    expect(canSend(shop({ platform: 'tiktok' }))).toBe(false);
  });

  test('a Shopee or TikTok shop read through AutoShopee ShopManager is connected; Lazada has no ShopManager connector', () => {
    expect(hasDataConnector(shop({ platform: 'shopee', shopManagerId: 'sm-1' }))).toBe(true);
    expect(hasDataConnector(shop({ platform: 'tiktok', shopManagerId: 'sm-2' }))).toBe(true);
    expect(hasDataConnector(shop({ platform: 'lazada', shopManagerId: 'sm-3' }))).toBe(false);
  });

  test('a Sapo shop is connected once it has its Sapo page id', () => {
    expect(hasDataConnector(shop({ source: 'sapo', sapoPageId: 'p1' }))).toBe(true);
    expect(hasDataConnector(shop({ source: 'sapo', sapoPageId: null }))).toBe(false);
  });
});

describe('rollout stages', () => {
  const s = (mode: Shop['mode'], dryRun: boolean) => ({ mode, dryRun });

  test('a shop in dry run is Chạy thử unless it is off; otherwise its mode decides', () => {
    expect(shopStage(s('auto', true))).toBe('shadow');
    expect(shopStage(s('draft_only', true))).toBe('shadow');
    expect(shopStage(s('off', true))).toBe('off');
    expect(shopStage(s('draft_only', false))).toBe('approve_all');
    expect(shopStage(s('auto', false))).toBe('auto');
    expect(shopStage(s('off', false))).toBe('off');
  });

  test('each stage maps to a patch that reads back as that stage', () => {
    for (const stage of SHOP_STAGES) {
      const patch = stagePatch(stage);
      expect(shopStage({ mode: patch.mode, dryRun: patch.dryRun ?? false })).toBe(stage);
    }
    // Chạy thử lets Claude act as in Tự động, so the digest shows what auto would do
    expect(stagePatch('shadow')).toEqual({ mode: 'auto', dryRun: true });
  });
});
