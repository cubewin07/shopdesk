import type { PageHandle } from '../types';

/**
 * Orders from TikTok's own order page (docs/platforms/tiktok.md → Orders, read by ShopDesk). The table
 * that TikTok drew holds the full record of each order; ShopDesk looks at it. Nothing is requested,
 * clicked, typed or patched.
 */
export const SELLER_CENTER = /^https:\/\/seller-vn\.tiktok\.com\//;
export const ORDER_PAGE = /^https:\/\/seller-vn\.tiktok\.com\/order\/?(\?|#|$)/;
/** Where TikTok sends a shop that isn't logged in. */
export const LOGIN = /^https:\/\/seller-vn\.tiktok\.com\/account\/(login|register)/;

export type OrderTab = 'all' | 'shipped' | 'completed' | 'cancellation';

/** Newest first. The order page takes no page size or page number from its address. */
export const orderTabUrl = (tab: OrderTab): string => `https://seller-vn.tiktok.com/order?tab=${tab}&selected_sort=6`;

/** One order as the script takes it from the table: no name, address or phone of the buyer. Checked in orders.ts. */
export interface PageOrder {
  id: string;
  createdAt: string;
  total: string;
  currency: string;
  status: number;
  tracking: string[];
  lines: { name: string; variant?: string; sku?: string; quantity: number; price: string; status: number }[];
}

export interface OrderTable {
  rows: number;
  /** Null when the page doesn't keep its orders where ShopDesk knows them. */
  orders: PageOrder[] | null;
  paging: { current: number; size: number; total: number } | null;
  tab: string | null;
  loading: boolean;
  verification: boolean;
}

/** Whole lines of the check, so a product that is called like it doesn't count. */
const VERIFY_LINES = ['Xác minh để tiếp tục', 'Verify to continue'];

export const ORDER_TABLE_SCRIPT = `/*sd:tiktok-orders*/(() => {
  const rows = document.querySelectorAll('tr[data-log_order_status]');
  const el = rows[0] || document.querySelector('table[data-table-component]');
  const key = el && Object.keys(el).find((k) => k.startsWith('__reactFiber$'));
  let held = null, paging = null, loading = false;
  for (let f = key ? el[key] : null, i = 0; f && i < 80 && !paging; f = f.return, i++) {
    const p = f.memoizedProps;
    if (!p || typeof p !== 'object') continue;
    if (p.loading === true || p.isLoading === true) loading = true;
    if (!held && Array.isArray(p.data) && (p.data.length === 0 || (p.data[0] && p.data[0].mainOrderId))) held = p.data;
    if (p.pagination && typeof p.pagination.total === 'number') paging = { current: p.pagination.current, size: p.pagination.size, total: p.pagination.total };
  }
  const state = (x) => x && x.orderStatus ? x.orderStatus.skuDisplayStatus : undefined;
  const orders = held && held.map((o) => ({
    id: o.mainOrderId,
    createdAt: o.createTime,
    total: o.totalFee && o.totalFee.price,
    currency: o.totalFee && o.totalFee.currency,
    status: state(o),
    tracking: (o.fulfillUnitList || []).map((u) => (u.deliveryInfo && u.deliveryInfo.trackingNumber) || ''),
    lines: (o.skuList || []).map((s) => ({ name: s.productName, variant: s.skuName, sku: s.sellerSkuName, quantity: s.quantity, price: s.price && s.price.price, status: state(s) })),
  }));
  const lines = (document.body.innerText || '').split('\\n').map((l) => l.trim().replace(/:$/, ''));
  const frames = Array.from(document.querySelectorAll('iframe')).some((f) => /captcha|verify/i.test(f.src || ''));
  return { rows: rows.length, orders, paging, tab: new URLSearchParams(location.search).get('tab'), loading, verification: frames || lines.some((l) => ${JSON.stringify(VERIFY_LINES)}.includes(l)) };
})()`;

export class OrderPageError extends Error {
  constructor(readonly reason: 'verification' | 'signed_out' | 'layout') {
    super(`tiktok order page: ${reason}`);
  }
}

export interface OrderPageDeps {
  sleep: (ms: number) => Promise<void>;
  loadMs?: number;
  lookMs?: number;
}

/** `null` when it fails or takes longer than `ms`. */
export function within<T>(p: Promise<T>, ms: number): Promise<T | null> {
  let timer: ReturnType<typeof setTimeout>;
  const late = new Promise<null>((r) => (timer = setTimeout(() => r(null), ms)));
  return Promise.race([p.catch(() => null), late]).finally(() => clearTimeout(timer));
}

/** One look at a page that is already open. */
export const lookAt = (page: Pick<PageHandle, 'executeJavaScript'>, ms = 5000): Promise<OrderTable | null> => within(page.executeJavaScript<OrderTable>(ORDER_TABLE_SCRIPT), ms);

const LOOKS = 30;
const STEP_MS = 1000;
/** The page asks for its list twice while it opens: the table counts once this many looks in a row agree. */
const STEADY = 3;

/** Loads one tab once and reads its first page. An empty one only when TikTok's own count is 0. */
export async function readOrderPage(page: PageHandle, tab: OrderTab, d: OrderPageDeps): Promise<OrderTable & { orders: PageOrder[] }> {
  await within(page.loadURL(orderTabUrl(tab)), d.loadMs ?? 30_000); // a redirect rejects too; the looks below decide
  let last = '';
  let same = 0;
  for (let look = 0; look < LOOKS; look++) {
    if (LOGIN.test(page.url())) throw new OrderPageError('signed_out');
    const t = await lookAt(page, d.lookMs);
    if (t?.verification) throw new OrderPageError('verification');
    const settled = t && !t.loading && t.tab === tab && t.orders && t.paging && (t.orders.length > 0 || t.paging.total === 0);
    const ids = settled ? `${t.paging!.total}|${t.orders!.map((o) => o.id).join()}` : '';
    same = settled && ids === last ? same + 1 : 1;
    last = ids;
    if (settled && same >= STEADY) return { ...t, orders: t.orders! };
    await d.sleep(STEP_MS);
  }
  throw new OrderPageError('layout');
}
