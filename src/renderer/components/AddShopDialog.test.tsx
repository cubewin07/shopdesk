// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import type { ComponentProps } from 'react';
import { afterEach, describe, expect, test, vi } from 'vitest';
import type { Shop } from '../../core/domain';
import { AddShopDialog } from './AddShopDialog';
import { OverlayProvider } from './ui/overlay';
import { ToastProvider } from './ui/Toast';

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

function renderAddShop(props: Partial<ComponentProps<typeof AddShopDialog>> = {}) {
  const add = props.add ?? vi.fn();
  const onAdded = props.onAdded ?? vi.fn();
  const onClose = props.onClose ?? vi.fn();
  return {
    add,
    onAdded,
    onClose,
    ...render(
      <OverlayProvider>
        <ToastProvider>
          <AddShopDialog add={add} onAdded={onAdded} onClose={onClose} />
        </ToastProvider>
      </OverlayProvider>,
    ),
  };
}

describe('AddShopDialog', () => {
  test('renders as an accessible Dialog with platform hints and closes on Escape', () => {
    const { onClose } = renderAddShop();
    const dialog = screen.getByRole('dialog', { name: 'Thêm shop' });
    expect(dialog.getAttribute('aria-modal')).toBe('true');

    expect(screen.getByText('Đăng nhập bằng tài khoản Kênh Người Bán')).toBeTruthy();
    expect(screen.getByText('Đăng nhập Seller Center TikTok Shop')).toBeTruthy();
    expect(screen.getByText('Đăng nhập Lazada Seller Center')).toBeTruthy();
    expect(screen.getByText('Shop giả lập để thử')).toBeTruthy();

    fireEvent.keyDown(document, { key: 'Escape' });
    expect(onClose).toHaveBeenCalledTimes(1);
  });

  test('empty name shows an error and does not call add', async () => {
    const { add } = renderAddShop();
    fireEvent.click(screen.getByRole('button', { name: 'Thêm shop' }));
    expect(await screen.findByText('Vui lòng nhập tên shop')).toBeTruthy();
    expect(add).not.toHaveBeenCalled();
  });

  test('renders the error string returned by add', async () => {
    const add = vi.fn().mockResolvedValue({ ok: false, error: 'Tên shop đã tồn tại trên sàn này' });
    renderAddShop({ add });
    fireEvent.change(screen.getByLabelText('Tên shop'), { target: { value: 'A' } });
    fireEvent.click(screen.getByRole('button', { name: 'Thêm shop' }));
    expect(await screen.findByText('Tên shop đã tồn tại trên sàn này')).toBeTruthy();
  });

  test('on success calls onAdded, closes, and shows a toast', async () => {
    const add = vi.fn().mockResolvedValue({ ok: true, shop });
    const { onAdded, onClose } = renderAddShop({ add });
    fireEvent.click(screen.getByRole('radio', { name: 'Thử nghiệm' }));
    fireEvent.change(screen.getByLabelText('Tên shop'), { target: { value: '  Shop thử ' } });
    fireEvent.click(screen.getByRole('button', { name: 'Thêm shop' }));
    await waitFor(() => expect(onAdded).toHaveBeenCalledWith(shop));
    expect(onClose).toHaveBeenCalled();
    expect(add).toHaveBeenCalledWith({ platform: 'fake', displayName: 'Shop thử' });
    expect(screen.getByRole('status').textContent).toContain('Đã thêm Shop thử. Hãy đăng nhập trong cửa sổ shop.');
  });

  test('includes the proxy under collapsible Nâng cao section when host and port are filled', async () => {
    const add = vi.fn().mockResolvedValue({ ok: true, shop });
    renderAddShop({ add });
    fireEvent.change(screen.getByLabelText('Tên shop'), { target: { value: 'A' } });
    fireEvent.click(screen.getByRole('button', { name: /Nâng cao/ }));
    fireEvent.change(screen.getByLabelText('Máy chủ'), { target: { value: '1.2.3.4' } });
    fireEvent.change(screen.getByLabelText('Cổng'), { target: { value: '8080' } });
    fireEvent.click(screen.getByRole('button', { name: 'Thêm shop' }));
    await waitFor(() =>
      expect(add).toHaveBeenCalledWith({ platform: 'shopee', displayName: 'A', proxy: { scheme: 'http', host: '1.2.3.4', port: 8080 } }),
    );
  });
});
