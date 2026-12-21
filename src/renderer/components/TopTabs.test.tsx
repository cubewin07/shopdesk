// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, test, vi } from 'vitest';
import type { ShopDeskApi } from '../../shared/ipc';
import { TopTabs } from './TopTabs';
import { OverlayProvider } from './ui/overlay';
import { ToastProvider } from './ui/Toast';
import { TOOLTIP_DELAY_MS } from './ui/Tooltip';

afterEach(() => {
  cleanup();
  vi.useRealTimers();
});

const rest = () => act(() => void vi.advanceTimersByTime(TOOLTIP_DELAY_MS));

function setupApi() {
  window.shopdesk = {
    claude: { paused: vi.fn(async () => false), setPaused: vi.fn(async () => {}) },
    onEvent: () => () => {},
  } as unknown as ShopDeskApi;
}

describe('TopTabs', () => {
  test('shows the shortcut tooltip once the mouse rests on a tab, and closes it on click', () => {
    vi.useFakeTimers();
    setupApi();
    render(
      <OverlayProvider>
        <ToastProvider>
          <TopTabs active="inbox" onSelect={() => {}} />
        </ToastProvider>
      </OverlayProvider>,
    );

    fireEvent.mouseEnter(screen.getByTestId('tab-inbox'));
    expect(screen.queryByRole('tooltip')).toBeNull();
    rest();
    const inboxTip = screen.getByRole('tooltip');
    expect(inboxTip.textContent).toContain('Hộp thư');
    expect(inboxTip.textContent).toContain('⌘1');

    fireEvent.mouseLeave(screen.getByTestId('tab-inbox'));
    fireEvent.mouseEnter(screen.getByTestId('tab-settings'));
    rest();
    const settingsTip = screen.getByRole('tooltip');
    expect(settingsTip.textContent).toContain('Cài đặt');
    expect(settingsTip.textContent).toContain('⌘7');

    fireEvent.click(screen.getByTestId('tab-settings'));
    expect(screen.queryByRole('tooltip')).toBeNull();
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
