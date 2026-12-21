import { hasDataConnector, type Platform } from '../core/domain';
import { FakeConnector } from './fake/fake-connector';
import type { PlatformConnector } from './types';

export class NotImplementedError extends Error {
  constructor(what: string) {
    super(`${what} is not implemented yet`);
    this.name = 'NotImplementedError';
  }
}

const REAL_URLS: Record<Exclude<Platform, 'fake'>, string> = {
  shopee: 'https://banhang.shopee.vn/',
  tiktok: 'https://seller-vn.tiktok.com/',
  lazada: 'https://sellercenter.lazada.vn/',
};

/** Real platforms only load their seller site for now; data access arrives in Phases 7–9. */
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

export function connectorFor(platform: Platform): PlatformConnector {
  if (platform === 'fake') return new FakeConnector();
  if (hasDataConnector(platform)) throw new Error(`${platform} is marked connected but has no connector`);
  return stubConnector(platform);
}
