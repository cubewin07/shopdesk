// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { afterEach, describe, expect, test, vi } from 'vitest';
import type { Shop } from '../../core/domain';
import { ShopList } from './ShopList';
import { TOOLTIP_DELAY_MS } from './ui/Tooltip';

const base: Shop = {
  id: 's1',
  platform: 'fake',
  displayName: 'Áo Len Mộc',
  partition: 'persist:shop-s1',
  proxy: null,
  mode: 'auto',
  dryRun: false,
  status: 'active',
  platformShopId: null,
  color: '#f97316',
  createdAt: '2026-12-05T00:00:00.000Z',
  source: 'native',
  sapoPageId: null,
  shopManagerId: null,
};

afterEach(() => {
  cleanup();
  vi.useRealTimers();
});

describe('ShopList', () => {
  test('shows the unread count per shop, and none when there is nothing unread', () => {
    const other: Shop = { ...base, id: 's2', displayName: 'Gia Dụng Minh Phát' };
    render(<ShopList shops={[base, other]} unread={{ s1: 3 }} activeShopId={null} onSelect={() => {}} />);
    expect(screen.getByTestId('shop-unread-Áo Len Mộc').textContent).toBe(', 3 tin chưa đọc');
    expect(screen.getByTestId('shop-unread-Áo Len Mộc').className).toContain('sr-only');
    expect(screen.queryByTestId('shop-unread-Gia Dụng Minh Phát')).toBeNull();
  });

  test('a shop that needs login says so instead of its mode', () => {
    render(<ShopList shops={[{ ...base, status: 'needs_login' }]} activeShopId={null} onSelect={() => {}} />);
    const item = screen.getByTestId('shop-item-Áo Len Mộc');
    expect(item.textContent).toContain('Cần đăng nhập');
    expect(item.textContent).not.toContain('Tự động');
  });

  test('marks the open shop as the current page', () => {
    render(<ShopList shops={[base]} activeShopId="s1" onSelect={() => {}} />);
    const item = screen.getByTestId('shop-item-Áo Len Mộc');
    expect(item.getAttribute('aria-current')).toBe('page');
  });

  test('only a shop that needs something shows a dot (turmeric: login, lacquer: broken)', () => {
    render(
      <ShopList
        shops={[
          base,
          { ...base, id: 's2', displayName: 'Shop 2', status: 'needs_login' },
          { ...base, id: 's3', displayName: 'Shop 3', status: 'degraded' },
        ]}
        activeShopId={null}
        onSelect={() => {}}
       
      />,
    );

    const okDot = screen.getByTestId('shop-status-dot-Áo Len Mộc');
    const loginDot = screen.getByTestId('shop-status-dot-Shop 2');
    const degradedDot = screen.getByTestId('shop-status-dot-Shop 3');

    expect(okDot.getAttribute('data-status')).toBe('active');
    expect(okDot.className).toMatch(/(^| )hidden( |$)/);
    expect(loginDot.getAttribute('data-status')).toBe('needs_login');
    expect(loginDot.className).toContain('bg-turmeric');
    expect(loginDot.className).not.toMatch(/(^| )hidden( |$)/);
    expect(degradedDot.getAttribute('data-status')).toBe('degraded');
    expect(degradedDot.className).toContain('bg-lacquer');
    expect(degradedDot.className).not.toMatch(/(^| )hidden( |$)/);
  });

  test('groups shops by platform, in a fixed order, and keeps the shops in theirs', () => {
    render(
      <ShopList
        shops={[
          { ...base, id: 't1', platform: 'tiktok', displayName: 'Tik 1' },
          { ...base, id: 's1', platform: 'shopee', displayName: 'Sho 1' },
          { ...base, id: 't2', platform: 'tiktok', displayName: 'Tik 2' },
        ]}
        activeShopId={null}
        onSelect={() => {}}
      />,
    );
    expect(screen.getAllByRole('heading').map((h) => h.textContent)).toEqual(['Shopee', 'TikTok Shop']);
    // The marks tell the platforms apart: a heading is only seen when it has a problem to say.
    expect(screen.getAllByRole('heading').every((h) => h.className.includes('sr-only'))).toBe(true);
    const names = (platform: string) => within(screen.getByRole('list', { name: platform })).getAllByRole('button').map((b) => b.querySelector('.truncate')!.textContent);
    expect(names('Shopee')).toEqual(['Sho 1']);
    expect(names('TikTok Shop')).toEqual(['Tik 1', 'Tik 2']);
  });

  test('a platform says once what its shops need, each thing on its own', () => {
    const shop = (id: string, status: Shop['status'], problem?: Shop['problem']): Shop => ({ ...base, id, displayName: id, platform: 'shopee', status, problem });
    const problem = () => screen.queryByTestId('platform-problem-shopee')?.textContent;
    const list = (shops: Shop[]) => <ShopList shops={shops} activeShopId={null} onSelect={() => {}} />;
    const { rerender } = render(list([shop('a', 'needs_login'), shop('b', 'needs_login'), shop('c', 'active')]));
    expect(problem()).toBe('2 cần đăng nhập');
    expect(screen.getByRole('heading').className).not.toContain('sr-only');
    rerender(list([shop('a', 'degraded', 'orders'), shop('b', 'degraded')]));
    expect(problem()).toBe('2 chưa đọc đủ');
    expect(screen.getByTestId('shop-sub-a').textContent).toContain('Chưa đọc được đơn hàng');
    rerender(list([shop('a', 'degraded'), shop('b', 'needs_login'), shop('c', 'needs_login', 'verification_required')]));
    expect(problem()).toBe('1 cần đăng nhập · 1 cần xác minh · 1 chưa đọc đủ');
    rerender(list([shop('a', 'active'), shop('b', 'paused')]));
    expect(problem()).toBeUndefined();
  });

  test('a shop is one line: its stage and platform are only read by screen readers', () => {
    render(<ShopList shops={[base]} activeShopId={null} onSelect={() => {}} />);
    const sub = screen.getByTestId('shop-sub-Áo Len Mộc');
    expect(sub.textContent).toBe('Thử nghiệm, Tự động');
    expect(sub.className).toContain('sr-only');
  });

  test('shows hover tooltip with platform, mode and status', () => {
    vi.useFakeTimers();
    render(<ShopList shops={[base]} activeShopId={null} onSelect={() => {}} />);
    const item = screen.getByTestId('shop-item-Áo Len Mộc');

    fireEvent.mouseEnter(item);
    act(() => void vi.advanceTimersByTime(TOOLTIP_DELAY_MS));
    const tip = screen.getByRole('tooltip');
    expect(tip.textContent).toContain('Thử nghiệm');
    expect(tip.textContent).toContain('Tự động');
    expect(tip.textContent).toContain('Đang hoạt động');
    // the shop's native view covers everything right of the 232px rail: the tooltip must fit inside it
    expect(parseInt(tip.style.maxWidth, 10)).toBeLessThanOrEqual(232 - 24);

    fireEvent.mouseLeave(item);
    expect(screen.queryByRole('tooltip')).toBeNull();
  });

  test('a connected shop shows its rollout stage, Chạy thử included', () => {
    render(<ShopList shops={[{ ...base, mode: 'auto', dryRun: true }]} activeShopId={null} onSelect={() => {}} />);
    const item = screen.getByTestId('shop-item-Áo Len Mộc');
    expect(item.textContent).toContain('Chạy thử');
    expect(item.textContent).not.toContain('Tự động');
  });

  test('a shop without a data connector says "Chỉ xem web", and nothing is wrong with it', () => {
    render(<ShopList shops={[{ ...base, platform: 'tiktok', mode: 'draft_only' }]} activeShopId={null} onSelect={() => {}} />);
    const item = screen.getByTestId('shop-item-Áo Len Mộc');
    expect(item.textContent).toContain('Chỉ xem web');
    expect(item.textContent).not.toContain('Chỉ soạn nháp');
    const dot = screen.getByTestId('shop-status-dot-Áo Len Mộc');
    expect(dot.getAttribute('data-status')).toBe('web_only');
    expect(dot.className).toMatch(/(^| )hidden( |$)/);
  });

  test('a web-only shop that needs login still says so', () => {
    render(<ShopList shops={[{ ...base, platform: 'shopee', status: 'needs_login' }]} activeShopId={null} onSelect={() => {}} />);
    expect(screen.getByTestId('shop-item-Áo Len Mộc').textContent).toContain('Cần đăng nhập');
  });
});
