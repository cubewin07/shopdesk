import { useState } from 'react';
import type { Shop } from '../../../core/domain';
import type { OverviewReport } from '../../../core/stats/overview';
import { vi } from '../../i18n/vi';
import { PlatformBadge } from '../PlatformBadge';
import { SegmentedControl } from '../ui/SegmentedControl';
import { compareCells, compareRows, compareViews, sharedLeftOut, type Cell, type CompareRow, type CompareView } from './compare-rows';
import { NAME_COLUMN, SALES_COLUMN, ShareBar } from './List';
import { TONE } from './tone';

const t = vi.overview.compare;

/** Which platform and which shop is worth it, side by side. */
export function Compare({ report, shops }: { report: OverviewReport; shops: Shop[] }) {
  const [wanted, setView] = useState<CompareView>('platforms');
  const views = compareViews(report);
  if (views.length === 0) return null;
  const view = views.includes(wanted) ? wanted : views[0]!;
  const rows = compareRows(view, report, shops);
  const most = Math.max(...rows.map((r) => r.f.totals?.revenue ?? 0));
  const shared = sharedLeftOut(view, rows);
  const th = 'pb-2 pl-5 text-right text-note font-normal whitespace-nowrap text-muted';
  const wide = 'max-xl:hidden';
  return (
    <section aria-label={views.includes('platforms') ? t.title : t.titleShops} data-testid="compare" className="flex flex-col gap-2">
      <div className="flex min-h-9 flex-wrap items-center justify-between gap-x-4 gap-y-1">
        <h2 className="part-title">{views.includes('platforms') ? t.title : t.titleShops}</h2>
        {views.length > 1 && <SegmentedControl track testId="compare-by" ariaLabel={t.by} value={view} options={views.map((value) => ({ value, label: t.views[value] }))} onChange={setView} />}
      </div>
      <table className="w-full border-collapse">
        <thead>
          <tr>
            <th scope="col" className={`pb-2 text-left ${NAME_COLUMN}`}>
              <span className="sr-only">{t.name[view]}</span>
            </th>
            <th scope="col" className={`${th} ${SALES_COLUMN}`}>{t.columns.revenue}</th>
            <td aria-hidden="true" className={wide} />
            <th scope="col" className={th}>{t.columns.orders}</th>
            <th scope="col" className={th}>{t.columns.lost}</th>
            <th scope="col" className={th}>{t.columns.fees}</th>
            <th scope="col" className={th}>{t.columns.ads}</th>
            <th scope="col" className={th}>{t.columns.profit}</th>
            <th scope="col" className={`${th} ${wide}`}>{t.columns.reply}</th>
            <th scope="col" className={`${th} ${wide}`}>{t.columns.rating}</th>
          </tr>
        </thead>
        <tbody className="[&>tr:first-child>*]:border-line">
          {rows.map((r) => (
            <Row key={r.id} row={r} most={most} wide={wide} />
          ))}
        </tbody>
      </table>
      {shared && <p className="text-note text-muted">{shared}</p>}
    </section>
  );
}

function Row({ row, most, wide }: { row: CompareRow; most: number; wide: string }) {
  const { totals } = row.f;
  const c = compareCells(row);
  const cell = 'border-t border-line-soft py-2 pl-5 text-right whitespace-nowrap tabular-nums';
  return (
    <tr data-testid={row.testId}>
      <th scope="row" className="h-[62px] border-t border-line-soft py-2 text-left font-normal">
        <span className="flex items-center gap-3">
          <PlatformBadge platform={row.platform} size="sm" />
          <span className="flex max-w-[190px] min-w-0 flex-col leading-snug max-xl:max-w-[146px]">
            <span className="truncate" title={row.name}>{row.name}</span>
            {row.note && <span className="truncate text-note text-muted" title={row.note}>{row.note}</span>}
          </span>
        </span>
      </th>
      <td className={`${cell} font-semibold`}><Said c={c.revenue} /></td>
      <td className={`border-t border-line-soft pl-9 ${wide}`}>{totals && <span className="flex"><ShareBar thin share={most > 0 ? totals.revenue / most : 0} /></span>}</td>
      {(['orders', 'lost', 'fees', 'ads', 'profit'] as const).map((k) => (
        <td key={k} className={`${cell} ${k === 'profit' ? 'font-semibold' : ''}`}><Said c={c[k]} /></td>
      ))}
      {(['reply', 'rating'] as const).map((k) => (
        <td key={k} className={`${cell} ${wide}`}><Said c={c[k]} /></td>
      ))}
    </tr>
  );
}

/** Not read is a dash to the eye and words to a screen reader. */
function Said({ c }: { c: Cell }) {
  return (
    <span className={c.quiet ? 'font-normal text-muted' : c.bad ? 'text-lacquer' : ''} title={c.title} aria-label={c.unread ? t.unread : undefined}>
      {c.text}
      {c.under && <span className={`block text-note ${c.bad ? '' : c.under.tone === 'plain' ? 'font-normal text-muted' : TONE[c.under.tone]}`}>{c.under.text}</span>}
    </span>
  );
}
