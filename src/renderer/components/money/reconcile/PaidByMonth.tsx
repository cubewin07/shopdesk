import type { PaidMonth } from '../../../../core/reconcile/reconcile';
import { vi } from '../../../i18n/vi';
import { formatCount, formatVnd } from '../../overview/format';
import { PlatformBadge } from '../../PlatformBadge';

const t = vi.money.reconcile.history;
const money = (n: number | null) => (n === null ? '–' : formatVnd(n));

/** What each platform paid, month by month, and how much of it was found in the bank. */
export function PaidByMonth({ months, hasStatement }: { months: readonly PaidMonth[]; hasStatement: boolean }) {
  return (
    <section className="flex flex-col gap-2">
      <h2 className="section-title">{t.title}</h2>
      {months.length === 0 ? (
        <p className="border-t border-line pt-3 text-muted">{t.empty}</p>
      ) : (
        <table data-testid="reconcile-history" className="w-full border-collapse tabular-nums">
          <thead>
            <tr className="border-b border-line text-[13.5px] text-quiet [&>th]:py-2 [&>th]:font-semibold">
              <th className="text-left">{t.columns.platform}</th>
              <th className="text-left">{t.columns.month}</th>
              <th className="text-right">{t.columns.settled}</th>
              <th className="text-right">{t.columns.transferred}</th>
              <th className="text-right">{t.columns.arrived}</th>
            </tr>
          </thead>
          <tbody>
            {months.map((m) => (
              <tr key={`${m.platform}|${m.month}`} className="border-b border-line [&>td]:py-2.5">
                <td>
                  <span className="flex items-center gap-2.5 font-semibold">
                    <PlatformBadge platform={m.platform} size="sm" />
                    {vi.platform[m.platform]}
                  </span>
                </td>
                <td>{m.month.split('-').toReversed().join('/')}</td>
                <td className="text-right font-bold">{money(m.settled)}</td>
                <td className="text-right">
                  {money(m.transferred)}
                  {m.payouts > 0 && <span className="ml-2 text-[13.5px] text-muted">{t.times(formatCount(m.payouts))}</span>}
                </td>
                <td className="text-right">{money(m.transferred === null || !hasStatement ? null : m.arrived)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
    </section>
  );
}
