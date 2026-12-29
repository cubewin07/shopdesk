import type { Shop } from '../../../core/domain';
import type { InboxView } from '../../../core/inbox/inbox-store';
import type { ShopScope } from '../shop-scope';

/** Conversation counts per shop id. A shop without conversations is missing. */
export type CountsByShop = Record<string, Record<InboxView, number>>;

const NONE: Record<InboxView, number> = { all: 0, unread: 0, needs_reply: 0, waiting_owner: 0 };

export function sumCounts(counts: CountsByShop, shops: readonly Shop[]): Record<InboxView, number> {
  return shops.reduce((sum, s) => {
    const c = counts[s.id] ?? NONE;
    return { all: sum.all + c.all, unread: sum.unread + c.unread, needs_reply: sum.needs_reply + c.needs_reply, waiting_owner: sum.waiting_owner + c.waiting_owner };
  }, NONE);
}

/** How the owner left the list: kept while ShopDesk runs, so going to another page and back changes nothing. */
export const listLayout: { scope: ShopScope } = { scope: 'all' };
