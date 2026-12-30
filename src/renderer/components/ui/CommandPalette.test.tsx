// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';
import type { Shop } from '../../../core/domain';
import type { InboxItem } from '../../../core/inbox/inbox-store';
import type { ShopDeskApi } from '../../../shared/ipc';
import { normalizeVi } from '../../text/normalize';
import { CommandPalette } from './CommandPalette';
import { OverlayProvider, useOverlayOpen } from './overlay';

const shops: Shop[] = [
  {
    id: 's1',
    platform: 'shopee',
    displayName: 'Gia Dụng Minh Phát',
    partition: 'persist:shop-s1',
    proxy: null,
    mode: 'auto',
    dryRun: false,
    status: 'active',
    platformShopId: null,
    color: '#ee4d2d',
    createdAt: '2026-12-05T00:00:00.000Z',
    source: 'native',
    sapoPageId: null,
    shopManagerId: null,
  },
];

const conversations: InboxItem[] = [
  {
    id: 'c1',
    shopId: 's1',
    platformConversationId: 'pc1',
    buyerId: 'b1',
    buyerName: 'Khách Hà',
    lastMessageAt: '2026-12-12T08:00:00.000Z',
    lastMessageFrom: 'buyer',
    lastText: 'Chảo vân đá 28cm dùng được bếp từ không shop?',
    unreadCount: 1,
    needsReply: true,
    state: 'open',
    counterpart: 'buyer',
  },
  {
    id: 'c2',
    shopId: 's1',
    platformConversationId: 'pc2',
    buyerId: 'b2',
    buyerName: 'Khách Minh',
    lastMessageAt: '2026-12-12T07:00:00.000Z',
    lastMessageFrom: 'buyer',
    lastText: 'Nồi inox 3 đáy rửa máy rửa bát được không ạ',
    unreadCount: 0,
    needsReply: true,
    state: 'open',
    counterpart: 'buyer',
  },
];

let listMock: ReturnType<typeof vi.fn>;

beforeEach(() => {
  listMock = vi.fn(async () => conversations);
  window.shopdesk = {
    inbox: { list: listMock },
  } as unknown as ShopDeskApi;
});

afterEach(cleanup);

function OverlayObserver() {
  const open = useOverlayOpen();
  return <span data-testid="palette-overlay">{String(open)}</span>;
}

describe('CommandPalette', () => {
  test('normalizeVi strips Vietnamese diacritics and maps đ to d', () => {
    expect(normalizeVi('Chảo Đá')).toBe('chao da');
  });

  test('renders Trang, Shop, and Khách groups via inbox.list and registers overlay', async () => {
    render(
      <OverlayProvider>
        <OverlayObserver />
        <CommandPalette
          open
          onClose={() => {}}
          shops={shops}
          onSelectTab={() => {}}
          onSelectPart={vi.fn()}
          onSelectShop={() => {}}
          onSelectConversation={() => {}}
        />
      </OverlayProvider>,
    );

    expect(screen.getByTestId('palette-overlay').textContent).toBe('true');
    expect(screen.getByRole('dialog')).toBeTruthy();
    expect(listMock).toHaveBeenCalledWith({ view: 'all' });

    expect(await screen.findByText('Khách Hà')).toBeTruthy();
    expect(screen.getByText('Gia Dụng Minh Phát')).toBeTruthy();
    expect(screen.getByText('Hộp thư')).toBeTruthy();
  });

  test('filters diacritics-insensitively and navigates with arrows and Enter', async () => {
    const onClose = vi.fn();
    const onSelectTab = vi.fn();
    const onSelectShop = vi.fn();
    const onSelectConversation = vi.fn();

    render(
      <OverlayProvider>
        <CommandPalette
          open
          onClose={onClose}
          shops={shops}
          onSelectTab={onSelectTab}
          onSelectPart={vi.fn()}
          onSelectShop={onSelectShop}
          onSelectConversation={onSelectConversation}
        />
      </OverlayProvider>,
    );

    await screen.findByText('Khách Hà');
    const input = screen.getByPlaceholderText('Tìm trang, shop hoặc khách hàng…');

    fireEvent.change(input, { target: { value: 'khach' } });
    expect(screen.getByText('Khách Hà')).toBeTruthy();
    expect(screen.getByText('Khách Minh')).toBeTruthy();
    expect(screen.queryByText('Đơn hàng')).toBeNull();

    fireEvent.keyDown(input, { key: 'ArrowDown' });
    fireEvent.keyDown(input, { key: 'Enter' });

    expect(onSelectConversation).toHaveBeenCalledWith('c2');
    expect(onClose).toHaveBeenCalledTimes(1);

    fireEvent.change(input, { target: { value: 'khong co ket qua nao' } });
    expect(screen.getByText('Không tìm thấy kết quả phù hợp')).toBeTruthy();

    fireEvent.change(input, { target: { value: 'don hang' } });
    fireEvent.keyDown(input, { key: 'Enter' });
    expect(onSelectTab).toHaveBeenCalledWith('orders');
  });

  test('matches the start of words only, and buyer-name matches come first', async () => {
    render(
      <OverlayProvider>
        <CommandPalette open onClose={() => {}} shops={shops} onSelectTab={() => {}} onSelectPart={vi.fn()} onSelectShop={() => {}} onSelectConversation={() => {}} />
      </OverlayProvider>,
    );
    await screen.findByText('Khách Hà');
    const input = screen.getByPlaceholderText('Tìm trang, shop hoặc khách hàng…');

    // 'ha' is inside "khach" and "nhat", but only starts the word "Hà"
    fireEvent.change(input, { target: { value: 'ha' } });
    const options = screen.getAllByRole('option');
    expect(options[0]!.textContent).toContain('Khách Hà');
    expect(screen.queryByText('Khách Minh')).toBeNull();
    expect(screen.queryByText('Nhật ký')).toBeNull();

    // a buyer is also found by a word in their last message
    fireEvent.change(input, { target: { value: 'noi' } });
    expect(screen.getByText('Khách Minh')).toBeTruthy();
    expect(screen.queryByText('Khách Hà')).toBeNull();
  });

  test('Escape closes the palette', async () => {
    const onClose = vi.fn();
    render(
      <OverlayProvider>
        <CommandPalette
          open
          onClose={onClose}
          shops={shops}
          onSelectTab={() => {}}
          onSelectPart={vi.fn()}
          onSelectShop={() => {}}
          onSelectConversation={() => {}}
        />
      </OverlayProvider>,
    );

    await screen.findByText('Khách Hà');
    fireEvent.keyDown(document, { key: 'Escape' });
    expect(onClose).toHaveBeenCalledTimes(1);
  });
});
