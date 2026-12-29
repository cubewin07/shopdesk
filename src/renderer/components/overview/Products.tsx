import { useState } from 'react';
import type { OverviewReport } from '../../../core/stats/overview';
import type { ProductSales } from '../../../core/stats/product-ranks';
import { vi } from '../../i18n/vi';
import { SegmentedControl } from '../ui/SegmentedControl';
import { formatCount, formatShort } from './format';
import { List, ShareBar } from './List';
import { readsOrders } from './sales';

const t = vi.overview.products;
type ProductRanking = 'units' | 'revenue' | 'returned';
const RANK_OPTIONS = (['units', 'revenue', 'returned'] as const).map((value) => ({ value, label: t.ranks[value] }));

const money = (p: ProductSales) => (p.revenue === null ? '–' : `${formatShort(p.revenue)} ₫`);
const pieces = (p: ProductSales) => t.pieces(formatCount(p.units));
/** What a row says: the number it is ranked by, then the one that puts it in proportion. */
const SAYS: Record<ProductRanking, (p: ProductSales) => [string, string]> = {
  units: (p) => [pieces(p), money(p)],
  revenue: (p) => [money(p), pieces(p)],
  returned: (p) => [t.pieces(formatCount(p.returned)), t.sold(formatCount(p.units))],
};

/** The first products by units, by revenue or by units returned. */
export function Products({ report }: { report: OverviewReport }) {
  const [rank, setRank] = useState<ProductRanking>('units');
  const list = report.topProducts[rank];
  const unknown = report.topProducts.revenueUnknown;
  const top = list[0]?.[rank] ?? 0;
  return (
    <div className="flex flex-col gap-2.5">
      <List
        title={t.title}
        aside={readsOrders(report) && <SegmentedControl testId="product-rank" ariaLabel={t.rankLabel} value={rank} options={RANK_OPTIONS} onChange={setRank} />}
        empty={list.length > 0 ? null : readsOrders(report) ? t.empty[rank] : t.unread}
      >
        {list.map((p) => {
          const [main, beside] = SAYS[rank](p);
          return (
            <li key={p.name} data-testid="top-product" className="flex min-h-11 items-center gap-4 border-b border-line">
              <span className="min-w-0 flex-1 truncate" title={p.name}>{p.name}</span>
              <ShareBar share={top > 0 ? (p[rank] ?? 0) / top : 0} />
              <span className="w-[84px] shrink-0 text-right font-bold whitespace-nowrap tabular-nums">{main}</span>
              <span className="w-[84px] shrink-0 text-right text-[14px] whitespace-nowrap text-muted tabular-nums">{beside}</span>
            </li>
          );
        })}
      </List>
      {rank === 'revenue' && unknown > 0 && <p className="text-[13.5px] text-muted">{t.revenueUnknown(formatCount(unknown))}</p>}
    </div>
  );
}
