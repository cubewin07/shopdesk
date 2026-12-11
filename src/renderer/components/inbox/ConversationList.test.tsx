// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, expect, test, vi } from 'vitest';
import type { Shop } from '../../../core/domain';
import type { InboxItem } from '../../../core/inbox/inbox-store';
import { ConversationList } from './ConversationList';

afterEach(cleanup);

const NOW = Date.parse('2026-12-12T10:00:00.000Z');
const ago = (minutes: number) => new Date(NOW - minutes * 60_000).toISOString();

const shop = { id: 's1', displayName: 'Shop thử', color: '#f97316', platform: 'fake' } as Shop;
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
};

test('filter buttons switch the view', () => {
  const onFilter = vi.fn();
  render(<ConversationList items={[item]} shops={[shop]} view="all" onFilter={onFilter} selectedId={null} onSelect={() => {}} now={NOW} />);
  fireEvent.click(screen.getByTestId('inbox-filter-needs_reply'));
  expect(onFilter).toHaveBeenCalledWith('needs_reply');
});

test('items show shop, buyer, last text and unread badge, and open on click', () => {
  const onSelect = vi.fn();
  render(<ConversationList items={[item]} shops={[shop]} view="all" onFilter={() => {}} selectedId={null} onSelect={onSelect} now={NOW} />);
  expect(screen.getByText('Khách Hà')).toBeTruthy();
  expect(screen.getByText('Shop thử')).toBeTruthy();
  expect(screen.getByText('Chảo vân đá 28cm dùng được bếp từ không shop?')).toBeTruthy();
  expect(screen.getByTestId('unread-c1').textContent).toBe('2');
  fireEvent.click(screen.getByTestId('conversation-Khách Hà'));
  expect(onSelect).toHaveBeenCalledWith('c1');
});

test('status priority: waiting_owner takes precedence over needsReply and seller_ai', () => {
  render(
    <ConversationList
      items={[{ ...item, state: 'waiting_owner', needsReply: true, lastMessageFrom: 'seller_ai' }]}
      shops={[shop]}
      view="all"
      onFilter={() => {}}
      selectedId={null}
      onSelect={() => {}}
      now={NOW}
    />,
  );
  const pill = screen.getByTestId('status-pill-c1');
  expect(pill.textContent).toBe('Cần duyệt');
  expect(pill.className).toContain('text-lacquer');
});

test('needsReply shows waiting minutes in turmeric under 15m and lacquer at 15m+', () => {
  const { rerender } = render(
    <ConversationList items={[{ ...item, lastMessageAt: ago(5) }]} shops={[shop]} view="all" onFilter={() => {}} selectedId={null} onSelect={() => {}} now={NOW} />,
  );
  let pill = screen.getByTestId('status-pill-c1');
  expect(pill.textContent).toBe('Chờ 5 phút');
  expect(pill.className).toContain('text-turmeric');

  rerender(
    <ConversationList items={[{ ...item, lastMessageAt: ago(14) }]} shops={[shop]} view="all" onFilter={() => {}} selectedId={null} onSelect={() => {}} now={NOW} />,
  );
  pill = screen.getByTestId('status-pill-c1');
  expect(pill.textContent).toBe('Chờ 14 phút');
  expect(pill.className).toContain('text-turmeric');

  rerender(
    <ConversationList items={[{ ...item, lastMessageAt: ago(15) }]} shops={[shop]} view="all" onFilter={() => {}} selectedId={null} onSelect={() => {}} now={NOW} />,
  );
  pill = screen.getByTestId('status-pill-c1');
  expect(pill.textContent).toBe('Chờ 15 phút');
  expect(pill.className).toContain('text-lacquer');
});

test('shows Claude pill when last message is seller_ai and no pill for seller_human', () => {
  const { rerender } = render(
    <ConversationList
      items={[{ ...item, needsReply: false, lastMessageFrom: 'seller_ai', unreadCount: 0 }]}
      shops={[shop]}
      view="all"
      onFilter={() => {}}
      selectedId={null}
      onSelect={() => {}}
      now={NOW}
    />,
  );
  const pill = screen.getByTestId('status-pill-c1');
  expect(pill.textContent).toBe('Claude đã trả lời');
  expect(pill.className).toContain('text-jade-deep');

  rerender(
    <ConversationList
      items={[{ ...item, needsReply: false, lastMessageFrom: 'seller_human', unreadCount: 0 }]}
      shops={[shop]}
      view="all"
      onFilter={() => {}}
      selectedId={null}
      onSelect={() => {}}
      now={NOW}
    />,
  );
  expect(screen.queryByTestId('status-pill-c1')).toBeNull();
});

test('filter chips display counts', () => {
  const items: InboxItem[] = [
    item,
    { ...item, id: 'c2', buyerName: 'Khách Minh', unreadCount: 0, needsReply: false, state: 'waiting_owner' },
    { ...item, id: 'c3', buyerName: 'Chị Lan', unreadCount: 1, needsReply: false, lastMessageFrom: 'seller_ai' },
  ];
  render(<ConversationList items={items} shops={[shop]} view="all" onFilter={() => {}} selectedId={null} onSelect={() => {}} now={NOW} />);
  expect(screen.getByTestId('inbox-filter-all').textContent).toContain('3');
  expect(screen.getByTestId('inbox-filter-unread').textContent).toContain('2');
  expect(screen.getByTestId('inbox-filter-needs_reply').textContent).toContain('1');
  expect(screen.getByTestId('inbox-filter-waiting_owner').textContent).toContain('1');
});

test('search filters by buyer name and last text ignoring Vietnamese diacritics, and clears on button or Esc', () => {
  const items: InboxItem[] = [
    item,
    { ...item, id: 'c2', buyerName: 'Khách Minh', lastText: 'Nồi inox 3 đáy rửa máy rửa bát được không ạ' },
    { ...item, id: 'c3', buyerName: 'Chị Lan', lastText: 'Shop ơi đơn của chị bao giờ giao vậy?' },
  ];
  render(<ConversationList items={items} shops={[shop]} view="all" onFilter={() => {}} selectedId={null} onSelect={() => {}} now={NOW} />);

  const input = screen.getByTestId('inbox-search') as HTMLInputElement;
  fireEvent.change(input, { target: { value: 'chi lan' } });
  expect(screen.queryByTestId('conversation-Khách Hà')).toBeNull();
  expect(screen.queryByTestId('conversation-Khách Minh')).toBeNull();
  expect(screen.getByTestId('conversation-Chị Lan')).toBeTruthy();

  fireEvent.change(input, { target: { value: 'bep tu' } });
  expect(screen.getByTestId('conversation-Khách Hà')).toBeTruthy();
  expect(screen.queryByTestId('conversation-Chị Lan')).toBeNull();

  fireEvent.change(input, { target: { value: 'khong ton tai' } });
  expect(screen.getByText('Không tìm thấy cuộc trò chuyện nào')).toBeTruthy();
  fireEvent.click(screen.getByTestId('inbox-search-clear'));
  expect(input.value).toBe('');
  expect(screen.getByTestId('conversation-Khách Minh')).toBeTruthy();

  fireEvent.change(input, { target: { value: 'van da' } });
  expect(screen.queryByTestId('conversation-Chị Lan')).toBeNull();
  fireEvent.keyDown(input, { key: 'Escape' });
  expect(input.value).toBe('');
  expect(screen.getByTestId('conversation-Chị Lan')).toBeTruthy();
});
