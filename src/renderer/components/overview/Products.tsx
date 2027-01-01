import { useState } from 'react';
import type { OverviewReport } from '../../../core/stats/overview';
import { PRODUCT_RANKINGS, type ProductRanking } from '../../../core/stats/product-ranks';
import { vi } from '../../i18n/vi';
import type { MoneySection } from '../money/MoneyView';
import { SegmentedControl } from '../ui/SegmentedControl';
import { formatCount } from './format';
import { List, ShareBar } from './List';
import { productRows, profitGap } from './product-rows';
import { readsOrders } from './sales';

const t = vi.overview.products;
/** So many stand as tall as what runs out beside them. */
const FIRST = 5;
const RANK_OPTIONS = PRODUCT_RANKINGS.map((value) => ({ value, label: t.ranks[value] }));

/** The best products by units, sales, profit or returns, and those that sell less than before: five, or all ten. */
export function Products({ report, onOpenMoney }: { report: OverviewReport; onOpenMoney: (section: MoneySection) => void }) {
  const [rank, setRank] = useState<ProductRanking>('units');
  const [all, setAll] = useState(false);
  const p = report.topProducts;
  const rows = productRows(rank, p);
  const gap = profitGap(report);
  const nothing = rank === 'profit' ? gap.empty : rank === 'falling' && p.falling === null ? t.fallingUnknown : t.empty[rank];
  // With no list, the sentence in its place already says why.
  const note = rows.length > 0 ? gap.note : null;
  // "1.060/2.100 cái" needs more room, and the bars stay in line.
  const beside = rank === 'profit' && p.profit.some((x) => x.unitsLeftOut) ? 'w-[112px]' : 'w-[84px]';
  return (
    <div className="flex min-w-0 flex-col gap-2.5">
      <List
        quiet
        title={t.title}
        aside={readsOrders(report) && <SegmentedControl track testId="product-rank" ariaLabel={t.rankLabel} value={rank} options={RANK_OPTIONS} onChange={setRank} />}
        empty={rows.length > 0 ? null : readsOrders(report) ? nothing : t.unread}
      >
        {(all ? rows : rows.slice(0, FIRST)).map((r) => (
          <li key={r.key} data-testid="top-product" className="flex min-h-11 items-center gap-4 border-b border-line-soft">
            <span className="min-w-0 flex-1 truncate" title={r.name}>{r.name}</span>
            {r.share !== null && <ShareBar thin share={r.share} />}
            {r.share === null && <span className="shrink-0 text-right text-sm whitespace-nowrap text-muted tabular-nums">{r.beside}</span>}
            <span className={`w-[84px] shrink-0 text-right font-semibold whitespace-nowrap tabular-nums ${r.down ? 'text-lacquer' : ''}`}>{r.main}</span>
            {r.share !== null && <span className={`${beside} shrink-0 text-right text-sm whitespace-nowrap text-muted tabular-nums`}>{r.beside}</span>}
          </li>
        ))}
      </List>
      {rows.length > FIRST && (
        <button type="button" aria-expanded={all} onClick={() => setAll(!all)} className="self-start rounded text-sm text-quiet underline decoration-control underline-offset-4 hover:text-cobalt hover:decoration-cobalt">
          {all ? t.fewer : t.all(rows.length)}
        </button>
      )}
      {rank === 'revenue' && p.revenueUnknown > 0 && <p className="text-note text-muted">{t.revenueUnknown(formatCount(p.revenueUnknown))}</p>}
      {rank === 'profit' && readsOrders(report) && (note || gap.fixes.length > 0) && (
        <p data-testid="profit-note" className="flex flex-wrap gap-x-4 gap-y-1 text-note text-muted">
          {note}
          {gap.fixes.map((section) => (
            <button key={section} type="button" onClick={() => onOpenMoney(section)} className="rounded font-semibold underline decoration-control underline-offset-4 hover:text-cobalt hover:decoration-cobalt">
              {vi.overview.money.fix[section]}
            </button>
          ))}
        </p>
      )}
    </div>
  );
}
