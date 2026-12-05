// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, expect, test, vi } from 'vitest';
import type { Shop } from '../../../core/domain';
import type { InboxItem } from '../../../core/inbox/inbox-store';
import { ConversationList } from './ConversationList';

afterEach(cleanup);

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
  unreadCount: 2,
  needsReply: true,
  state: 'open',
};

test('filter buttons switch the view', () => {
  const onFilter = vi.fn();
  render(<ConversationList items={[item]} shops={[shop]} view="all" onFilter={onFilter} selectedId={null} onSelect={() => {}} />);
  fireEvent.click(screen.getByRole('button', { name: 'Chưa trả lời' }));
  expect(onFilter).toHaveBeenCalledWith('needs_reply');
});

test('items show shop, buyer, last text and unread badge, and open on click', () => {
  const onSelect = vi.fn();
  render(<ConversationList items={[item]} shops={[shop]} view="all" onFilter={() => {}} selectedId={null} onSelect={onSelect} />);
  expect(screen.getByText('Khách Hà')).toBeTruthy();
  expect(screen.getByText('Shop thử')).toBeTruthy();
  expect(screen.getByText('Còn size M không ạ?')).toBeTruthy();
  expect(screen.getByTestId('unread-c1').textContent).toBe('2');
  fireEvent.click(screen.getByTestId('conversation-Khách Hà'));
  expect(onSelect).toHaveBeenCalledWith('c1');
});

test('a conversation waiting for the owner says so', () => {
  render(<ConversationList items={[{ ...item, state: 'waiting_owner' }]} shops={[shop]} view="all" onFilter={() => {}} selectedId={null} onSelect={() => {}} />);
  expect(screen.getByTestId('conversation-Khách Hà').textContent).toContain('Chờ duyệt');
});
