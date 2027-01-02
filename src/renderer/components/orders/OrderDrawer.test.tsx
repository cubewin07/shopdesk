// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';
import type { Shop } from '../../../core/domain';
import type { StoredOrder } from '../../../core/orders/orders-store';
import type { OrderStory } from '../../../core/orders/order-story';
import type { ShopDeskApi } from '../../../shared/ipc';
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
  const story = vi.fn<(shopId: string, id: string) => Promise<OrderStory | null>>(async () => null);
  beforeEach(() => {
    window.shopdesk = { orderWork: { story }, onEvent: () => () => {} } as unknown as ShopDeskApi;
  });

  const told: OrderStory = {
    steps: [{ kind: 'placed', done: true, at: '2026-12-10T03:15:00.000Z' }, { kind: 'sent', done: true, at: null }, { kind: 'delivered', done: false, at: null }, { kind: 'paid', done: false, at: null }],
    stock: { state: 'taken', lines: [{ name: 'Chảo 26', quantity: 2 }], unlinked: true },
    money: { state: 'waiting', paid: null, at: '2026-12-20T03:00:00.000Z', dueAt: '2026-12-24T03:00:00.000Z' },
    back: { state: 'said_back', at: '2026-12-22T03:00:00.000Z', outcome: null },
    tracked: true,
  };
  const open = async (over: Partial<OrderStory>) => {
    cleanup();
    story.mockResolvedValue({ ...told, ...over });
    const links = { onOpenLinks: vi.fn(), onOpenReturns: vi.fn(), onOpenTracking: vi.fn() };
    render(<OverlayProvider><OrderDrawer order={sampleOrder} shop={tiktokShop} buyerName="Khách Hà" conversationId={undefined} onClose={() => {}} onOpenConversation={() => {}} links={links} /></OverlayProvider>);
    return { links, section: await screen.findByTestId('order-story') };
  };

  test('tells how far the order is and where its goods and money are, with a way to each page', async () => {
    const { links, section } = await open({});
    expect(story).toHaveBeenCalledWith('s1', 'TT-9012');
    expect(screen.getByTestId('step-placed').textContent).toMatch(/^Đặt hàng, xong10:15, 10\/12$/);
    expect(screen.getByTestId('step-sent').textContent).toBe('Gửi đi, xong');
    expect(screen.getByTestId('step-paid').textContent).toBe('Tiền về, chưa');
    expect(section.textContent).toContain('Đã trừ 2 × Chảo 26. Có sản phẩm chưa liên kết nên chưa trừ kho');
    expect(section.textContent).toContain('Sàn chưa trả, hỏi lần cuối ngày 20/12, hạn 24/12');
    expect(section.textContent).toContain('Sàn báo hàng về ngày 22/12, shop chưa nhận');
    fireEvent.click(screen.getByRole('button', { name: 'Liên kết' }));
    expect(links.onOpenLinks).toHaveBeenCalledOnce();
    fireEvent.click(screen.getAllByRole('button', { name: 'Xem chi tiết' })[0]!);
    expect(links.onOpenTracking).toHaveBeenCalledWith({ shopId: 's1', platformOrderId: 'TT-9012' });
  });

  test('a shop that isn’t followed leads to Hàng hoàn, and a charge isn’t called a payment', async () => {
    const { links, section } = await open({ tracked: false, stock: { ...told.stock, unlinked: false }, back: { state: 'unknown', at: null, outcome: null }, money: { state: 'paid', paid: -12_000, at: '2026-12-20T03:00:00.000Z', dueAt: null } });
    expect(section.textContent).toMatch(/Tính chung, sàn trừ của shop 12\.000\s₫/);
    expect(screen.queryByRole('button', { name: 'Xem chi tiết' })).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Nhận hàng' }));
    expect(links.onOpenReturns).toHaveBeenCalledOnce();
  });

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
