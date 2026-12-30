import { useEffect, useState } from 'react';
import { goodsTotal, type Sale, type SaleInput } from '../../../core/store-sales/types';
import { vi } from '../../i18n/vi';
import { formatDateTime, statusClass } from '../orders/format';
import { formatVnd } from '../overview/format';
import { ConfirmDialog } from '../ui/ConfirmDialog';
import { Drawer } from '../ui/Drawer';
import { useToast } from '../ui/Toast';
import { SALE_PILL } from '../trade/parts';
import { asInput, WholesaleDialog } from '../trade/WholesaleDialog';
import { SaleDialog } from './SaleDialog';

const t = vi.store.drawer;
const w = vi.trade.wholesale;

/** One sale over the counter: what was sold and how it was paid, to correct or cancel. */
export function SaleDrawer({ id, onClose }: { id: string; onClose: () => void }) {
  const [sale, setSale] = useState<Sale | null | 'failed'>(null);
  const [editing, setEditing] = useState(false);
  const [cancelling, setCancelling] = useState(false);
  const toast = useToast();
  useEffect(() => {
    let live = true;
    window.shopdesk.store.sale(id).then(
      (s) => live && setSale(s ?? 'failed'),
      () => live && setSale('failed'),
    );
    return () => {
      live = false;
    };
  }, [id]);

  const change = async (next: SaleInput) => {
    const saved = await window.shopdesk.store.change(id, next);
    setSale(saved);
    toast.show({ tone: 'success', title: vi.store.dialog.saved(id, formatVnd(saved.total)) });
  };
  const slip = () => window.shopdesk.trade.slip(id).catch(() => toast.show({ tone: 'error', title: w.slipFailed }));
  // A customer who may owe for it needs the form that knows about debts.
  const Editor = sale !== null && sale !== 'failed' && sale.customerId ? WholesaleDialog : SaleDialog;

  const known = sale !== null && sale !== 'failed' ? sale : null;
  return (
    <Drawer
      open
      onClose={onClose}
      title={t.title(id)}
      width={440}
      testId="sale-drawer"
      footer={
        known && !known.cancelled ? (
          <>
            <button type="button" className="btn-primary min-h-11 flex-1" onClick={() => setEditing(true)}>{t.edit}</button>
            <button type="button" className="btn-quiet-danger min-h-11" onClick={() => setCancelling(true)}>{t.cancel}</button>
          </>
        ) : undefined
      }
    >
      {sale === 'failed' && <p role="alert" className="font-semibold text-lacquer">{t.failed}</p>}
      {known && <Detail sale={known} />}
      {known?.customerId && !known.cancelled && (
        <div className="mt-6 flex flex-wrap gap-2.5">
          {known.undelivered && (
            <button type="button" className="btn-secondary" onClick={() => void change({ ...asInput(known), undelivered: false }).catch(() => toast.show({ tone: 'error', title: vi.store.failed }))}>
              {w.deliver}
            </button>
          )}
          <button type="button" className="btn-secondary" onClick={() => void slip()}>
            {w.slip}
          </button>
        </div>
      )}
      {known && editing && <Editor sale={known} onClose={() => setEditing(false)} onSave={change} />}
      <ConfirmDialog
        open={cancelling}
        tone="danger"
        title={t.cancelTitle(id)}
        body={t.cancelBody}
        confirmLabel={t.cancel}
        cancelLabel={t.keep}
        confirmTestId="sale-cancel-confirm"
        onClose={() => setCancelling(false)}
        onConfirm={async () => {
          try {
            setSale(await window.shopdesk.store.cancel(id));
            toast.show({ tone: 'success', title: t.cancelled(id) });
          } catch {
            toast.show({ tone: 'error', title: vi.store.failed });
          }
          setCancelling(false);
        }}
      />
    </Drawer>
  );
}

function Detail({ sale }: { sale: Sale }) {
  const d = vi.store.dialog;
  const facts = [
    [d.payment, vi.store.payments[sale.payment]],
    [d.soldAt, formatDateTime(sale.soldAt)],
    [d.customer, sale.customer ?? vi.store.walkIn],
    ...(sale.note ? [[d.note, sale.note]] : []),
  ];
  const status = sale.cancelled ? 'cancelled' : 'completed';
  const trade = sale.cancelled ? 'cancelled' : sale.undelivered ? 'undelivered' : 'delivered';
  const paid = sale.paid ?? sale.total;
  return (
    <div className="flex flex-col gap-6">
      <p className="flex items-baseline justify-between gap-4">
        <span className="font-display text-[28px] leading-none font-bold text-cobalt tabular-nums">{formatVnd(sale.total)}</span>
        {sale.customerId ? <span className={`pill ${SALE_PILL[trade]}`}>{w.statuses[trade]}</span> : <span className={`pill ${statusClass(status)}`}>{vi.orderStatus[status]}</span>}
      </p>
      {sale.cancelled && <p className="text-muted">{t.isCancelled}</p>}
      <ul className="border-t border-line">
        {sale.items.map((i, n) => (
          <li key={n} className="flex items-baseline justify-between gap-4 border-b border-line py-2.5">
            <span className="min-w-0 [overflow-wrap:anywhere]">
              <strong className="font-semibold">{i.name}</strong>
              <span className="block text-note text-muted">{[i.variant, `${i.quantity} × ${formatVnd(i.price)}`].filter(Boolean).join(', ')}</span>
            </span>
            <span className="font-semibold whitespace-nowrap tabular-nums">{formatVnd(i.quantity * i.price)}</span>
          </li>
        ))}
        {(sale.discount > 0 || (sale.vat ?? 0) > 0) && <Row label={t.goods} value={formatVnd(goodsTotal(sale.items))} />}
        {sale.discount > 0 && <Row label={d.discount} value={`−${formatVnd(sale.discount)}`} />}
        {(sale.vat ?? 0) > 0 && <Row label={w.vat} value={formatVnd(sale.vat!)} />}
        {sale.customerId && <Row label={w.paid} value={formatVnd(paid)} />}
        {sale.customerId && sale.total > paid && <Row label={w.columns.credit} value={formatVnd(sale.total - paid)} />}
      </ul>
      <dl className="flex flex-col gap-2">
        {facts.map(([label, value]) => (
          <div key={label} className="flex items-baseline justify-between gap-4">
            <dt className="shrink-0 text-muted">{label}</dt>
            <dd className="min-w-0 text-right font-semibold [overflow-wrap:anywhere]">{value}</dd>
          </div>
        ))}
      </dl>
    </div>
  );
}

const Row = ({ label, value }: { label: string; value: string }) => (
  <li className="flex justify-between gap-4 border-b border-line py-2.5">
    <span className="text-muted">{label}</span>
    <span className="tabular-nums">{value}</span>
  </li>
);
