// @vitest-environment jsdom
import { cleanup, render, screen } from '@testing-library/react';
import { afterEach, expect, test } from 'vitest';
import { EmptyState } from './EmptyState';

afterEach(cleanup);

test('shows a title and an optional one-line hint', () => {
  render(<EmptyState title="Không có gì cần duyệt" hint="Thẻ duyệt sẽ hiện ở đây." testId="empty" />);
  const box = screen.getByTestId('empty');
  expect(box.querySelector('p')?.textContent).toBe('Không có gì cần duyệt');
  expect(box.textContent).toContain('Thẻ duyệt sẽ hiện ở đây.');
});
