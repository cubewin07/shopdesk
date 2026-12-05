// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, expect, test, vi } from 'vitest';
import type { Shop } from '../../../core/domain';
import type { AnswerView, ShopDeskApi } from '../../../shared/ipc';
import { HistoryView } from './HistoryView';

afterEach(cleanup);

const shop = { id: 's1', displayName: 'Shop Hà', platform: 'fake' } as Shop;
const answer = (over: Partial<AnswerView>): AnswerView => ({
  id: 'a1',
  shopId: 's1',
  conversationId: 'c1',
  kind: 'auto',
  question: ['size M còn không ạ'],
  text: 'Dạ còn ạ',
  escalationId: null,
  outboxIds: ['o1'],
  status: 'sent',
  createdAt: new Date().toISOString(),
  shopName: 'Shop Hà',
  buyerName: 'Khách Hà',
  ...over,
});

function mount(items: AnswerView[]) {
  const list = vi.fn(async () => items);
  const correct = vi.fn(async () => {});
  window.shopdesk = { answers: { list, correct }, onEvent: () => () => {} } as unknown as ShopDeskApi;
  const onOpen = vi.fn();
  render(<HistoryView shops={[shop]} onOpenConversation={onOpen} />);
  return { list, correct, onOpen };
}

test('shows rows with kind badges Tự động / Bố duyệt / Bố sửa / Theo lời bố', async () => {
  mount([answer({ id: 'a1', kind: 'auto' }), answer({ id: 'a2', kind: 'approved' }), answer({ id: 'a3', kind: 'edited', status: 'failed' }), answer({ id: 'a4', kind: 'instructed' })]);
  const rows = await screen.findAllByTestId(/^answer-a/);
  expect(rows.map((r) => within(r).getByTestId('answer-kind').textContent)).toEqual(['Tự động', 'Bố duyệt', 'Bố sửa', 'Theo lời bố']);
  expect(within(rows[0]!).getByText('size M còn không ạ')).toBeTruthy();
  expect(within(rows[0]!).getByText('Dạ còn ạ')).toBeTruthy();
  expect(within(rows[2]!).getByText('Gửi lỗi')).toBeTruthy();
});

test('filters call list with shop, kind and period', async () => {
  const { list } = mount([]);
  await waitFor(() => expect(list).toHaveBeenLastCalledWith({ period: '7d' }));
  fireEvent.change(screen.getByTestId('history-shop'), { target: { value: 's1' } });
  fireEvent.change(screen.getByTestId('history-kind'), { target: { value: 'edited' } });
  fireEvent.change(screen.getByTestId('history-period'), { target: { value: 'today' } });
  await waitFor(() => expect(list).toHaveBeenLastCalledWith({ period: 'today', shopId: 's1', kind: 'edited' }));
});

test('clicking a row opens the conversation', async () => {
  const { onOpen } = mount([answer({})]);
  fireEvent.click(await screen.findByTestId('answer-open-a1'));
  expect(onOpen).toHaveBeenCalledWith('c1');
});

test('Chưa đúng asks for the right answer and calls correct', async () => {
  const { correct } = mount([answer({})]);
  fireEvent.click(await screen.findByTestId('answer-wrong-a1'));
  const input = screen.getByTestId('answer-correct-text');
  fireEvent.change(input, { target: { value: 'Dạ size M hết rồi ạ' } });
  fireEvent.click(screen.getByTestId('answer-correct-save'));
  await waitFor(() => expect(correct).toHaveBeenCalledWith('a1', 'Dạ size M hết rồi ạ'));
  expect(await screen.findByText('Đã gửi vào Sổ tay để duyệt')).toBeTruthy();
});

test('empty state', async () => {
  mount([]);
  expect(await screen.findByText('Chưa có câu trả lời nào')).toBeTruthy();
});
