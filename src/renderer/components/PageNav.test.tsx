// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, test, vi } from 'vitest';
import { MAIN_TABS, MORE_TABS, PageNav, SETTINGS_TABS, TAB_IDS } from './PageNav';

afterEach(cleanup);

describe('PageNav', () => {
  test('lists its pages with their shortcut and marks the open one', () => {
    const onSelect = vi.fn();
    render(<PageNav label="Trang" tabs={MAIN_TABS} active="inbox" onSelect={onSelect} />);
    expect(screen.getAllByRole('button').map((b) => b.querySelector('.truncate')!.textContent)).toEqual(['Tổng quan', 'Hộp thư', 'Cần duyệt', 'Đơn hàng', 'Đánh giá', 'Thu chi']);
    expect(screen.getByTestId('tab-inbox').getAttribute('aria-current')).toBe('page');
    expect(screen.getByTestId('tab-overview').textContent).toContain('⌘1');
    expect(screen.getByTestId('tab-money').textContent).toContain('⌘0');
    fireEvent.click(screen.getByTestId('tab-orders'));
    expect(onSelect).toHaveBeenCalledWith('orders');
  });

  test('every page is in exactly one group', () => {
    expect(new Set(TAB_IDS).size).toBe(10);
    expect(TAB_IDS.toSorted()).toEqual([...MAIN_TABS, ...MORE_TABS, ...SETTINGS_TABS].toSorted());
  });

  test('the shortcuts keep their pages', () => {
    expect(TAB_IDS).toEqual(['overview', 'inbox', 'approvals', 'orders', 'history', 'handbooks', 'activity', 'settings', 'reviews', 'money']);
  });

  test('pulses the approvals badge once when the count goes up, not when it goes down', () => {
    const nav = (n: number) => <PageNav label="Trang" tabs={MAIN_TABS} active="inbox" onSelect={() => {}} badges={{ approvals: n }} />;
    const pulsing = () => screen.getByTestId('approvals-badge').getAttribute('data-pulsing');
    const { rerender } = render(nav(1));
    expect(pulsing()).toBeNull();
    rerender(nav(2));
    expect(pulsing()).toBe('true');
    rerender(nav(1));
    expect(pulsing()).toBeNull();
  });
});
