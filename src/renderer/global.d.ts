import type { ShopDeskApi } from '../shared/ipc';

declare global {
  interface Window {
    shopdesk: ShopDeskApi;
  }
}
