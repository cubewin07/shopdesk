// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import { Rail } from './Rail';
import { OverlayProvider } from './ui/overlay';
import { ToastProvider } from './ui/Toast';

const noop = () => {};
const onOpenFeedback = vi.fn();
const onOpenUpdate = vi.fn();

function show(updateReady = false) {
  render(
    <OverlayProvider>
      <ToastProvider>
        <Rail
          shops={[]}
          activeTab="overview"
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
    </OverlayProvider>,
  );
}

const testIds = (group: string) =>
  within(screen.getByRole('group', { name: group }))
    .getAllByRole('button')
    .map((b) => b.dataset.testid);

beforeEach(() => {
  vi.stubGlobal('shopdesk', undefined);
  (window as unknown as { shopdesk: unknown }).shopdesk = { claude: { paused: async () => false, setPaused: async () => {} }, onEvent: () => noop };
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  vi.clearAllMocks();
});

test('the pause switch is with Claude, and Góp ý with the app', () => {
  show();
  expect(testIds('Claude')).toEqual(['tab-history', 'tab-handbooks', 'pause-toggle']);
  expect(testIds('ShopDesk')).toEqual(['tab-activity', 'tab-settings', 'open-feedback']);
  fireEvent.click(screen.getByTestId('open-feedback'));
  expect(onOpenFeedback).toHaveBeenCalledOnce();
});

test('a new version is offered in the app group', () => {
  show(true);
  expect(testIds('ShopDesk')).toEqual(['tab-activity', 'tab-settings', 'open-feedback', 'rail-update']);
  fireEvent.click(screen.getByTestId('rail-update'));
  expect(onOpenUpdate).toHaveBeenCalledOnce();
});

test('every row in the lower groups has an icon', () => {
  show(true);
  for (const group of ['Claude', 'ShopDesk']) {
    for (const b of within(screen.getByRole('group', { name: group })).getAllByRole('button')) expect(b.querySelector('svg'), b.dataset.testid).not.toBeNull();
  }
});
