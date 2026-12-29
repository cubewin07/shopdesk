import { SourceUnavailableError } from '../registry';
import type { ShopReads } from '../types';
import { ShopManagerError } from './client';
import type { ShopManagerConnector } from './shopmanager-connector';

/** Unreadable answers stay errors: they mean the format changed, and someone has to look. */
async function available<T>(run: () => Promise<T>): Promise<T> {
  try {
    return await run();
  } catch (e) {
    if (e instanceof ShopManagerError && e.code !== 'bad_response') throw new SourceUnavailableError(`ShopManager (${e.code}): ${e.message}`);
    throw e;
  }
}

/** ShopManager as a helper for a shop that ShopDesk reads itself: its failures don't mean the shop is broken. */
export function shopManagerReads(c: ShopManagerConnector): ShopReads {
  return {
    listOrders: (opts) => available(() => c.listOrders(opts)),
    getOrder: (id) => available(() => c.getOrder(id)),
    listReviews: (opts) => available(() => c.listReviews(opts)),
  };
}
