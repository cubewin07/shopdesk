import { useState } from 'react';
import type { TransferSummary } from '../../../core/stock/transfer-file';
import { vi } from '../../i18n/vi';
import { formatCount, formatVnd, vnDate, vnTime } from '../overview/format';
import { Dialog } from '../ui/Dialog';
import { useToast } from '../ui/Toast';

const t = vi.stock.transfer;

/** What the chosen file would do. Nothing is written until the owner says so. */
export function TransferDialog({ file, summary: s, onClose }: { file: string; summary: TransferSummary; onClose: () => void }) {
  const [state, setState] = useState<'ready' | 'busy' | 'failed'>('ready');
  const toast = useToast();
  const rows: [string, string][] = [
    [t.rows.goods, t.goods(formatCount(s.goods), formatCount(s.combos))],
    [t.rows.sellable, t.pieces(formatCount(s.sellable), formatCount(s.stocked))],
    [t.rows.held, formatCount(s.held)],
    [t.rows.onHand, formatCount(s.onHand)],
    [t.rows.links, formatCount(s.links)],
    [t.rows.costs, formatCount(s.costs)],
    ...(s.suppliers > 0 ? [[t.rows.suppliers, t.debt(formatCount(s.suppliers), formatVnd(s.payable))] satisfies [string, string]] : []),
    ...(s.customers > 0 ? [[t.rows.customers, t.debt(formatCount(s.customers), formatVnd(s.receivable))] satisfies [string, string]] : []),
  ];
  async function run() {
    setState('busy');
    try {
      await window.shopdesk.stock.runTransfer();
      toast.show({ tone: 'success', title: t.done(formatCount(s.goods)) });
      onClose();
    } catch {
      setState('failed');
    }
  }
  return (
    <Dialog
      open
      onClose={onClose}
      size="lg"
      dismissible={state !== 'busy'}
      title={s.again ? t.againTitle : t.title}
      description={t.from(file, s.from, `${vnTime(s.takenAt)} ${vnDate(s.takenAt)}`)}
      testId="transfer-dialog"
      footer={
        <>
          {state === 'failed' && (
            <p role="alert" className="mr-auto font-semibold text-lacquer">
              {vi.stock.failed}
            </p>
          )}
          <button type="button" className="btn-secondary min-h-11" disabled={state === 'busy'} onClick={onClose}>
            {vi.stock.cancel}
          </button>
          <button type="button" data-testid="transfer-run" className="btn-primary min-h-11" disabled={state === 'busy'} onClick={() => void run()}>
            {s.again ? t.runAgain : t.run}
          </button>
        </>
      }
    >
      <div className="flex flex-col gap-4 pb-1">
        {s.again && <p className="font-semibold text-turmeric">{t.again}</p>}
        <dl className="grid grid-cols-[1fr_auto] border-t border-line [&>*]:border-b [&>*]:border-line [&>*]:py-2">
          {rows.map(([name, value]) => (
            <div key={name} className="contents [&>*]:border-b [&>*]:border-line [&>*]:py-2">
              <dt className="text-muted">{name}</dt>
              <dd className="text-right font-semibold tabular-nums">{value}</dd>
            </div>
          ))}
        </dl>
        {s.linksLeftOut > 0 && <p className="text-note text-muted">{t.leftOut(formatCount(s.linksLeftOut))}</p>}
        {s.differs.length > 0 && (
          <details>
            <summary className="cursor-pointer font-semibold text-turmeric">{t.differs(formatCount(s.differs.length))}</summary>
            <p className="mt-1 text-note text-muted">{t.differsWhy}</p>
            <ul className="mt-2 max-h-[220px] overflow-y-auto border-t border-line">
              {s.differs.map((d) => (
                <li key={d.sku} className="flex justify-between gap-4 border-b border-line py-1.5">
                  <span className="min-w-0 truncate" title={d.name}>
                    {d.name}
                  </span>
                  <span className="shrink-0 text-note text-muted tabular-nums">{t.differ(s.from, formatCount(d.theirs), formatCount(d.ours))}</span>
                </li>
              ))}
            </ul>
          </details>
        )}
      </div>
    </Dialog>
  );
}
