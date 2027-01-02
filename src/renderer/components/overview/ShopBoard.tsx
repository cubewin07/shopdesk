import { useState, type KeyboardEvent, type ReactNode } from 'react';
import { isOnline, type Shop } from '../../../core/domain';
import type { OverviewActivity, OverviewPoint, OverviewReport, OverviewShop } from '../../../core/stats/overview';
import { vi } from '../../i18n/vi';
import { PlatformBadge } from '../PlatformBadge';
import { formatWhen } from '../orders/format';
import { displayStatus, statusText } from '../shop-display';
import { ChartTip } from './ChartTip';
import { Baseline } from './ColumnChart';
import { NAME_COLUMN, SALES_COLUMN } from './List';
import { TONE } from './tone';
import { changeNote } from './sales';
import { formatCount, formatVnd, vnDate } from './format';
import { slotName, unknownPart, type Unit } from './slots';

const t = vi.overview.board;
/** The highest column of a shop's line, in px. */
const REACH = 34;
/** A quiet day keeps short columns: the scale never zooms in past this many. */
const SCALE_AT_LEAST = 4;

interface Row {
  row: OverviewShop;
  shop: Shop;
}
/** `line`: the shop's place on the board. */
interface Spot {
  slot: number;
  line: number;
}

/**
 * Every shop on one line: its orders over the period, on one scale so shops can be compared, and its figures.
 * Buyers' messages are said when a column is pointed at. A dotted line is a shop ShopDesk can't read.
 */
export function ShopBoard({ report, shops, bucket, onOpenShop }: { report: OverviewReport; shops: Shop[]; /** Picks days, weeks or months, when no chart above does. */ bucket: ReactNode; onOpenShop: (id: string) => void }) {
  const [spot, setSpot] = useState<Spot | null>(null);
  const { points, unit } = report.series;
  const rows = report.shops
    .map((row) => ({ row, shop: shops.find((s) => s.id === row.shopId) }))
    .filter((x): x is Row => x.shop !== undefined)
    .sort((a, b) => (b.row.revenue ?? -1) - (a.row.revenue ?? -1));
  const busiest = Math.max(SCALE_AT_LEAST, ...rows.flatMap((x) => x.row.activity.map((a) => a.orders ?? 0)));

  const onKeyDown = (e: KeyboardEvent) => {
    if (e.target !== e.currentTarget) return;
    if (e.key === 'Escape') return setSpot(null);
    const [dx, dy] = { ArrowRight: [1, 0], ArrowLeft: [-1, 0], ArrowDown: [0, 1], ArrowUp: [0, -1] }[e.key] ?? [0, 0];
    if (!dx && !dy) return;
    e.preventDefault();
    setSpot((cur) =>
      cur === null
        ? { slot: dx < 0 ? points.length - 1 : 0, line: 0 }
        : { slot: Math.min(points.length - 1, Math.max(0, cur.slot + dx!)), line: Math.min(rows.length - 1, Math.max(0, cur.line + dy!)) },
    );
  };

  const num = 'border-t border-line-soft py-2 pl-6 text-right whitespace-nowrap tabular-nums max-xl:pl-4';
  const th = 'pb-2 pl-6 text-right text-note font-normal whitespace-nowrap text-muted max-xl:pl-4';

  return (
    <section
      role="group"
      tabIndex={0}
      aria-label={`${t.label[unit]}. ${t.keys}`}
      data-testid="day-board"
      onKeyDown={onKeyDown}
      onBlur={() => setSpot(null)}
      onMouseLeave={() => setSpot(null)}
      className="flex flex-col gap-2 rounded-lg"
    >
      <div className="flex min-h-9 flex-wrap items-center justify-between gap-x-6">
        <h2 className="part-title">{t.title}</h2>
        {/* What a screen reader hears; to the eye it stands beside the column. */}
        <span role="status" data-testid="board-readout" className="sr-only">
          {spot && readout(spot, points, unit, rows, report)}
        </span>
        {bucket}
      </div>
      <table data-testid="overview-shops" className="w-full table-fixed border-collapse">
        <thead>
          <tr>
            <th scope="col" className={`pb-2 text-left ${NAME_COLUMN}`}>
              <span className="sr-only">{t.columns.shop}</span>
            </th>
            <th scope="col" className={`${th} ${SALES_COLUMN}`}>{t.columns.revenue}</th>
            <td aria-hidden="true" className="pb-2 pl-9 text-note text-muted max-xl:pl-6">{t.orders[unit]}</td>
            <th scope="col" className={`${th} w-[72px] max-xl:w-[52px]`}>{t.columns.orders}</th>
            <th scope="col" className={`${th} w-[116px] max-xl:w-[102px]`}>{t.columns.toShip}</th>
            <th scope="col" className={`${th} w-[104px] max-xl:w-[88px]`}>{t.columns.needsReply}</th>
          </tr>
        </thead>
        <tbody className="[&>tr:first-child>*]:border-line">
          {rows.map((x, line) => {
            const { row, shop } = x;
            const n = note(shop, row);
            const change = changeNote(row.revenue, row.previousRevenue);
            return (
              <tr key={shop.id} data-testid={`overview-shop-${shop.displayName}`}>
                <th scope="row" className="h-[62px] border-t border-line-soft py-2 pr-5 text-left font-normal">
                  <button type="button" onClick={() => onOpenShop(shop.id)} title={t.open(shop.displayName)} className="group flex w-full min-w-0 items-center gap-3 rounded-full text-left">
                    <PlatformBadge platform={shop.platform} size="sm" />
                    <span className="flex min-w-0 flex-col leading-snug">
                      <span className="truncate group-hover:text-cobalt group-hover:underline group-hover:underline-offset-4">{shop.displayName}</span>
                      {n && <span className={`truncate text-note ${n.warn ? 'text-turmeric' : 'text-muted'}`}>{n.text}</span>}
                    </span>
                  </button>
                </th>
                <td className={`${num} font-semibold`}>
                  {row.revenue === null ? <span className="text-note font-normal text-muted">{t.unread}</span> : formatVnd(row.revenue)}
                  {change && <span className={`block text-note ${TONE[change.tone]}`}>{change.text}</span>}
                </td>
                <td className="border-t border-line-soft p-0 pl-9 align-bottom max-xl:pl-6">
                  <div role="img" aria-label={laneLabel(x)} className="relative mb-3 flex" style={{ height: REACH + 12 }}>
                    <Lane activity={row.activity} busiest={busiest} />
                    <div aria-hidden="true" className="absolute inset-0 flex">
                      {points.map((p, i) => (
                        <span key={p.at} data-testid={`slot-${line}-${i}`} onMouseEnter={() => setSpot({ slot: i, line })} className={`flex-1 ${spot?.slot === i ? (spot.line === line ? 'bg-cobalt/15' : 'bg-cobalt/6') : ''}`} />
                      ))}
                    </div>
                    {spot?.line === line && points[spot.slot] && (
                      <ChartTip above testId="board-tip" slot={spot.slot} of={points.length} title={slotName(unit, points[spot.slot]!)} lines={inSlot(x, spot.slot, points[spot.slot]!, report).map((value) => ({ value }))} />
                    )}
                  </div>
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

const sum = (values: (number | null)[]): number | null => (values.every((v) => v === null) ? null : values.reduce<number>((n, v) => n + (v ?? 0), 0));
/** A web-only shop's chats are not read, so nobody knows how many wait. */
const waitingAt = ({ row, shop }: Row): number | null => (displayStatus(shop) === 'web_only' ? null : row.needsReply);

function Count({ value }: { value: number | null }) {
  if (value === null) return <span className="text-muted" aria-label={t.unread}>–</span>;
  return <span className={value === 0 ? 'text-muted' : ''}>{formatCount(value)}</span>;
}

/** What a shop's row says under its name: a problem first, then what its figures leave out. */
function note(shop: Shop, row: OverviewShop): { text: string; warn: boolean } | null {
  const status = displayStatus(shop);
  if (status === 'needs_login' || status === 'degraded') return { text: statusText(shop), warn: true };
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

/** What a shop had in one column: its orders, and the messages of its buyers. */
function inSlot({ row }: Row, slot: number, p: OverviewPoint, report: OverviewReport): string[] {
  if (p.at > report.generatedAt) return [t.later];
  const a = row.activity[slot];
  return [a?.orders != null ? t.ordersIn(a.orders) : t.noOrders, ...(a?.messages != null ? [t.messagesIn(a.messages)] : [])];
}

function readout({ slot, line }: Spot, points: OverviewPoint[], unit: Unit, rows: Row[], report: OverviewReport): string {
  const p = points[slot];
  const x = rows[line];
  if (!p || !x) return '';
  return `${x.shop.displayName}, ${slotName(unit, p)}: ${inSlot(x, slot, p, report).join(', ')}`;
}

function Lane({ activity, busiest }: { activity: OverviewActivity[]; busiest: number }) {
  if (activity.every((a) => a.orders === null)) return <Baseline unknown={1} />;
  return (
    <>
      {activity.map((a, i) => (
        <span key={i} className="relative flex-1">
          {!!a.orders && <span data-testid="bar-orders" className="absolute bottom-0 left-1/2 w-[62%] max-w-[14px] -translate-x-1/2 rounded-t-[2px] bg-sky" style={{ height: Math.max(2, (a.orders / busiest) * REACH) }} />}
        </span>
      ))}
      <Baseline unknown={unknownPart(activity.map((a) => a.orders))} />
    </>
  );
}
