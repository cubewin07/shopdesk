import { z, ZodError } from 'zod';
import type { Order, OrderStatus } from '../types';
import { OrderPageError, type OrderSort, type OrderTab } from './order-page';
import { orderDetailRequest, toShopeeOrder } from './orders';
import type { PageRequest, PageResponse } from './page-api';

/** Tabs with orders that can still change and may be too old for the first page of all orders. */
const OPEN_TABS: OrderTab[] = ['unpaid', 'toship', 'shipping'];
/** These change within minutes; the others within hours. */
const FAST: ReadonlySet<OrderStatus> = new Set(['unpaid', 'to_ship']);
const HOUR_MS = 60 * 60_000;
const DAY_MS = 24 * HOUR_MS;
/** New orders come with the first page; the tabs of unfinished ones are only a check for what it missed. */
const OPEN_TABS_EVERY_MS = 6 * HOUR_MS;
/** A completed order can still be returned: look once a day while it is this young. */
const RETURN_DAYS = 30;
/** No order changes any more after this. */
const LAST_CHANGE_DAYS = 60;
/** Gap between detail requests, so a first read of many orders is not a burst. */
const GAP_MS = 400;
/** Known orders looked at again in one read; the rest wait for the next one, 10 minutes later. */
const AGAIN_MAX = 100;
/** One order can fail on its own. This many in a row means that Shopee isn't answering. */
const FAILS_IN_A_ROW = 3;
const REFUSED: ReadonlySet<number> = new Set([403, 418, 429]);

export interface OrderReaderDeps {
  ids: (tab: OrderTab, sort?: OrderSort) => Promise<{ ids: string[]; more: boolean }>;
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
  /** Names of the fields that didn't match, when orders came in another format. */
  unreadable: string[];
  /** The codes of all unfinished orders, when this read saw every one of them. */
  open: string[] | null;
}

const Coded = z.object({ code: z.number() });

/** A shop's orders: numbers from the order page, each order from its detail call. Remembers what it read until ShopDesk quits. */
export class ShopeeOrderReader {
  private readonly known = new Map<string, { order: Order; readAt: number }>();
  /** When an order last failed. */
  private readonly failed = new Map<string, number>();
  private openTabsAt: number | null = null;

  constructor(private readonly d: OrderReaderDeps) {}

  /** `stored`: orders read before ShopDesk restarted, to look at again. */
  async read(since: Date, stored: readonly Order[] = []): Promise<OrderRead> {
    for (const o of stored) if (o.sourceId && !this.known.has(o.sourceId)) this.known.set(o.sourceId, { order: o, readAt: Date.parse(o.updatedAt) });
    const all = await this.d.ids('all');
    const open = this.openTabsAt !== null && this.d.now() - this.openTabsAt < OPEN_TABS_EVERY_MS ? null : await this.openIds();

    const unknown = [...new Set([...all.ids, ...(open?.ids ?? [])])].filter((id) => !this.known.has(id));
    const todo = [...unknown, ...this.again()].toSorted((a, b) => Number(this.failed.has(a)) - Number(this.failed.has(b)));
    const { read, stopped, unreadable } = await this.readAll(todo);
    if (read === 0 && todo.length > 0 && (stopped || this.known.size === 0)) {
      throw new OrderDetailError(unreadable);
    }
    if (open && !stopped) this.openTabsAt = this.d.now();

    const orders = [...this.known.values()].map((k) => k.order).filter((o) => o.createdAt >= since.toISOString());
    orders.sort((a, b) => b.createdAt.localeCompare(a.createdAt));
    const everyOpen = open?.complete && [...open.ids].every((id) => this.known.has(id));
    return { orders, completeFrom: this.reachOf(all, since), unreadable, open: everyOpen ? [...open.ids].map((id) => this.known.get(id)!.order.platformOrderId) : null };
  }

  /** One page of each tab, and of a longer one its other end too. `complete` when nothing can lie in between. */
  private async openIds(): Promise<{ ids: Set<string>; complete: boolean }> {
    const ids = new Set<string>();
    let complete = true;
    for (const tab of OPEN_TABS) {
      const newest = await this.d.ids(tab);
      for (const id of newest.ids) ids.add(id);
      if (!newest.more) continue;
      const oldest = await this.d.ids(tab, 'oldest');
      if (!oldest.ids.some((id) => newest.ids.includes(id))) {
        complete = false;
        this.d.log('shopee has more unfinished orders than its page shows', { tab });
      }
      for (const id of oldest.ids) ids.add(id);
    }
    return { ids, complete };
  }

  /** Known orders whose status may have changed: the quick ones first, then those not looked at for longest. */
  private again(): string[] {
    const due = [...this.known].filter(([id, k]) => this.due(id, k));
    const fast = (k: { order: Order }) => Number(FAST.has(k.order.status));
    return due.toSorted(([, a], [, b]) => fast(b) - fast(a) || a.readAt - b.readAt).slice(0, AGAIN_MAX).map(([id]) => id);
  }

  private due(id: string, k: { order: Order; readAt: number }): boolean {
    const now = this.d.now();
    const { status, createdAt } = k.order;
    const days = (now - Date.parse(createdAt)) / DAY_MS;
    if (status === 'cancelled' || days > LAST_CHANGE_DAYS || now - (this.failed.get(id) ?? -Infinity) < HOUR_MS) return false;
    if (status === 'completed') return days <= RETURN_DAYS && now - k.readAt >= DAY_MS;
    return FAST.has(status) || now - k.readAt >= HOUR_MS;
  }

  private async readAll(ids: string[]): Promise<{ read: number; stopped: boolean; unreadable: string[] }> {
    const fields = new Set<string>();
    let read = 0;
    let inARow = 0;
    for (const [i, id] of ids.entries()) {
      if (i > 0) await this.d.sleep(GAP_MS);
      const r = await this.readOne(id);
      if (r === 'ok') {
        this.failed.delete(id);
        read += 1;
        inARow = 0;
        continue;
      }
      this.failed.set(id, this.d.now());
      if (Array.isArray(r)) for (const f of r) fields.add(f);
      if (r === 'refused' || ++inARow >= FAILS_IN_A_ROW) return { read, stopped: true, unreadable: [...fields] };
    }
    return { read, stopped: false, unreadable: [...fields] };
  }

  /** `refused`: Shopee won't answer the next one either. A list: the fields of a body in another format. */
  private async readOne(id: string): Promise<'ok' | 'refused' | 'failed' | string[]> {
    const r = await this.d.fetch(orderDetailRequest(id));
    if (r.redirect || r.status === 401) throw new OrderPageError('signed_out');
    const code = Coded.safeParse(r.json).data?.code ?? 0;
    if (r.status !== 200 || code !== 0) {
      this.d.log('shopee order not read', { status: r.status, code });
      return REFUSED.has(r.status) ? 'refused' : 'failed';
    }
    const readAt = this.d.now();
    try {
      this.known.set(id, { order: { ...toShopeeOrder(r.json, new Date(readAt).toISOString()), sourceId: id }, readAt });
      return 'ok';
    } catch (e) {
      if (!(e instanceof ZodError)) throw e;
      const fields = e.issues.map((i) => i.path.join('.'));
      this.d.log('shopee order not readable', { fields }); // names only, never values
      return fields;
    }
  }

  /** From when no order is missing, or null when that is `since` or earlier. */
  private reachOf(all: { ids: string[]; more: boolean }, since: Date): string | null {
    const now = new Date(this.d.now()).toISOString();
    const reaches = (t: string) => (t > since.toISOString() ? t : null);
    let last: string | null = null;
    for (const id of all.ids) {
      const at = this.known.get(id)?.order.createdAt;
      if (at === undefined) return reaches(last ?? now); // not read: complete down to the order above it
      if (last !== null && at > last) return now; // not by date, so the page proves nothing
      last = at;
    }
    return all.more && last !== null ? reaches(last) : null;
  }
}

/** No order could be read. */
export class OrderDetailError extends Error {
  constructor(readonly fields: string[]) {
    super(`shopee order detail: no order could be read${fields.length ? ` (${fields.join(', ')})` : ''}`);
  }
}
