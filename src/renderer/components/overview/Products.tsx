import { useState } from 'react';
import type { OverviewReport } from '../../../core/stats/overview';
import { PRODUCT_RANKINGS, type ProductRanking } from '../../../core/stats/product-ranks';
import { vi } from '../../i18n/vi';
import type { MoneySection } from '../money/MoneyView';
import { SegmentedControl } from '../ui/SegmentedControl';
import { formatCount, formatShort } from './format';
import { List, ShareBar } from './List';
import { changeNote, readsOrders } from './sales';
import { TONE } from './tone';

const t = vi.overview.products;
const RANK_OPTIONS = PRODUCT_RANKINGS.map((value) => ({ value, label: t.ranks[value] }));

/** What a row says: the number it is ranked by, then the one that puts it in proportion. */
interface Row {
  key: string;
  name: string;
  main: string;
  beside: string;
  /** Null: no bar, the row speaks of a change. */
  share: number | null;
  down?: boolean;
}

const money = (n: number | null) => (n === null ? '–' : `${formatShort(n)} ₫`);
const pieces = (n: number) => t.pieces(formatCount(n));

function rowsOf(rank: ProductRanking, p: OverviewReport['topProducts']): Row[] {
  const share = (n: number, most: number) => (most > 0 ? Math.max(0, n) / most : 0);
  switch (rank) {
    case 'units':
      return p.units.map((x) => ({ key: x.name, name: x.name, main: pieces(x.units), beside: money(x.revenue), share: share(x.units, p.units[0]!.units) }));
    case 'revenue':
      return p.revenue.map((x) => ({ key: x.name, name: x.name, main: money(x.revenue), beside: pieces(x.units), share: share(x.revenue ?? 0, p.revenue[0]!.revenue ?? 0) }));
    case 'profit':
      return p.profit.map((x) => ({ key: x.key, name: x.name, main: money(x.profit), beside: pieces(x.units), share: share(x.profit, p.profit[0]!.profit), down: x.profit < 0 }));
    case 'returned':
      return p.returned.map((x) => ({ key: x.name, name: x.name, main: pieces(x.returned), beside: t.sold(formatCount(x.units)), share: share(x.returned, p.returned[0]!.returned) }));
    case 'falling':
      return (p.falling ?? []).map((x) => ({ key: x.name, name: x.name, main: changeNote(x.units, x.before)?.text ?? '', beside: t.before(formatCount(x.units), formatCount(x.before)), share: null, down: true }));
  }
}

/** The first ten products by units, sales, profit or returns, and those that sell less than before. */
export function Products({ report, onOpenMoney }: { report: OverviewReport; onOpenMoney: (section: MoneySection) => void }) {
  const [rank, setRank] = useState<ProductRanking>('units');
  const p = report.topProducts;
  const rows = rowsOf(rank, p);
  const nothing = rank === 'falling' && p.falling === null ? t.fallingUnknown : t.empty[rank];
  const fix = (
    <button type="button" onClick={() => onOpenMoney('costPrices')} className="rounded font-semibold underline decoration-control underline-offset-4 hover:text-cobalt hover:decoration-cobalt">
      {vi.overview.money.fix.costPrices}
    </button>
  );
  return (
    <div className="flex min-w-0 flex-col gap-2.5">
      <List
        title={t.title}
        aside={readsOrders(report) && <SegmentedControl testId="product-rank" ariaLabel={t.rankLabel} value={rank} options={RANK_OPTIONS} onChange={setRank} />}
        empty={rows.length > 0 ? null : readsOrders(report) ? nothing : t.unread}
      >
        {rows.map((r) => (
          <li key={r.key} data-testid="top-product" className="flex min-h-11 items-center gap-4 border-b border-line">
            <span className="min-w-0 flex-1 truncate" title={r.name}>{r.name}</span>
            {r.share !== null && <ShareBar share={r.share} />}
            {r.share === null && <span className="shrink-0 text-right text-[14px] whitespace-nowrap text-muted tabular-nums">{r.beside}</span>}
            <span className={`w-[84px] shrink-0 text-right font-bold whitespace-nowrap tabular-nums ${r.down ? TONE.down : ''}`}>{r.main}</span>
            {r.share !== null && <span className="w-[84px] shrink-0 text-right text-[14px] whitespace-nowrap text-muted tabular-nums">{r.beside}</span>}
          </li>
        ))}
      </List>
      {rank === 'revenue' && p.revenueUnknown > 0 && <p className="text-[13.5px] text-muted">{t.revenueUnknown(formatCount(p.revenueUnknown))}</p>}
      {rank === 'profit' && readsOrders(report) && (p.profitUnknown > 0 || rows.length === 0) && (
        <p className="text-[13.5px] text-muted">
          {p.profitUnknown > 0 && `${t.profitUnknown(formatCount(p.profitUnknown))} `}
          {fix}
        </p>
      )}
    </div>
  );
}
