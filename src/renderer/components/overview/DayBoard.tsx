import { useState, type KeyboardEvent, type ReactNode } from 'react';
import { isOnline, type Shop } from '../../../core/domain';
import type { Bucket } from '../../../core/stats/period';
import type { OverviewActivity, OverviewPoint, OverviewReport, OverviewShop } from '../../../core/stats/overview';
import { vi } from '../../i18n/vi';
import { PlatformBadge } from '../PlatformBadge';
import { formatWhen } from '../orders/format';
import { displayStatus } from '../shop-display';
import { SegmentedControl } from '../ui/SegmentedControl';
import { TONE } from './tone';
import { changeNote } from './sales';
import { axisTop, formatCount, formatShort, formatVnd, vnDate, vnHour, vnMonth, vnRange } from './format';

const t = vi.overview.board;
/** Room for the highest column above and below a shop's line, in px. */
const REACH = 26;
/** A quiet day keeps short columns: the scale never zooms in past this many. */
const SCALE_AT_LEAST = 4;

interface Row {
  row: OverviewShop;
  shop: Shop;
}
/** `line`: -1 is the total, else the shop's place on the board. */
interface Spot {
  slot: number;
  line: number;
}

type Unit = OverviewReport['series']['unit'];
function slotName(unit: Unit, p: OverviewPoint): string {
  if (unit === 'hour') return t.hours(vnHour(p.at));
  if (unit === 'week') return vnRange(p.at, p.until, p.at);
  return unit === 'month' ? t.month(vnMonth(p.at)) : vnDate(p.at);
}

/**
 * The period of every shop, one line each: orders stand up from it, buyers' messages hang down, on one
 * scale, so a busy hour shows at a glance across shops. A dotted line is a shop ShopDesk can't read.
 */
export function DayBoard({ report, shops, total, onOpenShop, onBucket }: { report: OverviewReport; shops: Shop[]; /** Whose sales the first line adds up. */ total: string; onOpenShop: (id: string) => void; onBucket: (b: Bucket) => void }) {
  const [spot, setSpot] = useState<Spot | null>(null);
  const { points, unit, buckets } = report.series;
  const rows = report.shops
    .map((row) => ({ row, shop: shops.find((s) => s.id === row.shopId) }))
    .filter((x): x is Row => x.shop !== undefined)
    .sort((a, b) => (b.row.revenue ?? -1) - (a.row.revenue ?? -1));
  const money = report.shops.some((s) => s.source === 'orders');
  const first = money ? -1 : 0;
  const busiest = Math.max(SCALE_AT_LEAST, ...rows.flatMap((x) => x.row.activity.flatMap((a) => [a.orders ?? 0, a.messages ?? 0])));
  const future = points.findIndex((p) => p.at > report.generatedAt);

  const onKeyDown = (e: KeyboardEvent) => {
    if (e.target !== e.currentTarget) return;
    if (e.key === 'Escape') return setSpot(null);
    const [dx, dy] = { ArrowRight: [1, 0], ArrowLeft: [-1, 0], ArrowDown: [0, 1], ArrowUp: [0, -1] }[e.key] ?? [0, 0];
    if (!dx && !dy) return;
    e.preventDefault();
    setSpot((cur) =>
      cur === null
        ? { slot: dx < 0 ? points.length - 1 : 0, line: first }
        : { slot: Math.min(points.length - 1, Math.max(0, cur.slot + dx!)), line: Math.min(rows.length - 1, Math.max(first, cur.line + dy!)) },
    );
  };

  const lane = (line: number, height: number, children: ReactNode, label: string) => (
    <td className="w-full border-t border-line p-0">
      <div role="img" aria-label={label} className="relative flex" style={{ height }}>
        {future > 0 && <span aria-hidden="true" className="absolute inset-y-0 right-0 bg-paper" style={{ left: `${(future / points.length) * 100}%` }} />}
        {children}
        <div aria-hidden="true" className="absolute inset-0 flex">
          {points.map((p, i) => (
            <span key={p.at} data-testid={`slot-${line}-${i}`} onMouseEnter={() => setSpot({ slot: i, line })} className={`flex-1 ${spot?.slot === i ? 'bg-cobalt/8' : ''}`} />
          ))}
        </div>
      </div>
    </td>
  );
  const num = 'border-t border-line py-2 pl-6 text-right font-semibold whitespace-nowrap tabular-nums max-xl:pl-4';
  const th = 'pb-2 pl-6 text-right text-[13px] font-semibold whitespace-nowrap text-muted max-xl:pl-4';

  return (
    <section
      role="group"
      tabIndex={0}
      aria-label={`${t.label[unit]}. ${t.keys}`}
      data-testid="day-board"
      onKeyDown={onKeyDown}
      onBlur={() => setSpot(null)}
      onMouseLeave={() => setSpot(null)}
      className="flex flex-col gap-3 rounded-2xl"
    >
      <div className="flex min-h-6 flex-wrap items-center justify-between gap-x-6 text-[13.5px] text-muted">
        <span className="flex items-center gap-5">
          <Key className="bg-cobalt">{t.legend.orders}</Key>
          <Key className="bg-sky">{t.legend.messages}</Key>
          {points.some((p) => p.previousRevenue !== null) && (
            <span className="flex items-center gap-2">
              <span aria-hidden="true" className="h-[3px] w-4 rounded-full bg-muted" />
              {t.legend.previous(t.previous[report.period.kind])}
            </span>
          )}
        </span>
        <span className="flex items-center justify-between gap-4 max-xl:w-full">
          <span role="status" data-testid="board-readout" className="font-semibold text-ink">
            {spot ? readout(spot, points, unit, rows, report) : money && best(points, unit)}
          </span>
          {buckets.length > 1 && <SegmentedControl testId="board-bucket" ariaLabel={t.bucketLabel} value={unit} options={buckets.map((value) => ({ value, label: t.buckets[value] }))} onChange={onBucket} />}
        </span>
      </div>
      <table data-testid="overview-shops" className="w-full border-collapse text-[15px]">
        <thead>
          <tr>
            <th scope="col" className="pb-2 text-left">
              <span className="sr-only">{t.columns.shop}</span>
            </th>
            <td aria-hidden="true" className="pb-2">
              <Axis points={points} unit={unit} />
            </td>
            <th scope="col" className={`${th} pl-9`}>{t.columns.revenue}</th>
            <th scope="col" className={th}>{t.columns.orders}</th>
            <th scope="col" className={th}>{t.columns.toShip}</th>
            <th scope="col" className={th}>{t.columns.needsReply}</th>
          </tr>
        </thead>
        <tbody>
          {money && (
            <tr data-testid="overview-total">
              <th scope="row" className="border-t border-line py-2 pr-5 text-left">
                <span className="block font-display text-xl leading-tight font-bold text-cobalt">{total}</span>
                <span className="block text-[13px] font-normal text-muted">{t.totalNote}</span>
              </th>
              {lane(-1, 104, <RevenueLane points={points} />, `${total}: ${formatVnd(report.totals.revenue)}`)}
              <td className={`${num} font-bold text-cobalt`}>{formatVnd(report.totals.revenue)}</td>
              <td className={num}>{formatCount(report.totals.orders)}</td>
              <td className={num}><Count value={sum(rows.map((x) => x.row.toShip))} /></td>
              <td className={num}><Count value={sum(rows.map((x) => waitingAt(x)))} /></td>
            </tr>
          )}
          {rows.map((x, i) => {
            const { row, shop } = x;
            const n = note(shop, row);
            const change = changeNote(row.revenue, row.previousRevenue);
            return (
              <tr key={shop.id} data-testid={`overview-shop-${shop.displayName}`}>
                <th scope="row" className="border-t border-line py-2 pr-5 text-left font-normal">
                  <button type="button" onClick={() => onOpenShop(shop.id)} title={t.open(shop.displayName)} className="group flex w-[196px] min-w-0 items-center gap-3 rounded-full text-left max-xl:w-[168px]">
                    <PlatformBadge platform={shop.platform} />
                    <span className="flex min-w-0 flex-col leading-snug">
                      <span className="truncate font-semibold group-hover:text-cobalt group-hover:underline group-hover:underline-offset-4">{shop.displayName}</span>
                      {n && <span className={`truncate text-[13px] ${n.warn ? 'font-semibold text-turmeric' : 'text-muted'}`}>{n.text}</span>}
                    </span>
                  </button>
                </th>
                {lane(i, 2 * REACH + 20, <ShopLane activity={row.activity} busiest={busiest} />, laneLabel(x))}
                <td className={num}>
                  {row.revenue === null ? <span className="text-[13.5px] font-normal text-muted">{t.unread}</span> : formatVnd(row.revenue)}
                  {change && <span className={`block text-[13px] ${TONE[change.tone]}`}>{change.text}</span>}
                </td>
                <td className={num}><Count value={row.orders} /></td>
                <td className={num}><Count value={row.toShip} /></td>
                <td className={num}><Count value={waitingAt(x)} /></td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </section>
  );
}

function Key({ className, children }: { className: string; children: ReactNode }) {
  return (
    <span className="flex items-center gap-2">
      <span aria-hidden="true" className={`h-3 w-3 rounded-[4px] ${className}`} />
      {children}
    </span>
  );
}

const sum = (values: (number | null)[]): number | null => (values.every((v) => v === null) ? null : values.reduce<number>((n, v) => n + (v ?? 0), 0));
/** A web-only shop's chats are not read, so nobody knows how many wait. */
const waitingAt = ({ row, shop }: Row): number | null => (displayStatus(shop) === 'web_only' ? null : row.needsReply);

function Count({ value }: { value: number | null }) {
  if (value === null) return <span className="font-normal text-muted" aria-label={t.unread}>–</span>;
  return <span className={value === 0 ? 'font-normal text-muted' : ''}>{formatCount(value)}</span>;
}

/** What a shop's row says under its name: a problem first, then what its figures leave out. */
function note(shop: Shop, row: OverviewShop): { text: string; warn: boolean } | null {
  const status = displayStatus(shop);
  if (status === 'needs_login' || status === 'degraded') return { text: vi.status[status], warn: true };
  if (row.staleSince) return { text: t.stale(formatWhen(row.staleSince)), warn: true };
  if (row.completeFrom) return { text: t.since(vnDate(row.completeFrom)), warn: false };
  if (row.visitors !== null) return { text: t.visitors(formatCount(row.visitors)), warn: false };
  if (status === 'web_only' && isOnline(shop)) return { text: vi.status.web_only, warn: false };
  return null;
}

function laneLabel({ row, shop }: Row): string {
  const orders = sum(row.activity.map((a) => a.orders));
  const messages = sum(row.activity.map((a) => a.messages));
  return `${shop.displayName}: ${[orders === null ? t.noOrders : t.ordersIn(orders), messages !== null && t.messagesIn(messages)].filter(Boolean).join(', ')}`;
}

function readout({ slot, line }: Spot, points: OverviewPoint[], unit: Unit, rows: Row[], report: OverviewReport): string {
  const p = points[slot];
  if (!p) return '';
  const when = slotName(unit, p);
  const later = p.at > report.generatedAt;
  if (line < 0) {
    const now = later ? t.later : p.revenue === null ? t.noOrders : `${formatVnd(p.revenue)}, ${t.ordersIn(p.orders ?? 0)}`;
    return `${when}: ${now}${p.previousRevenue === null ? '' : `. ${t.previous[report.period.kind]}: ${formatVnd(p.previousRevenue)}`}`;
  }
  const x = rows[line]!;
  const a = x.row.activity[slot];
  const what = later ? t.later : [a?.orders != null ? t.ordersIn(a.orders) : t.noOrders, a?.messages != null && t.messagesIn(a.messages)].filter(Boolean).join(', ');
  return `${x.shop.displayName}, ${when}: ${what}`;
}

/** What the line above the board says while no column is pointed at. */
function best(points: OverviewPoint[], unit: Unit): string {
  const top = points.reduce<OverviewPoint | null>((a, p) => ((p.revenue ?? 0) > (a?.revenue ?? 0) ? p : a), null);
  return top ? t.best[unit](slotName(unit, top), formatVnd(top.revenue!)) : '';
}

function Axis({ points, unit }: { points: OverviewPoint[]; unit: Unit }) {
  const n = points.length;
  // Hours are marked where they begin, the others in the middle of their column. Many days are marked now and then, counted from the last.
  const few = n <= 12;
  const every = Math.max(5, Math.ceil(n / 8));
  const marks =
    unit === 'hour'
      ? Array.from({ length: Math.floor(n / 3) + 1 }, (_, i) => ({ key: i, at: (i * 3) / n, text: `${i * 3}h`, minor: i % 2 === 1 }))
      : points.map((p, i) => ({ key: i, at: (i + 0.5) / n, text: unit === 'month' ? t.monthShort(vnMonth(p.at)) : vnDate(p.at), minor: few && i % 2 === 1 }))
          .filter((_, i) => few || (n - 1 - i) % every === 2)
          // In the narrow window only every other mark has room.
          .map((m, i) => (few ? m : { ...m, minor: i % 2 === 1 }));
  return (
    <div className="relative h-5 text-[13px] font-medium text-muted tabular-nums">
      {marks.map((m) => (
        <span key={m.key} className={`absolute -translate-x-1/2 ${m.minor ? 'max-xl:hidden' : ''}`} style={{ left: `${m.at * 100}%` }}>
          {m.text}
        </span>
      ))}
    </div>
  );
}

const COLUMN = 'absolute left-1/2 w-[60%] max-w-[16px] -translate-x-1/2';

/** The part of the period before a shop's orders are known, from 0 to 1. A shop with none at all has its own line. */
function unknownColumns(values: (number | null)[]): number {
  const first = values.findIndex((v) => v !== null);
  return first < 0 ? 0 : first / values.length;
}

/** The line the columns stand on, dotted for as long as ShopDesk doesn't know the orders. */
function Baseline({ unknown, className }: { unknown: number; className: string }) {
  const split = `${unknown * 100}%`;
  return (
    <>
      {unknown > 0 && <span data-testid="lane-unknown" className={`absolute left-0 border-t-2 border-dotted border-control/70 ${className}`} style={{ width: split }} />}
      <span className={`absolute right-0 h-[2px] rounded-full bg-control/70 ${className}`} style={{ left: split }} />
    </>
  );
}

function ShopLane({ activity, busiest }: { activity: OverviewActivity[]; busiest: number }) {
  if (activity.every((a) => a.messages === null && a.orders === null)) {
    return <span className="absolute inset-x-0 top-1/2 border-t-2 border-dotted border-control/70" />;
  }
  const px = (v: number | null) => (v ? Math.max(4, (v / busiest) * REACH) : 0);
  return (
    <>
      <Baseline className="top-1/2 -mt-px" unknown={unknownColumns(activity.map((a) => a.orders))} />
      {activity.map((a, i) => (
        <span key={i} className="relative flex-1">
          {px(a.orders) > 0 && <span data-testid="bar-orders" className={`${COLUMN} bottom-[calc(50%+3px)] rounded-t-[5px] bg-cobalt`} style={{ height: px(a.orders) }} />}
          {px(a.messages) > 0 && <span data-testid="bar-messages" className={`${COLUMN} top-[calc(50%+3px)] rounded-b-[5px] bg-sky`} style={{ height: px(a.messages) }} />}
        </span>
      ))}
    </>
  );
}

/** Revenue as columns; the short line on each is the same hour or day one period earlier. */
function RevenueLane({ points }: { points: OverviewPoint[] }) {
  const top = axisTop(Math.max(0, ...points.flatMap((p) => [p.revenue ?? 0, p.previousRevenue ?? 0])));
  const pct = (v: number | null) => (v && top ? (v / top) * 84 : 0);
  return (
    <div className="absolute inset-x-0 top-0 bottom-3 flex">
      <Baseline className="-bottom-0.5" unknown={unknownColumns(points.map((p) => p.revenue))} />
      {top > 0 && (
        <span aria-hidden="true" className="absolute inset-x-0 border-t border-line-soft" style={{ bottom: '84%' }}>
          <span className="absolute -top-2 left-0 bg-sheet pr-1.5 text-[11.5px] leading-4 text-muted">{formatShort(top)}</span>
        </span>
      )}
      {points.map((p) => (
        <span key={p.at} className="relative flex-1">
          {pct(p.revenue) > 0 && <span className={`${COLUMN} bottom-0 rounded-t-[5px] bg-cobalt`} style={{ height: `${pct(p.revenue)}%` }} />}
          {pct(p.previousRevenue) > 0 && <span className="absolute inset-x-[10%] h-[2px] rounded-full bg-muted ring-[1.5px] ring-sheet" style={{ bottom: `calc(${pct(p.previousRevenue)}% - 1px)` }} />}
        </span>
      ))}
    </div>
  );
}
