// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import type { ShopDeskApi } from '../../../shared/ipc';
import { ProductLookup } from './ProductLookup';

let search: ReturnType<typeof vi.fn>;

beforeEach(() => {
  vi.useFakeTimers();
  search = vi.fn(async () => [
    {
      shopId: 's1',
      platformProductId: 'p1',
      name: 'ÁO THUN BASIC',
      updatedAt: '',
      variants: [
        { name: 'M', price: 129000, stock: 12 },
        { name: 'L', price: 129000, stock: 0 },
      ],
    },
  ]);
  window.shopdesk = { products: { search } } as unknown as ShopDeskApi;
});

afterEach(() => {
  cleanup();
  vi.useRealTimers();
});

const text = () => document.body.textContent!.replace(/ /g, ' ');

test('searches once, 200 ms after typing stops, and shows price and stock per variant', async () => {
  render(<ProductLookup shopId="s1" />);
  const input = screen.getByTestId('product-search');
  fireEvent.change(input, { target: { value: 'ao' } });
  fireEvent.change(input, { target: { value: 'ao thun' } });
  await act(async () => {
    vi.advanceTimersByTime(199);
  });
  expect(search).not.toHaveBeenCalled();
  await act(async () => {
    vi.advanceTimersByTime(1);
  });
  expect(search).toHaveBeenCalledOnce();
  expect(search).toHaveBeenCalledWith({ shopId: 's1', query: 'ao thun' });
  expect(text()).toContain('ÁO THUN BASIC');
  expect(text()).toContain('M · 129.000 ₫ · còn 12');
  expect(text()).toContain('L · 129.000 ₫ · hết hàng');
});

test('insert button formats product line from product row only', async () => {
  const onInsert = vi.fn();
  render(<ProductLookup shopId="s1" onInsert={onInsert} />);
  fireEvent.change(screen.getByTestId('product-search'), { target: { value: 'ao thun' } });
  await act(async () => {
    vi.advanceTimersByTime(200);
  });

  fireEvent.click(screen.getByTestId('insert-p1-M'));
  expect(onInsert).toHaveBeenCalledWith('ÁO THUN BASIC M: 129.000đ, còn hàng');

  fireEvent.click(screen.getByTestId('insert-p1-L'));
  expect(onInsert).toHaveBeenCalledWith('ÁO THUN BASIC L: 129.000đ, hết hàng');
});
