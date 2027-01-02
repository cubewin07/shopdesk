// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, expect, test, vi } from 'vitest';
import { DEFAULT_SERVICE_SETTINGS, type ServiceSettings as Values } from '../../core/stats/service-settings';
import type { ShopDeskApi } from '../../shared/ipc';
import { ServiceSettings } from './ServiceSettings';
import { ToastProvider } from './ui/Toast';

afterEach(cleanup);

async function mount(setSettings = vi.fn(async (_v: Values) => {})) {
  window.shopdesk = { service: { settings: vi.fn(async () => DEFAULT_SERVICE_SETTINGS), setSettings } } as unknown as ShopDeskApi;
  render(
    <ToastProvider>
      <ServiceSettings />
    </ToastProvider>,
  );
  await waitFor(() => expect(value('service-waitMinutes').disabled).toBe(false));
  return setSettings;
}
const value = (id: string) => screen.getByTestId(id) as HTMLSelectElement;
const set = (id: string, v: string) => fireEvent.change(screen.getByTestId(id), { target: { value: v } });

test('shows the defaults and saves each change at once', async () => {
  const save = await mount();
  expect(['service-waitMinutes', 'service-quiet-from', 'service-quiet-to', 'service-lowRatings', 'service-lowShare', 'service-ratingDays'].map((id) => value(id).value)).toEqual(['15', '22:00', '07:00', '3', '20', '30']);
  set('service-waitMinutes', '60');
  expect(save).toHaveBeenLastCalledWith({ ...DEFAULT_SERVICE_SETTINGS, waitMinutes: 60 });
  set('service-lowRatings', '5');
  expect(save).toHaveBeenLastCalledWith({ ...DEFAULT_SERVICE_SETTINGS, waitMinutes: 60, lowRatings: 5 });
  expect((await screen.findAllByText('Đã lưu cài đặt thông báo')).length).toBeGreaterThan(0);
});

test('one bad review can never be enough to warn', async () => {
  await mount();
  expect([...value('service-lowRatings').options].map((o) => Number(o.value)).every((n) => n > 1)).toBe(true);
});

test('quiet hours can be turned off; a time that is no span is not saved', async () => {
  const save = await mount();
  set('service-quiet-from', '07:00');
  expect(save).not.toHaveBeenCalled();
  set('service-quiet-from', '21:30');
  expect(save).toHaveBeenLastCalledWith({ ...DEFAULT_SERVICE_SETTINGS, quiet: { from: '21:30', to: '07:00' } });
  fireEvent.click(screen.getByTestId('service-quiet'));
  expect(save).toHaveBeenLastCalledWith({ ...DEFAULT_SERVICE_SETTINGS, quiet: null });
  expect(screen.queryByTestId('service-quiet-from')).toBeNull();
});

test('a change that could not be saved goes back and says so', async () => {
  await mount(vi.fn(async () => Promise.reject(new Error('x'))));
  set('service-waitMinutes', '60');
  expect(await screen.findByText('Không lưu được, vui lòng thử lại')).toBeTruthy();
  await waitFor(() => expect(value('service-waitMinutes').value).toBe('15'));
});

test('each kind of alert can be turned off, and each summary moved or turned off', async () => {
  const save = await mount();
  const d = DEFAULT_SERVICE_SETTINGS;
  fireEvent.click(screen.getByRole('switch', { name: 'Tin không gửi được' }));
  expect(save).toHaveBeenLastCalledWith({ ...d, alerts: { ...d.alerts, failed: false } });
  set('service-morning-time', '07:45');
  expect(save).toHaveBeenLastCalledWith({ ...d, alerts: { ...d.alerts, failed: false }, morning: '07:45' });
  fireEvent.click(screen.getByTestId('service-evening'));
  expect(save).toHaveBeenLastCalledWith({ ...d, alerts: { ...d.alerts, failed: false }, morning: '07:45', evening: null });
  expect(screen.queryByTestId('service-evening-time')).toBeNull();
  // A time that is being typed is not saved.
  const calls = save.mock.calls.length;
  set('service-morning-time', '');
  expect(save).toHaveBeenCalledTimes(calls);
});
