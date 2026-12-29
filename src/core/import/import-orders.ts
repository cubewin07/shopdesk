import type { Order, OrderStatus } from '../../connectors/types';
import { OrdersStore } from '../orders/orders-store';
import { saysLess } from '../orders/richer-items';
import { ShopSyncStore } from '../stats/shop-sync-store';
import { vnDate, vnDateStart, type VnDate } from '../stats/period';
import { DAY_MS } from '../stats/vn-time';
import { SAMPLES, type ImportJob, type Outcome } from './outcome';
import { coversOf, daysOf, readOrders, type FileOrder } from './read-orders';

/** Nothing happens to an order after these, except that it comes back. */
const ENDED: ReadonlySet<OrderStatus> = new Set(['completed', 'cancelled', 'return_refund']);
/** Known statuses that a file's "unpaid" may still replace. */
const NOT_PAID_YET: ReadonlySet<OrderStatus> = new Set(['unpaid', 'other']);
/** Days without an order around the file's own that the owner can vouch for. Further off is a typing mistake. */
const MAX_EXTRA_DAYS = 100;

export function importOrders({ db, table, options, shop, fileAt, now }: ImportJob): Outcome {
  const { orders, skips, notes, broken } = readOrders(table, now, shop!.platform);
  const shopId = shop!.id;
  const store = new OrdersStore(db);
  const readRaw = db.prepare('SELECT raw_json FROM orders WHERE shop_id = ? AND platform_order_id = ?').pluck();
  const sync = db.prepare("SELECT synced_at FROM order_sync WHERE shop_id = ? AND via = 'sync'").pluck().get(shopId) as string | undefined;

  const n = { added: 0, known: 0, updated: 0 };
  for (const o of orders) {
    const there = store.get(shopId, o.platformOrderId);
    if (!there) {
      store.upsert(shopId, { ...o, updatedAt: o.createdAt, readAt: fileAt });
      n.added += 1;
      continue;
    }
    n.known += 1;
    const { shopId: _shop, ...known } = there;
    const raw = JSON.parse((readRaw.get(shopId, o.platformOrderId) as string | null) ?? '{}') as Partial<Order>;
    const before: Order = { ...known, ...pick(raw, ['buyerName', 'deliveredAt', 'sourceId', 'readAt']) };
    const next = newer(before, o, fileAt, sync);
    if (same(before, next)) continue;
    store.upsert(shopId, next);
    n.updated += 1;
  }

  const found = daysOf(orders);
  const days = found && chosenDays(found, options.from, options.to);
  const complete = options.complete ?? !notes.some((x) => x.code === 'one_status');
  const covers = days && complete ? coversOf(days, broken, Date.parse(fileAt)) : [];
  const held = new ShopSyncStore(db);
  for (const s of covers) held.recordFile(shopId, s.from, s.to);

  return {
    ...n,
    skips,
    notes,
    days,
    complete,
    covers,
    samples: orders.slice(0, SAMPLES).map((o) => ({ at: o.createdAt, title: o.platformOrderId, detail: o.items.map((i) => `${i.name} ×${i.quantity}`).join(', '), amount: o.total || null, status: o.status })),
    ...(covers.length > 0 && { coversFrom: covers[0]!.from, coversTo: covers.at(-1)!.to }),
  };
}

/**
 * The order as it is known after this file. A connector's row is as old as its last read; a file's row as old as that file.
 * An older file still knows better when it says how the order ended and ShopDesk doesn't.
 */
function newer(before: Order, o: FileOrder, fileAt: string, sync: string | undefined): Order {
  const known = [before.readAt ?? sync ?? '', before.updatedAt].toSorted().at(-1)!;
  // What only the file says is worth having whatever its age.
  const extra = { ...pick(o, ['buyerName', 'deliveredAt']), ...pick(before, ['buyerName', 'deliveredAt']) };
  if (known > fileAt && (ENDED.has(before.status) || !ENDED.has(o.status))) return { ...before, ...extra, items: saysLess(before, o) ? o.items : before.items };
  return {
    ...before,
    ...pick(o, ['buyerName', 'deliveredAt', 'trackingNo']),
    // A status nobody knows says nothing: a cancelled order would become a sale. And no paid order becomes unpaid again:
    // Shopee's "Chờ xác nhận" may mean either.
    ...(o.status !== 'other' && !(o.status === 'unpaid' && !NOT_PAID_YET.has(before.status)) && pick(o, ['status', 'platformStatus'])),
    total: o.total || before.total,
    items: saysLess(o, before) ? before.items : o.items,
    readAt: fileAt,
  };
}

/** Everything but when it was read: the same order again is nothing new. */
const same = (a: Order, b: Order): boolean => {
  const of = (o: Order) => JSON.stringify([o.status, o.platformStatus, o.total, o.items.map((i) => [i.name, i.variant ?? '', i.sku ?? '', i.quantity, i.price]), o.trackingNo ?? '', o.buyerName ?? '', o.deliveredAt ?? '']);
  return of(a) === of(b);
};

function pick<T extends object, K extends keyof T>(o: T, keys: readonly K[]): Partial<Pick<T, K>> {
  return Object.fromEntries(keys.filter((k) => o[k] !== undefined).map((k) => [k, o[k]])) as Partial<Pick<T, K>>;
}

/** The owner may say the file also covers days without orders around them, or fewer days than it has. */
function chosenDays(found: { from: VnDate; to: VnDate }, from = found.from, to = found.to): { from: VnDate; to: VnDate } {
  const reach = (d: VnDate, days: number) => vnDate(vnDateStart(d) + days * DAY_MS);
  const [first, last] = [reach(found.from, -MAX_EXTRA_DAYS), reach(found.to, MAX_EXTRA_DAYS)];
  const start = from < first ? first : from > found.to ? found.to : from;
  return { from: start, to: to > last ? last : to < start ? start : to };
}
