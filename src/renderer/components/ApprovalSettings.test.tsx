// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, expect, test, vi } from 'vitest';
import type { ShopDeskApi } from '../../shared/ipc';
import { ApprovalSettings } from './ApprovalSettings';
import { ToastProvider } from './ui/Toast';

afterEach(cleanup);

test('shows the current delay and saves a new one', async () => {
  const setHoldingDelay = vi.fn(async () => {});
  window.shopdesk = { replies: { holdingDelay: vi.fn(async () => '15' as const), setHoldingDelay } } as unknown as ShopDeskApi;
  render(
    <ToastProvider>
      <ApprovalSettings />
    </ToastProvider>,
  );
  const select = (await screen.findByTestId('holding-delay')) as HTMLSelectElement;
  await waitFor(() => expect(select.value).toBe('15'));
  expect([...select.options].map((o) => o.textContent)).toEqual(['5 phút', '10 phút', '15 phút', '30 phút', 'Không gửi']);
  expect(screen.getByText('Gửi tin giữ khách nếu chưa duyệt sau')).toBeTruthy();
  fireEvent.change(select, { target: { value: 'off' } });
  await waitFor(() => expect(setHoldingDelay).toHaveBeenCalledWith('off'));
  expect(select.value).toBe('off');
  expect(screen.getByRole('status').textContent).toContain('Không gửi');
});
