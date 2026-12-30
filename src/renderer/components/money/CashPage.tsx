import { useCallback, useState } from 'react';
import type { Account, CashEntry, CashPage as Page } from '../../../core/cash/types';
import { vi } from '../../i18n/vi';
import { useLive } from '../../state/useStock';
import { formatVnd, vnDate, vnTime } from '../overview/format';
import { More, numeric, PAGE, td, th } from '../stock/parts';
import { AccountPick, FormDialog, Loading, TextField, Unread } from '../trade/parts';
import { ConfirmDialog } from '../ui/ConfirmDialog';
import { SegmentedControl } from '../ui/SegmentedControl';
import { AmountField } from './AmountField';
import { readAmount } from './amount';
import { vnToday } from './cost-item';
import type { MoneyPageProps } from './MoneyView';

const t = vi.cash;
const PERIODS = (['this_month', 'last_month', 'year'] as const).map((value) => ({ value, label: t.periods[value] }));
type Period = (typeof PERIODS)[number]['value'];
type Asking = 'in' | 'out' | 'move' | Account | null;

/** The period's first moment and the one after its last, in Vietnam. */
export function cashSpan(period: Period, today: string): [string, string] {
  const [y, m] = [Number(today.slice(0, 4)), Number(today.slice(5, 7))];
  const at = (year: number, month: number) => new Date(Date.UTC(year, month - 1, 1) - 7 * 3_600_000).toISOString();
  return period === 'year' ? [at(y, 1), at(y + 1, 1)] : period === 'last_month' ? [at(y, m - 1), at(y, m)] : [at(y, m), at(y, m + 1)];
}

/** Thu chi → Sổ quỹ: what is in the till and in the bank, and every line that made it so. */
export function CashPage({ shops }: MoneyPageProps) {
  const [period, setPeriod] = useState<Period>('this_month');
  const read = useCallback(() => window.shopdesk.cash.page(...cashSpan(period, vnToday())), [period]);
  const { data, failed } = useLive<Page>(read);
  const [asking, setAsking] = useState<Asking>(null);
  const [undoing, setUndoing] = useState<CashEntry | null>(null);
  const [shown, setShown] = useState(PAGE);
  if (!data) return failed ? <Unread /> : <Loading />;
  const what = (e: CashEntry) => [e.party, shops.find((s) => s.id === e.shopId)?.displayName, e.ref, e.note].filter(Boolean).join(' · ');
  return (
    <div data-testid="money-cash" className="flex flex-col gap-8">
      <dl className="grid grid-cols-4 gap-x-8 gap-y-5 whitespace-nowrap max-xl:grid-cols-2">
        {(['cash', 'bank'] as const).map((a) => (
          <div key={a} data-testid={`balance-${a}`} className="flex flex-col items-start gap-1">
            <dt className="label-sm">{vi.trade.accounts[a]}</dt>
            <dd className="font-display text-[30px] leading-none font-bold text-cobalt tabular-nums">{data.balances[a] === null ? <span className="text-xl text-muted">{t.notOpened}</span> : formatVnd(data.balances[a])}</dd>
            <button type="button" className="min-h-8 text-note font-semibold text-muted underline decoration-control underline-offset-4 hover:text-cobalt" onClick={() => setAsking(a)}>
              {data.balances[a] === null ? t.open : t.count}
            </button>
          </div>
        ))}
        <div className="flex flex-col gap-1.5">
          <dt className="label-sm">{t.in}</dt>
          <dd className="text-xl font-semibold text-jade tabular-nums">{formatVnd(data.in)}</dd>
        </div>
        <div className="flex flex-col gap-1.5">
          <dt className="label-sm">{t.out}</dt>
          <dd className="text-xl font-semibold tabular-nums">{formatVnd(data.out)}</dd>
        </div>
      </dl>
      <div className="flex flex-wrap items-center justify-between gap-x-6 gap-y-3">
        <SegmentedControl quiet testId="cash-period" ariaLabel={t.periodLabel} value={period} options={PERIODS} onChange={(p) => (setPeriod(p), setShown(PAGE))} />
        <div className="flex flex-wrap gap-2.5">
          <button type="button" className="btn-secondary" onClick={() => setAsking('move')}>
            {t.move}
          </button>
          <button type="button" className="btn-secondary" onClick={() => setAsking('out')}>
            {t.addOut}
          </button>
          <button type="button" className="btn-secondary" onClick={() => setAsking('in')}>
            {t.addIn}
          </button>
        </div>
      </div>
      <p className="-mt-3 max-w-[90ch] text-note text-muted">{t.hint}</p>
      {data.entries.length === 0 ? (
        <p className="border-t border-line pt-3 text-muted">{t.none}</p>
      ) : (
        <table className="w-full table-fixed border-collapse">
          <thead>
            <tr className="border-b border-line text-left">
              <th className={`${th} w-[118px]`}>{t.columns.at}</th>
              <th className={th}>{t.columns.what}</th>
              <th className={`${th} w-[124px]`}>{t.columns.account}</th>
              <th className={`${th} w-[160px] ${numeric}`}>{t.columns.amount}</th>
              <th className={`${th} w-[64px]`}>
                <span className="sr-only">{t.undo}</span>
              </th>
            </tr>
          </thead>
          <tbody>
            {data.entries.slice(0, shown).map((e, i) => (
              <tr key={e.id ?? `p-${e.ref}-${i}`} data-testid="cash-row" className={`border-b border-line ${e.undone ? 'text-muted' : ''}`}>
                <td className={`${td} text-note text-muted tabular-nums`}>{`${vnDate(e.at)} ${vnTime(e.at)}`}</td>
                <td className={td}>
                  <span className="block font-semibold">{e.undone ? t.undone(t.kinds[e.kind]) : t.kinds[e.kind]}</span>
                  <span className="block truncate text-note text-muted" title={what(e)}>
                    {what(e)}
                  </span>
                </td>
                <td className={td}>{vi.trade.accounts[e.account]}</td>
                <td className={`${td} ${numeric} font-semibold ${e.undone ? '' : e.amount > 0 ? 'text-jade' : ''}`}>{`${e.amount > 0 ? '+' : '−'}${formatVnd(Math.abs(e.amount))}`}</td>
                <td className={`${td} text-right`}>
                  {e.removable && (
                    <button type="button" aria-label={t.undoOf(e.note)} onClick={() => setUndoing(e)} className="min-h-9 text-note font-semibold text-muted hover:text-lacquer">
                      {t.undo}
                    </button>
                  )}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
      <More left={data.entries.length - shown} onMore={() => setShown((n) => n + PAGE)} />
      {asking && <CashDialog what={asking} page={data} onClose={() => setAsking(null)} />}
      <ConfirmDialog open={undoing !== null} tone="danger" title={t.undoTitle} body={undoing && `${undoing.note}, ${formatVnd(Math.abs(undoing.amount))}`} confirmLabel={t.undo} cancelLabel={vi.trade.close} confirmTestId="cash-undo" onConfirm={() => window.shopdesk.cash.undo(undoing!.id!)} onClose={() => setUndoing(null)} />
    </div>
  );
}

function CashDialog({ what, page, onClose }: { what: Exclude<Asking, null>; page: Page; onClose: () => void }) {
  const counting = what === 'cash' || what === 'bank';
  const [amount, setAmount] = useState('');
  const [account, setAccount] = useState<Account>('cash');
  const [note, setNote] = useState('');
  const [wrong, setWrong] = useState<{ amount?: string; note?: string }>({});
  const opening = counting && page.balances[what] === null;
  async function submit() {
    const read = readAmount(amount);
    const bad = { ...('error' in read ? { amount: read.error } : !counting && read.amount === 0 && { amount: vi.trade.party.noAmount }), ...((what === 'in' || what === 'out') && !note.trim() && { note: t.noteMissing }) };
    setWrong(bad);
    if ('error' in read || Object.keys(bad).length > 0) return false;
    const api = window.shopdesk.cash;
    if (counting) await api.count(what, read.amount, note);
    else if (what === 'move') await api.move(account, read.amount, note);
    else await api.add({ account, amount: what === 'in' ? read.amount : -read.amount, note });
    return true;
  }
  const title = counting ? (opening ? t.openTitle : t.countTitle)(vi.trade.accounts[what]) : { in: t.addIn, out: t.addOut, move: t.move }[what];
  return (
    <FormDialog title={title} testId="cash-dialog" size="sm" save={vi.trade.save} submit={submit} onClose={onClose}>
      {counting && <p className="text-muted">{opening ? t.openHint[what] : t.countHint(formatVnd(page.balances[what] ?? 0))}</p>}
      <AmountField label={counting ? t.haveNow : vi.trade.party.amount} value={amount} onValue={setAmount} error={wrong.amount ?? null} />
      {!counting && <AccountPick label={what === 'move' ? t.moveFrom : vi.trade.party.account} value={account} onChange={setAccount} />}
      <TextField label={what === 'in' || what === 'out' ? t.forWhat : vi.trade.note} value={note} onValue={setNote} error={wrong.note} />
    </FormDialog>
  );
}
