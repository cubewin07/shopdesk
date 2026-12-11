// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { afterEach, expect, test, vi } from 'vitest';
import type { Shop } from '../../core/domain';
import { ShopsSection } from './SettingsView';
import { ToastProvider } from './ui/Toast';

afterEach(cleanup);

const shop = { id: 's1', displayName: 'Gia Dụng Minh Phát', platform: 'shopee', mode: 'draft_only', status: 'active' } as Shop;

test("each shop's Claude mode is a segmented control with a hint for the chosen mode", () => {
  const onSetMode = vi.fn();
  render(
    <ToastProvider>
      <ShopsSection shops={[shop]} onSetMode={onSetMode} onRemove={() => {}} />
    </ToastProvider>,
  );
  const group = screen.getByRole('radiogroup', { name: 'Chế độ Claude' });
  expect(within(group).getByRole('radio', { name: 'Chỉ soạn nháp' }).getAttribute('aria-checked')).toBe('true');
  expect(screen.getByText(/bạn duyệt rồi mới gửi/)).toBeTruthy();

  fireEvent.click(within(group).getByRole('radio', { name: 'Tự động' }));
  expect(onSetMode).toHaveBeenCalledWith('s1', 'auto');
  expect(screen.getByRole('status').textContent).toContain('Gia Dụng Minh Phát');
});
