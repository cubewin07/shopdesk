import type { Platform } from '../core/domain';

/** Where each platform lists the orders to confirm and print labels for: pages the owner has used in ShopDesk, never guessed. */
export const ORDER_PAGES: Partial<Record<Platform, string>> = {
  shopee: 'https://banhang.shopee.vn/portal/sale/order?type=toship',
  tiktok: 'https://seller-vn.tiktok.com/order',
  lazada: 'https://sellercenter.lazada.vn/apps/order/list',
};
