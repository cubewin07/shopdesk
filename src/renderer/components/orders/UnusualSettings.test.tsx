// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, expect, test, vi } from 'vitest';
import { DEFAULT_LIMITS } from '../../../core/orders/unusual';
import type { ShopDeskApi } from '../../../shared/ipc';
import { ToastProvider } from '../ui/Toast';
import { UnusualSettings } from './UnusualSettings';

afterEach(cleanup);

const mount = (setUnusualLimits: () => Promise<void>) => {
  window.shopdesk = { orders: { unusualLimits: vi.fn(async () => DEFAULT_LIMITS), setUnusualLimits } } as unknown as ShopDeskApi;
  render(
    <ToastProvider>
      <UnusualSettings />
    </ToastProvider>,
  );
};
const ship = () => screen.getByRole('combobox', { name: 'Đơn chưa gửi sau' }) as HTMLSelectElement;

test('each rule has its limit and can be turned off', async () => {
  const save = vi.fn(async () => {});
  mount(save);
  await waitFor(() => expect(ship().value).toBe('3'));
  expect(screen.getAllByRole('combobox')).toHaveLength(6);
  fireEvent.change(ship(), { target: { value: 'off' } });
  expect(save).toHaveBeenLastCalledWith({ ...DEFAULT_LIMITS, shipDays: null });
  expect((await screen.findByRole('status')).textContent).toContain('Đơn chưa gửi sau: Không báo');
});

test('a limit that was not saved goes back', async () => {
  mount(vi.fn(async () => Promise.reject(new Error('no'))));
  await waitFor(() => expect(ship().value).toBe('3'));
  fireEvent.change(ship(), { target: { value: '7' } });
  expect(await screen.findByText('Chưa lưu được. Bạn thử lại nhé.')).toBeTruthy();
  expect(ship().value).toBe('3');
});
