import { describe, expect, test } from 'vitest';
import { hasDataConnector, NewShopInputSchema, partitionFor, PLATFORMS } from './domain';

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
  test('only the fake platform has a data connector until Phase 7', () => {
    expect(PLATFORMS.filter(hasDataConnector)).toEqual(['fake']);
  });
});
