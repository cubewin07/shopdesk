import type { OverviewReport } from '../../../core/stats/overview';
import type { ProductRanking } from '../../../core/stats/product-ranks';
import { vi } from '../../i18n/vi';
import { formatCount, formatShort } from './format';
import { changeNote } from './sales';

const t = vi.overview.products;

/** What a row says: the number it is ranked by, then the one that puts it in proportion. */
export interface ProductRow {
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

export function productRows(rank: ProductRanking, p: OverviewReport['topProducts']): ProductRow[] {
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
