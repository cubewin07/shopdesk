import { ZodError } from 'zod';
import type { Order, OrderStatus } from '../types';
import type { OrderTab } from './order-page';
import { orderDetailRequest, toShopeeOrder } from './orders';
import type { PageRequest, PageResponse } from './page-api';

/** Tabs with orders that can still change and may be too old for the first page of all orders. */
const OPEN_TABS: OrderTab[] = ['unpaid', 'toship', 'shipping'];
/** Shopee's `return_refund` can still end either way, so it is not here. */
const FINISHED: ReadonlySet<OrderStatus> = new Set(['completed', 'cancelled']);
/** These change within minutes; the others within hours. */
const FAST: ReadonlySet<OrderStatus> = new Set(['unpaid', 'to_ship']);
const SLOW_EVERY_MS = 60 * 60_000;
/** Gap between detail requests, so a first read of many orders is not a burst. */
const GAP_MS = 400;

export interface OrderReaderDeps {
  ids: (tab: OrderTab) => Promise<{ ids: string[]; more: boolean }>;
  fetch: (req: PageRequest) => Promise<PageResponse>;
  sleep: (ms: number) => Promise<void>;
  now: () => number;
  log: (msg: string, details: Record<string, unknown>) => void;
}

export interface OrderRead {
  /** Newest first. */
  orders: Order[];
  /** Set when orders in the time asked for may be missing: the list is complete only from here on. */
  completeFrom: string | null;
}

/** A shop's orders: numbers from the order page, each order from its detail call. Remembers what it read until ShopDesk quits. */
export class ShopeeOrderReader {
  private readonly known = new Map<string, { order: Order; readAt: number }>();
  private openTabsRead = false;

  constructor(private readonly d: OrderReaderDeps) {}

  async read(since: Date): Promise<OrderRead> {
    const all = await this.d.ids('all');
    const wanted = new Set(all.ids);
    if (!this.openTabsRead) for (const tab of OPEN_TABS) for (const id of (await this.d.ids(tab)).ids) wanted.add(id);
    for (const id of this.known.keys()) wanted.add(id);

    let missing = 0;
    let first = true;
    for (const id of [...wanted].filter((id) => this.due(id))) {
      if (!first) await this.d.sleep(GAP_MS);
      first = false;
      if (!(await this.readOne(id))) missing += 1;
    }
    if (missing > 0 && this.known.size === 0) throw new Error('shopee order detail: no order could be read');
    this.openTabsRead = true;

    const orders = [...this.known.values()].map((k) => k.order).filter((o) => o.createdAt >= since.toISOString());
    orders.sort((a, b) => b.createdAt.localeCompare(a.createdAt));
    return { orders, completeFrom: missing > 0 ? new Date(this.d.now()).toISOString() : this.reachOf(all, since) };
  }

  private due(id: string): boolean {
    const k = this.known.get(id);
    if (!k) return true;
    if (FINISHED.has(k.order.status)) return false;
    return FAST.has(k.order.status) || this.d.now() - k.readAt >= SLOW_EVERY_MS;
  }

  private async readOne(id: string): Promise<boolean> {
    const r = await this.d.fetch(orderDetailRequest(id));
    // Refused or signed out: the next one would be too.
    if (r.status !== 200) throw new Error(`shopee order detail: HTTP ${r.status}${r.redirect ? ' (redirect)' : ''}`);
    const readAt = this.d.now();
    try {
      this.known.set(id, { order: toShopeeOrder(r.json, new Date(readAt).toISOString()), readAt });
      return true;
    } catch (e) {
      if (!(e instanceof ZodError)) throw e;
      this.d.log('shopee order not readable', { fields: e.issues.map((i) => i.path.join('.')) }); // names only, never values
      return false;
    }
  }

  /** Null when the first page reaches back to `since`. */
  private reachOf(all: { ids: string[]; more: boolean }, since: Date): string | null {
    if (!all.more) return null;
    const oldest = all.ids.map((id) => this.known.get(id)!.order.createdAt).reduce((a, b) => (a < b ? a : b));
    return oldest > since.toISOString() ? oldest : null;
  }
}
