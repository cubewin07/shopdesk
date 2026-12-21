// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, describe, expect, test, vi } from 'vitest';
import type { Shop } from '../../core/domain';
import { RemoveShopDialog } from './RemoveShopDialog';
import { OverlayProvider } from './ui/overlay';

const shop: Shop = {
  id: 's1',
  platform: 'fake',
  displayName: 'Shop thử',
  partition: 'persist:shop-s1',
  proxy: null,
  mode: 'draft_only',
  dryRun: false,
  status: 'active',
  platformShopId: null,
  color: '#f97316',
  createdAt: '2026-12-05T00:00:00.000Z',
  source: 'native',
  sapoPageId: null,
  shopManagerId: null,
};

afterEach(cleanup);

describe('RemoveShopDialog', () => {
  test('uses danger ConfirmDialog, updates confirm label when deleteData is checked, and passes flag', async () => {
    const onConfirm = vi.fn(async () => {});
    const onClose = vi.fn();

    render(
      <OverlayProvider>
        <RemoveShopDialog shop={shop} onConfirm={onConfirm} onClose={onClose} />
      </OverlayProvider>,
    );

    const dialog = screen.getByRole('dialog', { name: 'Xóa shop “Shop thử”?' });
    expect(dialog.getAttribute('aria-modal')).toBe('true');

    const confirmBtn = screen.getByTestId('confirm-remove');
    expect(confirmBtn.textContent).toBe('Xóa shop');
    expect(confirmBtn.className).toContain('btn-danger');

    const checkbox = screen.getByRole('checkbox', { name: 'Xóa luôn lịch sử tin nhắn và đơn hàng' });
    fireEvent.click(checkbox);
    expect(confirmBtn.textContent).toBe('Xóa shop và dữ liệu');

    fireEvent.click(confirmBtn);
    await waitFor(() => expect(onConfirm).toHaveBeenCalledWith(true));
    expect(onClose).toHaveBeenCalledTimes(1);
  });

  test('passes false when checkbox is left unchecked', async () => {
    const onConfirm = vi.fn(async () => {});
    const onClose = vi.fn();

    render(
      <OverlayProvider>
        <RemoveShopDialog shop={shop} onConfirm={onConfirm} onClose={onClose} />
      </OverlayProvider>,
    );

    fireEvent.click(screen.getByTestId('confirm-remove'));
    await waitFor(() => expect(onConfirm).toHaveBeenCalledWith(false));
    expect(onClose).toHaveBeenCalledTimes(1);
  });

  test('Escape closes without confirming and double click calls onConfirm once', async () => {
    let resolveConfirm!: () => void;
    const onConfirm = vi.fn(
      () =>
        new Promise<void>((resolve) => {
          resolveConfirm = resolve;
        }),
    );
    const onClose = vi.fn();

    render(
      <OverlayProvider>
        <RemoveShopDialog shop={shop} onConfirm={onConfirm} onClose={onClose} />
      </OverlayProvider>,
    );

    fireEvent.keyDown(document, { key: 'Escape' });
    expect(onClose).toHaveBeenCalledTimes(1);
    expect(onConfirm).not.toHaveBeenCalled();

    const confirmBtn = screen.getByTestId('confirm-remove');
    fireEvent.click(confirmBtn);
    fireEvent.click(confirmBtn);
    expect(onConfirm).toHaveBeenCalledTimes(1);

    await act(async () => {
      resolveConfirm();
    });
    await waitFor(() => expect(onClose).toHaveBeenCalledTimes(2));
  });
});
