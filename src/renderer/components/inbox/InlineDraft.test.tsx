// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, expect, test, vi } from 'vitest';
import type { ActResult, EscalationView, ShopDeskApi } from '../../../shared/ipc';
import { ToastProvider } from '../ui/Toast';
import { InlineDraft } from './InlineDraft';

afterEach(cleanup);

const base: EscalationView = {
  id: 'e1',
  shopId: 's1',
  shopName: 'Shop thử',
  conversationId: 'c1',
  buyerName: 'Khách Hà',
  category: 'returns',
  reason: 'sensitive_topic',
  draftText: 'Dạ shop kiểm tra giúp mình ngay ạ',
  basedOnMessageId: null,
  ownerText: null,
  resolvedAt: null,
  status: 'pending',
  holdingSent: false,
  holdingDueAt: new Date(Date.now() + 8 * 60_000).toISOString(),
  createdAt: new Date(Date.now() - 2 * 60_000).toISOString(),
  lastBuyerTexts: ['chảo bị bong lớp chống dính, em muốn hoàn tiền'],
  orders: [],
};

function mount(item: EscalationView = base, result: ActResult = { status: 'done' }) {
  const actFn = vi.fn(async () => result);
  const onActed = vi.fn();
  const onWriteOwn = vi.fn();
  window.shopdesk = { escalations: { list: vi.fn(), act: actFn } } as unknown as ShopDeskApi;
  const view = render(
    <ToastProvider>
      <InlineDraft item={item} onActed={onActed} onWriteOwn={onWriteOwn} />
    </ToastProvider>,
  );
  return { actFn, onActed, onWriteOwn, ...view };
}

test('renders plain headline, reason, holding countdown, editable draft, and buttons', () => {
  mount();
  const card = screen.getByTestId('inline-draft');
  expect(card.textContent).toContain('Khách muốn đổi trả / hoàn tiền');
  expect(card.textContent).toContain('Khách nhắc chủ đề nhạy cảm');
  // Said once, in the box's own heading, with Claude's reason one hover away; the countdown is plain words, without a bar.
  expect(card.textContent).toMatch(/^Claude soạn sẵn/);
  expect(screen.queryByTestId('holding-progress')).toBeNull();
  expect(screen.getByTestId('holding-chip').textContent).toMatch(/Gửi tin giữ khách sau \d+ phút/);
  expect((screen.getByTestId('escalation-text') as HTMLTextAreaElement).value).toBe('Dạ shop kiểm tra giúp mình ngay ạ');
  expect(screen.getByTestId('esc-send').textContent).toContain('Gửi');
  expect(screen.getByTestId('esc-instruct').textContent).toBe('Bảo Claude…');
  expect(screen.getByTestId('inline-draft-write-own').textContent).toBe('Tự viết');
});

test('Gửi unchanged calls act(send), calls onActed, and shows success toast', async () => {
  const { actFn, onActed } = mount();
  await act(async () => fireEvent.click(screen.getByTestId('esc-send')));
  expect(actFn).toHaveBeenCalledWith('e1', 'send', undefined);
  expect(onActed).toHaveBeenCalledTimes(1);
  expect(screen.getByRole('status').textContent).toContain('Đã gửi cho khách');
});

test('editing switches primary button to Gửi bản đã sửa and ⌘Enter calls act(edit, text)', async () => {
  const { actFn, onActed } = mount();
  const textarea = screen.getByTestId('escalation-text');
  fireEvent.change(textarea, { target: { value: 'Dạ shop đổi chảo mới cho mình ạ' } });

  const primary = screen.getByTestId('esc-send');
  expect(primary.textContent).toContain('Gửi bản đã sửa');
  expect(screen.getByTestId('esc-revert')).toBeTruthy();

  await act(async () => fireEvent.keyDown(textarea, { key: 'Enter', metaKey: true }));
  expect(actFn).toHaveBeenCalledWith('e1', 'edit', 'Dạ shop đổi chảo mới cho mình ạ');
  expect(onActed).toHaveBeenCalledTimes(1);
  expect(screen.getByRole('status').textContent).toContain('Đã gửi bản đã sửa');
});

test('double-clicking primary button while pending acts only once', async () => {
  let resolve!: (r: ActResult) => void;
  const actFn = vi.fn(
    () =>
      new Promise<ActResult>((r) => {
        resolve = r;
      }),
  );
  const onActed = vi.fn();
  window.shopdesk = { escalations: { list: vi.fn(), act: actFn } } as unknown as ShopDeskApi;
  render(
    <ToastProvider>
      <InlineDraft item={base} onActed={onActed} onWriteOwn={() => {}} />
    </ToastProvider>,
  );

  const primary = screen.getByTestId('esc-send') as HTMLButtonElement;
  act(() => {
    fireEvent.click(primary);
    fireEvent.click(primary);
  });
  expect(actFn).toHaveBeenCalledTimes(1);
  expect(primary.disabled).toBe(true);

  await act(async () => resolve({ status: 'done' }));
  expect(onActed).toHaveBeenCalledTimes(1);
});

test('Bảo Claude… submits an instruction and shows success toast', async () => {
  const { actFn, onActed } = mount();
  fireEvent.click(screen.getByTestId('esc-instruct'));
  fireEvent.change(screen.getByTestId('esc-instruct-text'), { target: { value: 'Đổi chảo mới miễn phí ship' } });
  await act(async () => fireEvent.click(screen.getByTestId('esc-instruct-confirm')));
  expect(actFn).toHaveBeenCalledWith('e1', 'instruct', 'Đổi chảo mới miễn phí ship');
  expect(onActed).toHaveBeenCalledTimes(1);
  expect(screen.getByRole('status').textContent).toContain('Đã chuyển lời dặn cho Claude');
});

test('Tự viết hands the box to the owner, and answers nothing', () => {
  const { actFn, onWriteOwn } = mount();
  fireEvent.click(screen.getByTestId('inline-draft-write-own'));
  expect(onWriteOwn).toHaveBeenCalledTimes(1);
  expect(actFn).not.toHaveBeenCalled();
});
