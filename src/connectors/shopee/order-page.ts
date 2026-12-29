import type { PageHandle } from '../types';
import { VERIFY_TEXT } from './chat-box';

/**
 * Order numbers from Seller Center's own order page (docs/platforms/shopee.md → Orders, read by
 * ShopDesk). Shopee signs the calls behind that page, so ShopDesk lets the page make them and only reads
 * the links it draws. Nothing is clicked, typed or patched.
 */
export const ORDER_PAGE = 'https://banhang.shopee.vn/portal/sale/order';

export type OrderTab = 'all' | 'unpaid' | 'toship' | 'shipping';

export const orderTabUrl = (tab: OrderTab): string => (tab === 'all' ? ORDER_PAGE : `${ORDER_PAGE}?type=${tab}`);

/** Cards per page of Seller Center's list. A full page means there may be older orders. */
const PAGE_SIZE = 40;
const LOGIN = /^https:\/\/accounts\.shopee\.vn\//;
const VERIFY = /\/verify|captcha/i;

export interface OrderCards {
  cards: number;
  ids: string[];
  /** Cards whose link has no order number. */
  unreadable: number;
  empty: boolean;
  verification: boolean;
}

/** The last card is scrolled into view because the page may draw its cards in batches. */
export const ORDER_CARDS_SCRIPT = `/*sd:orders*/(() => {
  const cards = Array.from(document.querySelectorAll('a[data-testid="order-item"]'));
  const ids = cards.map((a) => (/\\/portal\\/sale\\/order\\/(\\d+)/.exec(a.getAttribute('href') || '') || [])[1]).filter(Boolean);
  const frames = Array.from(document.querySelectorAll('iframe')).some((f) => /captcha|verify/i.test(f.src || ''));
  const prompt = (document.body.innerText || '').split('\\n').some((l) => ${JSON.stringify(VERIFY_TEXT)}.includes(l.trim()));
  if (cards.length) cards[cards.length - 1].scrollIntoView({ block: 'end' });
  return { cards: cards.length, ids: Array.from(new Set(ids)), unreadable: cards.length - ids.length, empty: Boolean(document.querySelector('.empty-order-wrapper')), verification: frames || prompt };
})()`;

export class OrderPageError extends Error {
  constructor(readonly reason: 'verification' | 'signed_out' | 'layout') {
    super(`shopee order page: ${reason}`);
  }
}

export interface OrderPageDeps {
  sleep: (ms: number) => Promise<void>;
  stepMs?: number;
}

/** 30 s for a cold load, like the chat page. */
const LOOKS = 60;
/** The list is complete once this many looks in a row see the same number of cards (2 s). */
const STEADY = 4;
const EMPTY_STEADY = 2;

/** One page of a tab, in Seller Center's order. Never returns an empty list unless Shopee says the tab is empty. */
export async function readOrderIds(page: PageHandle, tab: OrderTab, d: OrderPageDeps): Promise<{ ids: string[]; more: boolean }> {
  await page.loadURL(orderTabUrl(tab)).catch(() => undefined); // a redirect rejects too; the looks below decide
  let last = -1;
  let same = 0;
  for (let look = 0; look < LOOKS; look++) {
    if (LOGIN.test(page.url())) throw new OrderPageError('signed_out');
    if (VERIFY.test(page.url())) throw new OrderPageError('verification');
    const s = await page.executeJavaScript<OrderCards>(ORDER_CARDS_SCRIPT).catch(() => null);
    if (s?.verification) throw new OrderPageError('verification');
    if (s && (s.cards > 0 || s.empty)) {
      same = s.cards === last ? same + 1 : 1;
      last = s.cards;
      if (same >= (s.cards > 0 ? STEADY : EMPTY_STEADY)) {
        if (s.unreadable > 0) break;
        return { ids: s.ids, more: s.cards >= PAGE_SIZE };
      }
    }
    await d.sleep(d.stepMs ?? 500);
  }
  throw new OrderPageError('layout');
}
