import type { OnlinePlatform } from '../core/domain';
import { FakeConnector } from './fake/fake-connector';
import { ShopeeConnector } from './shopee/shopee-connector';
import { TikTokConnector } from './tiktok/tiktok-connector';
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

/** The shop's page could not make the request at all: no network, or the shop's proxy is down. */
export class UnreachableError extends Error {
  constructor(what: string) {
    super(`${what}: unreachable`);
    this.name = 'UnreachableError';
  }
}

/** The platform answered in a format ShopDesk doesn't know: trying again won't help. */
export class FormatChangedError extends Error {
  constructor(what: string) {
    super(what);
    this.name = 'FormatChangedError';
  }
}

/** Lazada only loads its seller site for now. */
function lazadaConnector(): PlatformConnector {
  const platform = 'lazada';
  const url = 'https://sellercenter.lazada.vn/';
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

/** `reads`, `other`: Shop Manager as the second source of a Shopee shop, and of a TikTok shop. */
export function connectorFor(platform: OnlinePlatform, opts: { log?: (msg: string, details?: Record<string, unknown>) => void; demoOrders?: boolean; demoReturns?: boolean; reads?: ShopReads | null; other?: PlatformConnector | null } = {}): PlatformConnector {
  if (platform === 'fake') return new FakeConnector({ demoOrders: opts.demoOrders, demoReturns: opts.demoReturns });
  if (platform === 'shopee') return new ShopeeConnector({ log: opts.log, reads: opts.reads ?? undefined });
  if (platform === 'tiktok') return new TikTokConnector({ log: opts.log, other: opts.other ?? undefined });
  return lazadaConnector();
}
