// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, describe, expect, test, vi } from 'vitest';
import type { Shop } from '../../core/domain';
import { AddShopDialog } from './AddShopDialog';

const shop: Shop = {
  id: 's1',
  platform: 'fake',
  displayName: 'Shop thử',
  partition: 'persist:shop-s1',
  proxy: null,
  mode: 'draft_only',
  status: 'active',
  platformShopId: null,
  color: '#f97316',
  createdAt: '2026-12-05T00:00:00.000Z',
  source: 'native',
  sapoPageId: null,
  shopManagerId: null,
};

afterEach(cleanup);

describe('AddShopDialog', () => {
  test('empty name shows an error and does not call add', async () => {
    const add = vi.fn();
    render(<AddShopDialog add={add} onAdded={() => {}} onClose={() => {}} />);
    fireEvent.click(screen.getByRole('button', { name: 'Thêm shop' }));
    expect(await screen.findByText('Vui lòng nhập tên shop')).toBeTruthy();
    expect(add).not.toHaveBeenCalled();
  });

  test('renders the error string returned by add', async () => {
    const add = vi.fn().mockResolvedValue({ ok: false, error: 'Tên shop đã tồn tại trên sàn này' });
    render(<AddShopDialog add={add} onAdded={() => {}} onClose={() => {}} />);
    fireEvent.change(screen.getByLabelText('Tên shop'), { target: { value: 'A' } });
    fireEvent.click(screen.getByRole('button', { name: 'Thêm shop' }));
    expect(await screen.findByText('Tên shop đã tồn tại trên sàn này')).toBeTruthy();
  });

  test('on success calls onAdded with the shop and closes', async () => {
    const add = vi.fn().mockResolvedValue({ ok: true, shop });
    const onAdded = vi.fn();
    const onClose = vi.fn();
    render(<AddShopDialog add={add} onAdded={onAdded} onClose={onClose} />);
    fireEvent.click(screen.getByRole('radio', { name: 'Thử nghiệm' }));
    fireEvent.change(screen.getByLabelText('Tên shop'), { target: { value: '  Shop thử ' } });
    fireEvent.click(screen.getByRole('button', { name: 'Thêm shop' }));
    await waitFor(() => expect(onAdded).toHaveBeenCalledWith(shop));
    expect(onClose).toHaveBeenCalled();
    expect(add).toHaveBeenCalledWith({ platform: 'fake', displayName: 'Shop thử' });
  });

  test('includes the proxy when host and port are filled', async () => {
    const add = vi.fn().mockResolvedValue({ ok: true, shop });
    render(<AddShopDialog add={add} onAdded={() => {}} onClose={() => {}} />);
    fireEvent.change(screen.getByLabelText('Tên shop'), { target: { value: 'A' } });
    fireEvent.click(screen.getByText('Proxy (không bắt buộc)'));
    fireEvent.change(screen.getByLabelText('Máy chủ'), { target: { value: '1.2.3.4' } });
    fireEvent.change(screen.getByLabelText('Cổng'), { target: { value: '8080' } });
    fireEvent.click(screen.getByRole('button', { name: 'Thêm shop' }));
    await waitFor(() =>
      expect(add).toHaveBeenCalledWith({ platform: 'shopee', displayName: 'A', proxy: { scheme: 'http', host: '1.2.3.4', port: 8080 } }),
    );
  });
});
