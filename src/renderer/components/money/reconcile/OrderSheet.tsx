import { useEffect, useState } from 'react';
import type { SettlementLine } from '../../../../core/finance/settlements-store';
import { FEE_PARTS } from '../../../../core/finance/types';
import type { ReconciledOrder } from '../../../../core/reconcile/reconcile';
import { vi } from '../../../i18n/vi';
import { formatVnd } from '../../overview/format';
import { SumLine } from './Rows';
import { shortDate, whyOf } from './text';

const t = vi.money.reconcile;
const s = t.sheet;

/** An order's sum from sales to what was paid, then what the platform wrote about it, line by line. */
export function OrderSheet({ order }: { order: ReconciledOrder }) {
  const [lines, setLines] = useState<SettlementLine[] | null>(null);
  useEffect(() => {
    let current = true;
    void window.shopdesk.reconcile.order(order.shopId, order.platformOrderId).then((l) => current && setLines(l));
    return () => {
      current = false;
    };
  }, [order.shopId, order.platformOrderId]);
  if (!lines) return null;
  const settled = lines.length > 0;
  const fee = (part: (typeof FEE_PARTS)[number]) => lines.reduce((n, l) => n + (l.fees[part] ?? 0), 0);
  const bad = order.result === 'differs' || order.result === 'overdue';
  return (
    <div className="flex flex-col gap-6">
      <section>
        <p className={`mb-2 font-semibold ${bad ? 'text-lacquer' : order.result === 'unknown' ? 'text-turmeric' : 'text-quiet'}`}>
          {t.results[order.result]}. {whyOf(order)}.
        </p>
        <dl>
          <SumLine label={s.sales} value={order.sales === null ? s.unknown : formatVnd(order.sales)} tone={order.sales === null ? 'muted' : 'plain'} />
          {order.refund !== null && order.refund !== 0 && <SumLine label={s.refund} value={formatVnd(-order.refund)} />}
          {settled &&
            FEE_PARTS.filter((p) => order.unstated.includes(p) || fee(p) !== 0).map((p) =>
              order.unstated.includes(p) ? <SumLine key={p} label={vi.money.feeParts[p]} value={s.notStated} tone="muted" /> : <SumLine key={p} label={vi.money.feeParts[p]} value={formatVnd(-fee(p))} />,
            )}
          {settled && <SumLine strong label={s.expected} value={order.expected === null ? s.unknown : formatVnd(order.expected)} />}
          <SumLine label={s.paid} value={order.paid === null ? s.notPaid : formatVnd(order.paid)} />
          {order.difference !== null && settled && <SumLine strong label={s.difference} value={formatVnd(order.difference)} tone={order.result === 'differs' ? 'bad' : 'plain'} />}
        </dl>
      </section>
      <section>
        <h3 className="mb-1 font-display text-[18px] font-bold text-cobalt">{s.lines}</h3>
        {settled ? (
          <ul className="border-t border-line">
            {lines.map((l, i) => (
              <li key={i} className="border-b border-line py-2.5">
                <p className="text-[14px] text-muted">
                  {shortDate(l.settledAt)}
                  {l.payoutRef && `, ${s.payout(l.payoutRef)}`}
                </p>
                <dl className="text-[14.5px]">
                  {l.gross !== null && <SumLine label={s.sales} value={formatVnd(l.gross)} />}
                  {l.refund !== null && l.refund !== 0 && <SumLine label={s.refund} value={formatVnd(-l.refund)} />}
                  {FEE_PARTS.filter((p) => l.fees[p]).map((p) => (
                    <SumLine key={p} label={vi.money.feeParts[p]} value={formatVnd(-l.fees[p]!)} />
                  ))}
                  <SumLine strong label={s.linePaid} value={formatVnd(l.net)} />
                </dl>
              </li>
            ))}
          </ul>
        ) : (
          <p className="border-t border-line pt-3 text-muted">{s.noLines}</p>
        )}
      </section>
    </div>
  );
}
