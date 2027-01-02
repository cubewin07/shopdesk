import type { OrderStatus } from '../../connectors/types';
import type { SettlementsStore } from '../finance/settlements-store';
import { checkOrder } from '../reconcile/order-check';
import type { ReconcileRules } from '../reconcile/rules';
import type { Stock } from '../stock/stock';
import type { Database } from '../store/db';
import type { Receipt, Receipts } from '../tracking/receipts';
import type { OrdersStore } from './orders-store';

export type StepKind = 'placed' | 'sent' | 'delivered' | 'paid' | 'cancelled' | 'returned' | 'closed';
export interface Step {
  kind: StepKind;
  done: boolean;
  /** Only when something states it. */
  at: string | null;
}

/** `closed`: Kho isn't open. `before`: placed before it was. `held`: still here, kept for this order. `none`: it took nothing. */
export type StockState = 'closed' | 'before' | 'held' | 'taken' | 'none';
/** `later`: not owed yet. `waiting`: the platform was asked and hasn't paid. `unknown`: nothing says. */
export type MoneyState = 'later' | 'waiting' | 'paid' | 'unknown';
/** `unread`: this shop's returns can't be read. `unknown`: goods should come back, and nothing says where they are. `open`: a return that hasn't been decided. */
export type BackState = 'none' | 'unread' | 'unknown' | 'open' | 'coming' | 'said_back' | 'received';

/** What ShopDesk knows happened to an order, and what it doesn't know. */
export interface OrderStory {
  steps: Step[];
  stock: {
    state: StockState;
    lines: { name: string; quantity: number }[];
    /** Some of its products aren't linked to goods. */
    unlinked: boolean;
  };
  money: {
    state: MoneyState;
    paid: number | null;
    /** When it was paid, or when the platform was last asked. */
    at: string | null;
    /** The last day it should come. */
    dueAt: string | null;
  };
  back: { state: BackState; at: string | null; outcome: Receipt['outcome'] | null };
  /** Theo dõi đơn has it. */
  tracked: boolean;
}

export interface StoryDeps {
  db: Database;
  orders: OrdersStore;
  stock: Stock;
  settlements: SettlementsStore;
  receipts: Receipts;
  rules: () => ReconcileRules;
  /** Whether the returns of a platform's shops can be read at all. */
  canRead: (platform: string) => boolean;
  now?: () => Date;
}

const LEFT: ReadonlySet<OrderStatus> = new Set(['shipping', 'delivered', 'completed', 'return_refund']);
const ARRIVED: ReadonlySet<OrderStatus> = new Set(['delivered', 'completed']);
const NOT_DECIDED = new Set(['check', 'review', 'shopee', 'disputed', 'claiming', 'unknown']);
const OFF = new Set(['withdrawn', 'rejected']);

/** Null: no such order. */
export function orderStory(d: StoryDeps, shopId: string, platformOrderId: string): OrderStory | null {
  const order = d.orders.get(shopId, platformOrderId);
  if (!order) return null;
  const { platform, deliveredAt } = d.db
    .prepare("SELECT s.platform, json_extract(o.raw_json, '$.deliveredAt') AS deliveredAt FROM orders o JOIN shops s ON s.id = o.shop_id WHERE o.shop_id = ? AND o.platform_order_id = ?")
    .get(shopId, platformOrderId) as { platform: string; deliveredAt: string | null };
  const stock = d.stock.standing(shopId, platformOrderId);
  const left = LEFT.has(order.status) || stock.state === 'taken';
  const canRead = d.canRead(platform);
  const money = moneyOf(d, order, deliveredAt, left);
  const back = backOf(d, order, left, canRead);

  const step = (kind: StepKind, done: boolean, at: string | null = null): Step => ({ kind, done, at: done ? at : null });
  const placed = step('placed', true, order.createdAt || null);
  const paid = step('paid', money.state === 'paid', money.at);
  const steps =
    order.status === 'cancelled'
      ? [placed, ...(left ? [step('sent', true)] : []), step('cancelled', true)]
      : order.status === 'return_refund'
        ? [placed, step('sent', true), ...(deliveredAt ? [step('delivered', true, deliveredAt)] : []), step('returned', true)]
        : order.status === 'other'
          ? [placed, ...(left ? [step('sent', true)] : []), step('closed', true)]
          : [placed, step('sent', left), step('delivered', ARRIVED.has(order.status), deliveredAt), paid];
  return { steps, stock, money, back, tracked: canRead && (left || back.state !== 'none') };
}

function moneyOf(d: StoryDeps, o: { shopId: string; platformOrderId: string; status: OrderStatus; total: number; createdAt: string }, deliveredAt: string | null, left: boolean): OrderStory['money'] {
  const lines = d.settlements.lines({ shopId: o.shopId, platformOrderId: o.platformOrderId });
  const facts = { status: o.status, total: o.total || null, createdAt: o.createdAt ? Date.parse(o.createdAt) : null, deliveredAt: deliveredAt ? Date.parse(deliveredAt) : null };
  const check = checkOrder(facts, lines, { rules: d.rules(), files: [], now: (d.now?.() ?? new Date()).getTime() });
  const dueAt = check.dueAt === null || o.status === 'cancelled' || o.status === 'return_refund' ? null : new Date(check.dueAt).toISOString();
  if (check.paid !== null) return { state: 'paid', paid: check.paid, at: lines.at(-1)!.settledAt, dueAt: null };
  if (!left || o.status === 'shipping') return { state: 'later', paid: null, at: null, dueAt: null };
  const asked = d.db.prepare("SELECT asked_at FROM settlement_reads WHERE shop_id = ? AND platform_order_id = ? AND answer = 'waiting'").pluck().get(o.shopId, o.platformOrderId) as string | undefined;
  return { state: asked ? 'waiting' : 'unknown', paid: null, at: asked ?? null, dueAt };
}

function backOf(d: StoryDeps, o: { shopId: string; platformOrderId: string; status: OrderStatus }, left: boolean, canRead: boolean): OrderStory['back'] {
  const receipt = d.receipts.of(o.shopId).get(o.platformOrderId);
  if (receipt) return { state: 'received', at: receipt.at, outcome: receipt.outcome };
  const rows = (d.db.prepare('SELECT stage, kind, goods_back_at AS backAt FROM returns WHERE shop_id = ? AND platform_order_id = ? ORDER BY first_seen_at').all(o.shopId, o.platformOrderId) as { stage: string; kind: string; backAt: string | null }[]).filter((r) => !OFF.has(r.stage));
  const said = (state: BackState, at: string | null = null) => ({ state, at, outcome: null });
  const backAt = rows.flatMap((r) => r.backAt ?? []).toSorted().at(-1);
  if (backAt) return said('said_back', backAt);
  if (rows.some((r) => r.stage === 'coming' || r.kind === 'failed_delivery')) return said('coming');
  if (rows.some((r) => NOT_DECIDED.has(r.stage))) return said('open');
  if (o.status === 'return_refund' || (o.status === 'cancelled' && left)) return said('unknown');
  return said(!canRead && left ? 'unread' : 'none');
}
