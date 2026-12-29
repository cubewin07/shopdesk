import { FEE_PARTS } from '../../../core/finance/types';
import type { OverviewReport } from '../../../core/stats/overview';
import type { FinanceFigures } from '../../../core/stats/sources';
import { vi } from '../../i18n/vi';
import type { MoneySection } from '../money/MoneyView';
import { formatCount, formatPct, formatShort, formatVnd, vnDate } from './format';
import { changeNote, type Figure } from './sales';

const t = vi.overview.money;

export type MoneyPart = 'goods' | 'fees' | 'returns' | 'ads' | 'operating' | 'net';

export interface MoneyFigure {
  part: MoneyPart;
  label: string;
  value: string;
  /** Its share of sales, or how profit changed. */
  note: Figure['note'];
  /** Nobody entered it. */
  missing: boolean;
  /** Its length in the bar; 0 has none. */
  size: number;
  /** Said when it is pointed at. */
  readout: string;
}

/** Something the owner should know about the figures, and where to change it. `warn`: something is missing. */
export interface MoneyNote {
  text: string;
  fix: MoneySection | null;
  warn: boolean;
}

export type MoneyPath =
  | { kind: 'known'; title: string; loss: boolean; figures: MoneyFigure[]; notes: MoneyNote[]; received: string | null }
  | { kind: 'unknown'; title: string; text: string; fixes: MoneySection[]; received: string | null };

const PER = 100_000;

/** Sales, step by step down to what is kept, in words; or what is missing to say it. */
export function moneyPath(r: OverviewReport, everything: boolean): MoneyPath {
  const f = r.finance;
  const received = f?.received == null ? null : t.received(formatVnd(f.received));
  if (!f || f.net === null || f.coveredSales <= 0) return { kind: 'unknown', title: t.unknown.title, received, ...whyUnknown(r) };
  const { net } = f;
  const kept = Math.round(((net / f.coveredSales) * PER) / 100) * 100;
  return {
    kind: 'known',
    title: kept === 0 ? t.even : kept > 0 ? t.keep(formatVnd(kept)) : t.lose(formatVnd(-kept)),
    loss: net < 0,
    figures: figuresOf(f, net, r.previousFinance),
    notes: notesOf(f, everything),
    received,
  };
}

/** The most basic thing that is missing: without orders, cost prices say nothing. */
function whyUnknown(r: OverviewReport): { text: string; fixes: MoneySection[] } {
  const f = r.finance;
  if (!f) return { text: t.unknown.orders, fixes: ['imports'] };
  if (r.totals.orders === 0) {
    const spent = (f.ads ?? 0) + (f.operating ?? 0);
    return { text: spent > 0 ? t.unknown.noSalesSpent(formatVnd(spent)) : t.unknown.noSales, fixes: [] };
  }
  const goods = f.gaps.includes('goods');
  const fees = f.gaps.includes('fees');
  const fixes: MoneySection[] = [...(goods ? (['costPrices'] as const) : []), ...(fees ? (['imports'] as const) : [])];
  const why = goods && fees ? t.unknown.goodsAndFees : goods ? t.unknown.goods : fees ? t.unknown.fees : null;
  // Enough is known of each order, but too few of the period's orders are.
  if (!why && r.readUntil && !r.completeFrom) return { text: t.unknown.readUntil(vnDate(r.readUntil)), fixes: ['imports'] };
  if (!why) return r.completeFrom ? { text: t.unknown.incomplete(vnDate(r.completeFrom)), fixes: ['imports'] } : { text: t.unknown.other, fixes: ['costPrices', 'imports'] };
  // Rounded down: 79,6% is short of the 80% that profit needs.
  const share = f.sales > 0 ? f.coveredSales / f.sales : 0;
  const covered = share > 0 ? ` ${t.unknown.covered(formatPct(share < 0.1 ? share : Math.floor(share * 100) / 100))}` : '';
  return { text: why + covered, fixes };
}

function figuresOf(f: FinanceFigures, net: number, before: FinanceFigures | null): MoneyFigure[] {
  // Every share is of the sales these figures cover, so together they make the whole. Where that is only a part of all sales, it says so.
  const ofSales = f.coveredSales < f.sales ? t.ofCovered : t.ofSales;
  const share = (n: number) => formatPct(Math.abs(n) / f.coveredSales);
  const cost = (part: Exclude<MoneyPart, 'net' | 'returns'>, first: boolean): MoneyFigure => {
    const amount = f[part];
    const label = t.parts[part];
    if (amount === null) return { part, label, value: t.notEntered, note: null, missing: true, size: 0, readout: `${label}: ${t.notEntered.toLowerCase()}` };
    const value = `${part === 'fees' && f.feesEstimated > 0 ? '≈ ' : ''}${formatVnd(amount)}`;
    const readout = `${label}: ${value}, ${ofSales(share(amount))}${part === 'fees' ? feeParts(f) : ''}`;
    return { part, label, value, note: { text: first ? ofSales(share(amount)) : share(amount), tone: 'plain' }, missing: false, size: Math.max(0, amount), readout };
  };
  // Profit with ads taken off is no better or worse than profit without: compare only like with like.
  const alike = before !== null && before.gaps.join() === f.gaps.join();
  const change = alike && before.net !== null && before.net > 0 && net > 0 ? changeNote(net, before.net) : null;
  const label = net < 0 ? t.loss : t.parts.net;
  return [
    cost('goods', true),
    cost('fees', false),
    ...returnsOf(f, share, ofSales),
    cost('ads', false),
    cost('operating', false),
    { part: 'net', label, value: formatVnd(Math.abs(net)), note: change ?? { text: share(net), tone: 'plain' }, missing: false, size: Math.max(0, net), readout: `${label}: ${formatVnd(Math.abs(net))}, ${ofSales(share(net))}` },
  ];
}

/** Refunds and the fees of orders that came back. Most periods have hardly any, so without them there is no part. */
function returnsOf(f: FinanceFigures, share: (n: number) => string, ofSales: (pct: string) => string): MoneyFigure[] {
  const amount = f.refunds + f.returnedFees;
  if (amount <= 0) return [];
  const label = t.parts.returns;
  const parts = [f.refunds > 0 && t.returnParts.refunds(formatShort(f.refunds)), f.returnedFees > 0 && t.returnParts.fees(formatShort(f.returnedFees))].filter(Boolean).join(', ');
  return [{ part: 'returns', label, value: formatVnd(amount), note: { text: share(amount), tone: 'plain' }, missing: false, size: amount, readout: `${label}: ${formatVnd(amount)}, ${ofSales(share(amount))} (${parts})` }];
}

/** The two largest parts of the fees. */
function feeParts(f: FinanceFigures): string {
  const parts = FEE_PARTS.map((p) => ({ p, n: f.feeParts[p] ?? 0 })).filter((x) => x.n > 0);
  if (parts.length === 0) return '';
  return ` (${parts.toSorted((a, b) => b.n - a.n).slice(0, 2).map((x) => `${t.feeParts[x.p]} ${formatShort(x.n)}`).join(', ')})`;
}

function notesOf(f: FinanceFigures, everything: boolean): MoneyNote[] {
  const notes: MoneyNote[] = [];
  const warn = (text: string, fix: MoneySection) => notes.push({ text, fix, warn: true });
  const say = (text: string) => notes.push({ text, fix: null, warn: false });
  if (f.ordersWithoutCost > 0) warn(t.withoutCost(formatCount(f.ordersWithoutCost), formatShort(f.salesWithoutCost)), 'costPrices');
  if (f.ordersWithoutFees > 0) warn(t.withoutFees(formatCount(f.ordersWithoutFees), formatShort(f.salesWithoutFees)), 'imports');
  const ads = f.ads === null || f.gaps.includes('ads');
  const operating = f.operating === null || f.gaps.includes('operating');
  if (ads || operating) warn(ads && operating ? t.noCosts.both : ads ? t.noCosts.ads : t.noCosts.operating, 'costs');
  if (f.ordersEstimated > 0) say(t.estimated(formatCount(f.ordersEstimated)));
  if (f.sharedLeftOut > 0) say((everything ? t.unreadLeftOut : t.sharedLeftOut)(formatVnd(f.sharedLeftOut)));
  return notes;
}
