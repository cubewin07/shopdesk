// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, expect, test, vi } from 'vitest';
import type { UnsentMessage } from '../../../core/outbox/outbox';
import { UnsentMessages } from './UnsentMessages';

afterEach(cleanup);

const unsent = (over: Partial<UnsentMessage> = {}): UnsentMessage => ({
  id: 'o1',
  text: 'Dạ em xem ngay ạ',
  origin: 'human_app',
  status: 'queued',
  error: null,
  createdAt: '2026-12-21T08:00:00.000Z',
  ...over,
});

test('a reply on its way says so', () => {
  render(<UnsentMessages items={[unsent()]} onRetry={vi.fn()} onDismiss={vi.fn()} />);
  expect(screen.getByTestId('unsent-o1').textContent).toContain('Dạ em xem ngay ạ');
  expect(screen.getByTestId('unsent-o1').textContent).toContain('Đang gửi…');
  expect(screen.queryByRole('button', { name: 'Thử lại' })).toBeNull();
});

test('a failed reply says why, and can be retried or dismissed', async () => {
  const onRetry = vi.fn(async () => ({ ok: true as const }));
  const onDismiss = vi.fn();
  render(<UnsentMessages items={[unsent({ status: 'failed', error: 'conversation_locked' })]} onRetry={onRetry} onDismiss={onDismiss} />);
  expect(screen.getByTestId('unsent-o1').textContent).toContain('Chưa gửi được: sàn đã khóa cuộc trò chuyện này');
  fireEvent.click(screen.getByRole('button', { name: 'Thử lại' }));
  await waitFor(() => expect(onRetry).toHaveBeenCalledWith(expect.objectContaining({ id: 'o1' })));
  fireEvent.click(screen.getByRole('button', { name: 'Bỏ' }));
  expect(onDismiss).toHaveBeenCalledWith(expect.objectContaining({ id: 'o1' }));
});

test('a retry the pipeline refuses shows the reason under the reply', async () => {
  const onRetry = vi.fn(async () => ({ ok: false as const, message: 'Khách vừa nhắn thêm, vui lòng đọc lại trước khi gửi' }));
  render(<UnsentMessages items={[unsent({ status: 'failed', error: 'send_failed' })]} onRetry={onRetry} onDismiss={vi.fn()} />);
  expect(screen.getByTestId('unsent-o1').textContent).toContain('sàn không nhận tin');
  fireEvent.click(screen.getByRole('button', { name: 'Thử lại' }));
  expect(await screen.findByText('Khách vừa nhắn thêm, vui lòng đọc lại trước khi gửi')).toBeTruthy();
});

test("Claude's undelivered reply is labelled Claude; an unknown cause still reads in Vietnamese", () => {
  render(<UnsentMessages items={[unsent({ origin: 'ai_auto', status: 'failed', error: 'weird_platform_code' })]} onRetry={vi.fn()} onDismiss={vi.fn()} />);
  expect(screen.getByTestId('unsent-o1').textContent).toContain('Claude');
  expect(screen.getByTestId('unsent-o1').textContent).toContain('Chưa gửi được: sàn không nhận tin');
});

test('shadow week: a dry-run reply is grey, says it was not sent, and can only be put aside', () => {
  const onDismiss = vi.fn();
  render(<UnsentMessages items={[unsent({ status: 'failed', error: 'dry_run' })]} onRetry={vi.fn()} onDismiss={onDismiss} />);
  const bubble = screen.getByTestId('unsent-o1');
  expect(bubble.getAttribute('data-status')).toBe('dry_run');
  expect(bubble.textContent).toContain('Chạy thử: chưa gửi cho khách');
  expect(bubble.textContent).not.toContain('Chưa gửi được');
  expect(screen.queryByRole('button', { name: 'Thử lại' })).toBeNull();
  fireEvent.click(screen.getByRole('button', { name: 'Bỏ' }));
  expect(onDismiss).toHaveBeenCalled();
});
