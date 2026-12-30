import type { OrderItem, OrderStatus } from '../../connectors/types';
import type { SettlementsStore, StoredCharge } from '../finance/settlements-store';
import type { Reconcile } from '../reconcile/reconcile';
import type { ReconcileRules } from '../reconcile/rules';
import { vnDate } from '../stats/period';
import type { Database } from '../store/db';
import { problemKey, uncovered, type Cases, type CaseState, type OrderCase } from './cases';
import { judge, type Problem, type ProblemKind, type TrackStage, type Undecided, type Verdict } from './judge';
import type { Receipt, Receipts } from './receipts';
import type { ReturnsStore, StoredReturn } from './returns-store';

/** Cần làm, Đang trả, Chờ tiền, Đã xong (design §6). */
export const TRACK_TABS = ['todo', 'returning', 'awaiting', 'done'] as const;
export type TrackTab = (typeof TRACK_TABS)[number];

export interface TrackedOrder {
  shopId: string;
  platformOrderId: string;
  placedAt: string | null;
  status: OrderStatus | null;
  what: string;
  stage: TrackStage;
  tab: TrackTab;
  /** What still needs somebody. Problems that were claimed or accepted are in `settled`. */
  problems: Problem[];
  settled: Problem[];
  undecided: Undecided[];
  case: { state: CaseState; note: string; at: string; /** Given back since it was claimed. */ recovered: number } | null;
  /** The next deadline. */
  replyBy: string | null;
  sales: number | null;
  /** What the platform states it paid and took, all together. Null: nothing yet. */
  paid: number | null;
  receipt: Receipt | null;
  returned: boolean;
  /** Its goods should come back, and nobody has them yet. */
  awaitsGoods: boolean;
  /** When something last happened, to list by. */
  movedAt: string | null;
}

export interface TrackDetail extends TrackedOrder {
  returns: StoredReturn[];
  charges: StoredCharge[];
  /** For orders whose charges have no names. */
  moneyAskedAt: string | null;
  /** The charge that may stay when everything comes back. */
  allowed: number;
}

export interface TrackedShop {
  shopId: string;
  /** When its returns were last read. Null: never. */
  readAt: string | null;
  beganAt: string | null;
}
export interface LostSum {
  shopId: string;
  /** `YYYY-MM`. */
  month: string;
  kind: ProblemKind;
  label: string;
  orders: number;
  amount: number;
}
export interface TrackPage {
  shops: TrackedShop[];
  /** Shops whose returns ShopDesk can't read. */
  unchecked: string[];
  counts: Record<TrackTab, number>;
  /** Orders in `awaiting` that ShopDesk hasn't asked the platform about yet: not known to be unpaid. */
  moneyUnread: number;
  orders: Record<TrackTab, TrackedOrder[]>;
  /** Accepted as lost, the largest first. */
  lost: LostSum[];
}
export interface TrackQuery {
  shopId?: string;
  /** `YYYY-MM`, by the day the order was placed. What needs doing is listed whatever its month. */
  month?: string;
}

const LIST_LIMIT = 300;
/** Kinds without a sum: what they name is about time or goods, and the same money may be named by another problem. */
const ABOUT_TIME: ReadonlySet<ProblemKind> = new Set(['reply_due', 'claim_unanswered', 'no_news']);

interface OrderRow {
  id: string;
  status: OrderStatus;
  created_at: string | null;
  items: string | null;
}

/** Theo dõi đơn: every order of the shops whose returns are read, from shipped to money in hand. Reads and compares only. */
export class Tracking {
  constructor(
    private readonly d: {
      db: Database;
      returns: ReturnsStore;
      settlements: SettlementsStore;
      reconcile: Reconcile;
      receipts: Receipts;
      cases: Cases;
      rules: () => ReconcileRules;
      /** Whether a shop's returns can be read at all. */
      canRead: (platform: string) => boolean;
      now?: () => Date;
    },
  ) {}

  page(q: TrackQuery = {}, limit = LIST_LIMIT): TrackPage {
    const { followed, unchecked } = this.shops();
    const shops = followed.filter((s) => !q.shopId || s.shopId === q.shopId);
    const every = shops.flatMap((s) => this.ofShop(s.shopId));
    const shown = every.filter((o) => o.tab === 'todo' || !q.month || (o.placedAt !== null && vnDate(Date.parse(o.placedAt)).startsWith(q.month)));
    const by = (tab: TrackTab) => shown.filter((o) => o.tab === tab).toSorted(tab === 'todo' ? urgentFirst : (a, b) => (b.movedAt ?? '').localeCompare(a.movedAt ?? ''));
    const lists = { todo: by('todo'), returning: by('returning'), awaiting: by('awaiting'), done: by('done') };
    return {
      shops,
      unchecked: q.shopId ? unchecked.filter((id) => id === q.shopId) : unchecked,
      counts: { todo: lists.todo.length, returning: lists.returning.length, awaiting: lists.awaiting.length, done: lists.done.length },
      moneyUnread: lists.awaiting.filter((o) => o.undecided.includes('not_read')).length,
      // What needs somebody is never left out.
      orders: { todo: lists.todo, returning: lists.returning.slice(0, limit), awaiting: lists.awaiting.slice(0, limit), done: lists.done.slice(0, limit) },
      lost: lostSums(every.filter((o) => o.case?.state === 'accepted'), q.month),
    };
  }

  /** What needs somebody, in every shop. */
  todo(): TrackDetail[] {
    return this.shops().followed.flatMap((s) => this.ofShop(s.shopId)).filter((o) => o.tab === 'todo').toSorted(urgentFirst);
  }

  order(shopId: string, platformOrderId: string): TrackDetail | null {
    return this.ofShop(shopId, platformOrderId)[0] ?? null;
  }

  /** The owner took it up with the platform, let it go, or changed their mind. It covers what is wrong right now. */
  settle(shopId: string, platformOrderId: string, state: CaseState | null, note = ''): void {
    const o = this.order(shopId, platformOrderId);
    if (!o) throw new Error('unknown order');
    const problems = [...o.problems, ...o.settled].filter((p, i, all) => all.findIndex((x) => problemKey(x) === problemKey(p)) === i);
    if (state !== null && problems.length === 0) throw new Error('nothing is wrong with it');
    this.d.cases.set(shopId, platformOrderId, state, { problems, netThen: o.paid, note });
  }

  private shops(): { followed: TrackedShop[]; unchecked: string[] } {
    const live = this.d.db.prepare("SELECT id, platform FROM shops WHERE deleted_at IS NULL AND platform <> 'store' ORDER BY created_at, rowid").all() as { id: string; platform: string }[];
    // A test shop's made-up orders must never sit among real ones.
    const real = live.some((s) => s.platform !== 'fake') ? live.filter((s) => s.platform !== 'fake') : live;
    return {
      followed: real.filter((s) => this.d.canRead(s.platform)).map((s) => {
        const reads = this.d.returns.readsOf(s.id);
        return { shopId: s.id, readAt: reads?.readAt ?? null, beganAt: reads?.beganAt ?? null };
      }),
      unchecked: real.filter((s) => !this.d.canRead(s.platform)).map((s) => s.id),
    };
  }

  private ofShop(shopId: string, only?: string): TrackDetail[] {
    const now = (this.d.now?.() ?? new Date()).getTime();
    const rules = this.d.rules();
    const began = this.d.returns.readsOf(shopId)?.beganAt;
    const returns = Map.groupBy(this.d.returns.of(shopId), (r) => r.platformOrderId);
    const receipts = this.d.receipts.of(shopId);
    const cases = this.d.cases.of(shopId);
    const charges = this.d.settlements.charges(shopId);
    const asked = new Map((this.d.db.prepare("SELECT platform_order_id AS id, asked_at AS at FROM settlement_reads WHERE shop_id = ? AND answer <> 'unreadable'").all(shopId) as { id: string; at: string }[]).map((r) => [r.id, r.at]));
    const rows = new Map((this.d.db.prepare('SELECT platform_order_id AS id, status, created_at, items_json AS items FROM orders WHERE shop_id = ?').all(shopId) as OrderRow[]).map((r) => [r.id, r]));
    const compared = this.d.reconcile.shop(shopId);
    const checks = new Map(compared.orders.map((o) => [o.platformOrderId, o]));
    const ids = only === undefined ? [...new Set([...checks.keys(), ...returns.keys()])] : [only];

    return ids.flatMap((id): TrackDetail[] => {
      const row = rows.get(id);
      const back = returns.get(id) ?? [];
      const check = checks.get(id);
      if (!row && back.length === 0) return [];
      // Before it ships there is nothing to follow, and one cancelled then has cost nothing.
      if (back.length === 0 && row && (NOT_SHIPPED.has(row.status) || (row.status === 'cancelled' && (check?.paid ?? null) === null))) return [];
      const items = JSON.parse(row?.items ?? '[]') as OrderItem[];
      const verdict = judge(
        {
          status: row?.status ?? null,
          createdAt: row?.created_at ? Date.parse(row.created_at) : null,
          items: items.map((i) => ({ name: i.name, variant: i.variant ?? '', quantity: i.quantity, price: i.price })),
          returns: back,
          followedSince: began ? Date.parse(began) : null,
          lines: compared.lines.get(id) ?? [],
          charges: charges.get(id) ?? [],
          moneyAskedAt: asked.has(id) ? Date.parse(asked.get(id)!) : null,
          receipt: receipts.get(id) ?? null,
          check: check ?? { result: 'unknown', missing: 'order', sales: null, refund: null, fees: 0, unstated: [], expected: null, paid: null, difference: null, part: null, dueAt: null },
          unusual: compared.fees.get(id) ?? [],
          usual: compared.usual,
        },
        rules,
        now,
      );
      const lines = compared.lines.get(id) ?? [];
      const paid = check?.paid ?? null;
      const told = cases.get(id) ?? null;
      const problems = uncovered(verdict.problems, told, rules.tolerance);
      const moved = [...lines.map((l) => l.settledAt), ...back.map((r) => r.changedAt), row?.created_at ?? ''].toSorted().at(-1);
      const what = items.length > 0 ? items.map((i) => said(i.name, i.variant, i.quantity)) : (back[0]?.items ?? []).map((i) => said(i.name, i.variant, i.quantity));
      return [
        {
          shopId,
          platformOrderId: id,
          placedAt: row?.created_at || null,
          status: row?.status ?? null,
          what: what.join(', '),
          stage: verdict.stage,
          tab: tabOf(verdict, problems, told),
          problems,
          settled: verdict.problems.filter((p) => !problems.includes(p)),
          undecided: [...new Set(verdict.undecided.map((u) => (NEEDS_A_FILE.has(u) ? 'not_read' : u)))],
          case: told && { state: told.state, note: told.note, at: told.at, recovered: told.state === 'claimed' ? recovered(told, paid, charges.get(id) ?? []) : 0 },
          replyBy: problems.flatMap((p) => p.by ?? []).toSorted()[0] ?? null,
          sales: check?.sales ?? null,
          paid,
          receipt: receipts.get(id) ?? null,
          returned: back.length > 0,
          awaitsGoods: awaitsGoods(back, receipts.get(id) ?? null, verdict),
          movedAt: moved || null,
          returns: back,
          charges: charges.get(id) ?? [],
          moneyAskedAt: asked.get(id) ?? null,
          allowed: verdict.allowed,
        },
      ];
    });
  }
}

/** What Đối soát wants a file for, ShopDesk reads itself in the shops followed here. */
const NEEDS_A_FILE: ReadonlySet<Undecided> = new Set(['payout_file', 'newer_file']);
const NOT_SHIPPED: ReadonlySet<OrderStatus> = new Set(['unpaid', 'to_confirm', 'to_ship', 'cancel_requested']);
const said = (name: string, variant: string | undefined, quantity: number) => `${quantity} × ${name}${variant ? ` (${variant})` : ''}`;

function tabOf(v: Verdict, open: readonly Problem[], c: OrderCase | null): TrackTab {
  if (open.length > 0) return 'todo';
  // Accepted: whatever else it says, nobody waits for it.
  if (c?.state === 'accepted' && v.problems.length > 0) return 'done';
  if (v.problems.length > 0) return 'returning'; // claimed, and not given back yet
  if (v.stage === 'shipping' || v.stage === 'to_be_paid') return 'awaiting';
  return v.stage === 'watching' || v.stage === 'done' ? 'done' : 'returning';
}

function awaitsGoods(returns: readonly StoredReturn[], receipt: Receipt | null, v: Verdict): boolean {
  if (returns.length === 0 || (receipt && receipt.outcome !== 'missing') || v.undecided.includes('back_before')) return false;
  return returns.some((r) => r.stage !== 'withdrawn' && r.stage !== 'rejected' && r.stage !== 'won' && r.stage !== 'ended');
}

/** Only a line of the platform's own counts as given back, never what a return page says. */
function recovered(c: OrderCase, paid: number | null, charges: readonly StoredCharge[]): number {
  const since = charges.filter((x) => x.settledAt > c.at);
  return paid === null || since.length === 0 ? 0 : Math.max(0, paid - (c.netThen ?? 0));
}

const worth = (o: TrackedOrder) => Math.max(0, ...o.problems.map((p) => Math.abs(p.amount ?? 0)));
/** Soonest deadline first, then the most money. */
function urgentFirst(a: TrackedOrder, b: TrackedOrder): number {
  if (a.replyBy !== b.replyBy) return a.replyBy === null ? 1 : b.replyBy === null ? -1 : a.replyBy.localeCompare(b.replyBy);
  return worth(b) - worth(a);
}

/** What was let go, by shop, month and reason: a charge that keeps coming back stands out. */
function lostSums(orders: readonly TrackedOrder[], month?: string): LostSum[] {
  const out = new Map<string, LostSum>();
  const counted = new Set<string>();
  for (const o of orders) {
    const at = vnDate(Date.parse(o.case!.at)).slice(0, 7);
    if (month && at !== month) continue;
    for (const p of o.settled) {
      if (ABOUT_TIME.has(p.kind) || p.amount === null) continue;
      // The buyer's reason says nothing about how money was lost.
      const label = p.kind === 'refunded_no_goods' ? '' : (p.label ?? '');
      const key = `${o.shopId}|${at}|${p.kind}|${label}`;
      const sum = out.get(key) ?? { shopId: o.shopId, month: at, kind: p.kind, label, orders: 0, amount: 0 };
      const again = `${key}|${o.platformOrderId}`;
      out.set(key, { ...sum, orders: sum.orders + (counted.has(again) ? 0 : 1), amount: sum.amount + Math.abs(p.amount) });
      counted.add(again);
    }
  }
  return [...out.values()].toSorted((a, b) => b.month.localeCompare(a.month) || b.amount - a.amount);
}
