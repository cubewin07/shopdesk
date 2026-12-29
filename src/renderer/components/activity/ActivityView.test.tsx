// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, expect, test, vi } from 'vitest';
import type { Shop } from '../../../core/domain';
import type { AuditEntry, ShopDeskApi } from '../../../shared/ipc';
import { ActivityView } from './ActivityView';

afterEach(() => {
  cleanup();
  vi.useRealTimers();
});

const entries: AuditEntry[] = [
  { id: 3, ts: '2026-12-05T10:02:00Z', actor: 'claude', action: 'escalation.opened', shopId: 's1', conversationId: 'c1', details: { category: 'returns', reason: 'x'.repeat(200) } },
  { id: 2, ts: '2026-12-05T10:01:00Z', actor: 'operator', action: 'claude.paused', shopId: null, conversationId: null, details: null },
  { id: 1, ts: '2026-12-05T10:00:00Z', actor: 'system', action: 'something.new', shopId: null, conversationId: null, details: null },
];

test('renders actors and known actions in Vietnamese, raw otherwise, with short details', async () => {
  const recent = vi.fn(async () => entries);
  window.shopdesk = { audit: { recent }, onEvent: () => () => {} } as unknown as ShopDeskApi;
  render(<ActivityView shops={[{ id: 's1', displayName: 'Shop Hà' } as Shop]} />);
  const row = await screen.findByTestId('audit-3');
  expect(recent).toHaveBeenCalledWith(200);
  expect(row.textContent).toContain('Claude');
  expect(row.textContent).toContain('Chuyển chủ shop duyệt');
  expect(row.textContent).toContain('Shop Hà');
  expect(row.textContent!.length).toBeLessThan(200);
  expect(screen.getByTestId('audit-2').textContent).toContain('Người vận hành');
  expect(screen.getByTestId('audit-1').textContent).toContain('something.new');
  expect(screen.getByTestId('audit-1').textContent).toContain('Hệ thống');
});

test('groups by day and filters by kind', async () => {
  // Noon, so that 26 hours ago is yesterday whatever the hour these tests run.
  vi.useFakeTimers({ toFake: ['Date'], now: new Date(2026, 11, 5, 12) });
  const now = Date.now();
  const iso = (msAgo: number) => new Date(now - msAgo).toISOString();
  const recent = vi.fn(async (): Promise<AuditEntry[]> => [
    { id: 13, ts: iso(60_000), actor: 'claude', action: 'outbox.sent', shopId: 's1', conversationId: 'c1', details: null },
    { id: 12, ts: iso(120_000), actor: 'system', action: 'outbox.blocked', shopId: 's1', conversationId: 'c1', details: null },
    { id: 11, ts: iso(26 * 3_600_000), actor: 'operator', action: 'shop.add', shopId: 's1', conversationId: null, details: null },
  ]);
  window.shopdesk = { audit: { recent }, onEvent: () => () => {} } as unknown as ShopDeskApi;
  render(<ActivityView shops={[{ id: 's1', displayName: 'Shop Hà' } as Shop]} />);
  await screen.findByTestId('audit-13');
  expect(screen.getByText('Hôm nay')).toBeTruthy();
  expect(screen.getByText('Hôm qua')).toBeTruthy();

  fireEvent.click(screen.getByTestId('activity-filter-problem'));
  expect(screen.getByTestId('audit-12')).toBeTruthy();
  expect(screen.queryByTestId('audit-13')).toBeNull();
  expect(screen.queryByTestId('audit-11')).toBeNull();
});
