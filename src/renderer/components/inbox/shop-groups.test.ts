import { expect, test } from 'vitest';
import type { Shop } from '../../../core/domain';
import type { InboxItem } from '../../../core/inbox/inbox-store';
import { inScope } from '../shop-scope';
import { groupByShop, sumCounts } from './shop-groups';

const shop = (id: string, platform: Shop['platform']) => ({ id, platform, displayName: id }) as Shop;
const shops = [shop('t1', 'tiktok'), shop('s1', 'shopee'), shop('s2', 'shopee'), shop('l1', 'lazada')];
const item = (id: string, shopId: string) => ({ id, shopId }) as InboxItem;

test('platforms in the order of the rail, shops inside them, chats in the order they came', () => {
  const groups = groupByShop([item('1', 's2'), item('2', 't1'), item('3', 's1'), item('4', 's2')], shops);
  expect(groups.map((g) => [g.platform, g.shops.map((s) => [s.shop.id, s.items.map((i) => i.id)])])).toEqual([
    ['shopee', [['s1', ['3']], ['s2', ['1', '4']]]],
    ['tiktok', [['t1', ['2']]]],
    ['lazada', [['l1', []]]],
  ]);
});

test('a scope is everything, one platform or one shop', () => {
  const ids = (scope: Parameters<typeof inScope>[1]) => shops.filter((s) => inScope(s, scope)).map((s) => s.id);
  expect(ids('all')).toHaveLength(4);
  expect(ids('platform:shopee')).toEqual(['s1', 's2']);
  expect(ids('shop:l1')).toEqual(['l1']);
});

test('counts add up over the shops asked for; a shop without chats counts nothing', () => {
  const c = { s1: { all: 3, unread: 2, needs_reply: 1, waiting_owner: 0 }, t1: { all: 5, unread: 0, needs_reply: 4, waiting_owner: 1 } };
  expect(sumCounts(c, shops)).toEqual({ all: 8, unread: 2, needs_reply: 5, waiting_owner: 1 });
  expect(sumCounts(c, [shops[1]!, shops[2]!])).toEqual({ all: 3, unread: 2, needs_reply: 1, waiting_owner: 0 });
});
