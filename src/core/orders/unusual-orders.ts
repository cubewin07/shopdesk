import { z } from 'zod';
import type { OrderItem, OrderStatus } from '../../connectors/types';
import { unusualLimit, unusualOff, unusualReason } from '../../shared/unusual.vi';
import type { AuditLog } from '../audit';
import type { EventBus } from '../events';
import type { Settings } from '../settings';
import { isQuiet, serviceSettings } from '../stats/service-settings';
import { ORDERS_STALE_MS } from '../stats/shop-sync-store';
import type { Database } from '../store/db';
import { HAS_FLAG } from './orders-store';
import { DEFAULT_LIMITS, HISTORY_DAYS, UNUSUAL_CHOICES, UNUSUAL_REASONS, unusualOrders, type OrderFacts, type Unusual, type UnusualLimits, type UnusualReason } from './unusual';

const KEY = 'orders.unusual';
/** Found during quiet hours, to be told after them, also when ShopDesk starts again in between. */
const UNTOLD = 'orders.unusual.untold';
const UntoldSchema = z.array(z.object({ shopId: z.string(), orderId: z.string(), reason: z.enum(UNUSUAL_REASONS) }));
type Untold = z.infer<typeof UntoldSchema>;
const DAY = 86_400_000;

const limit = (choices: readonly number[]) => z.number().refine((n) => choices.includes(n)).nullable();
const { shipDays, deliveryDays, largeTimes, priceBelow, buyerLost, rateTimes } = UNUSUAL_CHOICES;
export const UnusualLimitsSchema = z.object({
  shipDays: limit(shipDays),
  deliveryDays: limit(deliveryDays),
  largeTimes: limit(largeTimes),
  priceBelow: limit(priceBelow),
  buyerLost: limit(buyerLost),
  rateTimes: limit(rateTimes),
});

export interface UnusualDeps {
  db: Database;
  settings: Settings;
  bus: EventBus;
  audit: AuditLog;
  now?: () => number;
}

interface FlagRow {
  platform_order_id: string;
  reason: UnusualReason;
  subject: string;
  detail: string;
  active: number;
  dismissed_at: string | null;
}

/** Looks over every shop's orders, and remembers each warning so that it is told only once (issue #23). */
export class UnusualOrders {
  private readonly now: () => number;

  constructor(private readonly d: UnusualDeps) {
    this.now = d.now ?? Date.now;
  }

  limits(): UnusualLimits {
    try {
      return UnusualLimitsSchema.parse(JSON.parse(this.d.settings.get(KEY) ?? 'null'));
    } catch {
      return DEFAULT_LIMITS;
    }
  }

  /** What a new limit finds was there before, so nobody is told about it: it only shows up in Đơn hàng. */
  setLimits(limits: UnusualLimits): void {
    const next = UnusualLimitsSchema.parse(limits);
    const before = this.limits();
    this.d.settings.set(KEY, JSON.stringify(next));
    const words = (k: keyof UnusualLimits, n: number | null) => (n === null ? unusualOff : unusualLimit[k].value(n));
    const changed = (Object.keys(unusualLimit) as (keyof UnusualLimits)[]).filter((k) => next[k] !== before[k]);
    if (changed.length > 0) this.d.audit.record({ actor: 'operator', action: 'settings.unusual_orders', details: { note: changed.map((k) => `${unusualLimit[k].label}: ${words(k, before[k])} → ${words(k, next[k])}`).join(', ') } });
    this.scan({ quiet: true });
  }

  /** Orders with a warning that nobody dismissed: what Tổng quan shows, and exactly what "Đơn bất thường" lists. */
  unusualCount(): number {
    return (this.d.db.prepare(`SELECT COUNT(*) AS n FROM orders o JOIN shops s ON s.id = o.shop_id AND s.deleted_at IS NULL WHERE ${HAS_FLAG}`).get() as { n: number }).n;
  }

  /** Puts one warning aside, or brings it back. False: there is no such warning. */
  dismiss(shopId: string, orderId: string, reason: UnusualReason, dismissed = true): boolean {
    const { changes } = this.d.db
      .prepare(`UPDATE order_flags SET dismissed_at = ? WHERE shop_id = ? AND platform_order_id = ? AND reason = ? AND dismissed_at IS ${dismissed ? '' : 'NOT '}NULL`)
      .run(dismissed ? this.iso() : null, shopId, orderId, reason);
    if (changes === 0) return false;
    this.d.audit.record({ actor: 'operator', action: dismissed ? 'order.unusual_dismissed' : 'order.unusual_restored', shopId, details: { orderId, note: `#${orderId}: ${unusualReason[reason]}` } });
    this.d.bus.emit({ type: 'orders.unusual_changed' });
    return true;
  }

  /**
   * Judges every shop again. New warnings are announced, all of a shop together, except on a shop's first look or a
   * `quiet` one. In quiet hours (the same as for waiting buyers) they are kept for the first look after them.
   */
  scan({ quiet = false }: { quiet?: boolean } = {}): void {
    const limits = this.limits();
    const shops = this.d.db
      .prepare(
        `SELECT s.id, r.synced_at, r.complete_from, r.via, f.shop_id IS NOT NULL AS known FROM shops s JOIN order_sync r ON r.shop_id = s.id
         LEFT JOIN order_flag_shops f ON f.shop_id = s.id WHERE s.deleted_at IS NULL AND s.platform <> 'store'`,
      )
      .all() as { id: string; synced_at: string; complete_from: string; via: 'sync' | 'file'; known: number }[];
    const fresh: Untold = [];
    let changed = false;
    for (const shop of shops) {
      const readAt = Date.parse(shop.synced_at);
      // A first look at orders from last week would find this week's as news a moment later: wait until they are read.
      // Nobody reads a shop that only has files: what its file says is all there will be.
      if (!shop.known && shop.via === 'sync' && this.now() - readAt > ORDERS_STALE_MS) continue;
      const r = this.look(shop.id, Math.min(this.now(), readAt), Date.parse(shop.complete_from), limits);
      changed ||= r.changed;
      if (shop.known && !quiet) fresh.push(...r.fresh.map((u) => ({ shopId: shop.id, orderId: u.orderId, reason: u.reason })));
    }
    if (!quiet) this.announce(fresh);
    if (changed) this.d.bus.emit({ type: 'orders.unusual_changed' });
  }

  private announce(fresh: Untold): void {
    const { settings, bus, db } = this.d;
    const kept = this.untold();
    if (fresh.length + kept.length === 0) return;
    if (isQuiet(this.now(), serviceSettings(settings).quiet)) {
      if (fresh.length > 0) settings.set(UNTOLD, JSON.stringify([...kept, ...fresh]));
      return;
    }
    if (kept.length > 0) settings.set(UNTOLD, '[]');
    // As it stands now: one that was sent, or put aside, before the night was over is no news any more.
    const detail = db
      .prepare('SELECT f.detail FROM order_flags f JOIN shops s ON s.id = f.shop_id AND s.deleted_at IS NULL WHERE f.shop_id = ? AND f.platform_order_id = ? AND f.reason = ? AND f.active = 1 AND f.dismissed_at IS NULL')
      .pluck();
    const by = new Map<string, { platformOrderId: string; reason: UnusualReason; detail: string }[]>();
    for (const { shopId, orderId, reason } of [...kept, ...fresh]) {
      const words = detail.get(shopId, orderId, reason) as string | undefined;
      if (words !== undefined) by.set(shopId, [...(by.get(shopId) ?? []), { platformOrderId: orderId, reason, detail: words }]);
    }
    for (const [shopId, orders] of by) bus.emit({ type: 'order.unusual', shopId, orders });
  }

  private untold(): Untold {
    try {
      return UntoldSchema.parse(JSON.parse(this.d.settings.get(UNTOLD) ?? '[]'));
    } catch {
      return [];
    }
  }

  private look(shopId: string, asOf: number, completeFrom: number, limits: UnusualLimits): { fresh: Unusual[]; changed: boolean } {
    const { db } = this.d;
    const stored = db.prepare('SELECT platform_order_id, reason, subject, detail, active, dismissed_at FROM order_flags WHERE shop_id = ? ORDER BY first_seen_at').all(shopId) as FlagRow[];
    const anchors = new Map<string, string[]>();
    for (const f of stored) {
      const key = `${f.reason}|${f.subject}`;
      anchors.set(key, [...(anchors.get(key) ?? []), f.platform_order_id]);
    }
    const found = unusualOrders({ orders: this.orders(shopId, asOf), asOf, completeFrom, anchors }, limits);

    const key = (orderId: string, reason: string) => `${reason}|${orderId}`;
    const before = new Map(stored.map((f) => [key(f.platform_order_id, f.reason), f]));
    const now = new Set(found.map((u) => key(u.orderId, u.reason)));
    const gone = stored.filter((f) => f.active === 1 && !now.has(key(f.platform_order_id, f.reason)));
    // A jump outlasts the days its order counts as new. It goes on under a newer order: the same warning, dismissed or not.
    const moved = new Map<Unusual, FlagRow>();
    for (const u of found) {
      if ((u.reason !== 'cancel_rate' && u.reason !== 'return_rate') || before.has(key(u.orderId, u.reason))) continue;
      const same = gone.find((f) => f.reason === u.reason && f.subject === u.subject);
      if (same) moved.set(u, same);
    }
    const fresh = found.filter((u) => !before.has(key(u.orderId, u.reason)) && !moved.has(u));
    const over = gone.filter((f) => ![...moved.values()].includes(f));
    const kept = found.filter((u) => {
      const f = before.get(key(u.orderId, u.reason));
      return f && (f.active === 0 || f.detail !== u.detail || f.subject !== u.subject);
    });
    db.transaction(() => {
      const add = db.prepare('INSERT INTO order_flags (shop_id, platform_order_id, reason, subject, detail, first_seen_at, active) VALUES (?, ?, ?, ?, ?, ?, 1)');
      const keep = db.prepare('UPDATE order_flags SET active = 1, detail = ?, subject = ? WHERE shop_id = ? AND platform_order_id = ? AND reason = ?');
      const end = db.prepare('UPDATE order_flags SET active = 0 WHERE shop_id = ? AND platform_order_id = ? AND reason = ?');
      for (const u of fresh) add.run(shopId, u.orderId, u.reason, u.subject, u.detail, this.iso());
      const move = db.prepare('UPDATE order_flags SET platform_order_id = ?, detail = ? WHERE shop_id = ? AND platform_order_id = ? AND reason = ?');
      for (const [u, f] of moved) move.run(u.orderId, u.detail, shopId, f.platform_order_id, f.reason);
      for (const u of kept) keep.run(u.detail, u.subject, shopId, u.orderId, u.reason);
      for (const f of over) end.run(shopId, f.platform_order_id, f.reason);
      db.prepare('INSERT INTO order_flag_shops (shop_id, first_at) VALUES (?, ?) ON CONFLICT DO NOTHING').run(shopId, this.iso());
    })();
    return { fresh, changed: fresh.length + moved.size + kept.length + over.length > 0 };
  }

  private orders(shopId: string, asOf: number): OrderFacts[] {
    const rows = this.d.db
      .prepare('SELECT platform_order_id AS id, buyer_id, status, total, items_json, created_at FROM orders WHERE shop_id = ? AND created_at >= ?')
      .all(shopId, new Date(asOf - HISTORY_DAYS * DAY).toISOString()) as { id: string; buyer_id: string | null; status: OrderStatus; total: number | null; items_json: string | null; created_at: string }[];
    return rows.map((r) => ({
      id: r.id,
      buyerId: r.buyer_id ?? '',
      status: r.status,
      total: r.total ?? 0,
      items: r.items_json ? (JSON.parse(r.items_json) as OrderItem[]) : [],
      at: Date.parse(r.created_at),
    }));
  }

  private iso(): string {
    return new Date(this.now()).toISOString();
  }
}
