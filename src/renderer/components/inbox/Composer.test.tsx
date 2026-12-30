// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, expect, test, vi } from 'vitest';
import type { AnswerResult } from '../../../core/replies/reply-service';
import { Composer } from './Composer';

afterEach(cleanup);

function setup(result: AnswerResult) {
  const send = vi.fn(async (_text: string, _basedOn: string | null) => result);
  render(<Composer latestMessageId="m-7" send={send} />);
  fireEvent.change(screen.getByTestId('composer-input'), { target: { value: 'Dạ còn ạ' } });
  fireEvent.click(screen.getByTestId('composer-send'));
  return send;
}

test('shows the Vietnamese reason when blocked', async () => {
  setup({ status: 'blocked', reasons: ['phone'] });
  expect(await screen.findByText('Có số điện thoại')).toBeTruthy();
  expect((screen.getByTestId('composer-input') as HTMLTextAreaElement).value).toBe('Dạ còn ạ');
});

test('a block notice goes away when a newer message arrives, keeping the typed text', async () => {
  const send = vi.fn(async () => ({ status: 'blocked' as const, reasons: ['reply_window' as const] }));
  const { rerender } = render(<Composer latestMessageId="m-7" send={send} />);
  fireEvent.change(screen.getByTestId('composer-input'), { target: { value: 'Dạ còn ạ' } });
  fireEvent.click(screen.getByTestId('composer-send'));
  await screen.findByTestId('composer-error');
  rerender(<Composer latestMessageId="m-8" send={send} />);
  expect(screen.queryByTestId('composer-error')).toBeNull();
  expect((screen.getByTestId('composer-input') as HTMLTextAreaElement).value).toBe('Dạ còn ạ');
});

test('shows the stale message', async () => {
  setup({ status: 'stale' });
  expect(await screen.findByText('Khách vừa nhắn thêm, vui lòng đọc lại trước khi gửi')).toBeTruthy();
});

test("shows what Claude is sending right now and keeps the typed text", async () => {
  setup({ status: 'claude_sending', text: 'Dạ size M còn ạ' });
  expect(await screen.findByText('Claude đang gửi câu này cho khách. Xem lại rồi bấm Gửi nếu vẫn cần:')).toBeTruthy();
  expect(screen.getByText('Dạ size M còn ạ')).toBeTruthy();
  expect((screen.getByTestId('composer-input') as HTMLTextAreaElement).value).toBe('Dạ còn ạ');
});

test('clears on queued and sends based on the latest rendered message', async () => {
  const send = setup({ status: 'queued', outboxId: 'o1', outboxIds: ['o1'] });
  await waitFor(() => expect((screen.getByTestId('composer-input') as HTMLTextAreaElement).value).toBe(''));
  expect(send).toHaveBeenCalledWith('Dạ còn ạ', 'm-7');
});

test('character counter appears at 80% of maxLength and stays hidden below it', () => {
  const send = vi.fn(async () => ({ status: 'queued' as const, outboxId: 'o1', outboxIds: ['o1'] }));
  render(<Composer latestMessageId="m-1" send={send} maxLength={100} />);
  const input = screen.getByTestId('composer-input');

  fireEvent.change(input, { target: { value: 'a'.repeat(79) } });
  expect(screen.queryByTestId('composer-counter')).toBeNull();

  fireEvent.change(input, { target: { value: 'a'.repeat(80) } });
  const counter = screen.getByTestId('composer-counter');
  expect(counter.textContent).toBe('80/100');
  expect(counter.className).not.toContain('text-lacquer');

  fireEvent.change(input, { target: { value: 'a'.repeat(100) } });
  expect(screen.getByTestId('composer-counter').textContent).toBe('100/100');
  expect((screen.getByTestId('composer-send') as HTMLButtonElement).disabled).toBe(false);
});

test('blocks sending above maxLength with plain-words reason', () => {
  const send = vi.fn(async () => ({ status: 'queued' as const, outboxId: 'o1', outboxIds: ['o1'] }));
  render(<Composer latestMessageId="m-1" send={send} maxLength={100} />);
  const input = screen.getByTestId('composer-input');

  fireEvent.change(input, { target: { value: 'a'.repeat(101) } });
  const counter = screen.getByTestId('composer-counter');
  expect(counter.textContent).toBe('101/100');
  expect(counter.className).toContain('text-lacquer');
  expect(screen.getByTestId('composer-error').textContent).toContain('Tin nhắn vượt quá giới hạn 100 ký tự của sàn');
  expect((screen.getByTestId('composer-send') as HTMLButtonElement).disabled).toBe(true);

  fireEvent.keyDown(input, { key: 'Enter' });
  expect(send).not.toHaveBeenCalled();
});

test('Shift+Enter does not send and Enter sends; hint and max 6 rows are applied', () => {
  const send = vi.fn(async () => ({ status: 'queued' as const, outboxId: 'o1', outboxIds: ['o1'] }));
  render(<Composer latestMessageId="m-1" send={send} maxLength={600} />);
  const input = screen.getByTestId('composer-input') as HTMLTextAreaElement;

  expect(screen.getByPlaceholderText('Nhập tin trả lời, Enter để gửi')).toBeTruthy();

  fireEvent.change(input, { target: { value: Array.from({ length: 10 }, (_, i) => `dòng ${i + 1}`).join('\n') } });
  expect(input.rows).toBe(6);

  fireEvent.keyDown(input, { key: 'Enter', shiftKey: true });
  expect(send).not.toHaveBeenCalled();

  fireEvent.keyDown(input, { key: 'Enter' });
  expect(send).toHaveBeenCalledTimes(1);
});

test('double-clicking send while pending fires send only once', async () => {
  let resolve!: (r: AnswerResult) => void;
  const send = vi.fn(
    () =>
      new Promise<AnswerResult>((r) => {
        resolve = r;
      }),
  );
  render(<Composer latestMessageId="m-1" send={send} maxLength={600} />);
  fireEvent.change(screen.getByTestId('composer-input'), { target: { value: 'Dạ còn hàng ạ' } });

  const btn = screen.getByTestId('composer-send') as HTMLButtonElement;
  fireEvent.click(btn);
  fireEvent.click(btn);
  expect(send).toHaveBeenCalledTimes(1);
  expect(btn.disabled).toBe(true);

  resolve({ status: 'queued', outboxId: 'o1', outboxIds: ['o1'] });
  await waitFor(() => expect((screen.getByTestId('composer-input') as HTMLTextAreaElement).value).toBe(''));
});

test('says when the person types or clears, not when a saved text is restored or sent', async () => {
  const onTyping = vi.fn();
  const send = vi.fn(async () => ({ status: 'queued' as const, outboxId: 'o1', outboxIds: ['o1'] }));
  render(<Composer latestMessageId="m-1" send={send} initialText="đang gõ dở" onTyping={onTyping} />);
  expect(onTyping).not.toHaveBeenCalled();
  const input = screen.getByTestId('composer-input') as HTMLTextAreaElement;
  fireEvent.change(input, { target: { value: 'Dạ' } });
  fireEvent.change(input, { target: { value: '' } });
  fireEvent.change(input, { target: { value: 'Dạ còn ạ' } });
  expect(onTyping.mock.calls).toEqual([[true], [false], [true]]);
  fireEvent.click(screen.getByTestId('composer-send'));
  await waitFor(() => expect(input.value).toBe(''));
  expect(onTyping).toHaveBeenCalledTimes(3);
});
