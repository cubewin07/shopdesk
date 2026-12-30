// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import type { Shop } from '../../../core/domain';
import type { AppEvent } from '../../../core/events';
import type { StoredOrder } from '../../../core/orders/orders-store';
import type { InboxItem } from '../../../core/inbox/inbox-store';
import type { EnqueueResult } from '../../../core/outbox/outbox';
import type { EscalationView, ShopDeskApi } from '../../../shared/ipc';
import { ToastProvider } from '../ui/Toast';
import { InboxView } from './InboxView';
import { listLayout } from './list-state';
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
      dismiss: vi.fn(async () => {}), typing: vi.fn(async () => {}),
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

function renderInbox() {
  return render(
    <ToastProvider>
      <InboxView shops={[shop]} />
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

const draft: EscalationView = {
  id: 'e1',
  shopId: 's1',
  shopName: 'Shop thử',
  conversationId: 'c1',
  buyerName: 'Khách Hà',
  category: 'returns',
  reason: 'sensitive_topic',
  draftText: 'Dạ shop kiểm tra ngay ạ',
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
const draftArrives = async () => {
  escalationsList = [draft];
  await act(async () => emit({ type: 'escalation.changed', escalationId: 'e1', conversationId: 'c1', status: 'pending' }));
};
const box = () => screen.queryByTestId('composer-input') as HTMLTextAreaElement | null;

test("one reply box: this chat's draft takes its place, Tự viết and Xem bản nháp switch", async () => {
  escalationsList = [{ ...draft, id: 'e2', conversationId: 'c2' }];
  renderInbox();
  fireEvent.click(await screen.findByTestId('conversation-Khách Hà'));
  expect(await screen.findByTestId('composer-input')).toBeTruthy();
  expect(screen.queryByTestId('inline-draft')).toBeNull();

  await draftArrives();
  expect(await screen.findByTestId('inline-draft')).toBeTruthy();
  expect(box()).toBeNull();

  fireEvent.click(screen.getByTestId('inline-draft-write-own'));
  expect(screen.queryByTestId('inline-draft')).toBeNull();
  expect(document.activeElement).toBe(box());
  fireEvent.change(box()!, { target: { value: 'Mình nhắn trực tiếp' } });
  fireEvent.click(screen.getByTestId('composer-show-draft'));
  expect(screen.getByTestId('inline-draft')).toBeTruthy();
  fireEvent.click(screen.getByTestId('inline-draft-write-own'));
  expect(box()!.value).toBe('Mình nhắn trực tiếp');
  await act(async () => fireEvent.click(screen.getByTestId('composer-send')));
  expect(window.shopdesk.inbox.send).toHaveBeenCalledWith({ conversationId: 'c1', text: 'Mình nhắn trực tiếp', basedOnMessageId: null });
});

test('answering in their own words closes the draft: its notice goes, and the box stays theirs', async () => {
  await draftArrives();
  renderInbox();
  fireEvent.click(await screen.findByTestId('conversation-Khách Hà'));
  fireEvent.click(await screen.findByTestId('inline-draft-write-own'));
  fireEvent.change(box()!, { target: { value: 'Dạ shop hoàn cho mình ạ' } });
  expect(window.shopdesk.inbox.typing).toHaveBeenLastCalledWith('c1', true);
  await act(async () => fireEvent.click(screen.getByTestId('composer-send')));
  escalationsList = [];
  await act(async () => emit({ type: 'escalation.changed', escalationId: 'e1', conversationId: 'c1', status: 'answered' }));
  expect(screen.queryByTestId('composer-show-draft')).toBeNull();
  expect(screen.queryByTestId('inline-draft')).toBeNull();
  expect(box()!.value).toBe('');
});

test('a draft that arrives while the owner is typing leaves their box alone, and says it is there', async () => {
  renderInbox();
  fireEvent.click(await screen.findByTestId('conversation-Khách Hà'));
  fireEvent.change(await screen.findByTestId('composer-input'), { target: { value: 'Dạ shop' } });
  await draftArrives();
  await screen.findByTestId('composer-show-draft');
  expect(box()!.value).toBe('Dạ shop');
  // Emptying the box is still writing: nothing swaps under the cursor.
  fireEvent.change(box()!, { target: { value: '' } });
  act(() => emit({ type: 'inbox.updated', shopId: 's1', conversationId: 'c1', live: true }));
  expect(box()).toBeTruthy();
});

test('a draft that arrives while a reply is being sent does not hide why it was refused', async () => {
  let answer!: (r: EnqueueResult) => void;
  window.shopdesk.inbox.send = vi.fn(() => new Promise<EnqueueResult>((r) => (answer = r)));
  renderInbox();
  fireEvent.click(await screen.findByTestId('conversation-Khách Hà'));
  fireEvent.change(await screen.findByTestId('composer-input'), { target: { value: 'zalo nhé' } });
  fireEvent.click(screen.getByTestId('composer-send'));
  await draftArrives();
  await act(async () => answer({ status: 'blocked', reasons: ['banned_word'] }));
  expect(screen.getByTestId('composer-error').textContent).toContain('Có từ bị sàn cấm');
  expect(box()!.value).toBe('zalo nhé');
});

test('Chèn vào tin while a draft is shown puts the line in the owner\'s own box', async () => {
  window.shopdesk.products.search = vi.fn(async () => [{ shopId: 's1', platformProductId: 'p1', name: 'CHẢO', updatedAt: '', variants: [{ name: '24cm', price: 189000, stock: 12 }] }]);
  escalationsList = [draft];
  renderInbox();
  fireEvent.click(await screen.findByTestId('conversation-Khách Hà'));
  await screen.findByTestId('inline-draft');
  fireEvent.change(screen.getByTestId('product-search'), { target: { value: 'chao' } });
  fireEvent.click(await screen.findByTestId('insert-p1-24cm'));
  expect(box()!.value).toBe('CHẢO 24cm: 189.000đ, còn hàng');
  // Their reply has begun, so Claude keeps out as if they had typed it.
  expect(window.shopdesk.inbox.typing).toHaveBeenCalledWith('c1', true);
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

test('orders and products open from a button that counts the orders, and stay open for the next buyer', async () => {
  listed = [item, { ...item, id: 'c2', platformConversationId: 'conv-2', buyerName: 'Chị Lan' }];
  const orderOf = (id: string) => ({ shopId: 's1', platformOrderId: id, buyerId: 'b', status: 'to_ship', items: [], total: 1000, currency: 'VND', createdAt: '', updatedAt: '', trackingNo: null }) as unknown as StoredOrder;
  let lanOrders!: (list: StoredOrder[]) => void;
  window.shopdesk.orders.forConversation = vi.fn((id: string) => (id === 'c1' ? Promise.resolve([orderOf('1'), orderOf('2')]) : new Promise<StoredOrder[]>((r) => (lanOrders = r))));
  renderInbox();
  fireEvent.click(await screen.findByTestId('conversation-Khách Hà'));
  const button = await screen.findByTestId('toggle-buyer-panel');
  await waitFor(() => expect(button.textContent).toBe('2 đơn'));
  expect(button.getAttribute('aria-expanded')).toBe('false');
  expect(document.getElementById('buyer-panel')!.className).toMatch(/(^| )hidden( |$)/);
  fireEvent.click(button);
  expect(document.getElementById('buyer-panel')!.className).not.toMatch(/(^| )hidden( |$)/);

  // The next buyer's orders are still loading: neither the count nor the orders of the one before.
  fireEvent.click(screen.getByTestId('conversation-Chị Lan'));
  await screen.findByRole('heading', { level: 1, name: 'Chị Lan' });
  expect(screen.getByTestId('toggle-buyer-panel').getAttribute('aria-expanded')).toBe('true');
  expect(screen.getByTestId('toggle-buyer-panel').textContent).toBe('Đơn & sản phẩm');
  expect(screen.queryByTestId('buyer-order-1')).toBeNull();
  await act(async () => lanOrders([orderOf('9')]));
  expect(screen.getByTestId('toggle-buyer-panel').textContent).toBe('1 đơn');
});

test('an open chat says which shop and platform it is, at the top and in the reply box', async () => {
  renderInbox();
  fireEvent.click(await screen.findByTestId('conversation-Khách Hà'));
  expect((await screen.findByTestId('chat-shop')).textContent).toBe('Shop thử trên Thử nghiệm');
  expect(box()!.placeholder).toBe('Trả lời từ Shop thử trên Thử nghiệm');
});

test("going from a chat to one with a draft leaves nothing of the first buyer's chat behind", async () => {
  listed = [item, { ...item, id: 'c2', platformConversationId: 'conv-2', buyerName: 'Chị Lan' }];
  escalationsList = [{ ...draft, conversationId: 'c2', buyerName: 'Chị Lan' }];
  const errors = vi.spyOn(console, 'error').mockImplementation(() => {});
  renderInbox();
  for (const buyer of ['Khách Hà', 'Chị Lan', 'Khách Hà', 'Chị Lan']) {
    fireEvent.click(await screen.findByTestId(`conversation-${buyer}`));
    await screen.findByRole('heading', { level: 1, name: buyer });
    await screen.findByTestId(buyer === 'Chị Lan' ? 'inline-draft' : 'composer-input');
    expect(screen.getAllByTestId('thread')).toHaveLength(1);
  }
  expect(errors.mock.calls.filter(([m]) => String(m).includes('same key'))).toEqual([]);
  errors.mockRestore();
});

test("while a chat loads, it never shows the last buyer's messages or unsent replies", async () => {
  listed = [item, { ...item, id: 'c2', platformConversationId: 'conv-2', buyerName: 'Chị Lan' }];
  const message = { id: 'm1', shopId: 's1', conversationId: 'c1', platformMessageId: 'p1', sender: 'buyer', kind: 'text', text: 'Lời của chị Hà', sentAt: new Date().toISOString() };
  const never = new Promise<never>(() => {});
  window.shopdesk.inbox.messages = vi.fn((id: string) => (id === 'c1' ? Promise.resolve([message]) : never)) as unknown as typeof window.shopdesk.inbox.messages;
  window.shopdesk.inbox.unsent = vi.fn((id: string) => (id === 'c1' ? Promise.resolve([{ id: 'o1', text: 'Tin chưa gửi', status: 'failed', error: 'stale', createdAt: message.sentAt }]) : never)) as unknown as typeof window.shopdesk.inbox.unsent;
  renderInbox();
  fireEvent.click(await screen.findByTestId('conversation-Khách Hà'));
  const thread = () => screen.getByTestId('thread').textContent;
  await waitFor(() => expect(thread()).toMatch(/Lời của chị Hà.*Tin chưa gửi/));
  fireEvent.click(screen.getByTestId('conversation-Chị Lan'));
  await screen.findByRole('heading', { level: 1, name: 'Chị Lan' });
  expect(thread()).not.toMatch(/Lời của chị Hà|Tin chưa gửi/);
});

test("opening the buyer's orders leaves the bar above the chat as it is: the panel stands under it", async () => {
  renderInbox();
  fireEvent.click(await screen.findByTestId('conversation-Khách Hà'));
  await screen.findByTestId('composer-input');
  const beside = document.getElementById('buyer-panel')!.parentElement!;
  expect(beside.contains(screen.getByTestId('thread'))).toBe(true);
  expect(beside.contains(screen.getByTestId('toggle-buyer-panel'))).toBe(false);
});

const lan: InboxItem = { ...item, id: 'c2', platformConversationId: 'conv-2', buyerName: 'Chị Lan', lastMessageAt: minuteAgo(30) };
const title = async (name: string) => screen.findByRole('heading', { level: 1, name });

test('opening a chat, or going to the next buyer, puts the cursor in the reply box; arrow keys keep it in the list', async () => {
  listed = [{ ...item, lastMessageAt: minuteAgo(2) }, lan];
  renderInbox();
  fireEvent.click(await screen.findByTestId('conversation-Chị Lan'));
  await title('Chị Lan');
  expect(document.activeElement).toBe(box());
  fireEvent.keyDown(document, { key: 'j', metaKey: true });
  await title('Khách Hà');
  expect(document.activeElement).toBe(box());

  fireEvent.keyDown(screen.getByTestId('inbox-list'), { key: 'ArrowUp' });
  await title('Chị Lan');
  const row = screen.getByTestId('conversation-Chị Lan');
  expect(document.activeElement).toBe(row);
  // Enter on the row that the arrows opened goes on to writing.
  fireEvent.click(row);
  expect(document.activeElement).toBe(box());
});

test("Khách tiếp theo is the main button once this buyer needs nothing more", async () => {
  listed = [{ ...item, needsReply: false, lastMessageFrom: 'seller_human', unreadCount: 0 }, lan];
  renderInbox();
  fireEvent.click(await screen.findByTestId('conversation-Khách Hà'));
  expect((await screen.findByTestId('next-buyer')).className).toContain('btn-primary');
  fireEvent.click(screen.getByTestId('conversation-Chị Lan'));
  await title('Chị Lan');
  expect(screen.queryByTestId('next-buyer')).toBeNull();
});

test('Đánh dấu chưa đọc puts the chat back and closes it; an answered chat has no such button', async () => {
  window.shopdesk.inbox.markUnread = vi.fn(async () => {});
  listed = [item, { ...lan, needsReply: false, lastMessageFrom: 'seller_human' }];
  renderInbox();
  fireEvent.click(await screen.findByTestId('conversation-Chị Lan'));
  await title('Chị Lan');
  expect(screen.queryByTestId('mark-unread')).toBeNull();
  fireEvent.click(screen.getByTestId('conversation-Khách Hà'));
  fireEvent.click(await screen.findByRole('button', { name: 'Đánh dấu chưa đọc' }));
  expect(window.shopdesk.inbox.markUnread).toHaveBeenCalledWith('c1');
  expect(await screen.findByTestId('next-up')).toBeTruthy();
});

test('a message that comes while the owner is in another app stays unread until they are back', async () => {
  const focused = vi.spyOn(document, 'hasFocus').mockReturnValue(true);
  renderInbox();
  fireEvent.click(await screen.findByTestId('conversation-Khách Hà'));
  const { markRead } = window.shopdesk.inbox;
  await waitFor(() => expect(markRead).toHaveBeenCalledTimes(1));
  focused.mockReturnValue(false);
  act(() => emit({ type: 'inbox.updated', shopId: 's1', conversationId: 'c1', live: true }));
  expect(markRead).toHaveBeenCalledTimes(1);
  focused.mockReturnValue(true);
  fireEvent.focus(window);
  expect(markRead).toHaveBeenCalledTimes(2);
  focused.mockRestore();
});

test('a chat read here is asked for again, so its row stops looking unread at once', async () => {
  renderInbox();
  await screen.findByTestId('unread-c1');
  listed = [{ ...item, unreadCount: 0 }];
  act(() => emit({ type: 'inbox.read', shopId: 's1', conversationId: 'c1' }));
  await waitFor(() => expect(screen.queryByTestId('unread-c1')).toBeNull());
});

test('a chat opened from an order does not pull the owner back once they go to another buyer', async () => {
  listed = [item, lan];
  render(
    <ToastProvider>
      <InboxView shops={[shop]} openConversationId="c1" />
    </ToastProvider>,
  );
  await title('Khách Hà');
  fireEvent.click(screen.getByTestId('conversation-Chị Lan'));
  await title('Chị Lan');
  await act(async () => emit({ type: 'inbox.updated', shopId: 's1', conversationId: 'c2', live: true }));
  await title('Chị Lan');
});
