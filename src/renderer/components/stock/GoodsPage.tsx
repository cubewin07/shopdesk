import { useState } from 'react';
import type { Shop } from '../../../core/domain';
import type { StockPage, StockRow } from '../../../core/stock/stock-page';
import { vi } from '../../i18n/vi';
import { normalizeVi } from '../../text/normalize';
import { formatCount } from '../overview/format';
import { PartAction } from '../overview/PartPage';
import { SegmentedControl } from '../ui/SegmentedControl';
import { GoodsDialog } from './GoodsDialog';
import { GoodsDrawer } from './GoodsDrawer';
import { More, numeric, PAGE, td, th } from './parts';

const t = vi.stock.goods;
const FILTERS = {
  active: (r: StockRow) => r.active,
  low: (r: StockRow) => r.low,
  out: (r: StockRow) => r.active && r.sellable <= 0,
  combo: (r: StockRow) => r.active && r.parts.length > 0,
  inactive: (r: StockRow) => !r.active,
} as const;
type Filter = keyof typeof FILTERS;

/** Kho → Tồn kho: every SKU with what lies there, what orders hold, and what can be sold. */
export function GoodsPage({ page, shops }: { page: StockPage; shops: Shop[] }) {
  const [filter, setFilter] = useState<Filter>('active');
  const [query, setQuery] = useState('');
  const [shown, setShown] = useState(PAGE);
  const [opened, setOpened] = useState<string | null>(null);
  const [adding, setAdding] = useState(false);
  const words = normalizeVi(query.trim()).split(/\s+/).filter(Boolean);
  const fits = (r: StockRow) => {
    const text = normalizeVi(`${r.name} ${r.sku} ${r.barcode ?? ''}`);
    return words.every((w) => text.includes(w));
  };
  const rows = page.rows.filter((r) => FILTERS[filter](r) && fits(r));
  // Soonest gone first, where that is what is asked. Otherwise by name, with what is neither there nor sold at the end.
  const idle = (r: StockRow) => Number(r.sellable === 0 && r.onHand === 0 && r.sold === 0);
  const sorted = filter === 'low' ? rows.toSorted((a, b) => (a.daysLeft ?? 1e6) - (b.daysLeft ?? 1e6)) : filter === 'out' ? rows.toSorted((a, b) => b.sold - a.sold) : rows.toSorted((a, b) => idle(a) - idle(b));
  const count = (f: Filter) => page.rows.filter(FILTERS[f]).length;
  // What there is none of is no question worth a button.
  const options = (Object.keys(FILTERS) as Filter[]).filter((f) => f === 'active' || f === filter || count(f) > 0).map((value) => ({ value, label: `${t.filters[value]} ${formatCount(count(value))}` }));
  const row = opened && page.rows.find((r) => r.id === opened);
  return (
    <div data-testid="stock-goods" className="flex flex-col gap-5">
      <div className="flex flex-wrap items-center gap-x-4 gap-y-3">
        <input
          type="search"
          data-testid="stock-search"
          aria-label={t.search}
          placeholder={t.search}
          value={query}
          onChange={(e) => {
            setQuery(e.target.value);
            setShown(PAGE);
          }}
          className="field w-[300px] max-w-full"
        />
        <SegmentedControl quiet testId="stock-filter" ariaLabel={t.filterLabel} value={filter} options={options} onChange={(f) => (setFilter(f), setShown(PAGE))} />
        <PartAction>
          <button type="button" className="btn-secondary" onClick={() => setAdding(true)}>
            {t.add}
          </button>
        </PartAction>
      </div>
      {sorted.length === 0 ? (
        <p className="border-t border-line pt-3 text-muted">{words.length > 0 ? t.notFound(query.trim()) : t.none[filter]}</p>
      ) : (
        <table className="w-full table-fixed border-collapse">
          <thead>
            <tr className="border-b border-line text-left">
              <th className={th}>{t.columns.goods}</th>
              <th className={`${th} w-[104px] ${numeric}`}>{t.columns.onHand}</th>
              <th className={`${th} w-[112px] ${numeric}`}>{t.columns.held}</th>
              <th className={`${th} w-[104px] ${numeric}`}>{t.columns.sellable}</th>
              <th className={`${th} w-[132px] ${numeric}`}>{t.columns.daysLeft}</th>
            </tr>
          </thead>
          <tbody>
            {sorted.slice(0, shown).map((r) => (
              <tr key={r.id} data-testid="stock-goods-row" className="border-b border-line transition-colors hover:bg-paper">
                <td className={td}>
                  <button type="button" onClick={() => setOpened(r.id)} className="block w-full min-w-0 text-left hover:text-cobalt">
                    <span className="block truncate font-semibold" title={r.name}>
                      {r.name}
                    </span>
                    <span className="block truncate text-note text-muted">{[r.sku, r.parts.length > 0 && t.combo].filter(Boolean).join(' · ')}</span>
                  </button>
                </td>
                <td className={`${td} ${numeric}`}>{formatCount(r.onHand)}</td>
                <td className={`${td} ${numeric} text-muted`}>{r.held > 0 ? formatCount(r.held) : ''}</td>
                <td className={`${td} ${numeric} font-semibold ${r.sellable <= 0 ? 'text-lacquer' : r.low ? 'text-turmeric' : ''}`}>{formatCount(r.sellable)}</td>
                <td className={`${td} ${numeric} text-note text-muted`}>{r.sellable <= 0 ? t.gone : r.daysLeft === null ? <span title={t.notSold}>–</span> : r.daysLeft === 0 ? t.today : t.days(formatCount(r.daysLeft))}</td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
      <More left={sorted.length - shown} onMore={() => setShown((n) => n + PAGE)} />
      {row && <GoodsDrawer key={row.id} row={row} page={page} shops={shops} onClose={() => setOpened(null)} />}
      {adding && <GoodsDialog page={page} onClose={() => setAdding(false)} />}
    </div>
  );
}
