// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import type { Shop } from '../../../core/domain';
import type { AppEvent } from '../../../core/events';
import type { InboxItem } from '../../../core/inbox/inbox-store';
import type { EscalationView, ShopDeskApi } from '../../../shared/ipc';
import { ToastProvider } from '../ui/Toast';
import { InboxView } from './InboxView';
import { listLayout } from './shop-groups';
import { keepTypedReply } from './typed-replies';

afterEach(() => {
  cleanup();
  for (const id of ['c1', 'c2']) keepTypedReply(id, '');
});

const shop = { id: 's1', displayName: 'Shop thử', color: '#f97316', platform: 'fake' } as Shop;
const item: InboxItem = {
  id: 'c1',
  shopId: 's1',
  platformConversationId: 'conv-1',
  buyerId: 'buyer_1',
  buyerName: 'Khách Hà',
  lastMessageAt: new Date().toISOString(),
  lastMessageFrom: 'buyer',
  lastText: 'Còn size M không ạ?',
  unreadCount: 1,
  needsReply: true,
  state: 'open',
  counterpart: 'buyer',
};

let listed: InboxItem[];
let escalationsList: EscalationView[];
let emit: (e: AppEvent) => void;

beforeEach(() => {
  listed = [item];
  escalationsList = [];
  const listeners: ((e: AppEvent) => void)[] = [];
  emit = (e) => listeners.forEach((l) => l(e));
  window.shopdesk = {
    inbox: {
      list: vi.fn(async () => [...listed]),
      counts: vi.fn(async () => ({ all: listed.length, unread: 0, needs_reply: 0, waiting_owner: 0 })),
      countsByShop: vi.fn(async () => ({ s1: { all: listed.length, unread: 0, needs_reply: 0, waiting_owner: 0 } })),
      messages: vi.fn(async () => []),
      markRead: vi.fn(async () => {}),
      send: vi.fn(async () => ({ status: 'queued' as const, outboxId: 'o1', outboxIds: ['o1'] })),
      unsent: vi.fn(async () => []),
      dismiss: vi.fn(async () => {}),
    },
    escalations: {
      list: vi.fn(async () => [...escalationsList]),
      act: vi.fn(async () => ({ status: 'done' as const })),
    },
    dev: { simulateBuyerMessage: vi.fn(async () => {}), simulateOrderUpdate: vi.fn(async () => {}) },
    orders: { list: vi.fn(async () => []), forConversation: vi.fn(async () => []), reads: vi.fn(async () => []), buyerGap: vi.fn(async () => null) },
    products: { search: vi.fn(async () => []) },
    policy: { limits: vi.fn(async () => ({ maxLength: 600 })) },
    onEvent: (fn: (e: AppEvent) => void) => {
      listeners.push(fn);
      return () => {};
    },
  } as unknown as ShopDeskApi;
});

function renderInbox(onOpenApprovals?: () => void) {
  return render(
    <ToastProvider>
      <InboxView shops={[shop]} onOpenApprovals={onOpenApprovals} />
    </ToastProvider>,
  );
}

const minuteAgo = (n: number) => new Date(Date.now() - n * 60_000).toISOString();

test('with nothing open, the inbox lists who is waiting; ⌘J goes to the longest wait, then to the next buyer', async () => {
  listed = [
    { ...item, lastMessageAt: minuteAgo(2) },
    { ...item, id: 'c2', platformConversationId: 'conv-2', buyerName: 'Chị Lan', lastMessageAt: minuteAgo(30) },
  ];
  renderInbox();
  expect((await screen.findByTestId('next-up')).textContent).toContain('2 khách đang chờ bạn');
  fireEvent.keyDown(document, { key: 'j', metaKey: true });
  expect((await screen.findByRole('heading', { level: 1 })).textContent).toBe('Chị Lan');
  fireEvent.click(screen.getByTestId('next-buyer'));
  expect((await screen.findByRole('heading', { level: 1 })).textContent).toBe('Khách Hà');
});

test('when everyone is answered it says so, and offers no next buyer', async () => {
  listed = [{ ...item, needsReply: false, lastMessageFrom: 'seller_human' }];
  renderInbox();
  expect(await screen.findByText('Đã trả lời hết khách')).toBeTruthy();
  fireEvent.click(await screen.findByTestId('conversation-Khách Hà'));
  await screen.findByTestId('composer-input');
  expect(screen.queryByTestId('next-buyer')).toBeNull();
});

test('a half-typed reply is still there after visiting another chat, and gone once sent', async () => {
  listed = [item, { ...item, id: 'c2', platformConversationId: 'conv-2', buyerName: 'Chị Lan' }];
  renderInbox();
  const open = async (name: string) => {
    fireEvent.click(await screen.findByTestId(`conversation-${name}`));
    return (await screen.findByTestId('composer-input')) as HTMLTextAreaElement;
  };
  fireEvent.change(await open('Khách Hà'), { target: { value: 'Dạ shop còn' } });
  expect((await open('Chị Lan')).value).toBe('');
  expect((await open('Khách Hà')).value).toBe('Dạ shop còn');
  await act(async () => fireEvent.click(screen.getByTestId('composer-send')));
  await open('Chị Lan');
  expect((await open('Khách Hà')).value).toBe('');
});

test('a reply that was refused is kept', async () => {
  window.shopdesk.inbox.send = vi.fn(async () => {
    throw new Error('ipc');
  });
  listed = [item, { ...item, id: 'c2', platformConversationId: 'conv-2', buyerName: 'Chị Lan' }];
  renderInbox();
  fireEvent.click(await screen.findByTestId('conversation-Khách Hà'));
  fireEvent.change(await screen.findByTestId('composer-input'), { target: { value: 'Dạ shop còn' } });
  await act(async () => fireEvent.click(screen.getByTestId('composer-send')));
  fireEvent.click(screen.getByTestId('conversation-Chị Lan'));
  fireEvent.click(screen.getByTestId('conversation-Khách Hà'));
  expect(((await screen.findByTestId('composer-input')) as HTMLTextAreaElement).value).toBe('Dạ shop còn');
});

test('the open conversation stays open when it drops out of the current filter', async () => {
  renderInbox();
  (await screen.findByTestId('conversation-Khách Hà')).click();
  await screen.findByTestId('composer-input');
  // e.g. "Chưa trả lời": after replying, the list no longer contains it
  listed = [];
  act(() => emit({ type: 'outbox.sent', shopId: 's1', conversationId: 'c1', outboxId: 'o1' }));
  await waitFor(() => expect(screen.queryByTestId('conversation-Khách Hà')).toBeNull());
  expect(screen.getByTestId('composer-input')).toBeTruthy();
});

test('a failed reply stays in the chat; Thử lại sends it again against the newest message and puts the old one aside', async () => {
  const api = window.shopdesk.inbox;
  vi.mocked(api.messages).mockResolvedValue([{ id: 'x1', platformMessageId: 'm9', sender: 'buyer', kind: 'text', text: 'Nồi bị móp', sentAt: '2026-12-21T08:00:00.000Z', origin: 'observed' }]);
  vi.mocked(api.unsent).mockResolvedValue([{ id: 'o7', text: 'Dạ em xem ngay ạ', origin: 'human_app', status: 'failed', error: 'conversation_locked', createdAt: '2026-12-21T08:01:00.000Z' }]);
  renderInbox();
  (await screen.findByTestId('conversation-Khách Hà')).click();
  const bubble = await screen.findByTestId('unsent-o7');
  expect(bubble.textContent).toContain('Chưa gửi được: sàn đã khóa cuộc trò chuyện này');
  vi.mocked(api.unsent).mockResolvedValue([]);
  fireEvent.click(screen.getByRole('button', { name: 'Thử lại' }));
  await waitFor(() => expect(api.dismiss).toHaveBeenCalledWith('o7'));
  expect(api.send).toHaveBeenCalledWith({ conversationId: 'c1', text: 'Dạ em xem ngay ạ', basedOnMessageId: 'm9' });
  await waitFor(() => expect(screen.queryByTestId('unsent-o7')).toBeNull());
});

test('inserting a product from ProductLookup appends the formatted line into the composer', async () => {
  window.shopdesk.products.search = vi.fn(async () => [
    {
      shopId: 's1',
      platformProductId: 'p1',
      name: 'CHẢO CHỐNG DÍNH VÂN ĐÁ',
      updatedAt: '',
      variants: [
        { name: '24cm', price: 189000, stock: 12 },
        { name: '28cm', price: 249000, stock: 0 },
      ],
    },
  ]);

  renderInbox();
  (await screen.findByTestId('conversation-Khách Hà')).click();
  await screen.findByTestId('composer-input');

  fireEvent.change(screen.getByTestId('product-search'), { target: { value: 'van da' } });
  fireEvent.click(await screen.findByTestId('insert-p1-24cm'));
  expect((screen.getByTestId('composer-input') as HTMLTextAreaElement).value).toBe('CHẢO CHỐNG DÍNH VÂN ĐÁ 24cm: 189.000đ, còn hàng');

  fireEvent.click(screen.getByTestId('insert-p1-28cm'));
  expect((screen.getByTestId('composer-input') as HTMLTextAreaElement).value).toBe(
    'CHẢO CHỐNG DÍNH VÂN ĐÁ 24cm: 189.000đ, còn hàng\nCHẢO CHỐNG DÍNH VÂN ĐÁ 28cm: 249.000đ, hết hàng',
  );
});

test('inline draft appears only for matching conversationId while composer stays usable', async () => {
  const escOther: EscalationView = {
    id: 'e2',
    shopId: 's1',
    shopName: 'Shop thử',
    conversationId: 'c2',
    buyerName: 'Khách Minh',
    category: 'returns',
    reason: 'sensitive_topic',
    draftText: 'Nháp của khách khác',
    basedOnMessageId: null,
    ownerText: null,
    resolvedAt: null,
    status: 'pending',
    holdingSent: false,
    holdingDueAt: null,
    createdAt: new Date().toISOString(),
    lastBuyerTexts: [],
    orders: [],
  };
  escalationsList = [escOther];

  renderInbox();
  (await screen.findByTestId('conversation-Khách Hà')).click();
  await screen.findByTestId('composer-input');
  expect(screen.queryByTestId('inline-draft')).toBeNull();
  expect(screen.queryByTestId('composer-draft-note')).toBeNull();

  // An escalation for c1 arrives
  escalationsList = [{ ...escOther, id: 'e1', conversationId: 'c1', buyerName: 'Khách Hà', draftText: 'Dạ shop kiểm tra ngay ạ' }];
  act(() => emit({ type: 'escalation.changed', escalationId: 'e1', conversationId: 'c1', status: 'pending' }));

  expect(await screen.findByTestId('inline-draft')).toBeTruthy();
  expect(screen.getByTestId('composer-draft-note')).toBeTruthy();

  // Composer stays usable while inline draft is pending
  fireEvent.change(screen.getByTestId('composer-input'), { target: { value: 'Mình nhắn trực tiếp' } });
  await act(async () => fireEvent.click(screen.getByTestId('composer-send')));
  expect(window.shopdesk.inbox.send).toHaveBeenCalledWith({
    conversationId: 'c1',
    text: 'Mình nhắn trực tiếp',
    basedOnMessageId: null,
  });
});

test('shadow week: the reply box of a ShopManager conversation says replies are only recorded', async () => {
  const smShop = { ...shop, platform: 'shopee', shopManagerId: 'sm-1' } as Shop;
  const { rerender } = render(
    <ToastProvider>
      <InboxView shops={[smShop]} shopManagerDryRun={['shopee', 'tiktok']} />
    </ToastProvider>,
  );
  (await screen.findByTestId('conversation-Khách Hà')).click();
  expect((await screen.findByTestId('composer-dry-run-note')).textContent).toContain('Chạy thử');
  rerender(
    <ToastProvider>
      <InboxView shops={[smShop]} shopManagerDryRun={[]} />
    </ToastProvider>,
  );
  expect(screen.queryByTestId('composer-dry-run-note')).toBeNull();
});

test('narrowed to one shop, that shop is asked for its own chats; once it is removed, all shops are back', async () => {
  const other = { ...shop, id: 's2', displayName: 'Shop hai' };
  listLayout.scope = 'shop:s2';
  const { unmount } = render(<ToastProvider><InboxView shops={[shop, other]} /></ToastProvider>);
  await waitFor(() => expect(window.shopdesk.inbox.list).toHaveBeenCalledWith({ view: 'all', limit: 500, shopId: 's2' }));
  unmount();
  listed = [item];
  render(<ToastProvider><InboxView shops={[shop]} /></ToastProvider>);
  expect(await screen.findByTestId('conversation-Khách Hà')).toBeTruthy();
  listLayout.scope = 'all';
});
