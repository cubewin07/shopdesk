// @vitest-environment jsdom
import { act, cleanup, render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import type { Shop } from '../../../core/domain';
import type { AppEvent } from '../../../core/events';
import type { InboxItem } from '../../../core/inbox/inbox-store';
import type { ShopDeskApi } from '../../../shared/ipc';
import { InboxView } from './InboxView';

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
  unreadCount: 1,
  needsReply: true,
  state: 'open',
};

let listed: InboxItem[];
let emit: (e: AppEvent) => void;

beforeEach(() => {
  listed = [item];
  const listeners: ((e: AppEvent) => void)[] = [];
  emit = (e) => listeners.forEach((l) => l(e));
  window.shopdesk = {
    inbox: {
      list: vi.fn(async () => [...listed]),
      counts: vi.fn(async () => ({ all: listed.length, unread: 0, needs_reply: 0, waiting_owner: 0 })),
      messages: vi.fn(async () => []),
      markRead: vi.fn(async () => {}),
      send: vi.fn(async () => ({ status: 'queued' as const, outboxId: 'o1', outboxIds: ['o1'] })),
    },
    dev: { simulateBuyerMessage: vi.fn(async () => {}), simulateOrderUpdate: vi.fn(async () => {}) },
    orders: { list: vi.fn(async () => []), forConversation: vi.fn(async () => []) },
    products: { search: vi.fn(async () => []) },
    policy: { limits: vi.fn(async () => ({ maxLength: 600 })) },
    onEvent: (fn: (e: AppEvent) => void) => {
      listeners.push(fn);
      return () => {};
    },
  } as unknown as ShopDeskApi;
});

test('the open conversation stays open when it drops out of the current filter', async () => {
  render(<InboxView shops={[shop]} />);
  (await screen.findByTestId('conversation-Khách Hà')).click();
  await screen.findByTestId('composer-input');
  // e.g. "Chưa trả lời": after replying, the list no longer contains it
  listed = [];
  act(() => emit({ type: 'outbox.sent', shopId: 's1', conversationId: 'c1', outboxId: 'o1' }));
  await waitFor(() => expect(screen.queryByTestId('conversation-Khách Hà')).toBeNull());
  expect(screen.getByTestId('composer-input')).toBeTruthy();
});
