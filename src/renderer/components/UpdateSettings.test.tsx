// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, expect, test, vi } from 'vitest';
import type { AppEvent } from '../../core/events';
import type { UpdateNotice, UpdatePhase, UpdateState } from '../../core/update/update-flow';
import type { ShopDeskApi } from '../../shared/ipc';
import { UpdateSettings, UpdateToast } from './UpdateSettings';
import { ToastProvider, ToastSlot } from './ui/Toast';

afterEach(cleanup);

const version = { commit: 'b'.repeat(40), changes: ['feat: hai', 'fix: một'] };
const state = (phase: UpdatePhase, over: Partial<UpdateState> = {}): UpdateState => ({ current: { commit: 'a'.repeat(40), date: '2026-12-26T10:00:00Z' }, unsupported: null, phase, ...over });

function api(first: UpdateState, notice: UpdateNotice | null = null) {
  let listener: (e: AppEvent) => void = () => {};
  const update = { state: vi.fn(async () => first), check: vi.fn(async () => {}), start: vi.fn(async () => {}), takeNotice: vi.fn(async () => notice) };
  window.shopdesk = { update, onEvent: (fn: typeof listener) => ((listener = fn), () => {}) } as unknown as ShopDeskApi;
  return { update, send: (s: UpdateState) => act(() => listener({ type: 'update.changed', state: s })) };
}

test('shows the running version and checks on request', async () => {
  const { update, send } = api(state({ kind: 'idle', checkedAt: null }));
  render(<UpdateSettings />);
  expect((await screen.findByTestId('update-version')).textContent).toContain('aaaaaaa');
  expect(screen.queryByTestId('update-start')).toBeNull();
  fireEvent.click(screen.getByTestId('update-check'));
  expect(update.check).toHaveBeenCalledOnce();
  send(state({ kind: 'idle', checkedAt: '2026-12-26T10:00:00Z' }));
  expect(screen.getByText(/đang dùng bản mới nhất/)).toBeTruthy();
});

test('a new version lists its changes; the click starts it and the steps replace the buttons', async () => {
  const { update, send } = api(state({ kind: 'available', version }));
  render(<UpdateSettings />);
  fireEvent.click(await screen.findByRole('button', { name: 'Cập nhật và mở lại' }));
  expect(update.start).toHaveBeenCalledOnce();
  expect(screen.getAllByRole('listitem').map((l) => l.textContent)).toEqual(['feat: hai', 'fix: một']);
  expect(screen.getByText(/Tin đang soạn dở sẽ mất/)).toBeTruthy();
  send(state({ kind: 'updating', version, step: 'finish_sends' }));
  expect(screen.getByRole('status').textContent).toBe('Đang chờ gửi xong tin…');
  expect(screen.queryByRole('button')).toBeNull();
});

test('a failure says what happened and can be tried again', async () => {
  api(state({ kind: 'failed', why: 'sends_busy', version }));
  render(<UpdateSettings />);
  expect((await screen.findByRole('alert')).textContent).toContain('chưa gửi xong');
  expect(screen.getByTestId('update-start')).toBeTruthy();
});

test('pnpm start says why there is no button', async () => {
  api(state({ kind: 'idle', checkedAt: null }, { unsupported: 'dev' }));
  render(<UpdateSettings />);
  expect(await screen.findByText(/bản đang phát triển/)).toBeTruthy();
  expect(screen.queryByRole('button')).toBeNull();
});

test.each([
  ['updated', 'status', 'Đã cập nhật'],
  ['incomplete', 'alert', 'Cập nhật chưa xong'],
] as const)('after the restart: %s', async (notice, role, text) => {
  api(state({ kind: 'idle', checkedAt: null }), notice);
  render(
    <ToastProvider>
      <UpdateToast />
      <ToastSlot />
    </ToastProvider>,
  );
  expect((await screen.findByRole(role)).textContent).toContain(text);
});
