// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import { PAGE_NAMES, type FeedbackResult } from '../../core/feedback/feedback';
import type { ShopDeskApi } from '../../shared/ipc';
import { vi as text } from '../i18n/vi';
import { FeedbackDialog } from './FeedbackDialog';
import { OverlayProvider } from './ui/overlay';
import { ToastProvider, ToastSlot } from './ui/Toast';

const send = vi.fn(async (): Promise<FeedbackResult> => ({ ok: true, number: 18, labelled: true }));
const open = vi.fn(async () => {});
const onClose = vi.fn();

beforeEach(() => {
  vi.clearAllMocks();
  window.shopdesk = { feedback: { context: async () => ({ commit: '17f175d'.padEnd(40, '0'), macos: '27.2' }), send, open } } as unknown as ShopDeskApi;
});
afterEach(cleanup);

const ui = (isOpen = true) => (
  <OverlayProvider>
    <ToastProvider>
      <FeedbackDialog open={isOpen} page="inbox" onClose={onClose} />
      <ToastSlot />
    </ToastProvider>
  </OverlayProvider>
);
const fill = () => {
  fireEvent.change(screen.getByLabelText('Tiêu đề'), { target: { value: 'Lỗi gửi' } });
  fireEvent.change(screen.getByLabelText('Mô tả'), { target: { value: 'Tin vẫn chờ' } });
};
const submit = () => fireEvent.click(screen.getByRole('button', { name: 'Gửi' }));

test('sends the chosen type and links to the issue', async () => {
  render(ui());
  await screen.findByText('Bản 17f175d, macOS 27.2, Hộp thư');
  screen.getByText(/công khai trên GitHub/);
  fireEvent.click(screen.getByRole('radio', { name: 'Muốn thay đổi' }));
  fill();
  submit();
  await screen.findByText('Đã gửi góp ý #18');
  fireEvent.click(screen.getByRole('button', { name: 'Xem' }));
  expect(send).toHaveBeenCalledExactlyOnceWith({ kind: 'change', title: 'Lỗi gửi', description: 'Tin vẫn chờ', includeContext: true, page: 'inbox' });
  expect(open).toHaveBeenCalledWith(18);
  expect(onClose).toHaveBeenCalledTimes(1);
});

test('the version and page can be left out', async () => {
  render(ui());
  fireEvent.click(screen.getByRole('checkbox'));
  fill();
  submit();
  await waitFor(() => expect(send).toHaveBeenCalledWith(expect.objectContaining({ includeContext: false })));
});

test('nothing is sent without a title and a description', () => {
  render(ui());
  submit();
  expect(screen.getByRole('alert').textContent).toBe(text.feedback.required);
  expect(send).not.toHaveBeenCalled();
});

test('a second click while sending does nothing', async () => {
  let answer: (r: FeedbackResult) => void = () => {};
  send.mockImplementationOnce(() => new Promise((r) => (answer = r)));
  render(ui());
  fill();
  const form = screen.getByLabelText('Tiêu đề').closest('form')!;
  fireEvent.submit(form);
  fireEvent.submit(form);
  expect(send).toHaveBeenCalledTimes(1);
  answer({ ok: true, number: 1, labelled: true });
  await waitFor(() => expect(onClose).toHaveBeenCalled());
});

test('a failure gives its reason and keeps the text, also after closing', async () => {
  send.mockResolvedValueOnce({ ok: false, why: 'logged_out' });
  const { rerender } = render(ui());
  fill();
  submit();
  expect((await screen.findByRole('alert')).textContent).toContain('gh auth login');
  expect(onClose).not.toHaveBeenCalled();
  rerender(ui(false));
  rerender(ui());
  expect((screen.getByLabelText('Tiêu đề') as HTMLInputElement).value).toBe('Lỗi gửi');
  expect(screen.queryByRole('alert')).toBeNull();
});

test('names the contact detail that has to go, and an unexpected error is unclear', async () => {
  send.mockResolvedValueOnce({ ok: false, why: 'contact', match: '0912345678' });
  render(ui());
  fill();
  submit();
  expect((await screen.findByRole('alert')).textContent).toContain('0912345678');
  send.mockRejectedValueOnce(new Error('boom'));
  submit();
  await screen.findByText(text.feedback.failed.unclear);
});

test('says when the label is missing', async () => {
  send.mockResolvedValueOnce({ ok: true, number: 19, labelled: false });
  render(ui());
  fill();
  submit();
  await screen.findByText(text.feedback.unlabelled);
});

test('issues call the pages what the app calls them', () => {
  expect(PAGE_NAMES).toMatchObject(text.tabs);
});
