// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, expect, test, vi } from 'vitest';
import type { McpInfo, ShopDeskApi } from '../../shared/ipc';
import { McpSettings } from './McpSettings';
import { PauseToggle } from './PauseToggle';
import { OverlayProvider } from './ui/overlay';
import { ToastProvider } from './ui/Toast';
import type { AppEvent } from '../../core/events';

afterEach(cleanup);

const running: McpInfo = { running: true, port: 47321, url: 'http://127.0.0.1:47321/mcp', error: null, token: 'SECRET-TOKEN' };
const command = (token: string) => `claude mcp add --transport http shopdesk http://127.0.0.1:47321/mcp --header "Authorization: Bearer ${token}"`;

function mount(info: McpInfo = running) {
  const writeText = vi.fn(async () => {});
  Object.defineProperty(navigator, 'clipboard', { value: { writeText }, configurable: true });
  const rotateToken = vi.fn(async () => ({ ...info, token: 'NEW-TOKEN' }));
  window.shopdesk = { mcp: { info: vi.fn(async () => info), rotateToken } } as unknown as ShopDeskApi;
  render(
    <ToastProvider>
      <McpSettings />
    </ToastProvider>,
  );
  return { writeText, rotateToken };
}

test('the token is hidden until Hiện is clicked', async () => {
  mount();
  const cmd = await screen.findByTestId('mcp-command');
  expect(cmd.textContent).not.toContain('SECRET-TOKEN');
  expect(screen.getByTestId('mcp-status').textContent).toContain('Đang chạy');
  fireEvent.click(screen.getByTestId('mcp-reveal'));
  expect(screen.getByTestId('mcp-command').textContent).toBe(command('SECRET-TOKEN'));
});

test('Sao chép copies the full command even while hidden', async () => {
  const { writeText } = mount();
  await screen.findByTestId('mcp-command');
  await act(async () => fireEvent.click(screen.getByTestId('mcp-copy')));
  expect(writeText).toHaveBeenCalledWith(command('SECRET-TOKEN'));
  expect(screen.getByRole('status').textContent).toContain('Đã sao chép');
});

test('Đổi mã rotates after confirming in a dialog', async () => {
  const { rotateToken } = mount();
  await screen.findByTestId('mcp-command');
  fireEvent.click(screen.getByTestId('mcp-rotate'));
  expect(rotateToken).not.toHaveBeenCalled();
  expect(screen.getByRole('dialog')).toBeTruthy();
  await act(async () => fireEvent.click(screen.getByTestId('mcp-rotate-confirm')));
  expect(rotateToken).toHaveBeenCalledTimes(1);
  fireEvent.click(screen.getByTestId('mcp-reveal'));
  expect(screen.getByTestId('mcp-command').textContent).toContain('NEW-TOKEN');
});

test('a busy port is explained', async () => {
  mount({ ...running, running: false, error: 'EADDRINUSE' });
  expect((await screen.findByTestId('mcp-status')).textContent).toContain('Cổng 47321 đang bị ứng dụng khác dùng');
});

test('PauseToggle reflects and flips the global pause', async () => {
  let listener: (e: AppEvent) => void = () => {};
  const setPaused = vi.fn(async () => {});
  window.shopdesk = {
    claude: { paused: vi.fn(async () => false), setPaused },
    onEvent: (fn: (e: AppEvent) => void) => {
      listener = fn;
      return () => {};
    },
  } as unknown as ShopDeskApi;
  render(
    <OverlayProvider>
      <ToastProvider>
        <PauseToggle />
      </ToastProvider>
    </OverlayProvider>,
  );
  const btn = await screen.findByTestId('pause-toggle');
  await act(async () => Promise.resolve());
  expect(btn.textContent).toContain('Tạm dừng Claude');
  fireEvent.click(btn);
  await act(async () => fireEvent.click(screen.getByTestId('confirm-pause')));
  expect(setPaused).toHaveBeenCalledWith(true);
  act(() => listener({ type: 'claude.paused', paused: true }));
  expect(screen.getByTestId('pause-toggle').textContent).toContain('Tiếp tục Claude');
});
