// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, expect, test } from 'vitest';
import { MoneyView } from './MoneyView';

afterEach(cleanup);

// Nhập file asks for the past imports as soon as it opens.
Object.assign(window, { shopdesk: { imports: { history: async () => [] }, onEvent: () => () => {} } });

test('opens at the part asked for, and switches between the four', () => {
  render(<MoneyView shops={[]} startAt="reconcile" />);
  expect(screen.getAllByRole('radio').map((r) => r.textContent)).toEqual(['Chi phí', 'Giá vốn', 'Đối soát', 'Nhập file']);
  expect(screen.getByTestId('money-reconcile')).toBeTruthy();
  fireEvent.click(screen.getByRole('radio', { name: 'Nhập file' }));
  expect(screen.getByTestId('money-imports')).toBeTruthy();
});
