import type { InboxItem } from '../../../core/inbox/inbox-store';
import { nextUp } from './next-up';

export interface ListSections {
  /** Who the owner should answer, in the order to answer them. */
  waiting: InboxItem[];
  /** The other buyers, newest first. */
  answered: InboxItem[];
  /** Ads, vouchers and vendors: never waiting. */
  others: InboxItem[];
}

const newestFirst = (a: InboxItem, b: InboxItem) => (b.lastMessageAt ?? '').localeCompare(a.lastMessageAt ?? '');

/** Hộp thư's list. A chat may be given more than once (it comes from several queries): the first copy counts. */
export function listSections(items: readonly InboxItem[], now?: number): ListSections {
  const byId = new Map<string, InboxItem>();
  for (const it of items) if (!byId.has(it.id)) byId.set(it.id, it);
  const all = [...byId.values()];
  const waiting = nextUp(all, now);
  const waits = new Set(waiting.map((it) => it.id));
  const rest = all.filter((it) => !waits.has(it.id)).sort(newestFirst);
  return { waiting, answered: rest.filter((it) => it.counterpart !== 'non_buyer'), others: rest.filter((it) => it.counterpart === 'non_buyer') };
}
