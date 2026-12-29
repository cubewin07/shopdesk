import type { Platform } from '../domain';
import { periodWindow, type PeriodSpec } from '../stats/period';
import type { FigureScope } from '../stats/sources';
import type { Database } from '../store/db';
import type { StoredCost } from './costs-store';
import { ESTIMATE_ORDERS, type FeeTotals, type Finance } from './finance';
import { COST_KINDS, FEE_PARTS, type CostKind, type FeePart } from './types';

/** A cost has jumped when it is up by this much of what it was, and by at least this many đồng. */
const JUMP_SHARE = 0.3;
const JUMP_LEAST = 100_000;

export interface CostsQuery {
  period: PeriodSpec;
  platform?: Platform;
}
/** Null: not entered, or not read. Never 0 by default. */
export interface CostsReport {
  from: string;
  /** Exclusive. */
  to: string;
  sales: number | null;
  kinds: { kind: CostKind; amount: number | null; before: number | null; jumped: boolean }[];
  /** Costs that belong to no single platform, left out because one was asked for. */
  sharedLeftOut: number;
  platforms: { platform: Platform; sales: number | null; ads: number | null; adsShare: number | null; salesPerAd: number | null }[];
  fees: Omit<FeeTotals, 'parts'> & { parts: { part: FeePart; amount: number; share: number | null; shareBefore: number | null; jumped: boolean }[] };
  /** Newest first. `share`: what it weighs on this period. */
  items: (StoredCost & { share: number })[];
}

export interface LiveShop {
  id: string;
  platform: Platform;
  name: string;
}
/** The shops the figures are about. A test shop's made-up sales must never sit among real ones. */
export function shownShops(db: Database): LiveShop[] {
  const all = db.prepare('SELECT id, platform, display_name AS name FROM shops WHERE deleted_at IS NULL ORDER BY created_at, rowid').all() as LiveShop[];
  const real = all.filter((s) => s.platform !== 'fake');
  return real.length > 0 ? real : all;
}

const jumped = (now: number, before: number): boolean => now >= before * (1 + JUMP_SHARE) && now - before >= JUMP_LEAST;

/** Chi phí: what was spent in a period, on what, and next to the sales it helped to make. */
export function costsReport(db: Database, finance: Finance, q: CostsQuery, now: number): CostsReport {
  const w = periodWindow(q.period, now);
  const shops = shownShops(db);
  const scopeOf = (platform: Platform | undefined, from: number, to: number): FigureScope => ({
    from,
    to,
    shopIds: shops.filter((s) => !platform || s.platform === platform).map((s) => s.id),
    everything: !platform,
  });
  const here = scopeOf(q.platform, w.from, w.to);
  const earlier = scopeOf(q.platform, w.previousFrom, w.previousTo);
  const { items, leftOut } = finance.costsIn(here);
  const before = finance.costsIn(earlier).items;
  const total = (list: typeof items, kind: CostKind) => {
    const own = list.filter((i) => i.cost.kind === kind);
    return own.length === 0 ? null : own.reduce((n, i) => n + i.share, 0);
  };
  const salesIn = (scope: FigureScope) => (finance.readsAny(scope) ? finance.figures(scope).sales : null);

  const { parts, ...fees } = finance.fees(here);
  const feesBefore = finance.fees(earlier);
  const enough = fees.orders >= ESTIMATE_ORDERS && feesBefore.orders >= ESTIMATE_ORDERS;
  const platforms = [...new Set(shops.map((s) => s.platform))].filter((p) => !q.platform || p === q.platform);
  return {
    from: new Date(w.from).toISOString(),
    to: new Date(w.to).toISOString(),
    sales: salesIn(here),
    kinds: COST_KINDS.map((kind) => {
      const [amount, was] = [total(items, kind), total(before, kind)];
      return { kind, amount, before: was, jumped: amount !== null && was !== null && jumped(amount, was) };
    }),
    sharedLeftOut: leftOut,
    platforms: platforms.map((platform) => {
      const scope = scopeOf(platform, w.from, w.to);
      const sales = salesIn(scope);
      const { ads } = finance.figures(scope);
      return { platform, sales, ads, adsShare: ads !== null && sales ? ads / sales : null, salesPerAd: ads && sales !== null ? sales / ads : null };
    }),
    fees: {
      ...fees,
      parts: FEE_PARTS.flatMap((part) => {
        const amount = parts[part];
        if (amount === undefined) return [];
        const share = fees.sales > 0 ? amount / fees.sales : null;
        const was = feesBefore.parts[part];
        const shareBefore = was !== undefined && feesBefore.sales > 0 ? was / feesBefore.sales : null;
        // Fees grow with sales, so it is their share that can jump.
        return [{ part, amount, share, shareBefore, jumped: enough && shareBefore !== null && jumped(amount, shareBefore * fees.sales) }];
      }),
    },
    items: items.map((i) => ({ ...i.cost, share: i.share })),
  };
}
