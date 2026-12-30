// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, expect, test, vi } from 'vitest';
import type { Shop } from '../../../core/domain';
import type { ListedOrder } from '../../../core/orders/orders-store';
import { ToShip } from './ToShip';

afterEach(cleanup);
const shops = [{ id: 's1', platform: 'shopee', displayName: 'Bếp Xinh' }, { id: 't1', platform: 'tiktok', displayName: 'Bếp Tik' }, { id: 'c1', platform: 'store', displayName: 'Cửa hàng' }] as Shop[];
const order = (shopId: string, status: string) => ({ shopId, status }) as ListedOrder;

test('each shop with orders to hand over opens at its own order page', () => {
  const navigate = vi.fn(async () => {});
  window.shopdesk = { browser: { navigate } } as unknown as Window['shopdesk'];
  const onOpenShop = vi.fn();
  render(<ToShip shops={shops} orders={[order('s1', 'to_ship'), order('s1', 'to_confirm'), order('s1', 'shipping'), order('t1', 'completed'), order('c1', 'to_ship')]} onOpenShop={onOpenShop} />);
  expect(screen.getAllByRole('button').map((b) => b.textContent)).toEqual([expect.stringContaining('Bếp Xinh: 2 đơn')]);
  fireEvent.click(screen.getByRole('button'));
  expect(onOpenShop).toHaveBeenCalledWith('s1');
  expect(navigate).toHaveBeenCalledWith('s1', { kind: 'go', url: 'https://banhang.shopee.vn/portal/sale/order?type=toship' });
});

test('nothing to hand over, nothing shown', () => {
  render(<ToShip shops={shops} orders={[order('s1', 'completed')]} onOpenShop={() => {}} />);
  expect(screen.queryByTestId('orders-to-ship')).toBeNull();
});
