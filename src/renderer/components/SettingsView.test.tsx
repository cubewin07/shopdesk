// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { afterEach, expect, test, vi } from 'vitest';
import type { Shop } from '../../core/domain';
import type { ShopDeskApi } from '../../shared/ipc';
import { SettingsView, ShopsSection } from './SettingsView';
import { ToastProvider } from './ui/Toast';

afterEach(cleanup);

const shop = { id: 's1', displayName: 'Gia Dụng Minh Phát', platform: 'fake', mode: 'draft_only', status: 'active' } as Shop;

const stageGroup = () => screen.getByRole('radiogroup', { name: 'Chế độ Claude' });
const stage = (name: string) => within(stageGroup()).getByRole('radio', { name }) as HTMLButtonElement;

test("each shop's rollout stage is a segmented control with a hint for the chosen stage", async () => {
  const onSetStage = vi.fn();
  render(
    <ToastProvider>
      <ShopsSection shops={[{ ...shop, dryRun: false }]} onSetStage={onSetStage} onRemove={() => {}} />
    </ToastProvider>,
  );
  expect(within(stageGroup()).getAllByRole('radio').map((r) => r.textContent)).toEqual(['Chạy thử', 'Duyệt hết', 'Tự động', 'Tắt']);
  expect(stage('Duyệt hết').getAttribute('aria-checked')).toBe('true');
  expect(screen.getByText(/chỉ tin bạn duyệt hoặc tự viết/)).toBeTruthy();

  fireEvent.click(stage('Tự động'));
  expect(onSetStage).toHaveBeenCalledWith('s1', 'auto');
  expect((await screen.findByRole('status')).textContent).toContain('Gia Dụng Minh Phát');
});

test('in Chạy thử nothing reaches buyers, and Tự động waits until Duyệt hết', () => {
  const onSetStage = vi.fn();
  render(
    <ToastProvider>
      <ShopsSection shops={[{ ...shop, mode: 'auto', dryRun: true }]} onSetStage={onSetStage} onRemove={() => {}} />
    </ToastProvider>,
  );
  expect(stage('Chạy thử').getAttribute('aria-checked')).toBe('true');
  expect(screen.getByText(/không gửi gì cho khách/)).toBeTruthy();
  expect(stage('Tự động').disabled).toBe(true);
  expect(screen.getByText(/Chuyển sang Duyệt hết trước/)).toBeTruthy();
  fireEvent.click(stage('Duyệt hết'));
  expect(onSetStage).toHaveBeenCalledWith('s1', 'approve_all');
});

test('a shop turned off while in Chạy thử still goes through Duyệt hết first', () => {
  render(
    <ToastProvider>
      <ShopsSection shops={[{ ...shop, mode: 'off', dryRun: true }]} onSetStage={() => {}} onRemove={() => {}} />
    </ToastProvider>,
  );
  expect(stage('Tắt').getAttribute('aria-checked')).toBe('true');
  expect(stage('Tự động').disabled).toBe(true);
  expect(screen.getByText(/Chuyển sang Duyệt hết trước/)).toBeTruthy();
});

test('a stage change ShopDesk refuses is never reported as done', async () => {
  render(
    <ToastProvider>
      <ShopsSection shops={[{ ...shop, dryRun: false }]} onSetStage={() => Promise.reject(new Error('stage_skip'))} onRemove={() => {}} />
    </ToastProvider>,
  );
  fireEvent.click(stage('Tự động'));
  expect((await screen.findByRole('alert')).textContent).toContain('chưa đổi được');
  expect(screen.queryByText(/chuyển sang Tự động/)).toBeNull();
});

test('a web-only shop shows "Chỉ xem web" and can only be in Chạy thử or Tắt', () => {
  const onSetStage = vi.fn();
  render(
    <ToastProvider>
      <ShopsSection shops={[{ ...shop, platform: 'tiktok', dryRun: true }]} onSetStage={onSetStage} onRemove={() => {}} />
    </ToastProvider>,
  );
  expect(screen.getByTestId('shop-status-s1').textContent).toBe('Chỉ xem web');
  expect(stage('Duyệt hết').disabled).toBe(true);
  expect(stage('Tự động').disabled).toBe(true);
  fireEvent.click(stage('Tự động'));
  expect(onSetStage).not.toHaveBeenCalled();
  expect(screen.getByText(/chưa đọc được tin/)).toBeTruthy();
  fireEvent.click(stage('Tắt'));
  expect(onSetStage).toHaveBeenCalledWith('s1', 'off');
});

test('a Shopee shop ShopDesk answers itself (phase 10) can move from Chạy thử to Duyệt hết', () => {
  render(
    <ToastProvider>
      <ShopsSection shops={[{ ...shop, platform: 'shopee', dryRun: true }]} onSetStage={() => {}} onRemove={() => {}} />
    </ToastProvider>,
  );
  expect(screen.getByTestId('shop-status-s1').textContent).not.toBe('Chỉ xem web');
  expect(stage('Duyệt hết').disabled).toBe(false);
  expect(screen.queryByText(/đang đọc tin của shop này, chưa gửi được/)).toBeNull();
});

test('the section menu highlights the section whose heading the owner is reading', () => {
  const pending = () => new Promise(() => {});
  window.shopdesk = {
    replies: { holdingDelay: pending },
    orders: { unusualLimits: pending },
    service: { settings: pending },
    autopilot: { status: pending },
    telegram: { status: pending },
    mcp: { info: pending },
    sapo: { info: pending },
    shopManager: { status: pending },
    backup: { state: pending },
    update: { state: pending },
    onEvent: () => () => {},
  } as unknown as ShopDeskApi;
  render(
    <ToastProvider>
      <SettingsView shops={[shop]} onSetStage={() => {}} onRemove={() => {}} />
    </ToastProvider>,
  );
  const nav = screen.getByRole('navigation', { name: 'Mục cài đặt' });
  const currentLabel = () => within(nav).getAllByRole('button').find((b) => b.getAttribute('aria-current') === 'true')?.textContent;
  expect(currentLabel()).toBe('Shop');

  // window is 800px high; the reading line sits at 35% (280px)
  vi.stubGlobal('innerHeight', 800);
  // the app shell's scrolling pane; atBottom means it can't scroll further
  const scroller = document.body.appendChild(document.createElement('div'));
  Object.defineProperties(scroller, { scrollHeight: { value: 3000 }, clientHeight: { value: 800 }, scrollTop: { value: 0, writable: true } });
  const place = (tops: Record<string, number>, atBottom = false) => {
    for (const [id, top] of Object.entries(tops)) {
      document.getElementById(id)!.getBoundingClientRect = () => ({ top, bottom: top + 300, left: 0, right: 0, width: 0, height: 300, x: 0, y: top, toJSON: () => ({}) });
    }
    scroller.scrollTop = atBottom ? 2200 : 1000;
    act(() => {
      scroller.dispatchEvent(new Event('scroll', { bubbles: false }));
    });
  };
  // the tail of the Đơn bất thường section is still on screen, but the owner reads Claude tự động
  place({ 'settings-shops': -900, 'settings-approvals': -450, 'settings-unusual': -150, 'settings-autopilot': 120, 'settings-telegram': 700, 'settings-mcp': 1300, 'settings-shopmanager': 1700, 'settings-backup': 2040, 'settings-update': 2100 });
  expect(currentLabel()).toBe('Claude tự động');
  place({ 'settings-shops': -1500, 'settings-approvals': -1100, 'settings-unusual': -800, 'settings-autopilot': -500, 'settings-telegram': 200, 'settings-mcp': 750, 'settings-shopmanager': 1150, 'settings-backup': 1440, 'settings-update': 1500 });
  expect(currentLabel()).toBe('Telegram');

  // clicking Telegram lands at the bottom of the page: the clicked item stays lit, not the last one…
  fireEvent.click(within(nav).getByRole('button', { name: 'Telegram' }));
  place({ 'settings-shops': -1700, 'settings-approvals': -1300, 'settings-unusual': -1000, 'settings-autopilot': -700, 'settings-telegram': 160, 'settings-mcp': 610, 'settings-shopmanager': 760, 'settings-backup': 840, 'settings-update': 900 }, true);
  expect(currentLabel()).toBe('Telegram');
  // …until the owner scrolls by hand
  act(() => {
    document.dispatchEvent(new Event('wheel'));
  });
  place({ 'settings-shops': -1700, 'settings-approvals': -1300, 'settings-unusual': -1000, 'settings-autopilot': -700, 'settings-telegram': 100, 'settings-mcp': 520, 'settings-shopmanager': 670, 'settings-backup': 750, 'settings-update': 810 }, true);
  // at the very bottom the last section counts as read
  expect(currentLabel()).toBe('Cập nhật');
  scroller.remove();
  vi.unstubAllGlobals();
});
