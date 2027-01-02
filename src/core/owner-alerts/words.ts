import { alertText as t, sendFailureCauses, unknownSendFailure } from '../../shared/labels.vi';
import { unusualReason, unusualSummary } from '../../shared/unusual.vi';
import { UNUSUAL_REASONS } from '../orders/unusual';
import type { AlertKind } from '../stats/service-settings';
import { HOUR_MS } from '../stats/vn-time';
import type { AlertMessage, AlertTarget, DayFigures, Problem } from './types';

export type Of<K extends Problem['kind']> = Extract<Problem, { kind: K }>;
export interface Context {
  now: number;
  shopName: (id: string) => string;
  waitMinutes: number;
}

const NAMED = 3;
const MAX_NAME = 60;
/** An unusual order's reason with its figures needs more room than a name. */
const MAX_BODY = 180;
const cut = (s: string, max = MAX_NAME) => (s.length > max ? `${s.slice(0, max - 1)}…` : s);
const number = (n: number) => Math.round(n).toLocaleString('vi-VN');
/** Rounded down, so nobody counts on time they don't have. */
const left = (ms: number) => (ms >= HOUR_MS ? t.hours(Math.floor(ms / HOUR_MS)) : t.minutes(Math.max(1, Math.floor(ms / 60_000))));
const clock = (iso: string) => new Date(iso).toLocaleTimeString('vi-VN', { hour: '2-digit', minute: '2-digit', hour12: false, timeZone: 'Asia/Ho_Chi_Minh' });
const named = (names: string[]): [string[], number] => [names.slice(0, NAMED).map((n) => cut(n)), names.length - NAMED];
export const ofKind = <K extends Problem['kind']>(list: readonly Problem[], kind: K) => list.filter((p): p is Of<K> => p.kind === kind);
export const soonestFirst = (list: readonly Of<'return'>[]) => list.toSorted((a, b) => a.replyBy.localeCompare(b.replyBy));

/** Where Claude is got going again. */
export const claudeSection = (state: Of<'claude'>['state']) => (state === 'off_duty' ? 'settings-mcp' : 'settings-autopilot');

/** One notification for everything of one kind that came together. */
export function alertMessage(kind: AlertKind, problems: readonly Problem[], c: Context): AlertMessage {
  const [[title, body], open] = WORDS[kind](problems, c);
  return { kind, title: cut(title!, 90), body: cut(body!, MAX_BODY), open };
}

type Said = [string[], AlertTarget];
const chat = (p: { conversationId: string }): AlertTarget => ({ to: 'conversation', conversationId: p.conversationId });

const WORDS: Record<AlertKind, (problems: readonly Problem[], c: Context) => Said> = {
  draft: (list, c) => {
    const all = ofKind(list, 'draft');
    const [one] = all;
    return all.length === 1 ? [t.draft.one(c.shopName(one!.shopId), cut(one!.buyer)), chat(one!)] : [t.draft.many(all.length, ...named(all.map((p) => p.buyer))), { to: 'approvals' }];
  },
  waiting: (list, c) => {
    const all = ofKind(list, 'waiting');
    const [one] = all;
    return all.length === 1
      ? [t.waiting.one(c.shopName(one!.shopId), cut(one!.buyer), c.waitMinutes), chat(one!)]
      : [t.waiting.many(all.length, c.waitMinutes, ...named(all.map((p) => p.buyer))), { to: 'waiting' }];
  },
  failed: (list, c) => {
    const all = ofKind(list, 'failed');
    const buyers = [...new Map(all.map((p) => [p.conversationId, p.buyer])).values()];
    const [one] = all;
    // Several lines of one reply fail together: that is one chat to open.
    return buyers.length === 1
      ? [t.failed.one(c.shopName(one!.shopId), cut(one!.buyer), sendFailureCauses[one!.cause] ?? unknownSendFailure), chat(one!)]
      : [t.failed.many(all.length, ...named(buyers)), { to: 'inbox' }];
  },
  return: (list, c) => {
    const all = soonestFirst(ofKind(list, 'return'));
    const first = all[0]!;
    const time = left(Date.parse(first.replyBy) - c.now);
    return all.length === 1
      ? [t.return.one(time, first.orderId, c.shopName(first.shopId)), { to: 'return', shopId: first.shopId, orderId: first.orderId }]
      : [t.return.many(all.length, time, first.orderId, c.shopName(first.shopId)), { to: 'returns' }];
  },
  order: (list, c) => {
    const all = ofKind(list, 'order');
    const first = all[0]!;
    const orders = new Set(all.map((p) => `${p.shopId}|${p.orderId}`)).size;
    const shop = c.shopName(first.shopId);
    if (orders === 1) {
      const reasons = all.map((p) => unusualReason[p.reason].toLocaleLowerCase('vi-VN')).join(', ');
      return [t.order.one(shop, reasons, first.orderId, all.map((p) => p.detail).join('. ')), { to: 'order', shopId: first.shopId, orderId: first.orderId }];
    }
    return [t.order.many(all.every((p) => p.shopId === first.shopId) ? shop : null, orders, byReason(all).join(', ')), { to: 'orders' }];
  },
  stock: (list) => {
    const all = ofKind(list, 'stock');
    return [[t.stock.title(all.length), t.stock.body(...named(all.map((p) => p.name)), all.reduce((n, p) => n + p.listings, 0))], { to: 'stock' }];
  },
  shop: (list, c) => {
    const all = ofKind(list, 'shop');
    const said = all.map((p) => `${c.shopName(p.shopId)} ${t.shop.state[p.state]}`);
    const [one] = all;
    return all.length === 1
      ? [[`${c.shopName(one!.shopId)}: ${t.shop.state[one!.state]}`, t.shop.one[one!.state]], { to: 'shop', shopId: one!.shopId }]
      : [[t.shop.many(all.length), t.named(said.slice(0, NAMED).join(', '), all.length - NAMED, 'shop')], { to: 'today' }];
  },
  claude: (list) => {
    const { state } = ofKind(list, 'claude')[0]!;
    return [t.claude[state], { to: 'settings', section: claudeSection(state) }];
  },
};

function byReason(orders: readonly Of<'order'>[]): string[] {
  return UNUSUAL_REASONS.flatMap((reason) => {
    const n = orders.filter((o) => o.reason === reason).length;
    return n > 0 ? [unusualSummary[reason](n)] : [];
  });
}

/** 08:00: the work of the day, the most pressing first. */
export function morningMessage(open: readonly Problem[], day: DayFigures, now: number): AlertMessage {
  const p = t.morning.parts;
  const count = (kind: Problem['kind'], say: (n: number) => string, n = ofKind(open, kind).length) => (n > 0 ? [say(n)] : []);
  const stock = (state: 'sold_out' | 'low') => ofKind(open, 'stock').filter((s) => s.state === state).length;
  const parts = [
    ...(ofKind(open, 'claude').length > 0 ? [p.claude] : []),
    ...count('shop', p.shop, new Set(ofKind(open, 'shop').map((s) => s.shopId)).size),
    ...count('return', p.return, ofKind(open, 'return').filter((r) => Date.parse(r.replyBy) - now <= 24 * HOUR_MS).length),
    ...count('draft', p.draft),
    ...count('waiting', p.waiting),
    ...count('failed', p.failed),
    ...count('order', p.cancelRequested, day.cancelRequested),
    ...count('order', p.toConfirm, day.toConfirm),
    ...count('order', p.toShip, day.toShip),
    ...byReason(ofKind(open, 'order')),
    ...count('stock', p.soldOut, stock('sold_out')),
    ...count('stock', p.low, stock('low')),
    ...count('rated', p.rated),
  ];
  return { kind: 'morning', title: t.morning.title, body: parts.length > 0 ? `${parts.join(', ')}.` : t.morning.none, open: { to: 'today' } };
}

/** 21:30: the day's results, and the returns nobody could answer in time tomorrow. */
export function eveningMessage(open: readonly Problem[], day: DayFigures, until: number, c: Context): AlertMessage {
  const e = t.evening;
  const due = soonestFirst(ofKind(open, 'return').filter((r) => Date.parse(r.replyBy) <= until));
  const [first] = due;
  const { sales } = day;
  const title = !sales ? e.unread : sales.orders === 0 ? e.noOrders : e.title(number(sales.orders), `${number(sales.revenue)} ₫`);
  const body = [
    first ? e.returns(due.length, first.orderId, c.shopName(first.shopId), clock(first.replyBy)) : e.calm,
    sales && sales.cancelled > 0 ? e.cancelled(sales.cancelled) : '',
    sales?.partial ? e.partial : '',
  ];
  return { kind: 'evening', title, body: body.filter(Boolean).join(' '), open: first ? { to: 'returns' } : { to: 'today' } };
}
