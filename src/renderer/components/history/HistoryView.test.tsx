// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, expect, test, vi } from 'vitest';
import type { Shop } from '../../../core/domain';
import type { AnswerView, ShopDeskApi } from '../../../shared/ipc';
import { ToastProvider } from '../ui/Toast';
import { HistoryView } from './HistoryView';

afterEach(() => {
  cleanup();
  vi.useRealTimers();
});

const shop = { id: 's1', displayName: 'Shop Hà', platform: 'shopee' } as Shop;
const answer = (over: Partial<AnswerView>): AnswerView => ({
  id: 'a1',
  shopId: 's1',
  conversationId: 'c1',
  kind: 'auto',
  question: ['Chảo vân đá 28cm dùng được bếp từ không shop?'],
  text: 'Dạ chảo vân đá dùng được bếp từ ạ',
  escalationId: null,
  outboxIds: ['o1'],
  status: 'sent',
  createdAt: new Date().toISOString(),
  shopName: 'Shop Hà',
  buyerName: 'Khách Hà',
  ...over,
});

function mount(items: AnswerView[], correctImpl?: () => Promise<void>) {
  const list = vi.fn(async () => items);
  const correct = vi.fn(correctImpl ?? (async () => {}));
  window.shopdesk = { answers: { list, correct }, onEvent: () => () => {} } as unknown as ShopDeskApi;
  const onOpen = vi.fn();
  render(
    <ToastProvider>
      <HistoryView shops={[shop]} onOpenConversation={onOpen} />
    </ToastProvider>,
  );
  return { list, correct, onOpen };
}

test('shows collapsed rows with kind badge, buyer, shop badge, status and clamped answer; expands on click', async () => {
  mount([
    answer({ id: 'a1', kind: 'auto' }),
    answer({ id: 'a2', kind: 'approved' }),
    answer({ id: 'a3', kind: 'edited', status: 'failed' }),
    answer({ id: 'a4', kind: 'instructed' }),
  ]);
  const rows = await screen.findAllByTestId(/^answer-a/);
  expect(rows.map((r) => within(r).getByTestId('answer-kind').textContent)).toEqual(['Tự động', 'Bố duyệt', 'Bố sửa', 'Theo lời bố']);
  expect(within(rows[0]!).getByText('Khách Hà')).toBeTruthy();
  expect(within(rows[0]!).getByText('Shop Hà')).toBeTruthy();
  expect(within(rows[0]!).getByText('Dạ chảo vân đá dùng được bếp từ ạ').className).toContain('line-clamp-2');
  expect(within(rows[2]!).getByText('Gửi lỗi')).toBeTruthy();

  // Question and action buttons are collapsed until clicked
  expect(within(rows[0]!).queryByText('Chảo vân đá 28cm dùng được bếp từ không shop?')).toBeNull();
  expect(within(rows[0]!).queryByTestId('answer-open-a1')).toBeNull();

  const toggle = within(rows[0]!).getByTestId('answer-toggle-a1');
  expect(toggle.getAttribute('aria-expanded')).toBe('false');
  fireEvent.click(toggle);
  expect(toggle.getAttribute('aria-expanded')).toBe('true');
  expect(within(rows[0]!).getByText('Chảo vân đá 28cm dùng được bếp từ không shop?')).toBeTruthy();
  expect(within(rows[0]!).getByTestId('answer-open-a1')).toBeTruthy();
  expect(within(rows[0]!).getByTestId('answer-wrong-a1')).toBeTruthy();

  fireEvent.click(toggle);
  expect(toggle.getAttribute('aria-expanded')).toBe('false');
  expect(within(rows[0]!).queryByTestId('answer-open-a1')).toBeNull();
});

test('filters call list with shop, kind and period', async () => {
  const { list } = mount([]);
  await waitFor(() => expect(list).toHaveBeenLastCalledWith({ period: '7d' }));
  fireEvent.change(screen.getByTestId('history-shop'), { target: { value: 's1' } });
  fireEvent.change(screen.getByTestId('history-kind'), { target: { value: 'edited' } });
  fireEvent.change(screen.getByTestId('history-period'), { target: { value: 'today' } });
  await waitFor(() => expect(list).toHaveBeenLastCalledWith({ period: 'today', shopId: 's1', kind: 'edited' }));
});

test('expanding a row and clicking open conversation calls onOpenConversation', async () => {
  const { onOpen } = mount([answer({})]);
  fireEvent.click(await screen.findByTestId('answer-toggle-a1'));
  fireEvent.click(screen.getByTestId('answer-open-a1'));
  expect(onOpen).toHaveBeenCalledWith('c1');
});

test('Chưa đúng opens a Dialog with buyer question, Claude answer and textarea, calls correct once, and shows toast', async () => {
  let resolveCorrect!: () => void;
  const { correct } = mount(
    [answer({})],
    () =>
      new Promise<void>((resolve) => {
        resolveCorrect = resolve;
      }),
  );

  fireEvent.click(await screen.findByTestId('answer-toggle-a1'));
  fireEvent.click(screen.getByTestId('answer-wrong-a1'));

  const dialog = screen.getByRole('dialog');
  expect(dialog.textContent).toContain('Chảo vân đá 28cm dùng được bếp từ không shop?');
  expect(dialog.textContent).toContain('Dạ chảo vân đá dùng được bếp từ ạ');

  const saveBtn = within(dialog).getByTestId('answer-correct-save') as HTMLButtonElement;
  expect(saveBtn.disabled).toBe(true);

  const textarea = within(dialog).getByTestId('answer-correct-text') as HTMLTextAreaElement;
  expect(textarea.tagName).toBe('TEXTAREA');
  fireEvent.change(textarea, { target: { value: 'Dạ chảo đáy từ dùng được mọi loại bếp từ ạ' } });
  expect(saveBtn.disabled).toBe(false);

  // Double-click only sends once
  act(() => {
    fireEvent.click(saveBtn);
    fireEvent.click(saveBtn);
  });
  expect(correct).toHaveBeenCalledTimes(1);
  expect(correct).toHaveBeenCalledWith('a1', 'Dạ chảo đáy từ dùng được mọi loại bếp từ ạ');

  await act(async () => {
    resolveCorrect();
  });

  await waitFor(() => expect(screen.getByRole('status').textContent).toContain('Đã gửi đề xuất vào Sổ tay'));
  expect(await screen.findByText('Đã gửi vào Sổ tay để duyệt')).toBeTruthy();
});

test('Chưa đúng dialog shows error inline without toast if saving fails', async () => {
  const { correct } = mount([answer({})], async () => {
    throw new Error('save failed');
  });

  fireEvent.click(await screen.findByTestId('answer-toggle-a1'));
  fireEvent.click(screen.getByTestId('answer-wrong-a1'));
  fireEvent.change(screen.getByTestId('answer-correct-text'), { target: { value: 'Câu trả lời đúng' } });

  await act(async () => {
    fireEvent.click(screen.getByTestId('answer-correct-save'));
  });

  expect(correct).toHaveBeenCalledTimes(1);
  expect(screen.getByRole('alert').textContent).toContain('Không gửi được đề xuất, vui lòng thử lại');
  expect(screen.queryByRole('status')).toBeNull();
});

test('long spaceless Vietnamese text renders cleanly without throwing', async () => {
  const longText = 'chaochongdinhvanda28cmdungduocbeptukhongshopvagiabaonhieuahientaicohangkhong'.repeat(2);
  mount([answer({ question: [longText], text: longText })]);
  fireEvent.click(await screen.findByTestId('answer-toggle-a1'));
  expect(screen.getAllByText(longText).length).toBeGreaterThanOrEqual(2);
});

test('empty state', async () => {
  mount([]);
  expect(await screen.findByText('Chưa có câu trả lời nào')).toBeTruthy();
});
