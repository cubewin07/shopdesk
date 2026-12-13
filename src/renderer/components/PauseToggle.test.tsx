// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, describe, expect, test, vi } from 'vitest';
import type { AppEvent } from '../../core/events';
import type { ShopDeskApi } from '../../shared/ipc';
import { PauseToggle } from './PauseToggle';
import { OverlayProvider } from './ui/overlay';
import { ToastProvider } from './ui/Toast';

afterEach(cleanup);

function setupPause(initialPaused = false) {
  let listener: (e: AppEvent) => void = () => {};
  const setPaused = vi.fn(async (paused: boolean) => {
    listener({ type: 'claude.paused', paused });
  });
  window.shopdesk = {
    claude: { paused: vi.fn(async () => initialPaused), setPaused },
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

  return { setPaused };
}

describe('PauseToggle', () => {
  test('asks for confirmation before pausing and shows a toast', async () => {
    const { setPaused } = setupPause(false);
    const btn = await screen.findByTestId('pause-toggle');
    await act(async () => Promise.resolve());

    fireEvent.click(btn);
    expect(setPaused).not.toHaveBeenCalled();
    expect(screen.getByRole('dialog', { name: 'Tạm dừng Claude ở mọi shop?' })).toBeTruthy();

    fireEvent.click(screen.getByRole('button', { name: 'Hủy' }));
    expect(setPaused).not.toHaveBeenCalled();

    fireEvent.click(btn);
    fireEvent.click(screen.getByTestId('confirm-pause'));
    await waitFor(() => expect(setPaused).toHaveBeenCalledWith(true));
    expect((await screen.findByTestId('toast-viewport')).textContent).toContain('Đã tạm dừng Claude ở mọi shop');
  });

  test('resuming does not ask for confirmation and shows a toast', async () => {
    const { setPaused } = setupPause(true);
    const btn = await screen.findByTestId('pause-toggle');
    await waitFor(() => expect(btn.textContent).toContain('Tiếp tục Claude'));

    fireEvent.click(btn);
    expect(screen.queryByRole('dialog')).toBeNull();
    await waitFor(() => expect(setPaused).toHaveBeenCalledWith(false));
    expect((await screen.findByTestId('toast-viewport')).textContent).toContain('Claude đã tiếp tục trả lời khách');
  });
});
