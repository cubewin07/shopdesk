import { describe, expect, test } from 'vitest';
import type { PageHandle } from '../types';
import { ORDER_CARDS_SCRIPT, orderTabUrl, readOrderIds, type OrderCards } from './order-page';

/** Runs the in-page script against links with these addresses. */
function inPage(hrefs: (string | null)[], o: { empty?: boolean; error?: boolean; text?: string; frames?: string[] } = {}): OrderCards {
  const scrolled: number[] = [];
  const cards = hrefs.map((href, i) => ({ getAttribute: () => href, scrollIntoView: () => scrolled.push(i) }));
  const document = {
    querySelectorAll: (s: string) => (s === 'a[data-testid="order-item"]' ? cards : s === 'iframe' ? (o.frames ?? []).map((src) => ({ src })) : []),
    querySelector: (s: string) => ((s === '.empty-order-wrapper' && o.empty) || (s === '.empty-order-wrapper .server-error' && o.error) ? {} : null),
    body: { innerText: o.text ?? '' },
  };
  const out = new Function('document', `return ${ORDER_CARDS_SCRIPT}`)(document) as OrderCards;
  if (hrefs.length) expect(scrolled).toEqual([hrefs.length - 1]); // the page draws more cards as it scrolls
  return out;
}

describe('the order page script', () => {
  test("takes each order's number from its link, once", () => {
    expect(inPage(['/portal/sale/order/200000000000001', 'https://banhang.shopee.vn/portal/sale/order/200000000000002?x=1', '/portal/sale/order/200000000000001'])).toEqual({
      cards: 3,
      ids: ['200000000000001', '200000000000002'],
      unreadable: 0,
      empty: false,
      failed: false,
      verification: false,
    });
  });

  test('a card without an order number is counted, not skipped silently', () => {
    expect(inPage(['/portal/sale/order/200000000000001', '/portal/other', null]).unreadable).toBe(2);
  });

  test("knows Shopee's empty tab and its verification", () => {
    expect(inPage([], { empty: true })).toMatchObject({ cards: 0, empty: true, failed: false });
    // Shopee draws its server error inside the same box as "no orders".
    expect(inPage([], { empty: true, error: true })).toMatchObject({ empty: false, failed: true });
    expect(inPage([], { text: "Verification can't be completed" }).verification).toBe(true);
    expect(inPage([], { frames: ['https://x.shopee.vn/captcha/v2'] }).verification).toBe(true);
  });
});

const cards = (n: number, over: Partial<OrderCards> = {}): OrderCards => ({ cards: n, ids: Array.from({ length: n }, (_, i) => String(200000000000001 + i)), unreadable: 0, empty: false, failed: false, verification: false, ...over });

/** A page that answers each look with the next state, then keeps the last one. */
function page(states: OrderCards[], url?: string) {
  const loads: string[] = [];
  let looks = 0;
  const p: PageHandle = {
    url: () => url ?? loads.at(-1) ?? 'about:blank',
    loadURL: async (u) => void loads.push(u),
    onDomReady: () => () => {},
    executeJavaScript: async <T,>() => states[Math.min(looks++, states.length - 1)] as T,
  };
  return { p, loads };
}
const deps = { sleep: async () => {}, stepMs: 0 };

describe('readOrderIds', () => {
  test('opens the tab and reads its orders', async () => {
    const { p, loads } = page([cards(0), cards(3)]);
    expect(await readOrderIds(p, 'toship', deps)).toEqual({ ids: cards(3).ids, more: false });
    expect(loads).toEqual(['https://banhang.shopee.vn/portal/sale/order?type=toship&sortBy=create_date_desc']);
    // Without it Seller Center uses the order the owner chose last.
    expect(orderTabUrl('all')).toBe('https://banhang.shopee.vn/portal/sale/order?sortBy=create_date_desc');
    expect(orderTabUrl('shipping', 'oldest')).toBe('https://banhang.shopee.vn/portal/sale/order?type=shipping&sortBy=create_date_asc');
  });

  test('cards drawn in batches are all waited for; a full page means there may be more', async () => {
    const { p } = page([cards(5), cards(5), cards(10), cards(25), cards(40)]);
    expect(await readOrderIds(p, 'all', deps)).toEqual({ ids: cards(40).ids, more: true });
  });

  test("an empty tab needs Shopee's own empty state, seen twice", async () => {
    expect(await readOrderIds(page([cards(0, { empty: true })]).p, 'unpaid', deps)).toEqual({ ids: [], more: false });
    expect(await readOrderIds(page([cards(0, { empty: true }), cards(2)]).p, 'unpaid', deps)).toEqual({ ids: cards(2).ids, more: false });
  });

  test('a page that never shows orders, or shows unreadable ones, is an error, not "no orders"', async () => {
    await expect(readOrderIds(page([cards(0)]).p, 'all', deps)).rejects.toMatchObject({ reason: 'layout' });
    await expect(readOrderIds(page([cards(3, { unreadable: 1 })]).p, 'all', deps)).rejects.toMatchObject({ reason: 'layout' });
  });

  test("Shopee's server error is an error, not an empty shop; one that goes away is waited out", async () => {
    await expect(readOrderIds(page([cards(0, { failed: true })]).p, 'all', deps)).rejects.toMatchObject({ reason: 'server' });
    expect(await readOrderIds(page([cards(0, { failed: true }), cards(2)]).p, 'all', deps)).toEqual({ ids: cards(2).ids, more: false });
  });

  test('a page that never finishes loading, or never answers, does not hold up the next read', async () => {
    const loading = page([cards(2)]);
    loading.p.loadURL = () => new Promise(() => {});
    // What it already shows is good enough.
    expect(await readOrderIds(loading.p, 'all', { ...deps, loadMs: 5 })).toEqual({ ids: cards(2).ids, more: false });
    const hung = page([cards(2)]);
    hung.p.executeJavaScript = () => new Promise(() => {});
    await expect(readOrderIds(hung.p, 'all', { ...deps, lookMs: 1 })).rejects.toMatchObject({ reason: 'layout' });
  });

  test('a captcha or the login page stops at once', async () => {
    await expect(readOrderIds(page([cards(3, { verification: true })]).p, 'all', deps)).rejects.toMatchObject({ reason: 'verification' });
    await expect(readOrderIds(page([cards(3)], 'https://banhang.shopee.vn/verify/traffic').p, 'all', deps)).rejects.toMatchObject({ reason: 'verification' });
    await expect(readOrderIds(page([cards(3)], 'https://accounts.shopee.vn/seller/login').p, 'all', deps)).rejects.toMatchObject({ reason: 'signed_out' });
  });
});
