import { useEffect, useState } from 'react';
import type { BankChoice, PayoutLine, PayoutRow } from '../../../../core/reconcile/reconcile';
import { vi } from '../../../i18n/vi';
import { formatVnd } from '../../overview/format';
import { useToast } from '../../ui/Toast';
import { MoneyRow, SumLine } from './Rows';
import { shortDate } from './text';

const t = vi.money.reconcile.payouts;
const results = vi.money.reconcile.results;

/** A payout, the bank entry it came in as (picked or undone here), and its orders. */
export function PayoutSheet({ payout, onChanged }: { payout: PayoutRow; onChanged: () => void }) {
  const [lines, setLines] = useState<PayoutLine[] | null>(null);
  const [choices, setChoices] = useState<BankChoice[] | null>(null);
  const [busy, setBusy] = useState(false);
  const toast = useToast();
  const free = payout.bank === null && payout.state !== 'nothing_due';
  useEffect(() => {
    let current = true;
    void window.shopdesk.reconcile.payout(payout.id).then((l) => current && setLines(l ?? []));
    if (free) void window.shopdesk.reconcile.bankChoices(payout.id).then((c) => current && setChoices(c));
    return () => {
      current = false;
    };
  }, [payout.id, free]);

  async function change(run: () => Promise<string | null>, done: string) {
    setBusy(true);
    const error = await run().catch(() => t.failed);
    setBusy(false);
    toast.show(error ? { tone: 'error', title: error } : { tone: 'success', title: done });
    onChanged();
  }
  const pick = (entryId: string) =>
    change(async () => {
      const r = await window.shopdesk.reconcile.match(payout.id, entryId);
      return r.ok ? null : t.errors[r.error];
    }, t.matched);
  const undo = () => change(() => window.shopdesk.reconcile.undo(payout.id).then(() => null), t.undone);

  return (
    <div className="flex flex-col gap-6">
      <dl>
        <SumLine label={t.amount} value={formatVnd(payout.amount)} />
        {payout.linesNet !== null && <SumLine label={t.linesNet} value={formatVnd(payout.linesNet)} />}
      </dl>
      <section>
        <h3 className="mb-1 font-display text-[18px] font-bold text-cobalt">{payout.bank ? t.bank : free ? t.choose : t.bank}</h3>
        {payout.bank ? (
          <>
            <ul className="border-t border-line">
              <MoneyRow title={payout.bank.description} says={shortDate(payout.bank.bookedAt)} amount={formatVnd(payout.bank.amount)} under={payout.bank.amount === payout.amount ? null : t.bankDiffers(formatVnd(payout.bank.amount - payout.amount))} />
            </ul>
            <div className="mt-2 flex items-center justify-between gap-4">
              <p className="text-[14px] text-muted">{payout.matchedBy === 'auto' ? t.auto : t.manual}</p>
              <button type="button" data-testid="payout-undo" disabled={busy} onClick={() => void undo()} className="btn-secondary">
                {t.undo}
              </button>
            </div>
          </>
        ) : !free ? (
          <p className="border-t border-line pt-3 text-muted">{t.states.nothing_due}.</p>
        ) : choices?.length === 0 ? (
          <p className="border-t border-line pt-3 text-muted">{t.noChoices}</p>
        ) : (
          <ul className="max-h-[320px] overflow-y-auto border-t border-line">
            {choices?.map((c) => (
              <li key={c.id} data-testid="bank-choice" className="flex items-center gap-3.5 border-b border-line py-2.5">
                <span className="flex min-w-0 flex-1 flex-col">
                  <span className="truncate font-semibold" title={c.description}>
                    {c.description}
                  </span>
                  <span className="text-[14px] text-muted">
                    {shortDate(c.bookedAt)}
                    {c.fits && <span className="font-semibold text-jade">. {t.fits}</span>}
                  </span>
                </span>
                <span className="font-bold whitespace-nowrap tabular-nums">{formatVnd(c.amount)}</span>
                <button type="button" disabled={busy} aria-label={t.pickName(c.description, formatVnd(c.amount))} onClick={() => void pick(c.id)} className="btn-secondary px-4">
                  {t.pick}
                </button>
              </li>
            ))}
          </ul>
        )}
      </section>
      <section>
        <h3 className="mb-1 font-display text-[18px] font-bold text-cobalt">{t.orders}</h3>
        {lines?.length === 0 ? (
          <p className="border-t border-line pt-3 text-muted">{t.noOrders}</p>
        ) : (
          <ul className="border-t border-line">
            {lines?.map((l, i) => (
              <MoneyRow key={i} title={l.platformOrderId ?? t.adjustment} says={l.result && results[l.result]} amount={formatVnd(l.net)} tone={l.result === 'differs' ? 'bad' : 'plain'} />
            ))}
          </ul>
        )}
      </section>
    </div>
  );
}
