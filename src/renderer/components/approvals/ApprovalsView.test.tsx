// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, expect, test, vi } from 'vitest';
import { escalationReasons } from '../../../shared/labels.vi';
import type { ActResult, EscalationView, ShopDeskApi } from '../../../shared/ipc';
import { ToastProvider } from '../ui/Toast';
import { ApprovalsView } from './ApprovalsView';

afterEach(() => {
  cleanup();
  vi.useRealTimers();
});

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
  const view = render(
    <ToastProvider>
      <ApprovalsView items={items} onChanged={onChanged} />
    </ToastProvider>,
  );
  return {
    actFn,
    onChanged,
    ...view,
    rerender: (nextItems: EscalationView[]) =>
      view.rerender(
        <ToastProvider>
          <ApprovalsView items={nextItems} onChanged={onChanged} />
        </ToastProvider>,
      ),
  };
}

test('a card opens its whole conversation', () => {
  window.shopdesk = { escalations: { list: vi.fn(), act: vi.fn() } } as unknown as ShopDeskApi;
  const open = vi.fn();
  render(
    <ToastProvider>
      <ApprovalsView items={[esc]} onChanged={() => {}} onOpenConversation={open} />
    </ToastProvider>,
  );
  fireEvent.click(screen.getByTestId('esc-open-conversation'));
  expect(open).toHaveBeenCalledWith('c1');
});

test('a card shows plain headline, shop, buyer, secondary reason, buyer text, draft and holding state', () => {
  mount([esc]);
  const card = screen.getByTestId('escalation-e1');
  expect(card.textContent).toContain('Khách muốn đổi trả / hoàn tiền');
  expect(card.textContent).toContain('Shop Hà');
  expect(card.textContent).toContain('Khách Hà');
  expect(card.textContent).toContain('em muốn hoàn tiền');
  expect(card.textContent).toContain('Đã gửi tin giữ khách');
  expect(card.textContent).toContain('Khách nhắc chủ đề nhạy cảm');
  expect(card.textContent).not.toContain('sensitive_topic');
  expect((screen.getByTestId('escalation-text') as HTMLTextAreaElement).value).toBe('Dạ shop kiểm tra ạ');
});

test('smart primary button sends draft when unchanged, switches to Gửi bản đã sửa when edited, and Hoàn tác sửa reverts', async () => {
  const { actFn, onChanged } = mount([esc]);
  const primary = screen.getByTestId('esc-send') as HTMLButtonElement;
  expect(primary.textContent).toContain('Gửi');
  expect(primary.textContent).not.toContain('Gửi bản đã sửa');
  expect(screen.queryByTestId('esc-revert')).toBeNull();

  const textarea = screen.getByTestId('escalation-text') as HTMLTextAreaElement;
  fireEvent.change(textarea, { target: { value: 'Dạ shop hoàn tiền cho mình ạ' } });
  expect(primary.textContent).toContain('Gửi bản đã sửa');
  expect(primary.disabled).toBe(false);

  const revert = screen.getByTestId('esc-revert');
  fireEvent.click(revert);
  expect(textarea.value).toBe('Dạ shop kiểm tra ạ');
  expect(screen.queryByTestId('esc-revert')).toBeNull();
  expect(primary.textContent).not.toContain('Gửi bản đã sửa');

  fireEvent.change(textarea, { target: { value: '   ' } });
  expect(primary.disabled).toBe(true);

  fireEvent.change(textarea, { target: { value: 'Dạ shop hoàn tiền cho mình ạ' } });
  await act(async () => fireEvent.click(primary));
  expect(actFn).toHaveBeenCalledWith('e1', 'edit', 'Dạ shop hoàn tiền cho mình ạ');
  expect(onChanged).toHaveBeenCalled();
  expect(screen.getByRole('status').textContent).toContain('Đã gửi bản đã sửa');
});

test('Gửi sends the unchanged draft', async () => {
  const { actFn, onChanged } = mount([esc]);
  await act(async () => fireEvent.click(screen.getByTestId('esc-send')));
  expect(actFn).toHaveBeenCalledWith('e1', 'send', undefined);
  expect(onChanged).toHaveBeenCalled();
  expect(screen.getByRole('status').textContent).toContain('Đã gửi cho khách');
});

test('double-clicking Gửi while busy only triggers one act call', async () => {
  let resolveAct!: (r: ActResult) => void;
  const actFn = vi.fn(
    () =>
      new Promise<ActResult>((resolve) => {
        resolveAct = resolve;
      }),
  );
  const onChanged = vi.fn();
  window.shopdesk = { escalations: { list: vi.fn(), act: actFn } } as unknown as ShopDeskApi;
  render(
    <ToastProvider>
      <ApprovalsView items={[esc]} onChanged={onChanged} />
    </ToastProvider>,
  );

  const primary = screen.getByTestId('esc-send') as HTMLButtonElement;
  act(() => {
    fireEvent.click(primary);
    fireEvent.click(primary);
  });
  expect(primary.disabled).toBe(true);
  expect(actFn).toHaveBeenCalledTimes(1);

  await act(async () => {
    resolveAct({ status: 'done' });
  });
  expect(onChanged).toHaveBeenCalledTimes(1);
});

test('⌘Enter in draft textarea triggers the primary action (send or edit) while plain Enter does not', async () => {
  const { actFn, unmount } = mount([esc]);
  const textarea = screen.getByTestId('escalation-text');

  await act(async () => {
    fireEvent.keyDown(textarea, { key: 'Enter' });
  });
  expect(actFn).not.toHaveBeenCalled();

  await act(async () => {
    fireEvent.keyDown(textarea, { key: 'Enter', metaKey: true });
  });
  expect(actFn).toHaveBeenCalledWith('e1', 'send', undefined);

  unmount();
  const editedMount = mount([esc]);
  const editedTextarea = screen.getByTestId('escalation-text');
  fireEvent.change(editedTextarea, { target: { value: 'Dạ shop hỗ trợ đổi mới ạ' } });
  await act(async () => {
    fireEvent.keyDown(editedTextarea, { key: 'Enter', metaKey: true });
  });
  expect(editedMount.actFn).toHaveBeenCalledWith('e1', 'edit', 'Dạ shop hỗ trợ đổi mới ạ');
});

test('a blocked result explains why and keeps the card', async () => {
  const { onChanged } = mount([esc], { status: 'blocked', reasons: ['phone'] });
  await act(async () => fireEvent.click(screen.getByTestId('esc-send')));
  expect(screen.getByRole('alert').textContent).toContain('Có số điện thoại');
  expect(screen.getByTestId('escalation-e1')).toBeTruthy();
  expect(onChanged).not.toHaveBeenCalled();
  expect(screen.queryByRole('status')).toBeNull();
});

test('escalation resolved elsewhere removes card on rerender and acting on it shows invalid message without crashing', async () => {
  const { onChanged, rerender } = mount([esc], { status: 'invalid', error: 'not_pending' });
  await act(async () => fireEvent.click(screen.getByTestId('esc-send')));
  expect(screen.getByRole('alert').textContent).toContain('Mục này đã được xử lý');
  expect(onChanged).not.toHaveBeenCalled();

  rerender([]);
  expect(screen.queryByTestId('escalation-e1')).toBeNull();
  expect(screen.getByText('Không có gì cần duyệt')).toBeTruthy();
});

test('Bảo Claude needs an instruction', async () => {
  const { actFn } = mount([esc]);
  fireEvent.click(screen.getByTestId('esc-instruct'));
  const confirm = screen.getByTestId('esc-instruct-confirm') as HTMLButtonElement;
  expect(confirm.disabled).toBe(true);
  fireEvent.change(screen.getByTestId('esc-instruct-text'), { target: { value: 'Đồng ý hoàn tiền' } });
  await act(async () => fireEvent.click(confirm));
  expect(actFn).toHaveBeenCalledWith('e1', 'instruct', 'Đồng ý hoàn tiền');
  expect(screen.getByRole('status').textContent).toContain('Đã chuyển lời dặn cho Claude');
});

test('Bỏ qua asks for ConfirmDialog confirmation before ignoring', async () => {
  vi.useFakeTimers();
  const { actFn } = mount([esc]);
  fireEvent.click(screen.getByTestId('esc-ignore'));
  expect(actFn).not.toHaveBeenCalled();

  const dialog = screen.getByRole('dialog');
  expect(dialog.textContent).toContain('Bỏ qua?');
  expect(dialog.textContent).toContain('Khách sẽ không nhận gì.');

  fireEvent.click(screen.getByRole('button', { name: 'Không' }));
  expect(actFn).not.toHaveBeenCalled();
  act(() => {
    vi.advanceTimersByTime(150);
  });
  expect(screen.queryByRole('dialog')).toBeNull();

  fireEvent.click(screen.getByTestId('esc-ignore'));
  await act(async () => fireEvent.click(screen.getByTestId('esc-ignore-confirm')));
  expect(actFn).toHaveBeenCalledWith('e1', 'ignore', undefined);
  expect(screen.getByRole('status').textContent).toContain('Đã bỏ qua');
});

test('a draft-less escalation starts disabled and can be written without showing Hoàn tác sửa', async () => {
  const { actFn } = mount([{ ...esc, draftText: null }]);
  const primary = screen.getByTestId('esc-send') as HTMLButtonElement;
  expect(primary.disabled).toBe(true);

  fireEvent.change(screen.getByTestId('escalation-text'), { target: { value: 'Dạ shop kiểm tra ngay ạ' } });
  expect(primary.disabled).toBe(false);
  expect(primary.textContent).toContain('Gửi bản đã sửa');
  expect(screen.queryByTestId('esc-revert')).toBeNull();

  await act(async () => fireEvent.click(primary));
  expect(actFn).toHaveBeenCalledWith('e1', 'edit', 'Dạ shop kiểm tra ngay ạ');
});

test('empty state', () => {
  mount([]);
  expect(screen.getByText('Không có gì cần duyệt')).toBeTruthy();
});

test('a draft Claude replaced is shown before it can be sent', () => {
  const { rerender } = mount([esc]);
  rerender([{ ...esc, draftText: 'Dạ nháp mới ạ' }]);
  expect((screen.getByTestId('escalation-text') as HTMLTextAreaElement).value).toBe('Dạ nháp mới ạ');
});

test('holding countdown shows thin progress bar, refreshes every 15s, and updates minutes', () => {
  vi.useFakeTimers();
  vi.setSystemTime(new Date('2026-12-05T09:03:00.000Z'));
  mount([
    {
      ...esc,
      createdAt: '2026-12-05T09:00:00.000Z',
      holdingSent: false,
      holdingDueAt: '2026-12-05T09:10:00.000Z',
    },
  ]);

  expect(screen.getByTestId('holding-chip').textContent).toBe('Gửi tin giữ khách sau 7 phút');
  expect(screen.getByTestId('holding-progress').getAttribute('aria-valuenow')).toBe('30');

  act(() => {
    vi.advanceTimersByTime(15_000);
  });
  expect(screen.getByTestId('holding-progress').getAttribute('aria-valuenow')).toBe('33');

  act(() => {
    vi.advanceTimersByTime(45_000);
  });
  expect(screen.getByTestId('holding-chip').textContent).toBe('Gửi tin giữ khách sau 6 phút');

  act(() => {
    vi.advanceTimersByTime(6 * 60_000);
  });
  expect(screen.getByTestId('holding-chip').textContent).toBe('Sắp gửi tin giữ khách');
  expect(screen.getByTestId('holding-progress').getAttribute('aria-valuenow')).toBe('100');
});

test("shows 'Đã gửi tin giữ khách' after it was sent, and 'Không gửi tin giữ khách' without a due time", () => {
  mount([esc, { ...esc, id: 'e2', holdingSent: false, holdingDueAt: null }]);
  expect(screen.getAllByTestId('holding-chip').map((c) => c.textContent)).toEqual(['Đã gửi tin giữ khách', 'Không gửi tin giữ khách']);
  expect(screen.queryByTestId('holding-progress')).toBeNull();
});

test('acted card collapses out over 180ms before unmounting', async () => {
  vi.useFakeTimers();
  const { rerender, onChanged } = mount([esc]);
  await act(async () => fireEvent.click(screen.getByTestId('esc-send')));
  expect(onChanged).toHaveBeenCalled();

  rerender([]);
  const card = screen.getByTestId('escalation-e1');
  expect(card.dataset.exiting).toBe('true');

  act(() => {
    vi.advanceTimersByTime(180);
  });
  expect(screen.queryByTestId('escalation-e1')).toBeNull();
});

test("lists the buyer's orders", () => {
  mount([{ ...esc, orders: [{ platformOrderId: '2790', status: 'return_refund', total: 289000, items: 'CHẢO CHỐNG DÍNH ×1' }] }]);
  const card = screen.getByTestId('escalation-e1');
  for (const part of ['#2790', 'Trả hàng/Hoàn tiền', '289.000', 'CHẢO CHỐNG DÍNH ×1']) expect(card.textContent).toContain(part);
});

test('an order whose total is not known says so', () => {
  mount([{ ...esc, orders: [{ platformOrderId: '2790', status: 'to_ship', total: 0, items: 'CHẢO ×1' }] }]);
  expect(screen.getByTestId('escalation-e1').textContent).toContain('CHẢO ×1Chưa rõ');
});

test('long spaceless Vietnamese buyer text and order items render cleanly with wrap styling', () => {
  const longText = 'chaochongdinhvanda28cmkhongcodauvaikhachhoirathoaimai'.repeat(2);
  const longItem = 'BONOIINOX3DAYCAOCAPCHONGDINHCHIUHIEUDUNGCHOmoiloaibeptu'.repeat(2);
  mount([
    {
      ...esc,
      lastBuyerTexts: [longText],
      orders: [{ platformOrderId: '2791', status: 'shipping', total: 499000, items: longItem }],
    },
  ]);
  const card = screen.getByTestId('escalation-e1');
  expect(card.textContent).toContain(longText);
  expect(card.textContent).toContain(longItem);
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
