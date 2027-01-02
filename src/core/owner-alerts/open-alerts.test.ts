import { expect, test } from 'vitest';
import { NO_ALERTS, openAlerts } from './open-alerts';
import type { Problem } from './types';

test('counts what Tổng quan doesn’t, with the first place to go', () => {
  const failed = (conversationId: string): Problem => ({ kind: 'failed', shopId: 's1', conversationId, buyer: 'Lan', cause: '' });
  const stock = (state: 'low' | 'sold_out'): Problem => ({ kind: 'stock', state, name: 'Nồi', listings: 1 });
  expect(
    openAlerts([
      { kind: 'shop', shopId: 's1', state: 'logged_out' },
      { kind: 'shop', shopId: 's2', state: 'orders' },
      { kind: 'shops', state: 'shopmanager_closed', shopIds: ['s2', 's3'] },
      { kind: 'shops', state: 'offline', shopIds: [] },
      failed('c1'),
      failed('c2'),
      stock('low'),
      stock('sold_out'),
      { kind: 'claude', state: 'invalid_key' },
    ]),
  ).toEqual({ login: 1, loginAt: 's1', unread: 2, unreadAt: 's2', failed: 2, failedAt: 'c1', claude: 'settings-autopilot', goodsLow: 1 });
  expect(openAlerts([{ kind: 'claude', state: 'off_duty' }]).claude).toBe('settings-mcp');
  expect(openAlerts([])).toEqual(NO_ALERTS);
});
