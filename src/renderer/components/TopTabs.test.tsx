// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, test, vi } from 'vitest';
import type { ShopDeskApi } from '../../shared/ipc';
import { TopTabs } from './TopTabs';
import { OverlayProvider } from './ui/overlay';
import { ToastProvider } from './ui/Toast';

afterEach(cleanup);

function setupApi() {
  window.shopdesk = {
    claude: { paused: vi.fn(async () => false), setPaused: vi.fn(async () => {}) },
    onEvent: () => () => {},
  } as unknown as ShopDeskApi;
}

describe('TopTabs', () => {
  test('shows shortcut tooltip on hover for tabs', () => {
    setupApi();
    render(
      <OverlayProvider>
        <ToastProvider>
          <TopTabs active="inbox" onSelect={() => {}} />
        </ToastProvider>
      </OverlayProvider>,
    );

    fireEvent.mouseEnter(screen.getByTestId('tab-inbox'));
    const inboxTip = screen.getByRole('tooltip');
    expect(inboxTip.textContent).toContain('Hộp thư');
    expect(inboxTip.textContent).toContain('⌘1');

    fireEvent.mouseLeave(screen.getByTestId('tab-inbox'));
    fireEvent.mouseEnter(screen.getByTestId('tab-settings'));
    const settingsTip = screen.getByRole('tooltip');
    expect(settingsTip.textContent).toContain('Cài đặt');
    expect(settingsTip.textContent).toContain('⌘7');
  });

  test('pulses the approvals badge once when count increases, not when it decreases', () => {
    setupApi();
    const { rerender } = render(
      <OverlayProvider>
        <ToastProvider>
          <TopTabs active="inbox" onSelect={() => {}} badges={{ approvals: 1 }} />
        </ToastProvider>
      </OverlayProvider>,
    );

    expect(screen.getByTestId('approvals-badge').getAttribute('data-pulsing')).toBeNull();

    rerender(
      <OverlayProvider>
        <ToastProvider>
          <TopTabs active="inbox" onSelect={() => {}} badges={{ approvals: 2 }} />
        </ToastProvider>
      </OverlayProvider>,
    );
    expect(screen.getByTestId('approvals-badge').getAttribute('data-pulsing')).toBe('true');

    rerender(
      <OverlayProvider>
        <ToastProvider>
          <TopTabs active="inbox" onSelect={() => {}} badges={{ approvals: 1 }} />
        </ToastProvider>
      </OverlayProvider>,
    );
    expect(screen.getByTestId('approvals-badge').getAttribute('data-pulsing')).toBeNull();
  });
});
