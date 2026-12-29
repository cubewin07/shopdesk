// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import type { TabId } from './PageNav';
import { Rail } from './Rail';
import { OverlayProvider } from './ui/overlay';
import { ToastProvider } from './ui/Toast';

const noop = () => {};
const onOpenFeedback = vi.fn();
const onOpenUpdate = vi.fn();

const rail = (activeTab: TabId | null, updateReady: boolean) => (
    <OverlayProvider>
      <ToastProvider>
        <Rail
          shops={[]}
          activeTab={activeTab}
          activeShopId={null}
          badges={{}}
          unread={{}}
          onSelectTab={noop}
          onSelectShop={noop}
          onAddShop={noop}
          onOpenPalette={noop}
          updateReady={updateReady}
          onOpenUpdate={onOpenUpdate}
          onOpenFeedback={onOpenFeedback}
        />
      </ToastProvider>
    </OverlayProvider>
);

const show = (activeTab: TabId | null = 'overview', updateReady = false) => render(rail(activeTab, updateReady));
/** What is on screen under the shops, in order. */
const bottom = () => within(screen.getByTestId('rail-bottom')).getAllByRole('button').map((b) => b.dataset.testid);
const FOLDED = ['tab-history', 'tab-handbooks', 'tab-activity', 'open-feedback'];

beforeEach(() => {
  vi.stubGlobal('shopdesk', undefined);
  (window as unknown as { shopdesk: unknown }).shopdesk = { claude: { paused: async () => false, setPaused: async () => {} }, onEvent: () => noop };
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  vi.clearAllMocks();
});

test('the bottom shows only Mục khác, Cài đặt and the pause switch', () => {
  show();
  expect(bottom()).toEqual(['rail-more', 'tab-settings', 'pause-toggle']);
  expect(screen.getByTestId('rail-more').getAttribute('aria-expanded')).toBe('false');
});

test('Mục khác opens and closes the rarely used pages and Góp ý', () => {
  show();
  fireEvent.click(screen.getByTestId('rail-more'));
  expect(bottom()).toEqual(['rail-more', ...FOLDED, 'tab-settings', 'pause-toggle']);
  fireEvent.click(screen.getByTestId('open-feedback'));
  expect(onOpenFeedback).toHaveBeenCalledOnce();
  fireEvent.click(screen.getByTestId('rail-more'));
  expect(bottom()).toEqual(['rail-more', 'tab-settings', 'pause-toggle']);
});

test('it is open while one of its pages is, however that page was opened, and folds again after', () => {
  const { rerender } = show();
  rerender(rail('handbooks', false));
  expect(screen.getByTestId('tab-handbooks').getAttribute('aria-current')).toBe('page');
  rerender(rail('activity', false));
  expect(bottom()).toContain('tab-activity');
  rerender(rail('inbox', false));
  expect(bottom()).not.toContain('tab-activity');
});

test('closed on one of its own pages, Mục khác is marked in its place', () => {
  show('handbooks');
  const more = screen.getByTestId('rail-more');
  expect(more.className).not.toContain('border-cobalt');
  fireEvent.click(more);
  expect(screen.queryByTestId('tab-handbooks')).toBeNull();
  expect(more.className).toContain('border-cobalt');
});

test('a new version is never folded away', () => {
  show('overview', true);
  expect(bottom()).toEqual(['rail-more', 'tab-settings', 'rail-update', 'pause-toggle']);
  fireEvent.click(screen.getByTestId('rail-update'));
  expect(onOpenUpdate).toHaveBeenCalledOnce();
});
