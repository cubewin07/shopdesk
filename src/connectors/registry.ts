import type { Platform } from '../core/domain';
import { FakeConnector } from './fake/fake-connector';
import { ShopeeConnector } from './shopee/shopee-connector';
import type { PlatformConnector } from './types';

export class NotImplementedError extends Error {
  constructor(what: string) {
    super(`${what} is not implemented yet`);
    this.name = 'NotImplementedError';
  }
}

/** The shop's session is not usable right now (logged out, verification). The part is skipped, not failed. */
export class NotLoggedInError extends Error {
  constructor(what: string) {
    super(`${what}: not logged in`);
    this.name = 'NotLoggedInError';
  }
}

const REAL_URLS: Record<Exclude<Platform, 'fake'>, string> = {
  shopee: 'https://banhang.shopee.vn/',
  tiktok: 'https://seller-vn.tiktok.com/',
  lazada: 'https://sellercenter.lazada.vn/',
};

/** TikTok and Lazada only load their seller site for now (Shopee: phase 9, TikTok: phase 11). */
function stubConnector(platform: Exclude<Platform, 'fake'>): PlatformConnector {
  const url = REAL_URLS[platform];
  const notYet = (op: string) => () => Promise.reject(new NotImplementedError(`${platform}.${op}`));
  return {
    platform,
    urls: { login: url, home: url, chat: url },
    attach: async () => {},
    detach: async () => {},
    getSessionState: async () => 'unknown',
    getShopIdentity: notYet('getShopIdentity'),
    listConversations: notYet('listConversations'),
    getMessages: notYet('getMessages'),
    sendText: notYet('sendText'),
    listOrders: notYet('listOrders'),
    getOrder: notYet('getOrder'),
    listProducts: notYet('listProducts'),
  };
}

export function connectorFor(platform: Platform, opts: { log?: (msg: string, details?: Record<string, unknown>) => void; demoOrders?: boolean } = {}): PlatformConnector {
  if (platform === 'fake') return new FakeConnector({ demoOrders: opts.demoOrders });
  if (platform === 'shopee') return new ShopeeConnector({ log: opts.log });
  return stubConnector(platform);
}
