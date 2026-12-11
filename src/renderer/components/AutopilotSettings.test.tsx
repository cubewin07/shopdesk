// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, expect, test, vi } from 'vitest';
import type { AppEvent } from '../../core/events';
import type { AutopilotStatus, ShopDeskApi } from '../../shared/ipc';
import { AutopilotSettings } from './AutopilotSettings';
import { ToastProvider } from './ui/Toast';

afterEach(cleanup);

const KEY = 'sk-ant-api03-abcdefghijklmnopqrstuvwxyz012345';
const base: AutopilotStatus = {
  keyState: 'none',
  enabled: false,
  model: 'claude-opus-5-5',
  shops: [{ id: 's1', name: 'Shop Hà', platform: 'shopee', mode: 'auto', holder: 'mcp' }],
  today: { runs: 12, sent: 9, escalated: 3, estimatedUsd: 0.4567 },
  lastError: null,
};

function mount(first: Partial<AutopilotStatus> = {}) {
  let current: AutopilotStatus = { ...base, ...first };
  let listener: (e: AppEvent) => void = () => {};
  const api = {
    status: vi.fn(async () => current),
    setKey: vi.fn(async () => {
      current = { ...current, keyState: 'ok' };
      return { ok: true as const };
    }),
    clearKey: vi.fn(async () => {}),
    setEnabled: vi.fn(async () => ({ ok: true })),
    setModel: vi.fn(async (m: string) => {
      current = { ...current, model: m as AutopilotStatus['model'] };
    }),
    setDuty: vi.fn(async () => {}),
  };
  window.shopdesk = {
    autopilot: api,
    onEvent: (fn: (e: AppEvent) => void) => {
      listener = fn;
      return () => {};
    },
  } as unknown as ShopDeskApi;
  render(
    <ToastProvider>
      <AutopilotSettings />
    </ToastProvider>,
  );
  return { api, set: (s: Partial<AutopilotStatus>) => (current = { ...current, ...s }), emit: (e: AppEvent) => act(() => listener(e)) };
}

test('key input is a password field and is cleared after save', async () => {
  const { api } = mount();
  const input = (await screen.findByTestId('ap-key')) as HTMLInputElement;
  expect(input.type).toBe('password');
  fireEvent.change(input, { target: { value: `${KEY} ` } });
  const save = screen.getByTestId('ap-save');
  await act(async () => fireEvent.click(save));
  expect(api.setKey).toHaveBeenCalledWith(KEY);
  expect(input.value).toBe('');
  expect((await screen.findByTestId('ap-status')).textContent).toContain('Khóa API hợp lệ');
});

test('a rejected key shows why and keeps nothing', async () => {
  const { api } = mount();
  api.setKey.mockResolvedValueOnce({ ok: false, error: 'invalid_key' } as never);
  fireEvent.change(await screen.findByTestId('ap-key'), { target: { value: KEY } });
  const save = screen.getByTestId('ap-save');
  await act(async () => fireEvent.click(save));
  expect(screen.getByTestId('ap-notice').textContent).toContain('không đúng');
});

test('shows key state messages', async () => {
  const { set, emit } = mount();
  const status = await screen.findByTestId('ap-status');
  expect(status.textContent).toContain('Chưa có khóa API');
  for (const [keyState, text] of [
    ['ok', 'Khóa API hợp lệ'],
    ['invalid', 'Khóa API bị từ chối'],
    ['unverified', 'chưa kiểm tra được'],
  ] as const) {
    set({ keyState });
    await emit({ type: 'autopilot.changed' });
    await act(async () => {});
    expect(screen.getByTestId('ap-status').textContent).toContain(text);
  }
});

test('enable is disabled without a key', async () => {
  const { api, set, emit } = mount();
  const toggle = (await screen.findByTestId('ap-enabled')) as HTMLInputElement;
  expect(toggle.disabled).toBe(true);
  set({ keyState: 'ok' });
  await emit({ type: 'autopilot.changed' });
  await act(async () => {});
  expect(toggle.disabled).toBe(false);
  await act(async () => fireEvent.click(toggle));
  expect(api.setEnabled).toHaveBeenCalledWith(true);
});

test('model note warns to compare on the eval set before choosing a cheaper model', async () => {
  const { api } = mount({ keyState: 'ok' });
  const select = (await screen.findByTestId('ap-model')) as HTMLSelectElement;
  expect([...select.options].map((o) => o.value)).toEqual(['claude-opus-5-5', 'claude-sonnet-5-5', 'claude-haiku-5-5']);
  expect(select.options[0]!.textContent).toContain('Khuyên dùng');
  expect(screen.queryByTestId('ap-model-note')).toBeNull();
  await act(async () => fireEvent.change(select, { target: { value: 'claude-haiku-5-5' } }));
  expect(api.setModel).toHaveBeenCalledWith('claude-haiku-5-5');
  expect((await screen.findByTestId('ap-model-note')).textContent).toContain('bộ kiểm thử');
});

test('duty toggle calls setDuty', async () => {
  const { api } = mount({ keyState: 'ok' });
  const duty = (await screen.findByTestId('ap-duty-s1')) as HTMLSelectElement;
  expect(duty.value).toBe('mcp');
  await act(async () => fireEvent.change(duty, { target: { value: 'autopilot' } }));
  expect(api.setDuty).toHaveBeenCalledWith('s1', 'autopilot');
});

test('today shows runs, sent, escalated and ≈ USD', async () => {
  mount({ keyState: 'ok' });
  const today = (await screen.findByTestId('ap-today')).textContent ?? '';
  expect(today).toContain('12');
  expect(today).toContain('9');
  expect(today).toContain('3');
  expect(today).toContain('≈ $0.46');
});

test('last error is shown', async () => {
  mount({ keyState: 'ok', lastError: 'daily_limit' });
  expect((await screen.findByTestId('ap-error')).textContent).toContain('giới hạn');
});

test('autopilot on/off is a switch, and turning it on confirms with a toast', async () => {
  const { api } = mount({ keyState: 'ok' });
  const toggle = await screen.findByRole('switch', { name: 'Bật Claude tự động' });
  expect(toggle.getAttribute('aria-checked')).toBe('false');
  await act(async () => fireEvent.click(toggle));
  expect(api.setEnabled).toHaveBeenCalledWith(true);
  expect(screen.getByRole('status').textContent).toContain('Claude tự động');
});

test('clearing the key asks in a dialog, not a browser prompt', async () => {
  const { api } = mount({ keyState: 'ok' });
  const confirmSpy = vi.spyOn(window, 'confirm');
  fireEvent.click(await screen.findByTestId('ap-clear'));
  expect(confirmSpy).not.toHaveBeenCalled();
  expect(screen.getByRole('dialog')).toBeTruthy();
  await act(async () => fireEvent.click(screen.getByTestId('ap-clear-confirm')));
  expect(api.clearKey).toHaveBeenCalledTimes(1);
  confirmSpy.mockRestore();
});
