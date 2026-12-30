// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, expect, test } from 'vitest';
import type { ShopDeskApi } from '../../../shared/ipc';
import { MoneyView } from './MoneyView';

afterEach(cleanup);
// Đối soát never gets an answer here, and Nhập file asks for the past imports as it opens: only which part shows matters.
beforeEach(() => {
  window.shopdesk = { reconcile: { get: () => new Promise(() => {}) }, imports: { history: async () => [] }, onEvent: () => () => {} } as unknown as ShopDeskApi;
});

test('opens at the part asked for, and switches between the five', () => {
  render(<MoneyView shops={[]} startAt="reconcile" />);
  expect(screen.getAllByRole('radio').map((r) => r.textContent)).toEqual(['Chi phí', 'Giá vốn', 'Sổ quỹ', 'Đối soát', 'Nhập file']);
  expect(screen.getByTestId('money-reconcile')).toBeTruthy();
  fireEvent.click(screen.getByRole('radio', { name: 'Nhập file' }));
  expect(screen.getByTestId('money-imports')).toBeTruthy();
});
