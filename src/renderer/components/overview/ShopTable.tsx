import type { Shop } from '../../../core/domain';
import type { OverviewShop } from '../../../core/stats/overview';
import { vi } from '../../i18n/vi';
import { PlatformBadge } from '../PlatformBadge';
import { displayStatus } from '../shop-display';
import { formatCount, formatVnd, vnDate } from './format';

const t = vi.overview.shops;

/** Why a shop has no revenue, or what its figures leave out. Empty when there is nothing to say. */
function note(shop: Shop, row: OverviewShop): { text: string; warn: boolean } | null {
  const status = displayStatus(shop);
  if (status === 'needs_login' || status === 'degraded') return { text: vi.status[status], warn: true };
  if (row.completeFrom) return { text: t.since(vnDate(row.completeFrom)), warn: false };
  if (row.source === 'counts') return { text: row.visitors === null ? t.countsOnly : `${t.countsOnly}, ${t.visitors(formatCount(row.visitors))}`, warn: false };
  if (row.source === 'none') return { text: status === 'web_only' ? vi.status.web_only : t.unknown, warn: false };
  return null;
}

function Count({ value, strong = false }: { value: number | null; strong?: boolean }) {
  if (value === null) return <span className="text-muted" aria-label={t.unknown}>–</span>;
  return <span className={value === 0 ? 'text-muted' : strong ? 'font-bold' : ''}>{formatCount(value)}</span>;
}

/** One row per shop, best sales first; shops without revenue last, in the rail's order. */
export function ShopTable({ rows, shops, onOpenShop }: { rows: OverviewShop[]; shops: Shop[]; onOpenShop: (id: string) => void }) {
  const sorted = rows
    .map((row) => ({ row, shop: shops.find((s) => s.id === row.shopId) }))
    .filter((x): x is { row: OverviewShop; shop: Shop } => x.shop !== undefined)
    .sort((a, b) => (b.row.revenue ?? -1) - (a.row.revenue ?? -1));
  const best = Math.max(0, ...rows.map((r) => r.revenue ?? 0));
  const num = 'px-3 py-2.5 text-right tabular-nums';
  return (
    <div className="card overflow-x-auto">
      <table data-testid="overview-shops" className="w-full border-collapse text-[14.5px]">
        <thead>
          <tr className="border-b border-line text-[13px] whitespace-nowrap text-muted">
            <th scope="col" className="py-2.5 pr-3 pl-5 text-left font-semibold">{t.columns.shop}</th>
            <th scope="col" className="px-3 py-2.5 text-left font-semibold">{t.columns.revenue}</th>
            <th scope="col" className={`${num} font-semibold`}>{t.columns.orders}</th>
            <th scope="col" className={`${num} font-semibold`}>{t.columns.toShip}</th>
            <th scope="col" className={`${num} font-semibold`}>{t.columns.lost}</th>
            <th scope="col" className={`${num} pr-5 font-semibold`}>{t.columns.needsReply}</th>
          </tr>
        </thead>
        <tbody>
          {sorted.map(({ row, shop }) => {
            const n = note(shop, row);
            return (
              <tr key={shop.id} data-testid={`overview-shop-${shop.displayName}`} className="border-b border-line-soft last:border-b-0">
                <th scope="row" className="py-2.5 pr-3 pl-5 text-left font-normal">
                  <button type="button" onClick={() => onOpenShop(shop.id)} title={t.open(shop.displayName)} className="group flex max-w-[280px] min-w-0 items-center gap-3 rounded-md text-left">
                    <PlatformBadge platform={shop.platform} />
                    <span className="flex min-w-0 flex-col">
                      <span className="truncate font-semibold underline-offset-4 group-hover:underline">{shop.displayName}</span>
                      {n && <span className={`truncate text-[13px] ${n.warn ? 'font-semibold text-turmeric' : 'text-muted'}`}>{n.text}</span>}
                    </span>
                  </button>
                </th>
                <td className="w-[38%] px-3 py-2.5">
                  {row.revenue === null ? (
                    <span className="text-muted">{vi.overview.noData}</span>
                  ) : (
                    <span className="flex items-center gap-3">
                      <span className="w-[112px] shrink-0 text-right font-semibold tabular-nums">{formatVnd(row.revenue)}</span>
                      <span aria-hidden="true" className="h-2 min-w-0 flex-1">
                        {row.revenue > 0 && <span className="block h-full rounded-r-[4px] bg-ink-soft" style={{ width: `${(row.revenue / best) * 100}%` }} />}
                      </span>
                    </span>
                  )}
                </td>
                <td className={num}><Count value={row.orders} /></td>
                <td className={num}><Count value={row.toShip} strong /></td>
                <td className={num}><Count value={row.lost} /></td>
                <td className={`${num} pr-5`}>{/* A web-only shop's chats are not read, so nobody knows how many wait. */}
                  <Count value={displayStatus(shop) === 'web_only' ? null : row.needsReply} strong /></td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}
