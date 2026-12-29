// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import type { Shop } from '../../../core/domain';
import type { InboxItem } from '../../../core/inbox/inbox-store';
import type { StoredOrder } from '../../../core/orders/orders-store';
import type { ShopDeskApi } from '../../../shared/ipc';
import { OverlayProvider } from '../ui/overlay';
import { BuyerPanel } from './BuyerPanel';

afterEach(cleanup);

const shopee = { id: 's1', displayName: 'Gia Dụng Minh Phát', platform: 'shopee' } as Shop;
const tiktok = { id: 's3', displayName: 'Gia Dụng Minh Phát', platform: 'tiktok' } as Shop;
const fake = { id: 's2', displayName: 'Shop thử', platform: 'fake' } as Shop;
const item = { id: 'c1', shopId: 's1', buyerName: 'Khách Hà', platformConversationId: 'pc1' } as InboxItem;
const order: StoredOrder = {
  shopId: 's1',
  platformOrderId: '2781',
  buyerId: 'buyer_1',
  status: 'to_ship',
  items: [{ name: 'CHẢO CHỐNG DÍNH VÂN ĐÁ', variant: '26cm', quantity: 1, price: 219000 }],
  total: 219000,
  currency: 'VND',
  createdAt: '2026-12-10T03:00:00.000Z',
  updatedAt: '2026-12-10T03:00:00.000Z',
  trackingNo: 'SPX0001',
} as StoredOrder;

beforeEach(() => {
  window.shopdesk = {
    orders: { forConversation: vi.fn(async () => [order]), buyerGap: vi.fn(async () => null) },
    products: { search: vi.fn(async () => []) },
    dev: { simulateBuyerMessage: vi.fn(async () => {}), simulateOrderUpdate: vi.fn(async () => {}) },
    onEvent: () => () => {},
  } as unknown as ShopDeskApi;
});

const renderPanel = (shop: Shop) =>
  render(
    <OverlayProvider>
      <BuyerPanel item={{ ...item, shopId: shop.id }} shop={shop} onSimulate={() => {}} />
    </OverlayProvider>,
  );

test("the panel doesn't repeat the buyer's name, which heads the chat beside it", async () => {
  renderPanel(shopee);
  await screen.findByTestId('buyer-order-2781');
  expect(screen.queryByText('Khách Hà')).toBeNull();
});

test("order status uses the platform's own wording", async () => {
  renderPanel(tiktok);
  expect((await screen.findByTestId('buyer-order-2781')).textContent).toContain('Chờ vận chuyển');
});

test('clicking an order card opens the order drawer', async () => {
  renderPanel(shopee);
  fireEvent.click(await screen.findByTestId('buyer-order-2781'));
  expect(screen.getByTestId('order-drawer').textContent).toContain('SPX0001');
});

test('test tools are tucked into a collapsed section, only for the fake platform', async () => {
  renderPanel(fake);
  await screen.findByTestId('buyer-order-2781');
  const tools = screen.getByTestId('dev-tools');
  expect(tools.hasAttribute('open')).toBe(false);
  expect(tools.contains(screen.getByTestId('simulate-buyer'))).toBe(true);
  cleanup();

  renderPanel(shopee);
  await screen.findByTestId('buyer-order-2781');
  expect(screen.queryByTestId('dev-tools')).toBeNull();
});
