// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { useState, type ComponentProps } from 'react';
import { afterEach, expect, test, vi } from 'vitest';
import type { Shop } from '../../../core/domain';
import type { InboxItem } from '../../../core/inbox/inbox-store';
import type { ShopScope } from '../shop-scope';
import { ConversationList, type ListTab } from './ConversationList';

afterEach(cleanup);

const NOW = Date.parse('2026-12-12T10:00:00.000Z');
const ago = (minutes: number) => new Date(NOW - minutes * 60_000).toISOString();

const real = { source: 'native', status: 'active', shopManagerId: null, sapoPageId: null };
const shop = { id: 's1', displayName: 'Shop thử', color: '#f97316', platform: 'fake', status: 'active' } as Shop;
const shopee = { ...real, id: 'a', displayName: 'Bếp Xinh', platform: 'shopee' } as Shop;
const tiktok = { ...real, id: 't', displayName: 'Bếp Xinh', platform: 'tiktok', shopManagerId: 'x' } as Shop;
const lazada = { ...real, id: 'l', displayName: 'Laz L', platform: 'lazada' } as Shop;

const item: InboxItem = {
  id: 'c1',
  shopId: 's1',
  platformConversationId: 'conv-1',
  buyerId: 'buyer_1',
  buyerName: 'Khách Hà',
  lastMessageAt: ago(2),
  lastMessageFrom: 'buyer',
  lastText: 'Chảo vân đá 28cm dùng được bếp từ không shop?',
  unreadCount: 2,
  needsReply: true,
  state: 'open',
  counterpart: 'buyer',
};
const answered = (id: string, over: Partial<InboxItem> = {}): InboxItem => ({ ...item, id, buyerName: `Khách ${id}`, unreadCount: 0, needsReply: false, lastMessageFrom: 'seller_human', ...over });
const waiting = (id: string, minutes: number, over: Partial<InboxItem> = {}): InboxItem => ({ ...item, id, buyerName: `Khách ${id}`, lastMessageAt: ago(minutes), ...over });

function List({ items, shops = [shop], ...rest }: { items: InboxItem[] } & Partial<ComponentProps<typeof ConversationList>>) {
  const [tab, setTab] = useState<ListTab>('all');
  const [scope, setScope] = useState<ShopScope>('all');
  const [selectedId, setSelectedId] = useState<string | null>(null);
  return <ConversationList items={items} shops={shops} tab={tab} onTab={setTab} scope={scope} onScope={setScope} selectedId={selectedId} onSelect={setSelectedId} now={NOW} {...rest} />;
}
const names = () => screen.queryAllByTestId(/^conversation-/).map((el) => el.getAttribute('data-testid')!.replace('conversation-Khách ', ''));
const row = (name = 'Khách Hà') => screen.getByTestId(`conversation-${name}`);

test('waiting buyers are on top: drafts, then the longest wait; answered ones follow, newest first', () => {
  render(<List items={[answered('mới', { lastMessageAt: ago(1) }), waiting('5p', 5), answered('cũ', { lastMessageAt: ago(90) }), waiting('40p', 40), waiting('nháp', 3, { state: 'waiting_owner', needsReply: false })]} />);
  expect(names()).toEqual(['nháp', '40p', '5p', 'mới', 'cũ']);
  const text = screen.getByTestId('inbox-list').textContent!;
  expect(text.indexOf('Đang chờ')).toBeLessThan(text.indexOf('Khách nháp'));
  expect(text.indexOf('Đã trả lời')).toBeGreaterThan(text.indexOf('Khách 5p'));
});

test('Cần trả lời leaves only who waits, and counts drafts and unanswered buyers', () => {
  render(<List items={[waiting('a', 5), answered('b'), waiting('c', 3, { state: 'waiting_owner', needsReply: false })]} />);
  expect(screen.getByTestId('inbox-filter-needs_reply').textContent).toBe('Cần trả lời2');
  expect(screen.getByTestId('inbox-filter-all').getAttribute('aria-pressed')).toBe('true');
  fireEvent.click(screen.getByTestId('inbox-filter-needs_reply'));
  expect(names()).toEqual(['c', 'a']);
  expect(screen.getByTestId('inbox-filter-needs_reply').getAttribute('aria-pressed')).toBe('true');
});

test('when nobody waits, Cần trả lời says so', () => {
  render(<List items={[answered('b')]} />);
  expect(screen.getByTestId('inbox-filter-needs_reply').textContent).toBe('Cần trả lời');
  fireEvent.click(screen.getByTestId('inbox-filter-needs_reply'));
  expect(screen.getByText('Không còn khách nào chờ trả lời')).toBeTruthy();
});

test('every row says its platform and shop, so two shops of one name are told apart', () => {
  render(<List shops={[shopee, tiktok]} items={[waiting('1', 5, { shopId: 'a' }), waiting('2', 4, { shopId: 't' })]} />);
  expect(row('Khách 1').textContent).toContain('Shopee · Bếp Xinh');
  expect(row('Khách 2').textContent).toContain('TikTok Shop · Bếp Xinh');
});

test('a row opens on click', () => {
  const onSelect = vi.fn();
  render(<List items={[item]} onSelect={onSelect} />);
  fireEvent.click(row());
  expect(onSelect).toHaveBeenCalledWith('c1');
});

test('one status a row: a draft before the wait, red from 15 minutes; an answered row shows only the time', () => {
  const status = (over: Partial<InboxItem>) => {
    cleanup();
    render(<List items={[{ ...item, ...over }]} />);
    const el = screen.queryByTestId('status-pill-c1');
    return el && [el.textContent, el.className.includes('text-lacquer') ? 'red' : 'yellow'];
  };
  expect(status({ state: 'waiting_owner' })).toEqual(['Cần duyệt', 'red']);
  expect(status({ lastMessageAt: ago(0) })).toEqual(['Vừa nhắn', 'yellow']);
  expect(status({ lastMessageAt: ago(14) })).toEqual(['Chờ 14 phút', 'yellow']);
  expect(status({ lastMessageAt: ago(15) })).toEqual(['Chờ 15 phút', 'red']);
  expect(status({ needsReply: false, lastMessageFrom: 'seller_ai', lastMessageAt: ago(5) })).toBeNull();
  expect(row().textContent).toContain('5 phút');
});

test("the last message says who wrote it when it wasn't the buyer; a photo reads as one", () => {
  render(<List items={[answered('1', { lastMessageFrom: 'seller_ai', lastText: 'Dạ còn ạ' }), answered('2', { lastText: 'Dạ vâng' }), waiting('3', 2, { lastText: null, lastKind: 'image' })]} />);
  expect(row('Khách 1').textContent).toContain('Claude: Dạ còn ạ');
  expect(row('Khách 2').textContent).toContain('Bạn: Dạ vâng');
  expect(row('Khách 3').textContent).toContain('Hình ảnh');
});

test('unread messages are told to screen readers and shown in bold', () => {
  render(<List items={[item]} />);
  expect(screen.getByTestId('unread-c1').textContent).toBe('2 tin chưa đọc');
});

test('chats that are not from buyers are folded at the end, open on request, and searched', () => {
  render(<List items={[answered('ads', { counterpart: 'non_buyer', state: 'handled' }), answered('b')]} />);
  expect(names()).toEqual(['b']);
  const fold = screen.getByTestId('inbox-others');
  expect(fold.textContent).toContain('Không phải khách (1)');
  fireEvent.click(fold);
  expect(names()).toEqual(['b', 'ads']);
  fireEvent.click(fold);
  fireEvent.click(screen.getByTestId('inbox-search-toggle'));
  fireEvent.change(screen.getByTestId('inbox-search'), { target: { value: 'ads' } });
  expect(names()).toEqual(['ads']);
});

test('answered chats come 30 at a time', () => {
  render(<List items={Array.from({ length: 45 }, (_, i) => answered(String(i)))} />);
  expect(names()).toHaveLength(30);
  fireEvent.click(screen.getByTestId('inbox-more'));
  expect(names()).toHaveLength(45);
  expect(screen.queryByTestId('inbox-more')).toBeNull();
});

test('a chat opened from elsewhere is in view, far down the list or among the folded ones', () => {
  const many = Array.from({ length: 45 }, (_, i) => answered(String(i), { lastMessageAt: ago(i + 1) }));
  const { rerender } = render(<List items={many} selectedId="40" />);
  expect(row('Khách 40').getAttribute('aria-current')).toBe('true');
  rerender(<List items={[answered('ads', { counterpart: 'non_buyer' })]} selectedId="ads" />);
  expect(row('Khách ads').getAttribute('aria-current')).toBe('true');
});

test('search opens from its icon, ignores Vietnamese marks, and Esc clears it, then closes it', () => {
  render(<List items={[item, waiting('Minh', 3, { lastText: 'Nồi inox 3 đáy' }), answered('Lan', { lastText: 'Đơn của chị bao giờ giao vậy?' })]} />);
  expect(screen.queryByTestId('inbox-search')).toBeNull();
  fireEvent.click(screen.getByTestId('inbox-search-toggle'));
  const input = screen.getByTestId('inbox-search') as HTMLInputElement;
  expect(document.activeElement).toBe(input);
  fireEvent.change(input, { target: { value: 'bao gio' } });
  expect(names()).toEqual(['Lan']);
  fireEvent.change(input, { target: { value: 'khong ton tai' } });
  expect(screen.getByText('Không tìm thấy cuộc trò chuyện nào')).toBeTruthy();
  fireEvent.click(screen.getByTestId('inbox-search-clear'));
  expect(input.value).toBe('');
  fireEvent.change(input, { target: { value: 'noi inox' } });
  expect(names()).toEqual(['Minh']);
  fireEvent.keyDown(input, { key: 'Escape' });
  expect(names()).toHaveLength(3);
  expect(input.value).toBe('');
  fireEvent.keyDown(input, { key: 'Escape' });
  expect(screen.queryByTestId('inbox-search')).toBeNull();
});

test('closing the search shows every chat again', () => {
  render(<List items={[item, answered('b')]} />);
  fireEvent.click(screen.getByTestId('inbox-search-toggle'));
  fireEvent.change(screen.getByTestId('inbox-search'), { target: { value: 'khách b' } });
  fireEvent.click(screen.getByTestId('inbox-search-toggle'));
  expect(screen.getAllByTestId(/^conversation-/)).toHaveLength(2);
});

test('the picker narrows the list and the count, and stays in view while the list is narrowed', () => {
  render(<List shops={[shopee, tiktok]} items={[waiting('1', 5, { shopId: 'a' }), waiting('2', 4, { shopId: 't' }), answered('3', { shopId: 't' })]} />);
  expect(screen.queryByTestId('inbox-scope')).toBeNull();
  fireEvent.click(screen.getByTestId('inbox-scope-toggle'));
  fireEvent.change(screen.getByTestId('inbox-scope'), { target: { value: 'shop:t' } });
  expect(names()).toEqual(['2', '3']);
  expect(screen.getByTestId('inbox-filter-needs_reply').textContent).toBe('Cần trả lời1');
  // The icon goes back to all shops instead of hiding that the list is narrowed.
  fireEvent.click(screen.getByTestId('inbox-scope-toggle'));
  expect(names()).toEqual(['1', '2', '3']);
  expect(screen.queryByTestId('inbox-scope')).toBeNull();
});

test('a shop that needs a login is said above the chats; one ShopDesk cannot read, below them', () => {
  const onOpenShop = vi.fn();
  render(<List shops={[{ ...shopee, status: 'needs_login' } as Shop, lazada]} items={[waiting('1', 5, { shopId: 'a' })]} onOpenShop={onOpenShop} />);
  const login = screen.getByTestId('inbox-shop-note-Bếp Xinh');
  const web = screen.getByTestId('inbox-shop-note-Laz L');
  expect(login.textContent).toContain('Cần đăng nhập');
  expect(web.textContent).toContain('chưa đọc được tin nhắn');
  expect(login.compareDocumentPosition(row('Khách 1')) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  expect(web.compareDocumentPosition(row('Khách 1')) & Node.DOCUMENT_POSITION_PRECEDING).toBeTruthy();
  fireEvent.click(login.querySelector('button')!);
  expect(onOpenShop).toHaveBeenCalledWith('a');
});

test('with more chats than are loaded, the list says how to reach the older ones', () => {
  const counts = { a: { all: 700, unread: 0, needs_reply: 0, waiting_owner: 0 } };
  render(<List shops={[shopee, tiktok]} items={[answered('1', { shopId: 'a' })]} counts={counts} />);
  fireEvent.click(screen.getByTestId('inbox-older'));
  expect(screen.getByTestId('inbox-scope')).toBeTruthy();
});

test('keyboard navigation with arrows and j/k moves selection, scrolls into view, and ignores search input or modifiers', () => {
  const items: InboxItem[] = [
    item,
    { ...item, id: 'c2', buyerName: 'Khách Minh', lastText: 'Nồi inox 3 đáy' },
    { ...item, id: 'c3', buyerName: 'Chị Lan', lastText: 'Quánh inox có vung' },
  ];
  const scrollSpy = vi.fn();
  const originalScrollIntoView = HTMLElement.prototype.scrollIntoView;
  HTMLElement.prototype.scrollIntoView = scrollSpy;

  function Harness() {
    const [selectedId, setSelectedId] = useState<string | null>(null);
    return <ConversationList items={items} shops={[shop]} tab="all" onTab={() => {}} scope="all" onScope={() => {}} selectedId={selectedId} onSelect={setSelectedId} now={NOW} />;
  }

  try {
    render(<Harness />);
    const list = screen.getByTestId('inbox-list');

    fireEvent.keyDown(list, { key: 'ArrowDown' });
    expect(screen.getByTestId('conversation-Khách Hà').getAttribute('aria-current')).toBe('true');
    expect(scrollSpy).toHaveBeenCalledWith({ block: 'nearest' });

    fireEvent.keyDown(list, { key: 'ArrowDown' });
    expect(screen.getByTestId('conversation-Khách Minh').getAttribute('aria-current')).toBe('true');

    fireEvent.keyDown(list, { key: 'j' });
    expect(screen.getByTestId('conversation-Chị Lan').getAttribute('aria-current')).toBe('true');

    // clamps at end
    fireEvent.keyDown(list, { key: 'ArrowDown' });
    expect(screen.getByTestId('conversation-Chị Lan').getAttribute('aria-current')).toBe('true');

    fireEvent.keyDown(list, { key: 'k' });
    expect(screen.getByTestId('conversation-Khách Minh').getAttribute('aria-current')).toBe('true');

    fireEvent.keyDown(list, { key: 'ArrowUp' });
    expect(screen.getByTestId('conversation-Khách Hà').getAttribute('aria-current')).toBe('true');

    // clamps at start
    fireEvent.keyDown(list, { key: 'ArrowUp' });
    expect(screen.getByTestId('conversation-Khách Hà').getAttribute('aria-current')).toBe('true');

    // modifiers do not trigger navigation
    fireEvent.keyDown(list, { key: 'j', ctrlKey: true });
    fireEvent.keyDown(list, { key: 'k', metaKey: true });
    expect(screen.getByTestId('conversation-Khách Hà').getAttribute('aria-current')).toBe('true');

    // typing j/k in search input does not move selection
    fireEvent.click(screen.getByTestId('inbox-search-toggle'));
    const input = screen.getByTestId('inbox-search');
    fireEvent.keyDown(input, { key: 'j' });
    expect(screen.getByTestId('conversation-Khách Hà').getAttribute('aria-current')).toBe('true');
  } finally {
    HTMLElement.prototype.scrollIntoView = originalScrollIntoView;
  }
});
