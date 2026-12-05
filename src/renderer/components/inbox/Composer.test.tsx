// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, expect, test, vi } from 'vitest';
import type { EnqueueResult } from '../../../core/outbox/outbox';
import { Composer } from './Composer';

afterEach(cleanup);

function setup(result: EnqueueResult) {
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

test('shows the stale message', async () => {
  setup({ status: 'stale' });
  expect(await screen.findByText('Khách vừa nhắn thêm, vui lòng đọc lại trước khi gửi')).toBeTruthy();
});

test('clears on queued and sends based on the latest rendered message', async () => {
  const send = setup({ status: 'queued', outboxId: 'o1', outboxIds: ['o1'] });
  await waitFor(() => expect((screen.getByTestId('composer-input') as HTMLTextAreaElement).value).toBe(''));
  expect(send).toHaveBeenCalledWith('Dạ còn ạ', 'm-7');
});
