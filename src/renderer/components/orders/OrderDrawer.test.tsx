// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, test, vi } from 'vitest';
import type { Shop } from '../../../core/domain';
import type { StoredOrder } from '../../../core/orders/orders-store';
import { OverlayProvider, useOverlayOpen } from '../ui/overlay';
import { OrderDetail, OrderDrawer } from './OrderDrawer';

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

const tiktokShop = { id: 's1', displayName: 'TikTok Bếp', color: '#111111', platform: 'tiktok' } as Shop;

const sampleOrder: StoredOrder = {
  shopId: 's1',
  platformOrderId: 'TT-9012',
  buyerId: 'buyer_ha',
  status: 'to_ship',
  platformStatus: 'AWAITING_SHIPMENT',
  total: 468_000,
  currency: 'VND',
  items: [
    { name: 'CHẢO CHỐNG DÍNH VÂN ĐÁ', variant: '26cm', quantity: 2, price: 219_000 },
    { name: 'VUNG KÍNH CƯỜNG LỰC', quantity: 1, price: 30_000 },
  ],
  trackingNo: 'VN123456789',
  createdAt: '2026-12-10T03:15:00.000Z',
  updatedAt: '2026-12-10T03:20:00.000Z',
};

describe('OrderDetail', () => {
  test('a price the source does not give is left out, not shown as 0 ₫', () => {
    const items = [{ name: 'NỒI INOX', quantity: 2, price: 0 }, { name: '+3 món khác', quantity: 3, price: 0, unnamed: true as const }];
    const { container } = render(<OrderDetail order={{ ...sampleOrder, items }} shop={tiktokShop} buyerName={undefined} conversationId={undefined} onOpenConversation={() => {}} />);
    expect(container.textContent).toContain('NỒI INOX× 2+3 món khác');
    expect(container.textContent).not.toMatch(/(^|[^\d.])0\s₫/);
  });

  test('nor is a total it does not give', () => {
    render(<OrderDetail order={{ ...sampleOrder, total: 0 }} shop={tiktokShop} buyerName={undefined} conversationId={undefined} onOpenConversation={() => {}} />);
    expect(screen.getByTestId('order-total').textContent).toBe('Chưa rõ');
  });

  test('renders items with variant, quantity, price, total, buyer, date, per-platform status, and tracking', () => {
    render(
      <OrderDetail
        order={sampleOrder}
        shop={tiktokShop}
        buyerName="Khách Hà"
        conversationId="conv-1"
        onOpenConversation={() => {}}
        onOpenShop={() => {}}
      />,
    );

    expect(screen.getByText('Khách Hà')).toBeTruthy();
    expect(screen.getByText('TikTok Bếp')).toBeTruthy();
    expect(screen.getByText('Chờ vận chuyển')).toBeTruthy();
    expect(screen.getByText('VN123456789')).toBeTruthy();
    expect(screen.getByText('CHẢO CHỐNG DÍNH VÂN ĐÁ')).toBeTruthy();
    expect(screen.getByText(/26cm\s*×\s*2/)).toBeTruthy();
    expect(screen.getByText('VUNG KÍNH CƯỜNG LỰC')).toBeTruthy();
    expect(screen.getByText(/468\.000\s₫/)).toBeTruthy();
  });

  test('copies tracking number and shows Đã sao chép', async () => {
    const writeText = vi.fn(async () => {});
    Object.defineProperty(navigator, 'clipboard', { value: { writeText }, configurable: true });

    render(
      <OrderDetail
        order={sampleOrder}
        shop={tiktokShop}
        buyerName="Khách Hà"
        conversationId="conv-1"
        onOpenConversation={() => {}}
        onOpenShop={() => {}}
      />,
    );

    await act(async () => {
      fireEvent.click(screen.getByTestId('copy-tracking'));
    });

    expect(writeText).toHaveBeenCalledWith('VN123456789');
    expect(screen.getByTestId('copy-tracking').textContent).toContain('Đã sao chép');
  });

  test('orders without tracking show Chưa có mã vận đơn and no copy button', () => {
    render(
      <OrderDetail
        order={{ ...sampleOrder, trackingNo: undefined }}
        shop={tiktokShop}
        buyerName={undefined}
        conversationId={undefined}
        onOpenConversation={() => {}}
        onOpenShop={() => {}}
      />,
    );

    expect(screen.getByText('Chưa có mã vận đơn')).toBeTruthy();
    expect(screen.queryByTestId('copy-tracking')).toBeNull();
    expect(screen.getByText('buyer_ha')).toBeTruthy();
    expect((screen.getByTestId('order-open-conversation') as HTMLButtonElement).disabled).toBe(true);
  });

  test('triggers Mở hội thoại and Mở trên sàn callbacks', () => {
    const onOpenConversation = vi.fn();
    const onOpenShop = vi.fn();
    render(
      <OrderDetail
        order={sampleOrder}
        shop={tiktokShop}
        buyerName="Khách Hà"
        conversationId="conv-1"
        onOpenConversation={onOpenConversation}
        onOpenShop={onOpenShop}
      />,
    );

    fireEvent.click(screen.getByTestId('order-open-conversation'));
    expect(onOpenConversation).toHaveBeenCalledWith('conv-1');

    fireEvent.click(screen.getByTestId('order-open-shop'));
    expect(onOpenShop).toHaveBeenCalledWith('s1');
  });

  test('long spaceless Vietnamese product names render without throwing', () => {
    const longProduct = 'CHAOCHONGDINHVANDACAOCAPCHIUHIEUDUNGBEPTU28CMSIEUBEN'.repeat(2);
    render(
      <OrderDetail
        order={{ ...sampleOrder, items: [{ name: longProduct, variant: '28cm', quantity: 1, price: 249_000 }] }}
        shop={tiktokShop}
        buyerName="Khách Hà"
        conversationId="conv-1"
        onOpenConversation={() => {}}
        onOpenShop={() => {}}
      />,
    );
    expect(screen.getByText(longProduct)).toBeTruthy();
  });
});

function OverlayProbe() {
  const open = useOverlayOpen();
  return <span data-testid="overlay-open">{String(open)}</span>;
}

describe('OrderDrawer', () => {
  test('registers with OverlayProvider and closes on Escape and backdrop click', () => {
    const onClose = vi.fn();
    render(
      <OverlayProvider>
        <OverlayProbe />
        <OrderDrawer
          order={sampleOrder}
          shop={tiktokShop}
          buyerName="Khách Hà"
          conversationId="conv-1"
          onClose={onClose}
          onOpenConversation={() => {}}
          onOpenShop={() => {}}
        />
      </OverlayProvider>,
    );

    expect(screen.getByRole('dialog')).toBeTruthy();
    expect(screen.getByTestId('overlay-open').textContent).toBe('true');

    fireEvent.keyDown(document, { key: 'Escape' });
    expect(onClose).toHaveBeenCalledTimes(1);

    fireEvent.click(screen.getByTestId('drawer-backdrop'));
    expect(onClose).toHaveBeenCalledTimes(2);
  });
});
