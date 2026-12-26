// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, expect, test, vi } from 'vitest';
import type { AppEvent } from '../../core/events';
import type { ShopDeskApi, TelegramStatus } from '../../shared/ipc';
import { TelegramSettings } from './TelegramSettings';

// Obviously fake, built at runtime so secret scanners don't flag a literal.
const TOKEN = `123456789:${'x'.repeat(35)}`;

afterEach(cleanup);

const off: TelegramStatus = { configured: false, state: 'off', botUsername: null, error: null, chats: [] };
const running: TelegramStatus = { configured: true, state: 'running', botUsername: 'shop_ha_bot', error: null, chats: [] };

function mount(first: TelegramStatus) {
  let current = first;
  let listener: (e: AppEvent) => void = () => {};
  const api = {
    status: vi.fn(async () => current),
    setToken: vi.fn(async () => {
      current = running;
    }),
    clearToken: vi.fn(async () => {}),
    pairingCode: vi.fn(async () => ({ code: 'ABCD2345', expiresAt: '2026-12-05T10:10:00.000Z' })),
    removeChat: vi.fn(async () => {}),
    sendTest: vi.fn(async () => ({ sent: 1, error: null })),
  };
  window.shopdesk = {
    telegram: api,
    onEvent: (fn: (e: AppEvent) => void) => {
      listener = fn;
      return () => {};
    },
  } as unknown as ShopDeskApi;
  render(<TelegramSettings />);
  return {
    api,
    setStatus: (s: TelegramStatus) => {
      current = s;
    },
    emit: (e: AppEvent) => act(() => listener(e)),
  };
}

test('saving the token sends it once and clears the field', async () => {
  const { api } = mount(off);
  expect((await screen.findByTestId('tg-status')).textContent).toContain('Chưa cài');
  const input = screen.getByTestId('tg-token') as HTMLInputElement;
  expect(input.type).toBe('password');
  fireEvent.change(input, { target: { value: TOKEN } });
  await act(async () => fireEvent.click(screen.getByTestId('tg-save')));
  expect(api.setToken).toHaveBeenCalledWith(TOKEN);
  expect(input.value).toBe('');
  expect(screen.getByTestId('tg-status').textContent).toContain('Đang chạy · @shop_ha_bot');
});

test('a rejected token is explained', async () => {
  mount({ ...off, configured: true, state: 'error', error: 'invalid_token' });
  expect((await screen.findByTestId('tg-status')).textContent).toContain('mã bot không đúng');
});

test('stopped polling is explained, not shown as running', async () => {
  mount({ ...off, configured: true, state: 'error', error: 'telegram_polling_stopped' });
  const text = (await screen.findByTestId('tg-status')).textContent ?? '';
  expect(text).toContain('ngừng nhận tin');
  expect(text).not.toContain('Đang chạy');
});

test('the pairing code is shown with the bot name', async () => {
  mount(running);
  const pair = await screen.findByTestId('tg-pair');
  await act(async () => fireEvent.click(pair));
  expect(screen.getByTestId('tg-code').textContent).toContain('ABCD2345');
  expect(screen.getByTestId('tg-code').textContent).toContain('@shop_ha_bot');
  expect(screen.getByTestId('tg-code').textContent).toContain('/start ABCD2345');
});

test('telegram.changed refreshes the paired chats; removing asks first', async () => {
  const t = mount(running);
  await screen.findByTestId('tg-status');
  t.setStatus({ ...running, chats: [{ chatId: '42', name: 'Bố Hà', pairedAt: '2026-12-05T10:00:00.000Z' }] });
  await act(async () => t.emit({ type: 'telegram.changed' }));
  expect((await screen.findByTestId('tg-chat-42')).textContent).toContain('Bố Hà');
  fireEvent.click(screen.getByTestId('tg-remove-42'));
  expect(t.api.removeChat).not.toHaveBeenCalled();
  expect(screen.getByRole('dialog').textContent).toContain('Bố Hà');
  await act(async () => fireEvent.click(screen.getByTestId('tg-confirm')));
  expect(t.api.removeChat).toHaveBeenCalledWith('42');
});
