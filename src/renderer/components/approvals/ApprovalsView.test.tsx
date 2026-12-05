// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, expect, test, vi } from 'vitest';
import { escalationReasons } from '../../../shared/labels.vi';
import type { ActResult, EscalationView, ShopDeskApi } from '../../../shared/ipc';
import { ApprovalsView } from './ApprovalsView';

afterEach(cleanup);

const esc: EscalationView = {
  id: 'e1',
  conversationId: 'c1',
  shopId: 's1',
  category: 'returns',
  reason: 'sensitive_topic',
  draftText: 'Dạ shop kiểm tra ạ',
  holdingSent: true,
  holdingDueAt: null,
  basedOnMessageId: null,
  status: 'pending',
  ownerText: null,
  createdAt: new Date(Date.now() - 5 * 60_000).toISOString(),
  resolvedAt: null,
  shopName: 'Shop Hà',
  buyerName: 'Khách Hà',
  lastBuyerTexts: ['em muốn hoàn tiền'],
  orders: [],
};

function mount(items: EscalationView[], result: ActResult = { status: 'done' }) {
  const actFn = vi.fn(async () => result);
  const onChanged = vi.fn();
  window.shopdesk = { escalations: { list: vi.fn(), act: actFn } } as unknown as ShopDeskApi;
  render(<ApprovalsView items={items} onChanged={onChanged} />);
  return { actFn, onChanged };
}

test('a card shows shop, buyer, category, buyer text, draft and holding state', () => {
  mount([esc]);
  const card = screen.getByTestId('escalation-e1');
  expect(card.textContent).toContain('Shop Hà');
  expect(card.textContent).toContain('Khách Hà');
  expect(card.textContent).toContain('Đổi trả/Hoàn tiền');
  expect(card.textContent).toContain('em muốn hoàn tiền');
  expect(card.textContent).toContain('Đã gửi tin giữ khách');
  expect(card.textContent).toContain('Khách nhắc chủ đề nhạy cảm');
  expect(card.textContent).not.toContain('sensitive_topic');
  expect((screen.getByTestId('escalation-text') as HTMLTextAreaElement).value).toBe('Dạ shop kiểm tra ạ');
});

test('Gửi sends the draft', async () => {
  const { actFn, onChanged } = mount([esc]);
  await act(async () => fireEvent.click(screen.getByTestId('esc-send')));
  expect(actFn).toHaveBeenCalledWith('e1', 'send', undefined);
  expect(onChanged).toHaveBeenCalled();
});

test('Sửa is enabled only after editing and sends the new text', async () => {
  const { actFn } = mount([esc]);
  expect((screen.getByTestId('esc-edit') as HTMLButtonElement).disabled).toBe(true);
  fireEvent.change(screen.getByTestId('escalation-text'), { target: { value: 'Dạ shop hoàn tiền cho mình ạ' } });
  expect((screen.getByTestId('esc-send') as HTMLButtonElement).disabled).toBe(true);
  await act(async () => fireEvent.click(screen.getByTestId('esc-edit')));
  expect(actFn).toHaveBeenCalledWith('e1', 'edit', 'Dạ shop hoàn tiền cho mình ạ');
});

test('a blocked result explains why and keeps the card', async () => {
  const { onChanged } = mount([esc], { status: 'blocked', reasons: ['phone'] });
  await act(async () => fireEvent.click(screen.getByTestId('esc-send')));
  expect(screen.getByRole('alert').textContent).toContain('Có số điện thoại');
  expect(screen.getByTestId('escalation-e1')).toBeTruthy();
  expect(onChanged).not.toHaveBeenCalled();
});

test('Bảo Claude needs an instruction', async () => {
  const { actFn } = mount([esc]);
  fireEvent.click(screen.getByTestId('esc-instruct'));
  const confirm = screen.getByTestId('esc-instruct-confirm') as HTMLButtonElement;
  expect(confirm.disabled).toBe(true);
  fireEvent.change(screen.getByTestId('esc-instruct-text'), { target: { value: 'Đồng ý hoàn tiền' } });
  await act(async () => fireEvent.click(confirm));
  expect(actFn).toHaveBeenCalledWith('e1', 'instruct', 'Đồng ý hoàn tiền');
});

test('Bỏ qua ignores', async () => {
  const { actFn } = mount([esc]);
  await act(async () => fireEvent.click(screen.getByTestId('esc-ignore')));
  expect(actFn).toHaveBeenCalledWith('e1', 'ignore', undefined);
});

test('a draft-less escalation can only be edited, instructed or ignored', () => {
  mount([{ ...esc, draftText: null }]);
  expect((screen.getByTestId('esc-send') as HTMLButtonElement).disabled).toBe(true);
});

test('empty state', () => {
  mount([]);
  expect(screen.getByText('Không có gì cần duyệt')).toBeTruthy();
});

test('a draft Claude replaced is shown before it can be sent', () => {
  window.shopdesk = { escalations: { list: vi.fn(), act: vi.fn() } } as unknown as ShopDeskApi;
  const { rerender } = render(<ApprovalsView items={[esc]} onChanged={() => {}} />);
  rerender(<ApprovalsView items={[{ ...esc, draftText: 'Dạ nháp mới ạ' }]} onChanged={() => {}} />);
  expect((screen.getByTestId('escalation-text') as HTMLTextAreaElement).value).toBe('Dạ nháp mới ạ');
});

test("shows 'Gửi tin giữ khách sau 7 phút' and updates each minute", () => {
  vi.useFakeTimers();
  try {
    vi.setSystemTime(new Date('2026-12-05T09:03:00.000Z'));
    mount([{ ...esc, holdingSent: false, holdingDueAt: '2026-12-05T09:10:00.000Z' }]);
    expect(screen.getByTestId('holding-chip').textContent).toBe('Gửi tin giữ khách sau 7 phút');
    act(() => {
      vi.advanceTimersByTime(60_000);
    });
    expect(screen.getByTestId('holding-chip').textContent).toBe('Gửi tin giữ khách sau 6 phút');
    act(() => {
      vi.advanceTimersByTime(7 * 60_000);
    });
    expect(screen.getByTestId('holding-chip').textContent).toBe('Sắp gửi tin giữ khách');
  } finally {
    vi.useRealTimers();
  }
});

test("shows 'Đã gửi tin giữ khách' after it was sent, and 'Không gửi tin giữ khách' without a due time", () => {
  mount([esc, { ...esc, id: 'e2', holdingSent: false, holdingDueAt: null }]);
  expect(screen.getAllByTestId('holding-chip').map((c) => c.textContent)).toEqual(['Đã gửi tin giữ khách', 'Không gửi tin giữ khách']);
});

test("lists the buyer's orders", () => {
  mount([{ ...esc, orders: [{ platformOrderId: '2790', status: 'return_refund', total: 289000, items: 'QUẦN JEAN ×1' }] }]);
  const card = screen.getByTestId('escalation-e1');
  for (const part of ['#2790', 'Trả hàng/Hoàn tiền', '289.000', 'QUẦN JEAN ×1']) expect(card.textContent).toContain(part);
});

test("reasons are in plain words: every code has a label, and Claude's own words show as-is", () => {
  for (const code of ['refused', 'invalid_output', 'api_rejected']) expect(escalationReasons[code]).toBeTruthy();
  mount([{ ...esc, reason: 'api_rejected,khách hỏi giá sỉ' }]);
  const card = screen.getByTestId('escalation-e1');
  expect(card.textContent).toContain(escalationReasons.api_rejected);
  expect(card.textContent).toContain('khách hỏi giá sỉ');
  expect(card.textContent).not.toContain('api_rejected');
});

test('oldest first (order kept from list())', () => {
  mount([esc, { ...esc, id: 'e2' }]);
  expect(screen.getAllByTestId(/^escalation-e/).map((c) => c.dataset.testid)).toEqual(['escalation-e1', 'escalation-e2']);
});

