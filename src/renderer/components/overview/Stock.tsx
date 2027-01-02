import type { Shop } from '../../../core/domain';
import type { OverviewReport } from '../../../core/stats/overview';
import { vi } from '../../i18n/vi';
import { PlatformBadge } from '../PlatformBadge';
import { formatCount } from './format';
import { List } from './List';
import { readsOrders } from './sales';

const t = vi.overview.stock;

/** What sold lately and is running out. */
export function Stock({ report, shops }: { report: OverviewReport; shops: Shop[] }) {
  const { low, lowTotal, outOfStock, variants } = report.stock;
  const empty = low.length > 0 ? null : variants === 0 ? t.noProducts : readsOrders(report) ? t.empty : t.unread;
  return (
    <div className="flex min-w-0 flex-col gap-2.5">
      <List quiet title={t.title} empty={empty}>
        {low.map((v) => {
          const shop = shops.find((s) => s.id === v.shopId);
          return (
            <li key={`${v.shopId}|${v.product}|${v.variant}`} data-testid="low-stock" className="flex min-h-11 items-center gap-3 border-b border-line-soft py-1.5">
              {shop && <PlatformBadge platform={shop.platform} size="sm" />}
              <span className="flex min-w-0 flex-1 flex-col leading-snug">
                <span className="truncate" title={v.product}>
                  {v.product}
                  {v.variant && <span className="text-muted">, {v.variant}</span>}
                </span>
                {shop && <span className="truncate text-note text-muted">{shop.displayName}</span>}
              </span>
              <span className={`shrink-0 font-semibold tabular-nums ${v.stock === 0 ? 'text-lacquer' : 'text-turmeric'}`}>{v.stock === 0 ? t.out : t.left(v.stock)}</span>
            </li>
          );
        })}
      </List>
      {(lowTotal > low.length || outOfStock > 0) && (
        <p className="text-note text-pretty text-muted">
          {lowTotal > low.length && `${t.more(lowTotal - low.length)} `}
          {outOfStock > 0 && t.outTotal(formatCount(outOfStock))}
        </p>
      )}
    </div>
  );
}
