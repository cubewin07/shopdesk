import type { OnlinePlatform } from '../core/domain';
import { FakeConnector } from './fake/fake-connector';
import { ShopeeConnector } from './shopee/shopee-connector';
import type { PlatformConnector, ShopReads } from './types';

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

/** A helper source (ShopManager) is closed or refuses us. The shop itself is fine: skip the part and try again later. */
export class SourceUnavailableError extends Error {
  constructor(what: string) {
    super(what);
    this.name = 'SourceUnavailableError';
  }
}

const REAL_URLS: Record<Exclude<OnlinePlatform, 'fake'>, string> = {
  shopee: 'https://banhang.shopee.vn/',
  tiktok: 'https://seller-vn.tiktok.com/',
  lazada: 'https://sellercenter.lazada.vn/',
};

/** TikTok and Lazada only load their seller site for now (Shopee: phase 9, TikTok: phase 11). */
function stubConnector(platform: Exclude<OnlinePlatform, 'fake'>): PlatformConnector {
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

export function connectorFor(platform: OnlinePlatform, opts: { log?: (msg: string, details?: Record<string, unknown>) => void; demoOrders?: boolean; reads?: ShopReads | null } = {}): PlatformConnector {
  if (platform === 'fake') return new FakeConnector({ demoOrders: opts.demoOrders });
  if (platform === 'shopee') return new ShopeeConnector({ log: opts.log, reads: opts.reads ?? undefined });
  return stubConnector(platform);
}
