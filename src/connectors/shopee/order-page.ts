import type { PageHandle } from '../types';
import { VERIFY_TEXT } from './chat-box';

/**
 * Order numbers from Seller Center's own order page (docs/platforms/shopee.md → Orders, read by
 * ShopDesk). Shopee signs the calls behind that page, so ShopDesk lets the page make them and only reads
 * the links it draws. Nothing is clicked, typed or patched.
 */
export const ORDER_PAGE = 'https://banhang.shopee.vn/portal/sale/order';

export type OrderTab = 'all' | 'unpaid' | 'toship' | 'shipping';

/** By order date. Seller Center's own default is another date, or whatever the owner chose last. */
export type OrderSort = 'newest' | 'oldest';

export const orderTabUrl = (tab: OrderTab, sort: OrderSort = 'newest'): string => `${ORDER_PAGE}?${tab === 'all' ? '' : `type=${tab}&`}sortBy=create_date_${sort === 'newest' ? 'desc' : 'asc'}`;

/** Cards per page of Seller Center's list. A full page means there may be older orders. */
const PAGE_SIZE = 40;
const LOGIN = /^https:\/\/accounts\.shopee\.vn\//;
const VERIFY = /\/verify|captcha/i;

export interface OrderCards {
  cards: number;
  ids: string[];
  /** Cards whose link has no order number. */
  unreadable: number;
  /** Shopee says there are no orders. */
  empty: boolean;
  /** Shopee says it could not load them; it draws that inside the same box as "no orders". */
  failed: boolean;
  verification: boolean;
}

/** The last card is scrolled into view because the page may draw its cards in batches. */
export const ORDER_CARDS_SCRIPT = `/*sd:orders*/(() => {
  const cards = Array.from(document.querySelectorAll('a[data-testid="order-item"]'));
  const ids = cards.map((a) => (/\\/portal\\/sale\\/order\\/(\\d+)/.exec(a.getAttribute('href') || '') || [])[1]).filter(Boolean);
  const frames = Array.from(document.querySelectorAll('iframe')).some((f) => /captcha|verify/i.test(f.src || ''));
  const prompt = (document.body.innerText || '').split('\\n').some((l) => ${JSON.stringify(VERIFY_TEXT)}.includes(l.trim()));
  const failed = Boolean(document.querySelector('.empty-order-wrapper .server-error'));
  if (cards.length) cards[cards.length - 1].scrollIntoView({ block: 'end' });
  return { cards: cards.length, ids: Array.from(new Set(ids)), unreadable: cards.length - ids.length, empty: !failed && Boolean(document.querySelector('.empty-order-wrapper')), failed, verification: frames || prompt };
})()`;

export class OrderPageError extends Error {
  constructor(readonly reason: 'verification' | 'signed_out' | 'server' | 'layout') {
    super(`shopee order page: ${reason}`);
  }
}

export interface OrderPageDeps {
  sleep: (ms: number) => Promise<void>;
  stepMs?: number;
  /** Limits for a page that never finishes loading, or never answers a look. */
  loadMs?: number;
  lookMs?: number;
}

/** `null` when it takes longer than `ms`. */
export function within<T>(p: Promise<T>, ms: number): Promise<T | null> {
  let timer: ReturnType<typeof setTimeout>;
  const late = new Promise<null>((r) => (timer = setTimeout(() => r(null), ms)));
  return Promise.race([p, late]).finally(() => clearTimeout(timer));
}

/** 30 s for a cold load, like the chat page. */
const LOOKS = 60;
/** The list is complete once this many looks in a row see the same number of cards (2 s). */
const STEADY = 4;
const EMPTY_STEADY = 2;
const FAILED = -2;

/** One page of a tab, in Seller Center's order. Never returns an empty list unless Shopee says the tab is empty. */
export async function readOrderIds(page: PageHandle, tab: OrderTab, d: OrderPageDeps, sort?: OrderSort): Promise<{ ids: string[]; more: boolean }> {
  await within(page.loadURL(orderTabUrl(tab, sort)).catch(() => undefined), d.loadMs ?? 30_000); // a redirect rejects too; the looks below decide
  let last = -1;
  let same = 0;
  for (let look = 0; look < LOOKS; look++) {
    if (LOGIN.test(page.url())) throw new OrderPageError('signed_out');
    if (VERIFY.test(page.url())) throw new OrderPageError('verification');
    const s = await within(page.executeJavaScript<OrderCards>(ORDER_CARDS_SCRIPT).catch(() => null), d.lookMs ?? 2000);
    if (s?.verification) throw new OrderPageError('verification');
    if (s && (s.cards > 0 || s.empty || s.failed)) {
      const seen = s.failed ? FAILED : s.cards;
      same = seen === last ? same + 1 : 1;
      last = seen;
      if (same >= (s.cards > 0 || s.failed ? STEADY : EMPTY_STEADY)) {
        if (s.failed) throw new OrderPageError('server');
        if (s.unreadable > 0) break;
        return { ids: s.ids, more: s.cards >= PAGE_SIZE };
      }
    }
    await d.sleep(d.stepMs ?? 500);
  }
  throw new OrderPageError('layout');
}
