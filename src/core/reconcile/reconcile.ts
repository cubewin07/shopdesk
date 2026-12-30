import type { OrderStatus } from '../../connectors/types';
import type { Platform } from '../domain';
import type { BankStore, StoredBankEntry } from '../finance/bank-store';
import { IS_READ_KEY } from '../finance/settlement-reads';
import type { SettlementLine, SettlementsStore, StoredPayout } from '../finance/settlements-store';
import { OWN_VOUCHER } from '../finance/types';
import { SALES } from '../orders/sold';
import { periodWindow, vnDate, type PeriodSpec } from '../stats/period';
import { DAY_MS } from '../stats/vn-time';
import type { Database } from '../store/db';
import { bankWindow, certainMatches, fits } from './bank-match';
import { covers, daysSpan, joinSpans, type Span } from './cover';
import { checkOrder, ORDER_RESULTS, sumKnown, type OrderCheck, type OrderFacts, type OrderResult } from './order-check';
import type { ReconcileRules } from './rules';
import { unusualFees, usualFees, type ChargedOrder, type UnusualFee, type UsualFees } from './unusual-fees';

export interface ReconcileQuery {
  period: PeriodSpec;
  platform?: Platform;
  shopId?: string;
}

export interface ReconciledOrder extends OrderCheck {
  shopId: string;
  platformOrderId: string;
  status: OrderStatus | null;
  /** When it was placed; for an order ShopDesk doesn't have, null. */
  placedAt: string | null;
  /** When the platform first settled something of it. */
  settledAt: string | null;
}

export interface FlaggedFee extends UnusualFee {
  order: ReconciledOrder;
}

/**
 * `matched`; `choose`: entries fit, but not beyond doubt; `missing`: the statement covers the days it should have
 * come in, and nothing fits; `waiting`: it can still come in; `no_statement`: the statement doesn't cover those days;
 * `nothing_due`: the payout isn't money to the shop.
 */
export type PayoutState = 'matched' | 'choose' | 'missing' | 'waiting' | 'no_statement' | 'nothing_due';

export interface PayoutRow {
  id: string;
  shopId: string;
  ref: string;
  paidAt: string;
  amount: number;
  state: PayoutState;
  bank: StoredBankEntry | null;
  matchedBy: 'auto' | 'manual' | null;
  /** Orders in it, and what all its lines come to. Null when no line names this payout. */
  orders: number;
  linesNet: number | null;
}

/** One line of a payout, with how its order stands. */
export interface PayoutLine extends SettlementLine {
  result: OrderResult | null;
}

export interface BankChoice extends StoredBankEntry {
  /** Same amount, in the days a payout takes. */
  fits: boolean;
}

/** What a platform paid in one month. Null: no file says. */
export interface PaidMonth {
  platform: Platform;
  /** `YYYY-MM`. */
  month: string;
  /** For orders and adjustments, by the day they were settled. */
  settled: number | null;
  payouts: number;
  transferred: number | null;
  /** Of the transfers, what was found in the bank. */
  arrived: number;
}

export interface ReconcileReport {
  rules: ReconcileRules;
  /** Shops in scope that no payout file was read for, and whether that is all of them. */
  shopsWithoutFile: string[];
  noFile: boolean;
  hasStatement: boolean;
  counts: Record<OrderResult, number>;
  /** Largest first, and at most `LIST_LIMIT` of each. */
  orders: Record<OrderResult, ReconciledOrder[]>;
  totals: {
    /** Of the orders that differ: paid too little, and paid too much. Both positive. */
    short: number;
    over: number;
    /** Sales of the overdue orders before fees, and how many of them have no known total. */
    overdue: number;
    overdueWithoutTotal: number;
  };
  /** Orders placed before the period that differ or are overdue. */
  earlierProblems: number;
  fees: FlaggedFee[];
  /** Those that need a look first, then newest first. */
  payouts: PayoutRow[];
  /** Lines of payout files that belong to no order. */
  adjustments: SettlementLine[];
  /** Money in that belongs to no payout, of every shop: a bank entry doesn't say whose it is. */
  moneyIn: { entries: StoredBankEntry[]; count: number; total: number };
  history: PaidMonth[];
}

export const LIST_LIMIT = 300;
const CHOICES = 100;
/** What is usual goes by the shop's latest orders. */
const USUAL_DAYS = 90;
/** Platforms pay out daily to weekly: files at most this far apart have no payout missing between them. */
const PAYOUT_GAP_DAYS = 6;
const STATEMENT_GAP_DAYS = 0;
/** In-store sales (design §8): no platform pays them out. */
const NO_PAYOUTS = 'store';

interface ShopChecks {
  orders: ReconciledOrder[];
  fees: FlaggedFee[];
  usual: UsualFees | null;
  lines: SettlementLine[];
  hasFile: boolean;
}

const day = (iso: string) => Date.parse(iso);
const NEEDS_LOOK: readonly PayoutState[] = ['missing', 'choose'];
/** How much money an order in a list is about. */
const size = (o: ReconciledOrder) => Math.abs(o.difference || (o.sales ?? o.paid ?? 0));

/** Đối soát: orders, payouts and the bank against each other (overview-money plan, track F). Only reads and compares. */
export class Reconcile {
  constructor(
    private readonly d: {
      db: Database;
      settlements: SettlementsStore;
      bank: BankStore;
      rules: () => ReconcileRules;
      now?: () => Date;
    },
  ) {}

  private now(): number {
    return (this.d.now?.() ?? new Date()).getTime();
  }

  /** Matches the payouts and bank entries that leave no doubt. Safe to repeat: run it whenever new files may have come in. */
  matchCertain(): void {
    const payouts = this.d.settlements.payouts().map((p) => ({ id: p.id, paidAt: day(p.paidAt), amount: p.amount, byHand: p.matchedBy === 'manual' ? p.bankEntryId : null, refused: p.refused }));
    this.d.settlements.setAutoMatches(certainMatches(payouts, this.d.bank.moneyIn().map((e) => ({ id: e.id, bookedAt: day(e.bookedAt), amount: e.amount }))));
  }

  /** `limit`: how many of each list; a file wants them all. */
  report(q: ReconcileQuery, limit = LIST_LIMIT): ReconcileReport {
    const now = this.now();
    const w = periodWindow(q.period, now);
    const within = (iso: string | null) => iso !== null && day(iso) >= w.from && day(iso) < w.to;
    const shops = this.shops(q);
    const platformOf = new Map(shops.map((s) => [s.id, s.platform]));
    const checks = new Map(shops.map((s) => [s.id, this.shopChecks(s.id, now)]));
    const all = [...checks.values()];

    const orders = all.flatMap((c) => c.orders);
    const shown = orders.filter((o) => within(o.placedAt ?? o.settledAt));
    const byResult = (r: OrderResult) => shown.filter((o) => o.result === r).toSorted((a, b) => size(b) - size(a));
    const lists = Object.fromEntries(ORDER_RESULTS.map((r) => [r, byResult(r)])) as Record<OrderResult, ReconciledOrder[]>;
    const showing = new Set(shown);
    const sum = (values: number[]) => values.reduce((a, b) => a + b, 0);

    const everyPayout = this.d.settlements.payouts();
    const mine = everyPayout.filter((p) => platformOf.has(p.shopId) && within(p.paidAt));
    const moneyIn = this.d.bank.moneyIn();
    const taken = new Set(everyPayout.map((p) => p.bankEntryId));
    const free = moneyIn.filter((e) => !taken.has(e.id));
    const unmatched = free.filter((e) => within(e.bookedAt));
    const statement = this.filesOf('bank');
    const byPayout = Map.groupBy(all.flatMap((c) => c.lines).filter((l) => l.payoutRef !== null), (l) => `${l.shopId}|${l.payoutRef}`);
    const inBank = new Map(moneyIn.map((e) => [e.id, e]));
    const payouts = mine.map((p) => this.payoutRow(p, { lines: byPayout.get(`${p.shopId}|${p.ref}`) ?? [], bank: inBank.get(p.bankEntryId ?? '') ?? null, free, statement, now }));
    const { tolerance } = this.d.rules();
    const needsLook = (p: PayoutRow) => NEEDS_LOOK.includes(p.state) || (p.linesNet !== null && Math.abs(p.amount - p.linesNet) > tolerance);
    const withoutFile = shops.filter((s) => !checks.get(s.id)!.hasFile).map((s) => s.id);
    return {
      rules: this.d.rules(),
      shopsWithoutFile: withoutFile,
      noFile: withoutFile.length === shops.length,
      hasStatement: statement.length > 0,
      counts: Object.fromEntries(ORDER_RESULTS.map((r) => [r, lists[r].length])) as Record<OrderResult, number>,
      orders: Object.fromEntries(ORDER_RESULTS.map((r) => [r, lists[r].slice(0, limit)])) as Record<OrderResult, ReconciledOrder[]>,
      totals: {
        short: sum(lists.differs.map((o) => Math.max(0, -o.difference!))),
        over: sum(lists.differs.map((o) => Math.max(0, o.difference!))),
        overdue: sum(lists.overdue.map((o) => o.sales ?? 0)),
        overdueWithoutTotal: lists.overdue.filter((o) => o.sales === null).length,
      },
      earlierProblems: orders.filter((o) => (o.result === 'differs' || o.result === 'overdue') && o.placedAt !== null && day(o.placedAt) < w.from).length,
      fees: all
        .flatMap((c) => c.fees)
        .filter((f) => showing.has(f.order))
        .toSorted((a, b) => b.charged - b.usual - (a.charged - a.usual))
        .slice(0, limit),
      payouts: payouts.toSorted((a, b) => Number(needsLook(b)) - Number(needsLook(a))),
      adjustments: all.flatMap((c) => c.lines).filter((l) => l.platformOrderId === null && within(l.settledAt)).toSorted((a, b) => b.settledAt.localeCompare(a.settledAt)),
      moneyIn: { entries: unmatched.slice(0, limit), count: unmatched.length, total: sum(unmatched.map((e) => e.amount)) },
      history: this.history(platformOf, all.flatMap((c) => c.lines).filter((l) => within(l.settledAt)), mine, inBank),
    };
  }

  /** Every order of one shop as compared, its unusual fees by order, and what is usual there: for Theo dõi đơn. */
  shop(shopId: string): { orders: ReconciledOrder[]; fees: Map<string, FlaggedFee[]>; usual: UsualFees | null; lines: Map<string, SettlementLine[]> } {
    const { orders, fees, usual, lines } = this.shopChecks(shopId, this.now());
    return { orders, usual, fees: Map.groupBy(fees, (f) => f.order.platformOrderId), lines: Map.groupBy(lines.filter((l) => l.platformOrderId !== null), (l) => l.platformOrderId!) };
  }

  /** What the platform wrote about one order, line by line. */
  orderLines(shopId: string, platformOrderId: string): SettlementLine[] {
    return this.d.settlements.lines({ shopId, platformOrderId });
  }

  /** What a payout is made of, largest first. Null: no such payout. */
  payoutLines(payoutId: string): PayoutLine[] | null {
    const p = this.d.settlements.payouts().find((x) => x.id === payoutId);
    if (!p) return null;
    const results = new Map(this.shopChecks(p.shopId, this.now()).orders.map((o) => [o.platformOrderId, o.result]));
    return this.d.settlements
      .lines({ shopId: p.shopId, payoutRef: p.ref })
      .map((l) => ({ ...l, result: l.platformOrderId === null ? null : (results.get(l.platformOrderId) ?? null) }))
      .toSorted((a, b) => Math.abs(b.net) - Math.abs(a.net));
  }

  /** The bank entries a payout could be, likeliest first. Only entries that belong to no payout. */
  bankChoices(payoutId: string): BankChoice[] {
    const payouts = this.d.settlements.payouts();
    const p = payouts.find((x) => x.id === payoutId);
    if (!p) return [];
    const taken = new Set(payouts.map((x) => x.bankEntryId));
    const facts = { paidAt: day(p.paidAt), amount: p.amount };
    const away = (e: BankChoice) => Math.abs(e.amount - p.amount);
    const days = (e: BankChoice) => Math.abs(day(e.bookedAt) - facts.paidAt);
    return this.d.bank
      .moneyIn()
      .filter((e) => !taken.has(e.id))
      .map((e) => ({ ...e, fits: fits(facts, { bookedAt: day(e.bookedAt), amount: e.amount }) }))
      .toSorted((a, b) => Number(b.fits) - Number(a.fits) || away(a) - away(b) || days(a) - days(b))
      .slice(0, CHOICES);
  }

  private shops(q: ReconcileQuery): { id: string; platform: Platform }[] {
    const live = this.d.db.prepare('SELECT id, platform FROM shops WHERE deleted_at IS NULL ORDER BY created_at, rowid').all() as { id: string; platform: Platform }[];
    const paid = live.filter((s) => (s.platform as string) !== NO_PAYOUTS);
    // As on Tổng quan: a test shop's made-up orders must never sit among real ones.
    const real = paid.filter((s) => s.platform !== 'fake');
    return (real.length ? real : paid).filter((s) => (!q.platform || s.platform === q.platform) && (!q.shopId || s.id === q.shopId));
  }

  private shopChecks(shopId: string, now: number): ShopChecks {
    const rules = this.d.rules();
    const files = this.filesOf('payouts', shopId);
    const asked = this.askedAbout(shopId);
    const filesFor = (id: string) => (asked.has(id) ? [...files, asked.get(id)!] : files);
    const lines = this.d.settlements.lines({ shopId });
    const byOrder = Map.groupBy(lines.filter((l) => l.platformOrderId !== null), (l) => l.platformOrderId!);
    const rows = this.d.db
      .prepare(`SELECT platform_order_id AS id, status, ${SALES} AS total, created_at, json_extract(raw_json, '$.deliveredAt') AS delivered_at FROM orders WHERE shop_id = ?`)
      .all(shopId) as { id: string; status: OrderStatus; total: number | null; created_at: string | null; delivered_at: string | null }[];
    const time = (v: string | null) => (v && !Number.isNaN(day(v)) ? day(v) : null);
    const check = (id: string, facts: OrderFacts, placedAt: string | null): ReconciledOrder => ({ shopId, platformOrderId: id, status: facts.status, placedAt, settledAt: byOrder.get(id)?.[0]!.settledAt ?? null, ...checkOrder(facts, byOrder.get(id) ?? [], { rules, files: filesFor(id), now }) });
    // Such a shop needs no file: ShopDesk asks about its orders one after the other.
    const unread = (o: ReconciledOrder): ReconciledOrder => (asked.size > 0 && (o.missing === 'payout_file' || o.missing === 'newer_file') ? { ...o, missing: 'not_read' } : o);
    const known = new Set(rows.map((r) => r.id));
    const orders = [
      // Sources without a total store 0, and nobody sells for 0 ₫.
      ...rows.map((r) => check(r.id, { status: r.status, total: r.total || null, createdAt: time(r.created_at), deliveredAt: time(r.delivered_at) }, r.created_at || null)),
      ...[...byOrder.keys()].filter((id) => !known.has(id)).map((id) => check(id, { status: null, total: null, createdAt: null, deliveredAt: null }, null)),
    ].map(unread);
    return { orders, ...this.flagged(orders, byOrder, this.ownVouchers(shopId), rules.tolerance), lines, hasFile: files.length > 0 || asked.size > 0 };
  }

  private flagged(orders: readonly ReconciledOrder[], lines: ReadonlyMap<string, SettlementLine[]>, vouchers: ReadonlyMap<string, number>, tolerance: number): Pick<ShopChecks, 'fees' | 'usual'> {
    const settledAt = (o: ReconciledOrder) => day(lines.get(o.platformOrderId)!.at(-1)!.settledAt);
    const settled = orders.filter((o) => o.paid !== null && o.status !== null);
    const last = settled.reduce((t, o) => Math.max(t, settledAt(o)), 0);
    const recent = settled.filter((o) => settledAt(o) > last - USUAL_DAYS * DAY_MS);
    const charged = (o: ReconciledOrder): ChargedOrder => {
      const mine = lines.get(o.platformOrderId)!;
      const fees: ChargedOrder['fees'] = Object.fromEntries(Object.keys(Object.assign({}, ...mine.map((l) => l.fees))).map((p) => [p, sumKnown(mine.map((l) => l.fees[p as keyof typeof l.fees])) ?? 0]));
      return { sales: o.sales ?? 0, fees: { ...fees, otherFee: (fees.otherFee ?? 0) - (vouchers.get(o.platformOrderId) ?? 0) } };
    };
    const refunded = (o: ReconciledOrder) => (o.refund ?? 0) > 0 || o.status === 'return_refund';
    const usual = usualFees(recent.filter((o) => o.status !== 'cancelled' && !refunded(o)).map(charged));
    const fees = recent.flatMap((o) =>
      unusualFees({ ...charged(o), cancelled: o.status === 'cancelled', refunded: refunded(o) }, usual, tolerance).map((f) => ({ ...f, order: o })),
    );
    return { fees, usual };
  }

  /** What the shop's own vouchers took off each order: a discount it gave, whatever kind it is summed under. */
  private ownVouchers(shopId: string): Map<string, number> {
    return new Map([...this.d.settlements.charges(shopId)].map(([id, all]) => [id, all.filter((c) => c.name === OWN_VOUCHER).reduce((n, c) => n - c.amount, 0)]));
  }

  /** Orders the shop's own pages were asked about, and until when that answer holds. For each it is as good as a file. */
  private askedAbout(shopId: string): Map<string, Span> {
    const rows = this.d.db.prepare("SELECT platform_order_id AS id, asked_at FROM settlement_reads WHERE shop_id = ? AND answer <> 'unreadable'").all(shopId) as { id: string; asked_at: string }[];
    return new Map(rows.map((r) => [r.id, { from: 0, to: day(r.asked_at) }]));
  }

  /**
   * The time a kind of file was read for: what each import says it covers, and at least the rows it brought.
   * Fees read order by order say nothing about the other orders of those days, so they don't count.
   */
  private filesOf(kind: 'payouts' | 'bank', shopId?: string): Span[] {
    const rows = kind === 'bank' ? 'SELECT import_id, booked_at AS at FROM bank_entries' : `SELECT import_id, settled_at AS at FROM settlements WHERE shop_id = @shopId
             AND NOT (import_id IS NULL AND ${IS_READ_KEY})
           UNION ALL SELECT import_id, paid_at FROM payouts WHERE shop_id = @shopId`;
    const found = this.d.db.prepare(`SELECT MIN(at) AS a, MAX(at) AS b FROM (${rows}) GROUP BY COALESCE(import_id, at)`).all({ shopId }) as { a: string; b: string }[];
    const said = this.d.db
      .prepare(`SELECT covers_from AS a, covers_to AS b FROM imports WHERE kind = @kind AND covers_from IS NOT NULL AND covers_to IS NOT NULL ${shopId ? 'AND shop_id = @shopId' : ''}`)
      .all({ kind, shopId }) as { a: string; b: string }[];
    return joinSpans([...found, ...said].map((r) => daysSpan(r.a, r.b)), kind === 'bank' ? STATEMENT_GAP_DAYS : PAYOUT_GAP_DAYS);
  }

  private payoutRow(p: StoredPayout, x: { lines: readonly SettlementLine[]; bank: StoredBankEntry | null; free: readonly StoredBankEntry[]; statement: readonly Span[]; now: number }): PayoutRow {
    const facts = { paidAt: day(p.paidAt), amount: p.amount };
    const window = bankWindow(facts.paidAt);
    const state = (): PayoutState => {
      if (x.bank) return 'matched';
      if (p.amount <= 0) return 'nothing_due';
      if (x.free.some((e) => fits(facts, { bookedAt: day(e.bookedAt), amount: e.amount }))) return 'choose';
      if (covers(x.statement, window.from, window.to)) return 'missing';
      return x.now < window.to ? 'waiting' : 'no_statement';
    };
    return {
      id: p.id,
      shopId: p.shopId,
      ref: p.ref,
      paidAt: p.paidAt,
      amount: p.amount,
      state: state(),
      bank: x.bank,
      matchedBy: p.matchedBy,
      orders: new Set(x.lines.flatMap((l) => l.platformOrderId ?? [])).size,
      linesNet: sumKnown(x.lines.map((l) => l.net)),
    };
  }

  private history(platformOf: ReadonlyMap<string, Platform>, lines: readonly SettlementLine[], payouts: readonly StoredPayout[], inBank: ReadonlyMap<string, StoredBankEntry>): PaidMonth[] {
    const out = new Map<string, PaidMonth>();
    const at = (shopId: string, iso: string): PaidMonth => {
      const platform = platformOf.get(shopId)!;
      const month = vnDate(day(iso)).slice(0, 7);
      const key = `${platform}|${month}`;
      if (!out.has(key)) out.set(key, { platform, month, settled: null, payouts: 0, transferred: null, arrived: 0 });
      return out.get(key)!;
    };
    for (const l of lines) {
      const m = at(l.shopId, l.settledAt);
      m.settled = (m.settled ?? 0) + l.net;
    }
    for (const p of payouts) {
      const m = at(p.shopId, p.paidAt);
      m.payouts += 1;
      m.transferred = (m.transferred ?? 0) + p.amount;
      m.arrived += inBank.get(p.bankEntryId ?? '')?.amount ?? 0;
    }
    const order = [...new Set(platformOf.values())];
    return [...out.values()].toSorted((a, b) => order.indexOf(a.platform) - order.indexOf(b.platform) || b.month.localeCompare(a.month));
  }
}
