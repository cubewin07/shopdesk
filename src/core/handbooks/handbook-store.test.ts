import { beforeEach, describe, expect, test } from 'vitest';
import { openDb, type Database } from '../store/db';
import { HandbookScopeSchema, HandbookStore } from './handbook-store';

let db: Database;
let store: HandbookStore;

beforeEach(() => {
  db = openDb(':memory:');
  store = new HandbookStore(db, () => new Date('2026-12-05T10:00:00Z'));
});

const HOLD = (text: string) => `# Ghi chú\n\n## Tin nhắn giữ khách\n\n${text}\n\n## Khác\n\nabc`;

describe('HandbookStore', () => {
  test('a missing scope is an empty doc at version 0', () => {
    expect(store.get('shop:s1')).toEqual({ scope: 'shop:s1', content: '', version: 0, updatedAt: null });
  });

  test('each save bumps the version and keeps history', () => {
    expect(store.save('global', 'a')).toBe(1);
    expect(store.save('global', 'b')).toBe(2);
    expect(store.get('global')).toMatchObject({ content: 'b', version: 2, updatedAt: '2026-12-05T10:00:00.000Z' });
    expect((db.prepare("SELECT COUNT(*) AS n FROM handbook_versions WHERE scope = 'global'").get() as { n: number }).n).toBe(2);
  });

  test('merged orders global, platform, shop and skips empty sections', () => {
    store.save('global', 'Dạ … ạ');
    store.save('shop:s1', 'Áo thun 129k');
    store.save('shop:s1', 'Áo thun 129.000đ');
    const m = store.merged('s1', 'shopee');
    expect(m.text).toBe('# Chung\n\nDạ … ạ\n\n# Shop\n\nÁo thun 129.000đ');
    expect(m.version).toBe('g1.p0.s2');
  });

  test('holding message: shop overrides platform overrides global', () => {
    store.save('global', HOLD('Dạ chờ em chút ạ'));
    expect(store.holdingMessage('s1', 'shopee')).toBe('Dạ chờ em chút ạ');
    store.save('platform:shopee', HOLD('Dạ Shopee chờ ạ'));
    expect(store.holdingMessage('s1', 'shopee')).toBe('Dạ Shopee chờ ạ');
    store.save('shop:s1', HOLD('Dạ shop 1 chờ ạ'));
    expect(store.holdingMessage('s1', 'shopee')).toBe('Dạ shop 1 chờ ạ');
    expect(store.holdingMessage('s2', 'tiktok')).toBe('Dạ chờ em chút ạ');
  });

  test('no holding section means no holding message', () => {
    store.save('global', 'nothing');
    expect(store.holdingMessage('s1', 'shopee')).toBeNull();
  });

  test('ensureDefaults seeds global only once', () => {
    store.ensureDefaults('mặc định');
    store.save('global', 'đã sửa');
    store.ensureDefaults('mặc định');
    expect(store.get('global').content).toBe('đã sửa');
  });

  test('ensureDefaults seeds platform handbooks once', () => {
    store.ensureDefaults('chung', { shopee: 'luật Shopee', tiktok: 'luật TikTok' });
    store.save('platform:shopee', 'đã sửa');
    store.ensureDefaults('chung', { shopee: 'luật Shopee', tiktok: 'luật TikTok mới' });
    expect(store.get('platform:shopee').content).toBe('đã sửa');
    expect(store.get('platform:tiktok').content).toBe('luật TikTok');
    expect(store.get('platform:lazada').version).toBe(0);
  });

  test('an accepted proposal is appended and bumps the version; a rejected one changes nothing', () => {
    store.save('shop:s1', 'Áo thun');
    const a = store.propose('shop:s1', 'Ship 2-3 ngày', 'khách hay hỏi');
    const b = store.propose('shop:s1', 'Tặng quà', 'không chắc');
    expect(store.proposals().map((p) => p.id)).toEqual([a, b]);
    store.decide(a, true);
    store.decide(b, false);
    expect(store.get('shop:s1')).toMatchObject({ content: 'Áo thun\n\nShip 2-3 ngày', version: 2 });
    expect(store.proposals()).toEqual([]);
    expect(() => store.decide(a, true)).toThrow();
  });

  test('scope validation', () => {
    for (const ok of ['global', 'platform:shopee', 'platform:fake', 'shop:abc-1']) expect(HandbookScopeSchema.safeParse(ok).success).toBe(true);
    for (const bad of ['shop:', 'platform:amazon', 'evil', 'Global']) expect(HandbookScopeSchema.safeParse(bad).success).toBe(false);
    expect(() => store.save('shop:' as never, 'x')).toThrow();
  });
});
